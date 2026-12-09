import type { Position } from './utils.ts';

/**
 * Time a player needs to walk one tile, in ms, as far as the server is
 * concerned. The client takes 120 ms; the margin covers network jitter.
 */
export const STEP_MS = 100;

/**
 * How far from where it is a player can act: ask to walk to a tile, pick a
 * target, aggro a mob. A client only lets its player click inside the visible
 * part of the map, which is 30 tiles by 14, so anything further than that did
 * not come from a click.
 */
export const REACH_X = 34;
export const REACH_Y = 18;

/** Share of the walking time which must have passed before the player counts as arrived. */
const ARRIVAL_RATIO = 0.7;
/** Flat allowance on top of that, in ms. */
const ARRIVAL_SLACK_MS = 300;

/**
 * What the server knows about a player's walk. The client only says where it
 * is going, at the start of each walk; where the player is in between is
 * estimated here from the time elapsed.
 *
 * The estimate walks in a straight line and knows nothing of obstacles, so it
 * bounds how fast a player covers ground without proving that a path exists.
 */
export default class Travel {
    private from: Position = { x: 0, y: 0 };
    private to: Position = { x: 0, y: 0 };
    private startedAt = 0;
    /** Time the whole walk takes, in ms. */
    private duration = 0;

    /** Places the player on a tile without walking there: spawning, going through a door. */
    reset(x: number, y: number): void {
        this.from = { x, y };
        this.to = { x, y };
        this.startedAt = 0;
        this.duration = 0;
    }

    /** Starts a walk to (x, y) from wherever the player is estimated to be. */
    start(x: number, y: number, now: number): void {
        this.from = this.estimate(now);
        this.to = { x, y };
        this.startedAt = now;
        this.duration = steps(this.from, this.to) * STEP_MS;
    }

    /** Where the player is estimated to be. */
    estimate(now: number): Position {
        const progress = this.duration === 0 ? 1 : Math.min(1, (now - this.startedAt) / this.duration);

        return {
            x: Math.round(this.from.x + (this.to.x - this.from.x) * progress),
            y: Math.round(this.from.y + (this.to.y - this.from.y) * progress)
        };
    }

    /** Whether the player can be at the end of its walk by now. */
    hasArrived(now: number): boolean {
        return now - this.startedAt >= this.duration * ARRIVAL_RATIO - ARRIVAL_SLACK_MS;
    }

    /** Whether (x, y) is within reach of where the player is estimated to be. */
    canReach(x: number, y: number, now: number): boolean {
        const position = this.estimate(now);

        return Math.abs(x - position.x) <= REACH_X && Math.abs(y - position.y) <= REACH_Y;
    }

    /** Same as canReach(), for any tile of a rectangle. */
    canReachArea(x: number, y: number, width: number, height: number, now: number): boolean {
        const position = this.estimate(now);
        const nearestX = Math.min(Math.max(position.x, x), x + width - 1);
        const nearestY = Math.min(Math.max(position.y, y), y + height - 1);

        return this.canReach(nearestX, nearestY, now);
    }
}

/** Number of steps between two tiles: characters do not walk diagonally. */
function steps(a: Position, b: Position): number {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}
