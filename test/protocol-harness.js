import assert from 'node:assert/strict';
import { after, afterEach, before } from 'node:test';
import Types from '../shared/src/gametypes.ts';
import { Client, eventually, startServer } from './helpers.js';

export const M = Types.Messages;
export const E = Types.Entities;

// The first roaming area of the map spawns rats. Mob ids are built as
// '1' + areaId + kind + index, so its first rat is always entity 1020.
export const FIRST_RAT_ID = 1020;

// Walkable tiles of the bundled map, with their zone group (28x12 tiles each).
// Players start in the village, anywhere between columns 13 and 72 and rows 208 and 236.
export const TILES = {
    hub: [41, 222],        // group 1-18, within reach of every starting position
    north: [41, 209],      // group 1-17
    west: [15, 210],       // group 0-17, where the first rats roam
    southWest: [14, 224],  // group 0-18
    southEast: [69, 221],  // group 2-18
    farSouth: [14, 235],   // group 0-19, out of the surroundings of group 1-17
    sword: [34, 210],      // group 1-17, a sword lies here
    door: [51, 205],       // group 1-17, a door to the tile below
    indoors: [154, 143],   // where that door leads
    walledOff: [5, 210],   // group 0-17, on the same screen as `west` and behind a wall with no way in
    otherSword: [19, 233], // group 0-19, another sword, which only the achievement tests take
    villager: [37, 200],   // group 1-16, a villager stands here...
    byVillager: [37, 201], // ...and this is the tile below it
    forestEdge: [41, 179]  // group 1-14, the row where the village ends and the forest starts
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const isType = (type) => (m) => Array.isArray(m) && m[0] === type;

// Goblins stand south-west of the village, and go after whoever comes close.
export const WAY_TO_GOBLINS = [TILES.farSouth, [14, 250], [15, 264]];

/**
 * Starts a server for the tests of the calling file or `describe`, stops it
 * after them, and closes the connections each test opened. Returns what the
 * tests play with. Every test file has a server of its own, so that the files
 * can run at the same time.
 */
export function useServer() {
    let server;
    let clients = [];

    before(async () => {
        server = await startServer();
    });

    after(async () => {
        await server.stop();
        assert.doesNotMatch(server.output(), /uncaughtException/, 'the server should not have thrown');
    });

    afterEach(async () => {
        await Promise.all(clients.map((client) => client.close()));
        clients = [];
        await eventually(async () => (await server.status()).every((count) => count === 0),
                         'all players to leave');
    });

    function connect() {
        const client = new Client(server.wsUrl);
        clients.push(client);
        return client;
    }

    /**
     * Connects and completes the go / HELLO / WELCOME handshake: with a new
     * character, or with the one the token gives access to.
     */
    async function join(name = 'tester', token = '') {
        const client = connect();

        await client.next((m) => m === 'go', '"go"');
        client.send([M.HELLO, name, token]);

        const [, id, welcomedName, x, y, hitPoints, armor, weapon, newToken, achievements] = await client.nextOfType(M.WELCOME);
        // position and arrivalTime follow the player as walkTo() moves it.
        return Object.assign(client, { id, name: welcomedName, x, y, hitPoints, armor, weapon,
                                       token: newToken || token, newToken, achievements,
                                       position: [x, y], arrivalTime: Date.now() });
    }

    /** Asks the server where an entity is, as seen by the given client. */
    async function whereIs(client, id) {
        const isSpawn = (m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === id;

        // The server also announces entities on its own (when a player enters a zone,
        // for instance): only the spawn answering this WHO reflects the current state.
        client.discard(isSpawn);
        client.send([M.WHO, id]);
        const spawn = await client.next(isSpawn, `spawn of ${id}`);
        return { kind: spawn[2], x: spawn[3], y: spawn[4], spawn };
    }

    /**
     * Walks through the given tiles. The server refuses a destination out of
     * reach of where the player can be by now, so each MOVE is repeated until
     * it is accepted, and tiles further than a screen away need a stop on the way.
     */
    async function walkTo(player, ...tiles) {
        for(const [x, y] of tiles) {
            await eventually(async () => {
                player.send([M.MOVE, x, y]);
                const position = await whereIs(player, player.id);
                return position.x === x && position.y === y;
            }, `the player to be allowed to walk to (${x}, ${y})`, 10000);

            // A real client takes 120 ms per tile.
            const steps = Math.abs(x - player.position[0]) + Math.abs(y - player.position[1]);
            player.arrivalTime = Math.max(Date.now(), player.arrivalTime) + steps * 120;
            player.position = [x, y];
        }
    }

    /** Waits until a real client would be standing on the last tile it walked to. */
    async function arrive(player) {
        await sleep(Math.max(0, player.arrivalTime - Date.now()));
    }

    /** Targets a mob and waits for as long as a real client would take to walk next to it. */
    async function attack(player, mobId) {
        await arrive(player);
        const mob = await whereIs(player, mobId);

        player.send([M.ATTACK, mobId]);
        await sleep((Math.abs(mob.x - player.position[0]) + Math.abs(mob.y - player.position[1])) * 120);
    }

    /**
     * Gets the player killed: from the hub tile, where it must be, it walks up
     * to the goblins and waits. Resolves with its last health.
     */
    async function die(player) {
        let health = player.hitPoints;

        await walkTo(player, ...WAY_TO_GOBLINS);
        while(health > 0) {
            health = (await player.nextOfType(M.HEALTH, 30000))[1];
        }
        return health;
    }

    /** Resolves with true when no message of the type arrives in the given time. */
    function nothingOfType(client, type, timeout = 300) {
        return client.nextOfType(type, timeout).then(() => false, () => true);
    }

    return {
        // The server only exists once the tests run.
        server: {
            get config() { return server.config; },
            get httpUrl() { return server.httpUrl; },
            get wsUrl() { return server.wsUrl; },
            status: () => server.status(),
            output: () => server.output()
        },
        connect, join, whereIs, walkTo, arrive, attack, die, nothingOfType
    };
}
