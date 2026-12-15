/**
 * Allows a steady rate of events, with short bursts above it: a bucket holds
 * up to `capacity` tokens, gets `refillPerSecond` new ones every second, and
 * each event takes one.
 */
export class TokenBucket {
    private readonly capacity: number;
    private readonly refillPerSecond: number;
    private tokens: number;
    private updatedAt: number;

    constructor(capacity: number, refillPerSecond: number, now: number) {
        this.capacity = capacity;
        this.refillPerSecond = refillPerSecond;
        this.tokens = capacity;
        this.updatedAt = now;
    }

    /** Takes a token. False when there is none left: the event is one too many. */
    take(now: number): boolean {
        this.tokens = Math.min(this.capacity, this.tokens + (now - this.updatedAt) / 1000 * this.refillPerSecond);
        this.updatedAt = now;

        if(this.tokens < 1) {
            return false;
        }
        this.tokens -= 1;
        return true;
    }
}

/**
 * Allows a steady amount of work, with short bursts above it. Unlike the
 * events of a TokenBucket, the cost of a piece of work is only known once it
 * is done: the caller asks how much is available, and says how much it spent.
 */
export class Budget {
    private readonly capacity: number;
    private readonly refillPerSecond: number;
    private left: number;
    private updatedAt: number;

    constructor(capacity: number, refillPerSecond: number, now: number) {
        this.capacity = capacity;
        this.refillPerSecond = refillPerSecond;
        this.left = capacity;
        this.updatedAt = now;
    }

    /** How much can be spent now. */
    available(now: number): number {
        this.left = Math.min(this.capacity, this.left + (now - this.updatedAt) / 1000 * this.refillPerSecond);
        this.updatedAt = now;
        return Math.floor(this.left);
    }

    spend(amount: number): void {
        this.left = Math.max(0, this.left - amount);
    }
}

/**
 * Allows each key a number of events per window of time. The window of a key
 * starts with its first event, and the count starts again when it is over.
 */
export class WindowLimiter {
    private readonly limit: number;
    private readonly windowMs: number;
    private readonly windows = new Map<string, { count: number; endsAt: number }>();
    private nextCleanupAt = 0;

    constructor(limit: number, windowMs: number) {
        this.limit = limit;
        this.windowMs = windowMs;
    }

    /** Counts an event for the key. False when the key has had its share for now. */
    take(key: string, now: number): boolean {
        this.forgetEndedWindows(now);

        const current = this.windows.get(key);

        if(!current || current.endsAt <= now) {
            this.windows.set(key, { count: 1, endsAt: now + this.windowMs });
            return this.limit >= 1;
        }
        if(current.count >= this.limit) {
            return false;
        }
        current.count += 1;
        return true;
    }

    /** Keeps the map from growing with every key ever seen. */
    private forgetEndedWindows(now: number): void {
        if(now < this.nextCleanupAt) {
            return;
        }
        this.nextCleanupAt = now + this.windowMs;
        for(const [key, { endsAt }] of this.windows) {
            if(endsAt <= now) {
                this.windows.delete(key);
            }
        }
    }
}
