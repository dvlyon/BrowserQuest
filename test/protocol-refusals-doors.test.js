import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { E, M, TILES, sleep, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { join, whereIs, walkTo, arrive } = useServer();

    describe('what the server refuses', () => {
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
    });
});
