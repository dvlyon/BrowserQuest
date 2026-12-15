import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Achievements } from '../shared/src/achievements.ts';
import { E, M, TILES, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { join, walkTo, arrive, teleport, findItem, pickUp, achievement } = useServer();

    describe('achievements for items', () => {
        test('eating the cake gives one', async () => {
            const player = await join();

            // The cake is behind the house in the south-east of the village, through a passage.
            await walkTo(player, TILES.hub, [41, 229], [47, 230], [54, 230], [60, 231], [67, 231], [68, 237], [74, 238], [77, 237]);
            await teleport(player, [82, 234]);
            await walkTo(player, [78, 233]);
            await pickUp(player, await findItem(player, E.CAKE, [77, 232]), [77, 232]);
            assert.deepEqual(await achievement(player, Achievements.FOR_SCIENCE), [M.ACHIEVEMENT, Achievements.FOR_SCIENCE]);
        });

        test('drinking a fire potion gives one', async () => {
            const player = await join();

            // One stands in the laboratory under the south of the village.
            await walkTo(player, TILES.hub, [41, 229], [41, 236], [44, 240], [44, 247], [40, 250], [38, 245]);
            await teleport(player, [127, 299]);
            await walkTo(player, [128, 293]);
            await pickUp(player, await findItem(player, E.FIREPOTION, [129, 293]), [129, 293]);
            assert.deepEqual(await achievement(player, Achievements.FOXY), [M.ACHIEVEMENT, Achievements.FOXY]);
        });

        test('taking an armor out of a chest gives one', async () => {
            const player = await join();

            // A chest with a leather armor is in the house in the east of the village.
            await walkTo(player, TILES.hub, [41, 215], [48, 215], [53, 213], [60, 213], [67, 213], [74, 213], [80, 212], [80, 211]);
            await teleport(player, [155, 311]);
            await walkTo(player, [155, 308]);
            await arrive(player);

            const isArmor = (m) => Array.isArray(m) && m[0] === M.SPAWN && m[2] === E.LEATHERARMOR;
            player.send([M.OPEN, await findItem(player, E.CHEST, [155, 307])]);
            const [, armorId] = await player.next(isArmor, 'the armor out of the chest');

            await pickUp(player, armorId, [155, 307]);
            assert.deepEqual(await achievement(player, Achievements.FAT_LOOT), [M.ACHIEVEMENT, Achievements.FAT_LOOT]);
        });
    });
});
