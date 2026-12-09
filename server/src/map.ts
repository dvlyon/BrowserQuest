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
        }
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
                for(const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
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
