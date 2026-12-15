import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FIRST_RAT_ID, M, TILES, sleep, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { join, whereIs, walkTo, arrive, attack, nothingOfType } = useServer();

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
    });
});
