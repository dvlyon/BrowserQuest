import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebsocketServer } from './ws.ts';
import World from './world.ts';
import Player from './player.ts';
import CharacterStore, { IN_MEMORY } from './characters.ts';
import log from './log.ts';
import { WindowLimiter } from './ratelimit.ts';
import type { LogLevel } from './log.ts';

/** Shape of server/config.json. */
interface Config {
    port: number;
    debug_level: string;
    nb_players_per_world: number;
    nb_worlds: number;
    map_filepath: string;
    metrics_enabled?: boolean;
    /** SQLite file where the characters are kept, or ":memory:" to forget them when the server stops. */
    database_filepath?: string;
    /** "text" (the default) or "json": one JSON object per line. */
    log_format?: string;
    /** Origins of the pages allowed to connect. Any page is when this is not set. */
    allowed_origins?: string[];
    /** Whether a reverse proxy in front of the server tells the address of each client in X-Forwarded-For. */
    trust_proxy?: boolean;
    max_connections_per_address?: number;
    max_messages_per_second?: number;
    max_new_characters_per_hour?: number;
}

/** Limits which apply when the configuration does not say. */
const DEFAULT_LIMITS = {
    // Players behind the same router share an address.
    max_connections_per_address: 20,
    // A client sends a handful of messages per second at most.
    max_messages_per_second: 30,
    max_new_characters_per_hour: 30
};

/** How long a shutdown can take, in ms, before the process exits anyway. */
const SHUTDOWN_TIMEOUT_MS = 5000;

// Root of the repository (the directory containing server/ and shared/)
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Where the characters are kept when the configuration does not say. Unlike
 * the paths of the configuration, it does not depend on the directory the
 * server is started from: starting it from elsewhere must not lose the characters.
 */
const DEFAULT_DATABASE_FILEPATH = path.join(rootDir, 'server', 'data', 'characters.sqlite');

/**
 * Paths found in the configuration (and the configuration paths themselves) are relative
 * to the current working directory, which is expected to be the repository root.
 * When a file cannot be found there, fall back to the repository root itself so that
 * the server can also be started from another directory.
 */
function resolvePath(filepath: string): string {
    const fromCwd = path.resolve(filepath);
    const fromRoot = path.resolve(rootDir, filepath);

    if(!fs.existsSync(fromCwd) && fs.existsSync(fromRoot)) {
        return fromRoot;
    }
    return fromCwd;
}

function isLogLevel(level: string): level is LogLevel {
    return level === "error" || level === "info" || level === "debug";
}

function main(config: Config): void {
    const worlds: World[] = [];

    if(isLogLevel(config.debug_level)) {
        log.setLevel(config.debug_level);
    } else {
        log.setLevel("info");
        log.error("Unknown debug_level: " + config.debug_level + " (using \"info\")");
    }

    if(config.log_format === "json") {
        log.setFormat("json");
    } else if(config.log_format !== undefined && config.log_format !== "text") {
        log.error("Unknown log_format: " + config.log_format + " (using \"text\")");
    }

    log.info("Starting BrowserQuest game server...");

    if(config.metrics_enabled) {
        log.error("metrics_enabled is set, but memcached metrics are no longer supported: ignoring it.");
    }

    const configuredPath = config.database_filepath;
    const databasePath = (configuredPath === undefined) ? DEFAULT_DATABASE_FILEPATH
        : (configuredPath === IN_MEMORY) ? IN_MEMORY
        : path.resolve(configuredPath);
    const characters = new CharacterStore(databasePath);

    log.info("Characters are kept in " + databasePath);

    const origins: unknown = config.allowed_origins;

    // A list which is not one would let through origins it was meant to keep out.
    if(origins !== undefined && !(Array.isArray(origins) && origins.every((origin) => typeof origin === "string"))) {
        log.error("allowed_origins must be a list of origins, such as [\"https://play.example.com\"].");
        process.exit(1);
    }

    const limits = { ...DEFAULT_LIMITS };

    for(const name of Object.keys(DEFAULT_LIMITS) as (keyof typeof DEFAULT_LIMITS)[]) {
        const value = config[name];

        // A limit below one would let nothing through.
        if(typeof value === "number" && Number.isInteger(value) && value >= 1) {
            limits[name] = value;
        } else if(value !== undefined) {
            log.error("Ignoring " + name + ", which must be a whole number of at least 1: " + value
                      + " (using " + limits[name] + ")");
        }
    }

    const newCharacters = new WindowLimiter(limits.max_new_characters_per_hour, 60 * 60 * 1000);
    const server = new WebsocketServer(config.port, {
        allowedOrigins: config.allowed_origins,
        maxConnectionsPerAddress: limits.max_connections_per_address,
        maxMessagesPerSecond: limits.max_messages_per_second,
        trustProxy: config.trust_proxy === true
    });

    if(!config.allowed_origins) {
        log.info("allowed_origins is not set: pages of any site can connect.");
    }

    server.onConnect((connection) => {
        // simply fill each world sequentially until they are full
        const world = worlds.find((w) => w.playerCount < config.nb_players_per_world);

        if(world) {
            world.updatePopulation();
            world.handlePlayerConnect(new Player(connection, world, characters, newCharacters));
        } else {
            connection.close("All worlds are full");
        }
    });

    server.onError((message) => {
        log.error(message);
    });

    for(let i = 0; i < config.nb_worlds; i += 1) {
        const world = new World('world'+ (i+1), config.nb_players_per_world, server);

        world.run(resolvePath(config.map_filepath));
        worlds.push(world);
    }

    // Number of players in each world
    server.onRequestStatus(() => JSON.stringify(worlds.map((world) => world.playerCount)));

    process.on('uncaughtException', (e) => {
        log.error('uncaughtException: ' + (e && e.stack ? e.stack : e));
    });

    // What stops a server politely: SIGTERM from a process manager or a container, SIGINT from Ctrl+C.
    let isShuttingDown = false;
    const shutdown = (signal: string): void => {
        if(isShuttingDown) {
            return;
        }
        isShuttingDown = true;
        log.info("Received " + signal + ": shutting down.");

        // Whatever happens, the process does not outlive this.
        setTimeout(() => {
            log.error("Shutdown took too long: exiting anyway.");
            process.exit(1);
        }, SHUTDOWN_TIMEOUT_MS).unref();

        void server.shutdown().then(() => {
            // Characters are written as they change: nothing is left to save.
            characters.close();
            log.info("Server stopped.");
            process.exit(0);
        });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

function readConfigFile(filepath: string, isOptional: boolean): Config | null {
    try {
        return JSON.parse(fs.readFileSync(resolvePath(filepath), 'utf8')) as Config;
    } catch(e) {
        const isMissing = e instanceof Error && 'code' in e && e.code === 'ENOENT';

        if(!(isOptional && isMissing)) {
            console.error("Could not read config file " + filepath + ":", e instanceof Error ? e.message : e);
        }
        return null;
    }
}

const defaultConfigPath = './server/config.json';
// A config file passed as the first argument replaces server/config_local.json, which may not exist.
const customConfigPath = process.argv[2];

const config = (customConfigPath ? readConfigFile(customConfigPath, false) : readConfigFile('./server/config_local.json', true))
    ?? readConfigFile(defaultConfigPath, false);

if(config) {
    main(config);
} else {
    console.error("Server cannot start without any configuration file.");
    process.exit(1);
}
