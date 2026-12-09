
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import _ from 'underscore';
import ws from './ws.js';
import WorldServer from './worldserver.js';
import Player from './player.js';
import log from './log.js';

// Root of the repository (the directory containing server/ and shared/)
var rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Paths found in the configuration (and the configuration paths themselves) are relative
 * to the current working directory, which is expected to be the repository root.
 * When a file cannot be found there, fall back to the repository root itself so that
 * the server can also be started from another directory.
 */
function resolvePath(filepath) {
    var fromCwd = path.resolve(filepath),
        fromRoot = path.resolve(rootDir, filepath);

    if(!fs.existsSync(fromCwd) && fs.existsSync(fromRoot)) {
        return fromRoot;
    }
    return fromCwd;
}

function main(config) {
    var server,
        worlds = [];

    switch(config.debug_level) {
        case "error":
        case "debug":
        case "info":
            log.setLevel(config.debug_level); break;
        default:
            log.setLevel("info");
            log.error("Unknown debug_level: " + config.debug_level + " (using \"info\")");
    };

    log.info("Starting BrowserQuest game server...");

    if(config.metrics_enabled) {
        log.error("metrics_enabled is set, but memcached metrics are no longer supported: ignoring it.");
    }

    server = new ws.WebsocketServer(config.port);

    server.onConnect(function(connection) {
        // simply fill each world sequentially until they are full
        var world = _.detect(worlds, function(world) {
            return world.playerCount < config.nb_players_per_world;
        });

        if(world) {
            world.updatePopulation();
            world.connect_callback(new Player(connection, world));
        } else {
            connection.close("All worlds are full");
        }
    });

    server.onError(function() {
        log.error(Array.prototype.join.call(arguments, ", "));
    });

    _.each(_.range(config.nb_worlds), function(i) {
        var world = new WorldServer('world'+ (i+1), config.nb_players_per_world, server);
        world.run(resolvePath(config.map_filepath));
        worlds.push(world);
    });

    server.onRequestStatus(function() {
        return JSON.stringify(getWorldDistribution(worlds));
    });

    process.on('uncaughtException', function (e) {
        log.error('uncaughtException: ' + (e && e.stack ? e.stack : e));
    });
}

function getWorldDistribution(worlds) {
    var distribution = [];

    _.each(worlds, function(world) {
        distribution.push(world.playerCount);
    });
    return distribution;
}

function getConfigFile(filepath, isOptional, callback) {
    fs.readFile(resolvePath(filepath), 'utf8', function(err, json_string) {
        if(err) {
            if(!(isOptional && err.code === 'ENOENT')) {
                console.error("Could not open config file:", err.path);
            }
            callback(null);
        } else {
            callback(JSON.parse(json_string));
        }
    });
}

var defaultConfigPath = './server/config.json',
    customConfigPath = './server/config_local.json',
    isCustomConfigOptional = true; // config_local.json may not exist

process.argv.forEach(function (val, index, array) {
    if(index === 2) {
        customConfigPath = val;
        isCustomConfigOptional = false;
    }
});

getConfigFile(defaultConfigPath, false, function(defaultConfig) {
    getConfigFile(customConfigPath, isCustomConfigOptional, function(localConfig) {
        if(localConfig) {
            main(localConfig);
        } else if(defaultConfig) {
            main(defaultConfig);
        } else {
            console.error("Server cannot start without any configuration file.");
            process.exit(1);
        }
    });
});
