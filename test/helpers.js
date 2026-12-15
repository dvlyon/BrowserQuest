import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

export const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_TIMEOUT = 5000;

/**
 * Each test file runs in its own process, at the same time as the others, and
 * a port is only taken once the server which was given it has started. So the
 * processes must not be given the same ports: asking the system for a free one
 * can hand the same port to two of them, and a test then talks to the server
 * of another. Each process has a hundred ports of its own instead, below the
 * range the system gives out by itself.
 */
const PORTS_PER_PROCESS = 100;
const firstPort = 10000 + (process.pid % 200) * PORTS_PER_PROCESS;
let portsGiven = 0;

function isFree(port) {
    return new Promise((resolve) => {
        const probe = net.createServer();
        probe.once('error', () => resolve(false));
        // As the server listens: on every address.
        probe.listen(port, () => probe.close(() => resolve(true)));
    });
}

export async function getFreePort() {
    for(let tries = 0; tries < PORTS_PER_PROCESS; tries += 1) {
        const port = firstPort + portsGiven % PORTS_PER_PROCESS;

        portsGiven += 1;
        // Something else on the machine can have it, or a server which is still stopping.
        if(await isFree(port)) {
            return port;
        }
    }
    throw new Error(`No free port from ${firstPort} to ${firstPort + PORTS_PER_PROCESS - 1}`);
}

/**
 * Spawns the real game server as a child process, with its own configuration
 * file. The `env` override is not part of that file: it is added to the
 * environment of the process.
 */
async function spawnServer({ env = {}, ...overrides }) {
    // PORT in the environment is where the server listens, whatever its file says.
    const port = env.PORT ? Number(env.PORT) : overrides.port ?? await getFreePort();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserquest-test-'));
    const configPath = path.join(dir, 'config.json');
    const config = {
        port,
        debug_level: 'error',
        nb_players_per_world: 200,
        nb_worlds: 2,
        map_filepath: './server/maps/world_server.json',
        metrics_enabled: false,
        // Each server keeps its characters in its own directory, which goes away with it.
        database_filepath: path.join(dir, 'characters.sqlite'),
        // The tests all come from one address, and send faster than a player does.
        max_connections_per_address: 1000,
        max_messages_per_second: 1000,
        max_new_characters_per_hour: 100000,
        ...overrides
    };

    fs.writeFileSync(configPath, JSON.stringify(config));

    const child = spawn(process.execPath, ['server/src/main.ts', configPath], {
        cwd: rootDir,
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });

    const exited = new Promise((resolve) => child.once('exit', resolve));

    return { child, config, dir, exited, port, output: () => output };
}

/**
 * Starts the game server on a free port. Resolves once GET /status answers.
 */
export async function startServer(overrides = {}) {
    const { child, config, dir, exited, port, output } = await spawnServer(overrides);
    const server = {
        port,
        config,
        httpUrl: `http://127.0.0.1:${port}`,
        wsUrl: `ws://127.0.0.1:${port}`,
        output,
        /** Sends a signal to the server, and resolves with its exit code. */
        async signal(name) {
            child.kill(name);
            return exited;
        },
        async status() {
            const response = await fetch(`${server.httpUrl}/status`);
            return response.json();
        },
        async stop() {
            if(child.exitCode === null) {
                child.kill();
            }
            await exited;
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };

    const deadline = Date.now() + 15000;
    for(;;) {
        if(child.exitCode !== null) {
            await server.stop();
            throw new Error(`Server exited during startup:\n${output()}`);
        }
        try {
            await server.status();
            break;
        } catch(e) {
            if(Date.now() > deadline) {
                await server.stop();
                throw new Error(`Server did not start in time:\n${output()}`);
            }
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
    }
    return server;
}

/**
 * Starts a game server which is expected to give up, and resolves with its exit
 * code and output.
 */
export async function runServerToExit(overrides = {}, timeout = DEFAULT_TIMEOUT) {
    const { child, dir, exited, output } = await spawnServer(overrides);
    const timer = setTimeout(() => child.kill(), timeout);

    try {
        const code = await exited;
        return { code, output: output() };
    } finally {
        clearTimeout(timer);
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/**
 * A test client speaking the game's wire protocol.
 *
 * Frames are text. "go" and "timeout" are raw strings; everything else is a JSON
 * array, either one message or a batch (an array of messages). Batches are
 * flattened so that tests only ever see individual messages.
 */
export class Client {
    constructor(url, options) {
        this.socket = new WebSocket(url, options);
        this.messages = [];
        this.waiters = [];
        // Resolves with the close code: 1006 when the connection was refused or cut.
        this.closed = new Promise((resolve) => this.socket.once('close', resolve));
        /** Resolves with the HTTP status when the server refuses the connection. */
        this.refused = new Promise((resolve) => this.socket.once('unexpected-response', (request, response) => {
            resolve(response.statusCode);
            request.destroy();
        }));
        this.socket.on('error', () => {});
        this.socket.on('message', (data) => {
            const text = data.toString();
            let parsed;

            try {
                parsed = JSON.parse(text);
            } catch(e) {
                parsed = text;
            }
            if(Array.isArray(parsed) && Array.isArray(parsed[0])) {
                parsed.forEach((message) => this._push(message));
            } else {
                this._push(parsed);
            }
        });
    }

    _push(message) {
        const index = this.waiters.findIndex((waiter) => waiter.predicate(message));

        if(index === -1) {
            this.messages.push(message);
        } else {
            const [waiter] = this.waiters.splice(index, 1);
            clearTimeout(waiter.timer);
            waiter.resolve(message);
        }
    }

    /** Resolves with the first message (already received or yet to come) matching the predicate. */
    next(predicate, description = 'a message', timeout = DEFAULT_TIMEOUT) {
        const index = this.messages.findIndex(predicate);

        if(index !== -1) {
            return Promise.resolve(this.messages.splice(index, 1)[0]);
        }
        return new Promise((resolve, reject) => {
            const waiter = { predicate, resolve };
            waiter.timer = setTimeout(() => {
                this.waiters.splice(this.waiters.indexOf(waiter), 1);
                reject(new Error(`Timed out waiting for ${description}`));
            }, timeout);
            this.waiters.push(waiter);
        });
    }

    /** Forgets the already received messages matching the predicate. */
    discard(predicate) {
        this.messages = this.messages.filter((message) => !predicate(message));
    }

    /** Resolves with the next game message of the given type. */
    nextOfType(type, timeout) {
        return this.next((m) => Array.isArray(m) && m[0] === type, `message type ${type}`, timeout);
    }

    send(message) {
        this.socket.send(JSON.stringify(message));
    }

    sendRaw(text) {
        this.socket.send(text);
    }

    /** Resolves when the server closes the connection, rejects if it does not. */
    waitForClose(timeout = DEFAULT_TIMEOUT) {
        return Promise.race([
            this.closed,
            new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('Connection was not closed')), timeout);
                this.closed.then(() => clearTimeout(timer));
            })
        ]);
    }

    async close() {
        this.waiters.forEach((waiter) => clearTimeout(waiter.timer));
        this.waiters = [];
        if(this.socket.readyState !== WebSocket.CLOSED) {
            this.socket.close();
            await this.closed;
        }
    }
}

/** Polls until the condition holds. */
export async function eventually(condition, description = 'condition', timeout = DEFAULT_TIMEOUT) {
    const deadline = Date.now() + timeout;

    for(;;) {
        if(await condition()) {
            return;
        }
        if(Date.now() > deadline) {
            throw new Error(`Timed out waiting for ${description}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
}
