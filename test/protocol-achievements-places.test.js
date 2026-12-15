import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Achievements } from '../shared/src/achievements.ts';
import { E, M, TILES, isAchievement, sleep, useServer } from './protocol-harness.js';

// The places which give an achievement are far from the village: these
// characters come back at a checkpoint near them, in an armor which lets them
// walk past what lives there.
describe('game server protocol', () => {
    const { join, whereIs, walkTo, arrive, attack, seed, teleport, achievement } = useServer();

    /** Joins as a character which was last at a checkpoint. */
    function joinAt(checkpoint) {
        return join('veteran', seed({ checkpoint, armor: E.GOLDENARMOR }));
    }

    describe('achievements for places', () => {
        test('going into a cave gives one, and talking to Rick deep inside another', async () => {
            const player = await joinAt(23);

            // The door of the cave.
            await walkTo(player, [69, 148], [74, 146], [74, 145]);
            await teleport(player, [156, 214]);
            assert.deepEqual(await achievement(player, Achievements.UNDERGROUND), [M.ACHIEVEMENT, Achievements.UNDERGROUND]);

            // Three more doors lead to where Rick dances.
            await walkTo(player, [158, 209], [158, 208]);
            await teleport(player, [127, 214]);
            await walkTo(player, [129, 209], [131, 208]);
            await teleport(player, [120, 200]);
            await teleport(player, [127, 183]);
            await walkTo(player, [127, 184]);
            await arrive(player);

            // Npc ids are '8' + x + y.
            const rickId = 8127186;
            assert.equal((await whereIs(player, rickId)).kind, E.RICK);
            player.discard(isAchievement);
            player.send([M.TALK, rickId]);
            assert.deepEqual([(await achievement(player, Achievements.SMALL_TALK))[1],
                              (await achievement(player, Achievements.RICKROLLD))[1]],
                             [Achievements.SMALL_TALK, Achievements.RICKROLLD]);
        });

        test('walking into the graveyard gives one', async () => {
            const player = await joinAt(11);

            await walkTo(player, [42, 127], [39, 123], [32, 123], [27, 123]);
            assert.ok(await achievement(player, Achievements.TOMB_RAIDER));
        });

        test('crossing into the desert gives one', async () => {
            const player = await joinAt(13);

            // The checkpoint lies across the border: the character is on it, or a step away.
            await walkTo(player, [68, 100]);
            assert.ok(await achievement(player, Achievements.NO_MANS_LAND));
        });

        test('crossing into the lava land gives one', async () => {
            const player = await joinAt(15);

            // This checkpoint lies across its border too.
            await walkTo(player, [16, 51]);
            assert.ok(await achievement(player, Achievements.HOT_SPOT));
        });

        test('walking to the southern shore gives one, after the one for leaving the village', async () => {
            const player = await joinAt(20);

            await walkTo(player, [35, 262], [35, 269], [32, 273], [32, 280], [32, 287], [32, 293]);
            assert.ok(await achievement(player, Achievements.INTO_THE_WILD));
            assert.ok(await achievement(player, Achievements.AT_WORLDS_END, 10000));

            // All of it is the character's on its next visit.
            await player.close();
            const back = await join('veteran', player.token);
            assert.deepEqual(back.achievements, [Achievements.INTO_THE_WILD, Achievements.AT_WORLDS_END]);
        });
    });

    describe('achievement for the loot of others', () => {
        test('taking what a mob left to the player who killed it gives one', async () => {
            // Rats leave something about every other time: the killer has a sword which kills them in one hit.
            const killer = await join('veteran', seed({ weapon: E.GOLDENSWORD }));
            const other = await join('other');
            const isDrop = (m) => Array.isArray(m) && m[0] === M.DROP;
            // Where rats roam, and their ids: '1' + area + kind + index.
            const areas = [
                { way: [TILES.west], rats: [1020, 1021, 1022] },
                { way: [TILES.north], rats: [1120, 1121, 1122] },
                { way: [], rats: [1220, 1221, 1222] },
                { way: [TILES.southWest], rats: [1320, 1321, 1322] }
            ];
            let drop = null;

            for(const { way, rats } of areas) {
                // Both go where the rats are, so that both are told of what they leave.
                for(const player of [killer, other]) {
                    await walkTo(player, TILES.hub, ...way);
                    player.send([M.ZONE]);
                }
                await arrive(other);

                for(const ratId of rats) {
                    await attack(killer, ratId);
                    killer.send([M.HIT, ratId]);
                    await killer.nextOfType(M.KILL);

                    drop = await other.next(isDrop, 'something left by the rat', 300).catch(() => null);
                    if(drop) {
                        break;
                    }
                    await sleep(400); // the server ignores hits less than 600 ms apart
                }
                if(drop) {
                    break;
                }
            }
            assert.ok(drop, 'one of twelve rats should have left something');

            const [, , itemId] = drop;
            const item = await whereIs(other, itemId);

            await walkTo(other, [item.x, item.y]);
            await arrive(other);
            other.send([M.LOOT, itemId]);
            assert.deepEqual(await achievement(other, Achievements.NINJA_LOOT), [M.ACHIEVEMENT, Achievements.NINJA_LOOT]);
        });
    });
});
