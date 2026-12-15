import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import Types from '../shared/src/gametypes.ts';
import { Achievements, isAchievement } from '../shared/src/achievements.ts';
import { achievementsForTile, completedCounts, countKill, isInCave, newProgress } from '../server/src/achievements.ts';
import Travel, { STEP_MS } from '../server/src/travel.ts';

const E = Types.Entities;

describe('achievements', () => {
    test('there are twenty, numbered from 1 to 20', () => {
        assert.deepEqual(Object.values(Achievements).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
        assert.ok(isAchievement(20));
        for(const other of [0, 21, 1.5, '1', null, undefined]) {
            assert.equal(isAchievement(other), false, String(other));
        }
    });

    test('kills count towards three of them, each up to its goal', () => {
        const progress = newProgress();

        for(let i = 0; i < 9; i += 1) {
            countKill(progress, E.RAT);
        }
        assert.deepEqual(completedCounts(progress), []);
        countKill(progress, E.RAT);
        assert.deepEqual(completedCounts(progress), [Achievements.ANGRY_RATS]);

        // Both kinds of skeleton count.
        for(let i = 0; i < 5; i += 1) {
            countKill(progress, E.SKELETON);
            countKill(progress, E.SKELETON2);
        }
        assert.deepEqual(completedCounts(progress), [Achievements.ANGRY_RATS, Achievements.SKULL_COLLECTOR]);

        for(let i = 0; i < 100; i += 1) {
            countKill(progress, E.GOBLIN);
        }
        assert.deepEqual(completedCounts(progress),
                         [Achievements.ANGRY_RATS, Achievements.SKULL_COLLECTOR, Achievements.HUNTER]);
        assert.deepEqual({ ...progress, unlocked: undefined },
                         { unlocked: undefined, ratKills: 10, skeletonKills: 10, kills: 50, damageTaken: 0, revives: 0 });
    });

    test('damage taken and revives count towards one each', () => {
        const progress = newProgress();

        progress.damageTaken = 4999;
        progress.revives = 4;
        assert.deepEqual(completedCounts(progress), []);
        progress.damageTaken = 5000;
        progress.revives = 5;
        assert.deepEqual(completedCounts(progress), [Achievements.MEATSHIELD, Achievements.STILL_ALIVE]);
    });

    test('stepping on the border of a region gives the achievement for leaving the one before', () => {
        assert.deepEqual(achievementsForTile(41, 179), [Achievements.INTO_THE_WILD]);
        assert.deepEqual(achievementsForTile(41, 266), [Achievements.INTO_THE_WILD]);
        assert.deepEqual(achievementsForTile(10, 293), [Achievements.AT_WORLDS_END]);
        assert.deepEqual(achievementsForTile(85, 100), [Achievements.NO_MANS_LAND]);
        assert.deepEqual(achievementsForTile(1, 51), [Achievements.HOT_SPOT]);
        // One row off, or indoors: the right half of the map.
        assert.deepEqual(achievementsForTile(41, 180), []);
        assert.deepEqual(achievementsForTile(41, 178), []);
        assert.deepEqual(achievementsForTile(86, 179), []);
        assert.deepEqual(achievementsForTile(41, 222), []);
    });

    test('the graveyard is a place of its own', () => {
        assert.deepEqual(achievementsForTile(27, 113), [Achievements.TOMB_RAIDER]);
        assert.deepEqual(achievementsForTile(5, 123), [Achievements.TOMB_RAIDER]);
        assert.deepEqual(achievementsForTile(28, 118), []);
        assert.deepEqual(achievementsForTile(20, 112), []);
        assert.deepEqual(achievementsForTile(20, 124), []);
    });

    test('caves are where the map has them, and a house is not one', () => {
        assert.ok(isInCave(112, 193));
        assert.ok(isInCave(169, 242));
        assert.ok(isInCave(140, 110));
        assert.equal(isInCave(170, 242), false);
        assert.equal(isInCave(154, 143), false); // inside a house of the village
        assert.equal(isInCave(41, 222), false);
    });
});

describe('the tiles a walk went through', () => {
    const path = Array.from({ length: 6 }, (_, i) => ({ x: 10 + i, y: 10 }));

    test('are given once each, as the player gets to them', () => {
        const travel = new Travel();

        travel.reset(10, 10);
        assert.deepEqual(travel.takeReached(0), [{ x: 10, y: 10 }], 'the tile it was placed on');
        assert.deepEqual(travel.takeReached(50), []);

        travel.start(path, 1000);
        assert.deepEqual(travel.takeReached(1000), [], 'the tile it starts from was given already');
        assert.deepEqual(travel.takeReached(1000 + 2 * STEP_MS), [{ x: 11, y: 10 }, { x: 12, y: 10 }]);
        assert.deepEqual(travel.takeReached(1000 + 2 * STEP_MS + 1), []);
        assert.deepEqual(travel.takeReached(1000 + 99 * STEP_MS), [{ x: 13, y: 10 }, { x: 14, y: 10 }, { x: 15, y: 10 }]);
        assert.deepEqual(travel.takeReached(1000 + 100 * STEP_MS), []);
    });

    test('do not include those of a walk which was given up before getting to them', () => {
        const travel = new Travel();

        travel.reset(10, 10);
        travel.takeReached(0);
        travel.start(path, 1000);
        // One step in, the player turns back.
        assert.deepEqual(travel.takeReached(1000 + STEP_MS), [{ x: 11, y: 10 }]);
        travel.start([{ x: 11, y: 10 }, { x: 10, y: 10 }], 1000 + STEP_MS);
        assert.deepEqual(travel.takeReached(1000 + 50 * STEP_MS), [{ x: 10, y: 10 }]);
    });
});
