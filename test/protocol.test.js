import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';
import Types from '../shared/src/gametypes.ts';
import { Achievements } from '../shared/src/achievements.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client, eventually, rootDir, runServerToExit, startServer } from './helpers.js';

const M = Types.Messages;
const E = Types.Entities;

// The first roaming area of the map spawns rats. Mob ids are built as
// '1' + areaId + kind + index, so its first rat is always entity 1020.
const FIRST_RAT_ID = 1020;

// Walkable tiles of the bundled map, with their zone group (28x12 tiles each).
// Players start in the village, anywhere between columns 13 and 72 and rows 208 and 236.
const TILES = {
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isType = (type) => (m) => Array.isArray(m) && m[0] === type;

describe('game server protocol', () => {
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

    // Goblins stand south-west of the village, and go after whoever comes close.
    const WAY_TO_GOBLINS = [TILES.farSouth, [14, 250], [15, 264]];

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

    describe('HTTP', () => {
        test('GET /status lists the player count of every world', async () => {
            assert.deepEqual(await server.status(), [0, 0]);
        });

        test('other paths answer 404', async () => {
            const response = await fetch(`${server.httpUrl}/nope`);
            assert.equal(response.status, 404);
        });
    });

    describe('handshake', () => {
        test('server sends "go", then answers HELLO with WELCOME', async () => {
            const player = await join('alice');

            assert.equal(typeof player.id, 'number');
            assert.equal(player.name, 'alice');
            assert.equal(player.hitPoints, 80); // cloth armor
            assert.ok(server.config.nb_worlds > 0);
            assert.ok(Number.isInteger(player.x) && Number.isInteger(player.y));
        });

        test('player starts inside one of the map starting areas', async () => {
            const player = await join();

            // Starting checkpoints of the bundled map all lie in this rectangle.
            assert.ok(player.x >= 13 && player.x <= 73, `x = ${player.x}`);
            assert.ok(player.y >= 208 && player.y <= 237, `y = ${player.y}`);
        });

        test('a new character has the starting equipment, and a token to play it again', async () => {
            const player = await join();

            assert.equal(player.armor, E.CLOTHARMOR);
            assert.equal(player.weapon, E.SWORD1);
            assert.match(player.newToken, /^[\w-]{32}$/);
        });

        test('name is stripped of markup and truncated to 15 characters', async () => {
            const tagged = await join('<b>bob</b>');
            assert.equal(tagged.name, 'bob');

            const long = await join('abcdefghijklmnopqrstuvwxyz');
            assert.equal(long.name, 'abcdefghijklmno');
        });

        test('an empty name gets a default', async () => {
            const player = await join('<script>alert(1)</script>');
            assert.equal(player.name, 'lorem ipsum');
        });

        test('player receives the population and the list of nearby entities', async () => {
            const player = await join();

            const population = await player.nextOfType(M.POPULATION);
            assert.equal(population[1], 1);

            const list = await player.nextOfType(M.LIST);
            assert.ok(list.length > 1, 'entity list should not be empty');
            assert.ok(!list.slice(1).includes(player.id), 'list should not contain the player itself');
        });

        test('every player gets a distinct id', async () => {
            const players = await Promise.all(Array.from({ length: 40 }, (_, i) => join(`player${i}`)));
            const ids = new Set(players.map((player) => player.id));

            assert.equal(ids.size, players.length);
        });

        test('/status counts connected players and forgets them when they leave', async () => {
            const player = await join();
            await join();
            assert.deepEqual(await server.status(), [2, 0]);

            await player.close();
            await eventually(async () => (await server.status())[0] === 1, 'player count to drop');
        });
    });

    describe('rejected input', () => {
        test('a first message other than HELLO closes the connection', async () => {
            const client = connect();
            await client.next((m) => m === 'go');
            client.send([M.MOVE, 1, 1]);
            await client.waitForClose();
        });

        test('a second HELLO closes the connection', async () => {
            const player = await join();
            player.send([M.HELLO, 'again', player.token]);
            await player.waitForClose();
        });

        test('invalid JSON closes the connection', async () => {
            const client = connect();
            await client.next((m) => m === 'go');
            client.sendRaw('{not json');
            await client.waitForClose();
        });

        test('JSON which is not an array closes the connection', async () => {
            const client = connect();
            await client.next((m) => m === 'go');
            client.sendRaw('{"hello": 1}');
            await client.waitForClose();
        });

        test('a message with the wrong parameters closes the connection', async () => {
            const wrongCount = await join();
            wrongCount.send([M.MOVE, 1]);
            await wrongCount.waitForClose();

            const wrongType = await join();
            wrongType.send([M.MOVE, '1', '2']);
            await wrongType.waitForClose();
        });

        test('a client can no longer say which equipment it has: such a HELLO closes the connection', async () => {
            const client = connect();

            await client.next((m) => m === 'go');
            client.send([M.HELLO, 'cheater', E.GOLDENARMOR, E.GOLDENSWORD]);
            await client.waitForClose();
        });

        test('a HELLO with a token longer than any the server gives closes the connection', async () => {
            const client = connect();

            await client.next((m) => m === 'go');
            client.send([M.HELLO, 'tester', 'x'.repeat(65)]);
            await client.waitForClose();
        });

        test('a message type sent as a string closes the connection', async () => {
            const player = await join();
            player.send([String(M.MOVE), player.x, player.y]);
            await player.waitForClose();
        });

        test('an unknown message type closes the connection', async () => {
            const player = await join();
            player.send([999]);
            await player.waitForClose();
        });
    });

    describe('gameplay', () => {
        test('WHO answers with the spawn state of the requested entities', async () => {
            const alice = await join('alice');
            const bob = await join('bob');

            await walkTo(alice, TILES.hub);
            await walkTo(bob, TILES.hub);
            bob.send([M.ZONE]);

            const { kind, x, y, spawn } = await whereIs(bob, alice.id);
            assert.equal(kind, E.WARRIOR);
            assert.deepEqual([x, y], TILES.hub);
            assert.equal(spawn[5], 'alice');
            assert.equal(spawn[7], E.CLOTHARMOR);
            assert.equal(spawn[8], E.SWORD1);
        });

        test('MOVE updates the position, and is ignored when out of bounds or between tiles', async () => {
            const alice = await join('alice');
            const bob = await join('bob');
            const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            let moved = false;

            alice.send([M.MOVE, -5, -5]);
            alice.send([M.MOVE, 100000, 100000]);
            alice.send([M.MOVE, alice.x + 0.5, alice.y]);
            // Alice asks about herself: on one connection the server handles her
            // MOVE before her WHO, which is not guaranteed across two connections.
            let position = await whereIs(alice, alice.id);
            assert.deepEqual([position.x, position.y], [alice.x, alice.y]);

            // At least one tile next to a starting position is walkable.
            for(const [dx, dy] of neighbours) {
                alice.send([M.MOVE, alice.x + dx, alice.y + dy]);
                position = await whereIs(alice, alice.id);
                if(position.x === alice.x + dx && position.y === alice.y + dy) {
                    moved = true;
                    break;
                }
            }
            assert.ok(moved, 'player should have moved to a neighbouring tile');

            // Another player nearby sees the same position. Retried, since an older
            // spawn announcement of Alice may still be on its way to Bob.
            await walkTo(bob, TILES.hub);
            bob.send([M.ZONE]);
            await eventually(async () => {
                const seenByBob = await whereIs(bob, alice.id);
                return seenByBob.x === position.x && seenByBob.y === position.y;
            }, "Bob to see the new position of Alice");
        });

        test('a player is announced to another one only when entering their surroundings', async () => {
            const alice = await join('alice');
            const bob = await join('bob');
            const isAliceSpawn = (m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === alice.id;
            // Like the real client, send ZONE after a move: that is when the server
            // updates which zone group a player belongs to.
            const settle = async (player, tile) => {
                player.send([M.ZONE]);
                const position = await whereIs(player, player.id);
                assert.deepEqual([position.x, position.y], tile);
            };

            await walkTo(bob, TILES.hub, TILES.north);
            await settle(bob, TILES.north);

            // Entering Bob's surroundings from elsewhere: Bob is told about Alice.
            await walkTo(alice, TILES.hub, TILES.farSouth);
            await settle(alice, TILES.farSouth);
            bob.discard(isAliceSpawn);
            await walkTo(alice, TILES.southWest, TILES.west);
            await settle(alice, TILES.west);
            const spawn = await bob.next(isAliceSpawn, 'spawn of Alice');
            assert.deepEqual(spawn.slice(3, 5), TILES.west);

            // Moving between two groups which both surround Bob: he already knows
            // Alice, so he gets her move but no second announcement.
            bob.discard(isAliceSpawn);
            await walkTo(alice, TILES.hub, TILES.southEast);
            await settle(alice, TILES.southEast);
            assert.deepEqual(await bob.next((m) => Array.isArray(m) && m[0] === M.MOVE && m[1] === alice.id
                                                   && m[2] === TILES.southEast[0], 'move of Alice'),
                             [M.MOVE, alice.id, ...TILES.southEast]);
            await assert.rejects(bob.next(isAliceSpawn, 'a second spawn of Alice', 300), /Timed out/);
        });

        test('CHAT is echoed to the zone, sanitised and truncated', async () => {
            const player = await join();

            player.send([M.CHAT, 'hello <i>world</i> & co']);
            assert.deepEqual(await player.nextOfType(M.CHAT), [M.CHAT, player.id, 'hello world &amp; co']);

            player.send([M.CHAT, 'x'.repeat(100)]);
            assert.equal((await player.nextOfType(M.CHAT))[2].length, 60);
        });

        test('hitting a mob reports damage, then the kill', async () => {
            const player = await join();
            let killed = false;

            await walkTo(player, TILES.hub, TILES.west);
            player.send([M.ZONE]);
            assert.equal((await whereIs(player, FIRST_RAT_ID)).kind, E.RAT);

            await attack(player, FIRST_RAT_ID);
            for(let i = 0; i < 20 && !killed; i += 1) {
                await sleep(650); // the server ignores hits less than 600 ms apart
                player.send([M.HIT, FIRST_RAT_ID]);

                const damage = await player.nextOfType(M.DAMAGE);
                assert.equal(damage[1], FIRST_RAT_ID);
                assert.ok(damage[2] > 0);

                killed = await player.nextOfType(M.KILL, 200).then(
                    (kill) => { assert.equal(kill[1], E.RAT); return true; },
                    () => false
                );
            }
            assert.ok(killed, 'rat should die within 20 hits');
        });

        test('TELEPORT through a door moves the player and sends the entities around the destination', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.north, TILES.door);
            await arrive(player);
            player.discard(isType(M.LIST));
            player.send([M.TELEPORT, ...TILES.indoors]);

            const list = await player.nextOfType(M.LIST);
            assert.ok(list.length > 1);

            const position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.indoors);
        });

        test('a player hurt to death can enter the game again', async () => {
            const player = await join();

            await walkTo(player, TILES.hub);
            assert.ok(await die(player) <= 0, 'player should be dead');

            // A dead player is no longer in the world...
            const witness = await join('witness');
            witness.send([M.WHO, player.id]);
            await assert.rejects(witness.next((m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === player.id,
                                              'spawn of the dead player', 200), /Timed out/);

            // ...until it says HELLO again, on the same connection.
            player.send([M.HELLO, 'phoenix', player.token]);
            const welcome = await player.nextOfType(M.WELCOME);
            assert.equal(welcome[1], player.id);
            assert.equal(welcome[2], 'tester', 'it stays who it was');
            assert.equal(welcome[5], 80);
            assert.deepEqual(await server.status(), [2, 0]);
        });

        test('an aggressive mob goes after a player who comes close, and hits it, without the client saying so', async () => {
            const player = await join();
            const isAttackOnPlayer = (m) => Array.isArray(m) && m[0] === M.ATTACK && m[2] === player.id;

            // ZONE on the way, as the client sends it: attacks are only announced
            // to the players of the zones around.
            await walkTo(player, TILES.hub, ...WAY_TO_GOBLINS.slice(0, -1));
            player.send([M.ZONE]);
            await walkTo(player, WAY_TO_GOBLINS.at(-1));
            player.send([M.ZONE]);
            const [, mobId] = await player.next(isAttackOnPlayer, 'a mob attacking the player', 15000);
            assert.equal((await whereIs(player, mobId)).kind, E.GOBLIN);

            const [, health, isRegen] = await player.nextOfType(M.HEALTH, 15000);
            assert.ok(health < player.hitPoints, `health should be under ${player.hitPoints}, got ${health}`);
            assert.ok(!isRegen);
        });

        test('a mob which is not aggressive leaves a player standing next to it alone', async () => {
            const player = await join();
            const isAttackOnPlayer = (m) => Array.isArray(m) && m[0] === M.ATTACK && m[2] === player.id;

            // Rats only fight back.
            await walkTo(player, TILES.hub, TILES.west);
            player.send([M.ZONE]);
            await arrive(player);
            const rat = await whereIs(player, FIRST_RAT_ID + 2);
            await walkTo(player, [rat.x, rat.y]);
            await arrive(player);

            await assert.rejects(player.next(isAttackOnPlayer, 'a mob attacking the player', 1500), /Timed out/);
        });

        test('a mob which has to chase the player does not hit before it can get there', async () => {
            const player = await join();
            const isHurt = (m) => Array.isArray(m) && m[0] === M.HEALTH && !m[2];

            // Make a rat angry, then walk away: 26 tiles, which takes a rat 9 s.
            await walkTo(player, TILES.hub, TILES.west);
            player.send([M.ZONE]);
            await attack(player, FIRST_RAT_ID + 2);
            player.send([M.HIT, FIRST_RAT_ID + 2]);
            await player.nextOfType(M.DAMAGE);

            await walkTo(player, TILES.hub);
            await arrive(player);
            player.discard(isHurt);
            await assert.rejects(player.next(isHurt, 'a hit', 2000), /Timed out/);
        });

        test('a client can no longer report its own damage', async () => {
            const player = await join();

            player.send([9, FIRST_RAT_ID]); // 9 was HURT
            await player.waitForClose();
        });

        test('a client can no longer report which mobs it came close to', async () => {
            const player = await join();

            player.send([6, FIRST_RAT_ID]); // 6 was AGGRO
            await player.waitForClose();
        });
    });

    describe('achievements', () => {
        const isAchievement = (m) => Array.isArray(m) && m[0] === M.ACHIEVEMENT;

        /** Finds the id of the item of a kind lying on a tile, which the player must be close to. */
        async function findItem(player, kind, [x, y]) {
            player.send([M.ZONE]);
            // Item ids are '9' + a counter.
            player.send([M.WHO, ...Array.from({ length: 400 }, (_, n) => Number('9' + n))]);
            return (await player.next((m) => Array.isArray(m) && m[0] === M.SPAWN && m[2] === kind
                                             && m[3] === x && m[4] === y, 'spawn of the item'))[1];
        }

        test('a new character has none', async () => {
            const player = await join();

            assert.deepEqual(player.achievements, []);
        });

        test('the server gives one for what it sees the player do, once, and remembers it', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.farSouth);
            await arrive(player);
            const swordId = await findItem(player, E.SWORD2, TILES.otherSword);

            player.send([M.LOOTMOVE, ...TILES.otherSword, swordId]);
            await sleep(9 * 120);
            player.send([M.LOOT, swordId]);
            assert.deepEqual(await player.next(isAchievement, 'the achievement'), [M.ACHIEVEMENT, Achievements.A_TRUE_WARRIOR]);

            // It is the character's: there on the next visit.
            await player.close();
            const back = await join('tester', player.token);
            assert.deepEqual(back.achievements, [Achievements.A_TRUE_WARRIOR]);
        });

        test('walking out of the village gives one, when the player gets there and not before', async () => {
            const player = await join();
            const got = [];

            await walkTo(player, TILES.hub, TILES.north, [41, 198], [41, 190]);
            await arrive(player);
            player.discard(isAchievement);

            // Eleven tiles to the edge of the forest: 1.1 s as the server counts.
            player.send([M.MOVE, ...TILES.forestEdge]);
            await assert.rejects(player.next(isAchievement, 'an achievement too early', 600), /Timed out/);
            got.push(await player.next(isAchievement, 'the achievement', 3000));
            assert.deepEqual(got, [[M.ACHIEVEMENT, Achievements.INTO_THE_WILD]]);

            // Walking back and forth over the edge gives nothing more.
            player.send([M.MOVE, 41, 185]);
            await sleep(900);
            player.send([M.MOVE, ...TILES.forestEdge]);
            await assert.rejects(player.next(isAchievement, 'the same achievement again', 1500), /Timed out/);
        });

        test('talking to a villager gives one, only from next to it', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.north);
            await arrive(player);
            player.send([M.ZONE]);
            // Npc ids are '8' + x + y.
            const villagerId = Number('8' + TILES.villager[0] + '' + TILES.villager[1]);
            assert.equal((await whereIs(player, villagerId)).kind, E.VILLAGER);

            // From nine tiles away, then to something which is not a villager.
            player.send([M.TALK, villagerId]);
            player.send([M.TALK, player.id]);
            await assert.rejects(player.next(isAchievement, 'an achievement from afar', 500), /Timed out/);

            await walkTo(player, TILES.byVillager);
            await arrive(player);
            player.send([M.TALK, villagerId]);
            assert.deepEqual(await player.next(isAchievement, 'the achievement'), [M.ACHIEVEMENT, Achievements.SMALL_TALK]);
        });

        test('a client cannot give itself one', async () => {
            const player = await join();

            player.send([M.ACHIEVEMENT, Achievements.HERO]);
            await player.waitForClose();

            const back = await join('tester', player.token);
            assert.deepEqual(back.achievements, []);
        });
    });

    describe('what the server refuses', () => {
        test('MOVE further than a screen away', async () => {
            const player = await join();

            // Wait to be there: the server goes by where the player can be by now,
            // and it may have started near the tile asked for.
            await walkTo(player, TILES.hub);
            await arrive(player);
            player.send([M.MOVE, TILES.hub[0] + 60, TILES.hub[1]]);
            player.send([M.MOVE, ...TILES.indoors]);

            const position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.hub);
        });

        test('crossing the map faster than walking', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.west);
            await arrive(player);

            // Each hop is within reach of the previous one, but the second one is
            // not within reach of where the player can be right after the first.
            player.send([M.MOVE, ...TILES.hub]);
            player.send([M.MOVE, ...TILES.southEast]);
            let position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.hub);

            // It is once the player had the time to walk part of the way.
            await walkTo(player, TILES.southEast);
            position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.southEast);
        });

        test('MOVE to a tile which no walk leads to', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.west);
            await arrive(player);
            // Ten tiles to the left, in sight, and a tile one can stand on.
            player.send([M.MOVE, ...TILES.walledOff]);

            const position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.west);
        });

        test('covering ground faster than walking with quick one-tile moves', async () => {
            const player = await join();
            const [x, y] = TILES.hub;

            await walkTo(player, TILES.hub);
            await arrive(player);

            // Twenty tiles in 1.2 s, when walking them takes 2.4 s.
            for(let i = 1; i <= 20; i += 1) {
                player.send([M.MOVE, x + i, y]);
                await sleep(60);
            }
            // A screen further than the last tile: out of reach of where the player can be.
            player.send([M.MOVE, x + 20 + 34, y]);

            const position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], [x + 20, y]);
        });

        test('WHO about an entity out of the surroundings', async () => {
            const alice = await join('alice');
            const bob = await join('bob');
            const isAliceSpawn = (m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === alice.id;

            await walkTo(alice, TILES.hub, TILES.farSouth);
            alice.send([M.ZONE]);
            await walkTo(bob, TILES.hub, TILES.north);
            bob.send([M.ZONE]);
            await whereIs(bob, bob.id);

            bob.discard(isAliceSpawn);
            bob.send([M.WHO, alice.id]);
            await assert.rejects(bob.next(isAliceSpawn, 'spawn of Alice', 300), /Timed out/);
        });

        test('hitting a mob which is far away', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.southEast);
            player.send([M.ATTACK, FIRST_RAT_ID]);
            player.send([M.HIT, FIRST_RAT_ID]);
            assert.ok(await nothingOfType(player, M.DAMAGE), 'the rat should not be damaged');
        });

        test('hitting faster than the attack rate', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.west);
            player.send([M.ZONE]);
            await attack(player, FIRST_RAT_ID + 1);
            for(let i = 0; i < 5; i += 1) {
                player.send([M.HIT, FIRST_RAT_ID + 1]);
            }
            await player.nextOfType(M.DAMAGE);
            assert.ok(await nothingOfType(player, M.DAMAGE), 'only the first hit should count');
        });

        test('hitting a mob before having walked to it', async () => {
            const player = await join();

            // The first rats roam around the west tile; the hub is 26 tiles away.
            await walkTo(player, TILES.hub);
            await arrive(player);
            player.send([M.ATTACK, FIRST_RAT_ID + 1]);
            player.send([M.HIT, FIRST_RAT_ID + 1]);
            assert.ok(await nothingOfType(player, M.DAMAGE), 'the rat should not be damaged');
        });

        test('TELEPORT right after asking to walk to a door a few tiles away', async () => {
            const player = await join();
            const nearDoor = [TILES.door[0], TILES.door[1] + 4];

            await walkTo(player, TILES.hub, TILES.north, nearDoor);
            await arrive(player);
            player.send([M.MOVE, ...TILES.door]);
            player.send([M.TELEPORT, ...TILES.indoors]);

            const position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.door);
        });

        test('TELEPORT from the tile next to a door', async () => {
            const player = await join();
            const nextToDoor = [TILES.door[0], TILES.door[1] + 1];

            await walkTo(player, TILES.hub, TILES.north, nextToDoor);
            await arrive(player);
            player.send([M.TELEPORT, ...TILES.indoors]);

            const position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], nextToDoor);
        });

        test('looting an item from a distance, or before getting to it', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.north);
            await arrive(player);
            player.send([M.ZONE]);

            // Item ids are '9' + a counter: look for the sword lying on its tile.
            player.send([M.WHO, ...Array.from({ length: 400 }, (_, n) => Number('9' + n))]);
            const sword = await player.next((m) => Array.isArray(m) && m[0] === M.SPAWN && m[2] === E.SWORD2
                                                   && m[3] === TILES.sword[0] && m[4] === TILES.sword[1], 'spawn of the sword');
            const swordId = sword[1];

            // From seven tiles away.
            player.send([M.LOOT, swordId]);
            // Walking there takes time: the item cannot be picked up at once.
            player.send([M.LOOTMOVE, ...TILES.sword, swordId]);
            player.send([M.LOOT, swordId]);
            await whereIs(player, player.id);
            assert.ok((await whereIs(player, swordId)).kind === E.SWORD2, 'the sword should still be there');

            await sleep(7 * 120);
            player.send([M.LOOT, swordId]);
            player.send([M.WHO, player.id]);
            const spawn = await player.next((m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === player.id
                                                   && m[8] === E.SWORD2, 'the player holding the sword');
            assert.equal(spawn[8], E.SWORD2);
        });

        test('TELEPORT to a tile which is not behind a door, or without standing on the door', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.north);
            player.send([M.TELEPORT, ...TILES.southEast]);
            player.send([M.TELEPORT, ...TILES.indoors]);

            let position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.north);

            // Standing on the door, but the destination is not that door's.
            await walkTo(player, TILES.door);
            await arrive(player);
            player.send([M.TELEPORT, ...TILES.southEast]);
            position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.door);
        });

        /** Gets the player killed, starting from the hub, enters the game again and resolves with where it starts. */
        async function respawn(player) {
            await die(player);
            player.send([M.HELLO, 'tester', player.token]);

            const [, , , x, y] = await player.nextOfType(M.WELCOME);
            return [x, y];
        }
        // Checkpoint 8 is north of the village, where no new player starts.
        const isInCheckpoint8 = ([x, y]) => x >= 41 && x <= 48 && y >= 184 && y <= 187;

        test('CHECK of a checkpoint the player does not walk through', async () => {
            const player = await join();

            // Checkpoint 11 is far away; checkpoint 8 is on the screen, 18 rows up.
            await walkTo(player, TILES.hub, TILES.north, TILES.door);
            await arrive(player);
            player.send([M.CHECK, 11]);
            player.send([M.CHECK, 8]);

            await walkTo(player, TILES.north, TILES.hub);
            const [x, y] = await respawn(player);
            assert.ok(x >= 13 && x <= 72 && y >= 208 && y <= 236, `(${x}, ${y}) should be in the village`);
        });

        test('but CHECK of a checkpoint on the way is kept', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.north, [44, 196], [44, 186]);
            player.send([M.CHECK, 8]);

            await walkTo(player, [44, 196], TILES.north, TILES.hub);
            const position = await respawn(player);
            assert.ok(isInCheckpoint8(position), `(${position}) should be in checkpoint 8`);

            // The checkpoint is kept with the character: it is where it comes back another day.
            await player.close();
            const back = await join('tester', player.token);
            assert.ok(isInCheckpoint8([back.x, back.y]), `(${back.x}, ${back.y}) should be in checkpoint 8`);
        });
    });

    describe('characters', () => {
        test('the token gives the character back, whatever name is sent with it', async () => {
            const alice = await join('alice');
            await alice.close();

            const back = await join('mallory', alice.token);
            assert.equal(back.name, 'alice');
            assert.equal(back.newToken, '', 'the token is still the right one');
        });

        test('a token the server does not know starts a new character, with a new token', async () => {
            const player = await join('bob', 'not-a-token-the-server-gave');

            assert.equal(player.name, 'bob');
            assert.match(player.newToken, /^[\w-]{32}$/);
        });

        test('each new character gets its own token', async () => {
            const players = await Promise.all([join('one'), join('two')]);

            assert.notEqual(players[0].token, players[1].token);
        });

        test('a character is played in one place at a time: the earlier connection is closed', async () => {
            const first = await join('alice');
            const second = await join('alice', first.token);

            await first.waitForClose();
            await eventually(async () => (await server.status())[0] === 1, 'the earlier player to leave');
            // The later one plays on.
            const position = await whereIs(second, second.id);
            assert.deepEqual([position.x, position.y], [second.x, second.y]);
        });

        test('equipment picked up is kept with the character', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.north);
            await arrive(player);
            player.send([M.ZONE]);

            // The sword comes back 30 seconds after an earlier test took it.
            const isSword = (m) => Array.isArray(m) && m[0] === M.SPAWN && m[2] === E.SWORD2
                                   && m[3] === TILES.sword[0] && m[4] === TILES.sword[1];
            let sword;
            await eventually(async () => {
                player.send([M.WHO, ...Array.from({ length: 400 }, (_, n) => Number('9' + n))]);
                sword = await player.next(isSword, 'spawn of the sword', 1000).catch(() => undefined);
                return sword !== undefined;
            }, 'the sword to lie on its tile', 40000);

            player.send([M.LOOTMOVE, ...TILES.sword, sword[1]]);
            await sleep(7 * 120);
            player.send([M.LOOT, sword[1]]);
            player.send([M.WHO, player.id]);
            await player.next((m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === player.id && m[8] === E.SWORD2,
                              'the player holding the sword');
            await player.close();

            const back = await join('tester', player.token);
            assert.equal(back.weapon, E.SWORD2);
            assert.equal(back.armor, E.CLOTHARMOR);
        });
    });
});

describe('server startup', () => {
    test('exits with an error when its port is already in use', async () => {
        const server = await startServer();

        try {
            const second = await runServerToExit({ port: server.port });

            assert.equal(second.code, 1);
            assert.match(second.output, /Could not listen on port/);
            // The first server is unaffected.
            assert.deepEqual(await server.status(), [0, 0]);
        } finally {
            await server.stop();
        }
    });
});

describe('server capacity', () => {
    test('connections are refused once every world is full', async () => {
        const server = await startServer({ nb_worlds: 1, nb_players_per_world: 1 });
        const first = new Client(server.wsUrl);
        let second;

        try {
            await first.next((m) => m === 'go');
            first.send([M.HELLO, 'first', '']);
            await first.nextOfType(M.WELCOME);

            // A world only counts players who completed the handshake.
            second = new Client(server.wsUrl);
            await second.waitForClose();
            assert.deepEqual(await server.status(), [1]);
        } finally {
            await first.close();
            if(second) {
                await second.close();
            }
            await server.stop();
        }
    });
});

describe('server restart', () => {
    test('characters are still there when the server starts again', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserquest-characters-'));
        const options = { database_filepath: path.join(dir, 'characters.sqlite') };

        async function hello(server, token) {
            const client = new Client(server.wsUrl);

            try {
                await client.next((m) => m === 'go');
                client.send([M.HELLO, 'stranger', token]);
                return await client.nextOfType(M.WELCOME);
            } finally {
                await client.close();
            }
        }

        try {
            let server = await startServer(options);
            let token;

            try {
                token = (await hello(server, ''))[8];
            } finally {
                await server.stop();
            }

            server = await startServer(options);
            try {
                const welcome = await hello(server, token);

                assert.equal(welcome[2], 'stranger');
                assert.equal(welcome[8], '', 'the server should still know the token');
            } finally {
                await server.stop();
            }
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('exits with an error when the character database cannot be opened', async () => {
        const result = await runServerToExit({ database_filepath: path.join(rootDir, 'package.json', 'characters.sqlite') });

        assert.notEqual(result.code, 0);
    });
});
