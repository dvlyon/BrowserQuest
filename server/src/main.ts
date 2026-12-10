import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebsocketServer } from './ws.ts';
import World from './world.ts';
import Player from './player.ts';
import CharacterStore, { IN_MEMORY } from './characters.ts';
import log from './log.ts';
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
}

const DEFAULT_DATABASE_FILEPATH = './server/data/characters.sqlite';

// Root of the repository (the directory containing server/ and shared/)
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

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

    log.info("Starting BrowserQuest game server...");

    if(config.metrics_enabled) {
        log.error("metrics_enabled is set, but memcached metrics are no longer supported: ignoring it.");
    }

    const databasePath = config.database_filepath ?? DEFAULT_DATABASE_FILEPATH;
    const characters = new CharacterStore(databasePath === IN_MEMORY ? IN_MEMORY : path.resolve(databasePath));

    log.info("Characters are kept in " + databasePath);

    const server = new WebsocketServer(config.port);

    server.onConnect((connection) => {
        // simply fill each world sequentially until they are full
        const world = worlds.find((w) => w.playerCount < config.nb_players_per_world);

        if(world) {
            world.updatePopulation();
            world.handlePlayerConnect(new Player(connection, world, characters));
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
