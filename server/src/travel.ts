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
/** Flat allowance on top of that, in ms, for messages which arrive bunched up. */
const ARRIVAL_SLACK_MS = 300;
/** Share of the walking time which must have passed whatever the allowance, so that no walk is instant. */
const MIN_ARRIVAL_RATIO = 0.5;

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

    /** Where the player is estimated to be, which can be between two tiles. */
    estimate(now: number): Position {
        const progress = this.duration === 0 ? 1 : Math.min(1, (now - this.startedAt) / this.duration);

        // Not rounded to a tile: a walk starting from a rounded position would
        // get up to half a tile for free, which adds up over a chain of short walks.
        return {
            x: this.from.x + (this.to.x - this.from.x) * progress,
            y: this.from.y + (this.to.y - this.from.y) * progress
        };
    }

    /** Whether the player can be at the end of its walk by now. */
    hasArrived(now: number): boolean {
        const wait = Math.max(this.duration * ARRIVAL_RATIO - ARRIVAL_SLACK_MS, this.duration * MIN_ARRIVAL_RATIO);

        return now - this.startedAt >= wait;
    }

    /** Whether (x, y) is within reach of where the player is estimated to be. */
    canReach(x: number, y: number, now: number): boolean {
        const position = this.estimate(now);

        return Math.abs(x - position.x) <= REACH_X && Math.abs(y - position.y) <= REACH_Y;
    }

    /**
     * Whether the current walk, or the tile the player stands on, comes within
     * `margin` tiles of a rectangle. The walk is taken as the box around its two
     * ends: the real path is not known, only that it stays close to that box.
     */
    passesNear(x: number, y: number, width: number, height: number, margin: number): boolean {
        const left = Math.min(this.from.x, this.to.x) - margin;
        const right = Math.max(this.from.x, this.to.x) + margin;
        const top = Math.min(this.from.y, this.to.y) - margin;
        const bottom = Math.max(this.from.y, this.to.y) + margin;

        return x <= right && x + width - 1 >= left && y <= bottom && y + height - 1 >= top;
    }
}

/** Number of steps between two tiles: characters do not walk diagonally. */
function steps(a: Position, b: Position): number {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}
