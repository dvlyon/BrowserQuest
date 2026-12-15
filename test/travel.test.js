import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import Travel, { STEP_MS } from '../server/src/travel.ts';

/** A walk of `steps` steps to the right, then `down` steps down, from (10, 10). */
function walk(steps, down = 0) {
    const path = [];

    for(let i = 0; i <= steps; i += 1) {
        path.push({ x: 10 + i, y: 10 });
    }
    for(let i = 1; i <= down; i += 1) {
        path.push({ x: 10 + steps, y: 10 + i });
    }
    return path;
}

describe('what the server knows of a walk', () => {
    test('a player which was placed on a tile is there, and has arrived', () => {
        const travel = new Travel();

        travel.reset(4, 7);
        assert.deepEqual(travel.estimate(123456), { x: 4, y: 7 });
        assert.ok(travel.hasArrived(0));
    });

    test('the player follows the tiles of its walk, one per step', () => {
        const travel = new Travel();

        travel.start(walk(3, 2), 1000);
        assert.deepEqual(travel.estimate(1000), { x: 10, y: 10 });
        assert.deepEqual(travel.estimate(1000 + 2 * STEP_MS), { x: 12, y: 10 });
        // Around the corner: on the walk, not on the straight line to its end.
        assert.deepEqual(travel.estimate(1000 + 4 * STEP_MS), { x: 13, y: 11 });
        assert.deepEqual(travel.estimate(1000 + 5 * STEP_MS), { x: 13, y: 12 });
        assert.deepEqual(travel.estimate(1000 + 500 * STEP_MS), { x: 13, y: 12 });
    });

    test('a step under way does not count', () => {
        const travel = new Travel();

        travel.start(walk(3), 1000);
        assert.deepEqual(travel.estimate(1000 + STEP_MS - 1), { x: 10, y: 10 });
        assert.deepEqual(travel.estimate(1000 + 2 * STEP_MS - 1), { x: 11, y: 10 });
    });

    test('the player has arrived once most of the time of the walk has passed', () => {
        const travel = new Travel();

        // 40 steps: 4 s. Arrived after 70 % of that, less 300 ms.
        travel.start(walk(40), 1000);
        assert.equal(travel.hasArrived(1000 + 2400), false);
        assert.equal(travel.hasArrived(1000 + 2500), true);
    });

    test('no walk is instant, however short', () => {
        const travel = new Travel();

        // 4 steps: 400 ms, of which half must pass whatever the allowance.
        travel.start(walk(4), 1000);
        assert.equal(travel.hasArrived(1000 + 199), false);
        assert.equal(travel.hasArrived(1000 + 200), true);
    });

    test('a longer way around takes longer than the straight distance would', () => {
        const direct = new Travel();
        const around = new Travel();

        // Both end 10 tiles away; the second one after a detour of 40 more steps.
        direct.start(walk(10), 0);
        around.start([...walk(20, 20), ...walk(20, 20).reverse().slice(1, 11)], 0);
        assert.equal(direct.hasArrived(500), true);
        assert.equal(around.hasArrived(500), false);
        assert.equal(around.hasArrived(3200), true);
    });

    test('reach is counted from where the player is by now', () => {
        const travel = new Travel();

        travel.start(walk(30), 0);
        assert.equal(travel.canReach(60, 10, 0), false);
        assert.equal(travel.canReach(60, 10, 20 * STEP_MS), true);
        assert.equal(travel.canReach(10, 29, 0), false);
        assert.equal(travel.canReach(10, 28, 0), true);
    });

    test('the walk passes near what is close to the box around its tiles', () => {
        const travel = new Travel();

        travel.start(walk(10, 5), 0);
        // Inside the box, on neither of its tiles.
        assert.ok(travel.passesNear(12, 14, 1, 1, 0));
        // Four tiles off its right side, then five.
        assert.ok(travel.passesNear(24, 12, 2, 2, 4));
        assert.equal(travel.passesNear(25, 12, 2, 2, 4), false);
        // A rectangle which ends just within the margin above it.
        assert.ok(travel.passesNear(0, 3, 30, 4, 4));
        assert.equal(travel.passesNear(0, 2, 30, 4, 4), false);
    });
});
