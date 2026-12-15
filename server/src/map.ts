import fs from 'node:fs';
import log from './log.ts';
import { randomInt } from './utils.ts';
import type { Position } from './utils.ts';
import Checkpoint from './checkpoint.ts';

/** Shape of server/maps/world_server.json, as written by the map exporter. */
export interface MapData {
    width: number;
    height: number;
    tilesize: number;
    /** Indexes (y * width + x) of the tiles which cannot be walked on. */
    collisions: number[];
    doors: DoorData[];
    checkpoints: CheckpointData[];
    roamingAreas: MobAreaData[];
    chestAreas: ChestAreaData[];
    staticChests: StaticChestData[];
    /** Kind name of the npcs, mobs and items placed on the map, by tile index. */
    staticEntities: Record<string, string>;
}

export interface DoorData {
    x: number;
    y: number;
    /** Destination. */
    tx: number;
    ty: number;
}

export interface CheckpointData {
    id: number;
    x: number;
    y: number;
    w: number;
    h: number;
    /** 1 when new players can start here. */
    s: number;
}

export interface MobAreaData {
    id: number;
    x: number;
    y: number;
    width: number;
    height: number;
    /** Kind name of the mobs. */
    type: string;
    nb: number;
}

export interface ChestAreaData {
    x: number;
    y: number;
    w: number;
    h: number;
    /** Where the chest appears. */
    tx: number;
    ty: number;
    /** Kinds of the items the chest can contain. */
    i: number[];
}

export interface StaticChestData {
    x: number;
    y: number;
    /** Kinds of the items the chest can contain. */
    i: number[];
}

/** What a search for a walk found, and what it cost. */
export interface PathSearch {
    /** The tiles of the shortest walk, both ends included. Undefined when there is none, or it was not found in time. */
    path: Position[] | undefined;
    /** Number of tiles the search looked at. */
    visited: number;
}

const NEIGHBOURS = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;

// Not named Map, to avoid shadowing the built-in.
/** Where a walk ends and how many steps it takes. */
export interface Route extends Position {
    steps: number;
}

export default class GameMap {
    isLoaded = false;
    width = 0;
    height = 0;
    private collisions: number[] = [];
    mobAreas: MobAreaData[] = [];
    chestAreas: ChestAreaData[] = [];
    staticChests: StaticChestData[] = [];
    staticEntities: Record<string, string> = {};
    /** Collision grid, as grid[y][x]: 1 when the tile cannot be walked on. */
    private grid: number[][] = [];
    /**
     * Which part of the map each tile belongs to, by tile index: two tiles
     * have the same number when one can be walked to from the other, and a
     * tile which cannot be walked on has -1.
     */
    private regions = new Int32Array(0);
    // Working memory of findPath, kept between searches: a tile's values count
    // only when its stamp is the number of the search under way.
    private searchStamp = new Int32Array(0);
    private searchSteps = new Int32Array(0);
    private searchParent = new Int32Array(0);
    private searchCount = 0;

    // The map is divided in zones; each zone is a "group" of entities which see each other.
    readonly zoneWidth = 28;
    readonly zoneHeight = 12;
    groupWidth = 0;
    groupHeight = 0;
    /** Positions of the groups reachable through a door, by id of the group the door is in. */
    connectedGroups: Record<string, Position[]> = {};
    private doors: DoorData[] = [];
    private checkpoints: Record<number, Checkpoint> = {};
    private startingAreas: Checkpoint[] = [];
    private ready_func: (() => void) | null = null;

    constructor(filepath: string) {
        fs.readFile(filepath, (err, file) => {
            if(err) {
                if(err.code === 'ENOENT') {
                    log.error(filepath + " doesn't exist.");
                } else {
                    log.error("Could not read " + filepath + ": " + err.message);
                }
                return;
            }

            this.initMap(JSON.parse(file.toString()) as MapData);
        });
    }

    private initMap(map: MapData): void {
        this.width = map.width;
        this.height = map.height;
        this.collisions = map.collisions;
        this.mobAreas = map.roamingAreas;
        this.chestAreas = map.chestAreas;
        this.staticChests = map.staticChests;
        this.staticEntities = map.staticEntities;
        this.isLoaded = true;

        this.groupWidth = Math.floor(this.width / this.zoneWidth);
        this.groupHeight = Math.floor(this.height / this.zoneHeight);

        this.doors = map.doors;
        this.initConnectedGroups(map.doors);
        this.initCheckpoints(map.checkpoints);

        this.ready_func?.();
    }

    /** Registers the function to call once the map file is loaded. */
    ready(f: () => void): void {
        this.ready_func = f;
    }

    tileIndexToGridPosition(tileNum: number): Position {
        const getX = (num: number, w: number): number => {
            if(num === 0) {
                return 0;
            }
            return (num % w === 0) ? w - 1 : (num % w) - 1;
        };

        tileNum -= 1;

        return {
            x: getX(tileNum + 1, this.width),
            y: Math.floor(tileNum / this.width)
        };
    }

    generateCollisionGrid(): void {
        this.grid = [];

        if(this.isLoaded) {
            const collisions = new Set(this.collisions);
            let tileIndex = 0;

            for(let i = 0; i < this.height; i++) {
                const row: number[] = [];

                for(let j = 0; j < this.width; j++) {
                    row.push(collisions.has(tileIndex) ? 1 : 0);
                    tileIndex += 1;
                }
                this.grid.push(row);
            }
            this.initRegions();
        }
    }

    /** Numbers the parts of the map which are cut off from each other. */
    private initRegions(): void {
        const size = this.width * this.height;
        let count = 0;

        this.regions = new Int32Array(size).fill(-1);
        this.searchStamp = new Int32Array(size);
        this.searchSteps = new Int32Array(size);
        this.searchParent = new Int32Array(size);
        this.searchCount = 0;

        for(let start = 0; start < size; start += 1) {
            if(this.regions[start] !== -1 || !this.isWalkable(start % this.width, Math.floor(start / this.width))) {
                continue;
            }
            const stack = [start];

            this.regions[start] = count;
            while(stack.length > 0) {
                const tile = stack.pop()!;
                const x = tile % this.width;
                const y = Math.floor(tile / this.width);

                for(const [dx, dy] of NEIGHBOURS) {
                    const next = (y + dy) * this.width + x + dx;

                    if(this.isWalkable(x + dx, y + dy) && this.regions[next] === -1) {
                        this.regions[next] = count;
                        stack.push(next);
                    }
                }
            }
            count += 1;
        }
    }

    /** Whether a character can stand on the tile. */
    isWalkable(x: number, y: number): boolean {
        return !this.isOutOfBounds(x, y) && this.grid[y]?.[x] !== 1;
    }

    /** Whether there is a walk from one tile to the other, however long. */
    areConnected(a: Position, b: Position): boolean {
        return this.isWalkable(a.x, a.y) && this.isWalkable(b.x, b.y)
            && this.regions[a.y * this.width + a.x] === this.regions[b.y * this.width + b.x];
    }

    /**
     * The shortest walk from one tile to another around obstacles, one step
     * up, down, left or right at a time. The search gives up once it has
     * looked at `maxVisited` tiles; two tiles with no walk between them cost
     * nothing to tell apart.
     */
    findPath(from: Position, to: Position, maxVisited: number): PathSearch {
        if(!this.areConnected(from, to)) {
            return { path: undefined, visited: 0 };
        }

        const width = this.width;
        const start = from.y * width + from.x;
        const goal = to.y * width + to.x;
        const distance = (tile: number): number =>
            Math.abs(tile % width - to.x) + Math.abs(Math.floor(tile / width) - to.y);
        // A*: tiles to look at, the most promising first. A tile's key is the
        // length of the shortest walk which could go through it, then how far
        // it still is from the goal, so that the search heads straight there.
        const heap = new Heap();
        const search = this.searchCount += 1;
        let visited = 0;

        this.searchStamp[start] = search;
        this.searchSteps[start] = 0;
        this.searchParent[start] = -1;
        heap.push(distance(start) * KEY_BASE + distance(start), start);

        while(heap.size > 0 && visited < maxVisited) {
            const key = heap.topKey();
            const tile = heap.pop();
            const steps = this.searchSteps[tile]!;

            if(key > (steps + distance(tile)) * KEY_BASE + distance(tile)) {
                continue; // an entry left over from a longer way to this tile
            }
            visited += 1;
            if(tile === goal) {
                const path: Position[] = [];

                for(let t = tile; t !== -1; t = this.searchParent[t]!) {
                    path.push({ x: t % width, y: Math.floor(t / width) });
                }
                return { path: path.reverse(), visited };
            }

            const x = tile % width;
            const y = Math.floor(tile / width);

            for(const [dx, dy] of NEIGHBOURS) {
                const next = (y + dy) * width + x + dx;

                if(this.isWalkable(x + dx, y + dy)
                && (this.searchStamp[next] !== search || steps + 1 < this.searchSteps[next]!)) {
                    this.searchStamp[next] = search;
                    this.searchSteps[next] = steps + 1;
                    this.searchParent[next] = tile;
                    heap.push((steps + 1 + distance(next)) * KEY_BASE + distance(next), next);
                }
            }
        }
        return { path: undefined, visited };
    }

    isOutOfBounds(x: number, y: number): boolean {
        return x <= 0 || x >= this.width || y <= 0 || y >= this.height;
    }

    isColliding(x: number, y: number): boolean {
        if(this.isOutOfBounds(x, y)) {
            return false;
        }
        return this.grid[y]?.[x] === 1;
    }

    groupIdToGroupPosition(id: string): Position {
        const [x, y] = id.split('-');

        return pos(parseInt(x!), parseInt(y!));
    }

    forEachGroup(callback: (id: string) => void): void {
        for(let x = 0; x < this.groupWidth; x += 1) {
            for(let y = 0; y < this.groupHeight; y += 1) {
                callback(x + '-' + y);
            }
        }
    }

    getGroupIdFromPosition(x: number, y: number): string {
        const gx = Math.floor((x - 1) / this.zoneWidth);
        const gy = Math.floor((y - 1) / this.zoneHeight);

        return gx + '-' + gy;
    }

    /**
     * Positions of the group itself, of the eight groups around it and of the
     * groups its doors lead to. Positions outside the map are left out.
     */
    getAdjacentGroupPositions(id: string): Position[] {
        const { x, y } = this.groupIdToGroupPosition(id);
        // surrounding groups
        const list = [pos(x-1, y-1), pos(x, y-1), pos(x+1, y-1),
                      pos(x-1, y),   pos(x, y),   pos(x+1, y),
                      pos(x-1, y+1), pos(x, y+1), pos(x+1, y+1)];

        // groups connected via doors
        for(const position of this.connectedGroups[id] ?? []) {
            // don't add a connected group if it's already part of the surrounding ones.
            if(!list.some((groupPos) => equalPositions(groupPos, position))) {
                list.push(position);
            }
        }

        return list.filter((p) => p.x >= 0 && p.y >= 0 && p.x < this.groupWidth && p.y < this.groupHeight);
    }

    forEachAdjacentGroup(groupId: string | null, callback: (id: string) => void): void {
        if(groupId) {
            for(const p of this.getAdjacentGroupPositions(groupId)) {
                callback(p.x + '-' + p.y);
            }
        }
    }

    private initConnectedGroups(doors: DoorData[]): void {
        this.connectedGroups = {};
        for(const door of doors) {
            const groupId = this.getGroupIdFromPosition(door.x, door.y);
            const connectedGroupId = this.getGroupIdFromPosition(door.tx, door.ty);
            const connectedPosition = this.groupIdToGroupPosition(connectedGroupId);

            (this.connectedGroups[groupId] ??= []).push(connectedPosition);
        }
    }

    private initCheckpoints(cpList: CheckpointData[]): void {
        this.checkpoints = {};
        this.startingAreas = [];

        for(const cp of cpList) {
            const checkpoint = new Checkpoint(cp.id, cp.x, cp.y, cp.w, cp.h);

            this.checkpoints[checkpoint.id] = checkpoint;
            if(cp.s === 1) {
                this.startingAreas.push(checkpoint);
            }
        }
    }

    /**
     * The tile beside (x, y) which is the shortest walk away from `from`, and
     * how many steps that walk takes around obstacles. Beside means above,
     * below, left or right: characters neither walk nor hit diagonally.
     * Undefined when no such tile can be walked to in `maxSteps` steps.
     */
    findRouteNextTo(from: Position, x: number, y: number, maxSteps: number): Route | undefined {
        const isGoal = (px: number, py: number): boolean => Math.abs(px - x) + Math.abs(py - y) === 1;
        const steps = new Int16Array(this.width * this.height).fill(-1);
        let frontier = [from];

        if(this.isOutOfBounds(from.x, from.y)) {
            return undefined;
        }
        steps[from.y * this.width + from.x] = 0;

        // Breadth first: the first tile beside the target to come up is the closest.
        for(let walked = 0; frontier.length > 0 && walked <= maxSteps; walked += 1) {
            const next: Position[] = [];

            for(const tile of frontier) {
                if(isGoal(tile.x, tile.y)) {
                    return { x: tile.x, y: tile.y, steps: walked };
                }
                for(const [dx, dy] of NEIGHBOURS) {
                    const nx = tile.x + dx;
                    const ny = tile.y + dy;

                    if(!this.isOutOfBounds(nx, ny) && !this.isColliding(nx, ny) && steps[ny * this.width + nx] === -1) {
                        steps[ny * this.width + nx] = walked + 1;
                        next.push({ x: nx, y: ny });
                    }
                }
            }
            frontier = next;
        }
        return undefined;
    }

    /** The door on the tile (x, y), if there is one. */
    getDoor(x: number, y: number): DoorData | undefined {
        return this.doors.find((door) => door.x === x && door.y === y);
    }

    getCheckpoint(id: number): Checkpoint | undefined {
        return this.checkpoints[id];
    }

    getRandomStartingPosition(): Position {
        const area = this.startingAreas[randomInt(0, this.startingAreas.length - 1)];

        if(!area) {
            throw new Error("The map has no starting area");
        }
        return area.getRandomPosition();
    }
}

function pos(x: number, y: number): Position {
    return { x, y };
}

function equalPositions(pos1: Position, pos2: Position): boolean {
    return pos1.x === pos2.x && pos1.y === pos2.y;
}

/** Above any distance between two tiles of a map, to pack two distances in one key. */
const KEY_BASE = 4096;

/** Tiles ordered by a key, the smallest first. */
class Heap {
    private readonly keys: number[] = [];
    private readonly tiles: number[] = [];

    get size(): number {
        return this.keys.length;
    }

    topKey(): number {
        return this.keys[0]!;
    }

    push(key: number, tile: number): void {
        let i = this.keys.length;

        this.keys.push(key);
        this.tiles.push(tile);
        while(i > 0) {
            const parent = (i - 1) >> 1;

            if(this.keys[parent]! <= this.keys[i]!) {
                break;
            }
            this.swap(i, parent);
            i = parent;
        }
    }

    /** Removes the tile with the smallest key, and returns it. */
    pop(): number {
        const top = this.tiles[0]!;
        const key = this.keys.pop()!;
        const tile = this.tiles.pop()!;

        if(this.keys.length > 0) {
            let i = 0;

            this.keys[0] = key;
            this.tiles[0] = tile;
            for(;;) {
                const left = 2 * i + 1;
                const right = left + 1;
                let smallest = i;

                if(left < this.keys.length && this.keys[left]! < this.keys[smallest]!) {
                    smallest = left;
                }
                if(right < this.keys.length && this.keys[right]! < this.keys[smallest]!) {
                    smallest = right;
                }
                if(smallest === i) {
                    break;
                }
                this.swap(i, smallest);
                i = smallest;
            }
        }
        return top;
    }

    private swap(a: number, b: number): void {
        const key = this.keys[a]!;
        const tile = this.tiles[a]!;

        this.keys[a] = this.keys[b]!;
        this.tiles[a] = this.tiles[b]!;
        this.keys[b] = key;
        this.tiles[b] = tile;
    }
}
