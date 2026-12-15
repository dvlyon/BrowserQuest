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
 * is going, at the start of each walk; the server finds the shortest way
 * there around obstacles, and takes the player to be walking it.
 *
 * The client can take another way: it also walks around the characters in its
 * path, which the server does not. That way is never shorter, so the estimate
 * bounds how fast a player covers ground, and proves that a way exists.
 */
export default class Travel {
    /** The tiles of the walk, from the one it started on to the one it ends on. */
    private path: Position[] = [{ x: 0, y: 0 }];
    private startedAt = 0;
    /** How many tiles of the walk takeReached() has given already. */
    private taken = 0;
    // The box around the tiles of the walk.
    private left = 0;
    private right = 0;
    private top = 0;
    private bottom = 0;

    /** Places the player on a tile without walking there: spawning, going through a door. */
    reset(x: number, y: number): void {
        this.start([{ x, y }], 0);
        // The player was not on this tile before.
        this.taken = 0;
    }

    /** Starts a walk along the given tiles, the first of which is where the player is estimated to be. */
    start(path: Position[], now: number): void {
        this.path = path;
        this.startedAt = now;
        // The walk starts on the tile the player is on, which it reached on the walk before.
        this.taken = 1;
        this.left = Math.min(...path.map((tile) => tile.x));
        this.right = Math.max(...path.map((tile) => tile.x));
        this.top = Math.min(...path.map((tile) => tile.y));
        this.bottom = Math.max(...path.map((tile) => tile.y));
    }

    /** Time the whole walk takes, in ms. */
    private get duration(): number {
        return (this.path.length - 1) * STEP_MS;
    }

    /**
     * The tile the player is estimated to be on: the last one it had the time
     * to reach. A step under way does not count, or a chain of short walks
     * would get part of a tile for free each time.
     */
    estimate(now: number): Position {
        const walked = Math.floor((now - this.startedAt) / STEP_MS);

        return this.path[Math.max(0, Math.min(this.path.length - 1, walked))]!;
    }

    /**
     * The tiles the player got to since this was last asked, in the order it
     * walked them. Each tile of a walk is given once.
     */
    takeReached(now: number): Position[] {
        const walked = Math.floor((now - this.startedAt) / STEP_MS);
        const count = Math.max(0, Math.min(this.path.length - 1, walked)) + 1;
        const tiles = this.path.slice(this.taken, count);

        this.taken = Math.max(this.taken, count);
        return tiles;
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
     * `margin` tiles of a rectangle. The walk is taken as the box around its
     * tiles: the client can have taken another way, which stays close to that box.
     */
    passesNear(x: number, y: number, width: number, height: number, margin: number): boolean {
        return x <= this.right + margin && x + width - 1 >= this.left - margin
            && y <= this.bottom + margin && y + height - 1 >= this.top - margin;
    }
}
