import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { M, TILES, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { join, walkTo, arrive, die } = useServer();

    describe('what the server refuses', () => {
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
});
