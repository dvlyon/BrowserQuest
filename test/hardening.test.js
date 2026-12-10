import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import Types from '../shared/src/gametypes.ts';
import { Client, eventually, runServerToExit, startServer } from './helpers.js';

const M = Types.Messages;
const isGo = (m) => m === 'go';

describe('what the server accepts from the network', () => {
    let server;
    let clients = [];

    afterEach(async () => {
        await Promise.all(clients.map((client) => client.close()));
        clients = [];
        await server?.stop();
        server = undefined;
    });

    function connect(options) {
        const client = new Client(server.wsUrl, options);
        clients.push(client);
        return client;
    }

    /** Connects, and enters the game with a new character, or with the one of the token. */
    async function join(token = '') {
        const client = connect();

        await client.next(isGo, '"go"');
        client.send([M.HELLO, 'tester', token]);
        return client;
    }

    test('only pages of the allowed origins can connect', async () => {
        server = await startServer({ allowed_origins: ['https://play.example.com'] });

        await connect({ origin: 'https://play.example.com' }).next(isGo, '"go"');
        assert.equal(await connect({ origin: 'https://evil.example.com' }).refused, 403);
        assert.equal(await connect({ origin: 'https://play.example.com.evil.example.com' }).refused, 403);
        // Programs which are not browsers send no origin: the list is not about them.
        await connect().next(isGo, '"go"');
    });

    test('pages of any origin can connect when no list is set', async () => {
        server = await startServer();

        await connect({ origin: 'https://anything.example.com' }).next(isGo, '"go"');
    });

    test('a list of origins which is not a list stops the server from starting', async () => {
        const result = await runServerToExit({ allowed_origins: 'https://play.example.com' });

        assert.equal(result.code, 1);
        assert.match(result.output, /allowed_origins must be a list/);
    });

    test('an address can only have so many connections at a time', async () => {
        server = await startServer({ max_connections_per_address: 2 });

        const first = connect();
        await first.next(isGo, '"go"');
        await connect().next(isGo, '"go"');
        assert.equal(await connect().refused, 429);

        // A connection which closes makes room for another.
        await first.close();
        await eventually(async () => {
            const client = connect();
            return Promise.race([client.next(isGo, '"go"').then(() => true), client.refused.then(() => false)]);
        }, 'a new connection to be accepted');
    });

    test('the address a client claims in X-Forwarded-For is ignored', async () => {
        server = await startServer({ max_connections_per_address: 1 });

        await connect({ headers: { 'X-Forwarded-For': '203.0.113.1' } }).next(isGo, '"go"');
        assert.equal(await connect({ headers: { 'X-Forwarded-For': '203.0.113.2' } }).refused, 429);
    });

    test('unless the server is told that it is behind a proxy, whose word it then takes', async () => {
        server = await startServer({ max_connections_per_address: 1, trust_proxy: true });

        await connect({ headers: { 'X-Forwarded-For': '203.0.113.1' } }).next(isGo, '"go"');
        await connect({ headers: { 'X-Forwarded-For': '203.0.113.2' } }).next(isGo, '"go"');
        // The last address of the list is the one the proxy saw: the others are the client's word.
        assert.equal(await connect({ headers: { 'X-Forwarded-For': '203.0.113.9, 203.0.113.2' } }).refused, 429);
    });

    test('a connection sending messages faster than a player can is closed', async () => {
        server = await startServer({ max_messages_per_second: 5 });

        const player = await join();
        await player.nextOfType(M.WELCOME);

        // A burst of twice the rate is allowed...
        for(let i = 0; i < 8; i += 1) {
            player.send([M.ZONE]);
        }
        player.send([M.WHO, 1]);
        await assert.rejects(player.waitForClose(300), /not closed/);

        // ...but not a flood.
        for(let i = 0; i < 50; i += 1) {
            player.send([M.ZONE]);
        }
        await player.waitForClose();
    });

    test('a limit which would let nothing through is ignored, and said to be', async () => {
        server = await startServer({ max_messages_per_second: 0.2, max_connections_per_address: 0 });

        const player = await join();
        await player.nextOfType(M.WELCOME);
        player.send([M.ZONE]);
        await assert.rejects(player.waitForClose(300), /not closed/);
        assert.match(server.output(), /Ignoring max_messages_per_second.*0\.2 \(using 30\)/);
        assert.match(server.output(), /Ignoring max_connections_per_address.*0 \(using 20\)/);
    });

    test('a message far longer than any real one closes the connection', async () => {
        server = await startServer();

        const player = await join();
        await player.nextOfType(M.WELCOME);
        player.send([M.CHAT, 'x'.repeat(20000)]);
        await player.waitForClose();
    });

    test('an address can only create so many characters, but can still play those it has', async () => {
        server = await startServer({ max_new_characters_per_hour: 2 });

        const first = await join();
        const token = (await first.nextOfType(M.WELCOME))[8];
        await (await join()).nextOfType(M.WELCOME);

        await (await join()).waitForClose();

        await first.close();
        const back = await join(token);
        assert.equal((await back.nextOfType(M.WELCOME))[8], '');
    });

    test('a connection which does not say HELLO is closed after ten seconds', async () => {
        server = await startServer();

        const silent = connect();
        await silent.next(isGo, '"go"');
        await assert.rejects(silent.waitForClose(8000), /not closed/);
        await silent.waitForClose(4000);

        // One which did say HELLO stays.
        const player = await join();
        await player.nextOfType(M.WELCOME);
        await assert.rejects(player.waitForClose(11000), /not closed/);
    });

    test('SIGTERM tells the clients that the server is going away, and the server exits cleanly', async () => {
        server = await startServer({ debug_level: 'info' });

        const player = await join();
        await player.nextOfType(M.WELCOME);

        const [exitCode, closeCode] = await Promise.all([server.signal('SIGTERM'), player.closed]);

        assert.equal(exitCode, 0);
        assert.equal(closeCode, 1001);
        assert.match(server.output(), /Server stopped\./);
    });

    test('logs can be written as one JSON object per line', async () => {
        server = await startServer({ debug_level: 'info', log_format: 'json' });
        await server.signal('SIGTERM');

        // Node itself may write warnings, which are not the server's.
        const lines = server.output().split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
        const listening = lines.find((line) => /listening on port/.test(line.message));

        assert.ok(listening, 'the server should have logged that it listens');
        assert.equal(listening.level, 'info');
        assert.ok(!Number.isNaN(Date.parse(listening.time)));
        assert.ok(lines.every((line) => typeof line.message === 'string' && ['error', 'info', 'debug'].includes(line.level)));
    });
});
