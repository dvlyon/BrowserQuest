import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Achievements } from '../shared/src/achievements.ts';
import { E, M, TILES, sleep, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { join, whereIs, walkTo, arrive } = useServer();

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
});
