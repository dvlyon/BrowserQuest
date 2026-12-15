import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Achievements } from '../shared/src/achievements.ts';
import { GOALS } from '../server/src/achievements.ts';
import { E, FIRST_RAT_ID, M, TILES, isAchievement, sleep, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { join, whereIs, walkTo, arrive, attack, die, seed, teleport, achievement } = useServer();

    const isAttackOn = (player) => (m) => Array.isArray(m) && m[0] === M.ATTACK && m[2] === player.id;

    /** Hits a mob the player is next to until it dies. */
    async function kill(player, mobId) {
        for(let i = 0; i < 30; i += 1) {
            player.send([M.HIT, mobId]);
            if(await player.nextOfType(M.KILL, 650).then(() => true, () => false)) { // hits count 600 ms apart
                return;
            }
        }
        assert.fail('the mob should die within 30 hits');
    }

    // These take hours of play: the characters come back one step from them.
    describe('achievements for what is done many times', () => {
        test('the last rat, the last kill and the last blow taken each give one', async () => {
            const player = await join('veteran', seed({ progress: {
                ratKills: GOALS.ratKills - 1, kills: GOALS.kills - 1, damageTaken: GOALS.damageTaken - 1
            } }));

            assert.deepEqual(player.achievements, []);
            await walkTo(player, TILES.hub, TILES.west);
            player.send([M.ZONE]);

            await attack(player, FIRST_RAT_ID);
            player.send([M.HIT, FIRST_RAT_ID]);
            // A rat fights back.
            assert.ok(await achievement(player, Achievements.MEATSHIELD, 10000));
            assert.equal(player.messages.filter(isAchievement).length, 0, 'nothing for kills before the rat is dead');

            await kill(player, FIRST_RAT_ID);
            assert.ok(await achievement(player, Achievements.ANGRY_RATS));
            assert.ok(await achievement(player, Achievements.HUNTER));
        });

        test('the last skeleton gives one', async () => {
            // Skeletons roam around this checkpoint, north of the forest.
            const player = await join('veteran', seed({
                checkpoint: 11, armor: E.GOLDENARMOR, weapon: E.GOLDENSWORD,
                progress: { skeletonKills: GOALS.skeletonKills - 1 }
            }));
            // Mob ids are '1' + area + kind + index.
            const skeletonId = 11430;

            player.send([M.ZONE]);
            assert.equal((await whereIs(player, skeletonId)).kind, E.SKELETON);
            await attack(player, skeletonId);
            await kill(player, skeletonId);
            assert.ok(await achievement(player, Achievements.SKULL_COLLECTOR));
        });

        test('coming back from death for the fifth time gives one', async () => {
            const player = await join('veteran', seed({ progress: { revives: GOALS.revives - 1 } }));

            await walkTo(player, TILES.hub);
            await die(player);
            assert.equal(player.messages.filter(isAchievement).length, 0, 'nothing for dying');

            player.send([M.HELLO, 'veteran', player.token]);
            await player.nextOfType(M.WELCOME);
            assert.ok(await achievement(player, Achievements.STILL_ALIVE));
        });
    });

    describe('achievement for running away', () => {
        /** Picks a fight with a rat of the middle of the village, and waits for it to fight back. */
        async function provoke(player, ratId) {
            await walkTo(player, TILES.hub, TILES.north);
            player.send([M.ZONE]);
            await attack(player, ratId);
            player.send([M.HIT, ratId]);
            await player.next(isAttackOn(player), 'the rat attacking the player');
        }

        test('going through a door with a mob after the player gives it', async () => {
            const player = await join();

            await provoke(player, 1120);
            await walkTo(player, TILES.door);
            await teleport(player, TILES.indoors);
            assert.deepEqual(await achievement(player, Achievements.COWARD), [M.ACHIEVEMENT, Achievements.COWARD]);
        });

        test('walking so far that the mob gives up gives it, and not before', async () => {
            const player = await join();

            await provoke(player, 1121);
            // South, out of the village.
            await walkTo(player, TILES.hub, [41, 229], [41, 236], [44, 240], [44, 247], [40, 250], [35, 255]);
            await sleep(300);
            assert.equal(player.messages.filter(isAchievement).length, 0, 'the rat is still after the player');

            // Onto the beach, more than fifty tiles from where the rat lives.
            await walkTo(player, [35, 262], [35, 269]);
            assert.deepEqual(await achievement(player, Achievements.COWARD), [M.ACHIEVEMENT, Achievements.COWARD]);
        });
    });
});
