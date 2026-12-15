import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Budget, TokenBucket, WindowLimiter } from '../server/src/ratelimit.ts';

describe('token bucket', () => {
    test('allows a burst up to its capacity, then the steady rate', () => {
        const bucket = new TokenBucket(4, 2, 0);

        assert.deepEqual([0, 0, 0, 0, 0].map((now) => bucket.take(now)), [true, true, true, true, false]);
        // Two tokens per second: one is back after half a second.
        assert.equal(bucket.take(400), false);
        assert.equal(bucket.take(500), true);
        assert.equal(bucket.take(500), false);
    });

    test('does not save up more than its capacity', () => {
        const bucket = new TokenBucket(2, 1, 0);

        assert.deepEqual([60000, 60000, 60000].map((now) => bucket.take(now)), [true, true, false]);
    });
});

describe('window limiter', () => {
    test('allows each key its share per window', () => {
        const limiter = new WindowLimiter(2, 1000);

        assert.deepEqual([0, 10, 20].map((now) => limiter.take('a', now)), [true, true, false]);
        assert.equal(limiter.take('b', 20), true, 'another key has its own share');
        assert.equal(limiter.take('a', 999), false);
        assert.equal(limiter.take('a', 1000), true, 'the window is over');
    });

    test('a window starts with the first event, not with the last one refused', () => {
        const limiter = new WindowLimiter(1, 1000);

        assert.equal(limiter.take('a', 0), true);
        assert.equal(limiter.take('a', 900), false);
        assert.equal(limiter.take('a', 1000), true);
    });

    test('forgets the keys whose window is over', () => {
        const limiter = new WindowLimiter(1, 1000);

        for(let i = 0; i < 100; i += 1) {
            limiter.take('key' + i, 0);
        }
        limiter.take('late', 5000);
        assert.equal(limiter.windows.size, 1);
    });
});

describe('budget', () => {
    test('starts full, and what is spent is no longer available', () => {
        const budget = new Budget(1000, 100, 0);

        assert.equal(budget.available(0), 1000);
        budget.spend(400);
        assert.equal(budget.available(0), 600);
    });

    test('comes back with time, up to what it started with', () => {
        const budget = new Budget(1000, 100, 0);

        budget.spend(1000);
        assert.equal(budget.available(0), 0);
        assert.equal(budget.available(2500), 250);
        assert.equal(budget.available(60000), 1000);
    });

    test('cannot be overspent into debt', () => {
        const budget = new Budget(1000, 100, 0);

        budget.spend(5000);
        assert.equal(budget.available(1000), 100);
    });
});
