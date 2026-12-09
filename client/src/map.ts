
import $ from 'jquery';
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import { isInt } from './util.ts';
import Area from './area.ts';
import type Game from './game.ts';
import type { GridPositioned } from './camera.ts';

/** Shape of client/maps/world_client.json, as written by the map exporter. */
export interface ClientMapData {
    width: number;
    height: number;
    tilesize: number;
    /** Indexes (y * width + x) of the tiles which cannot be walked on. */
    collisions: number[];
    doors: DoorData[];
    checkpoints: CheckpointData[];
    /** Tile id(s) to draw at each tile index, bottom layer first. 0 when there is nothing. */
    data: (number | number[])[];
    /** Ids of the tiles which are drawn above the entities. */
    high: number[];
    /** Animation properties of the animated tiles, by tile id. */
    animated: Record<string, TileAnimationData>;
    /** Indexes of the tiles which are not colliding, but cannot be walked on either. */
    blocking?: number[];
    /** Indexes of the tiles which are on a plateau. */
    plateau?: number[];
    musicAreas?: MusicAreaData[];
}

export interface DoorData {
    x: number;
    y: number;
    /** 1 when the door is a portal. */
    p: number;
    /** Camera position at the destination, when the destination is indoors. */
    tcx?: number;
    tcy?: number;
    /** Orientation of the player at the destination: 'u', 'd', 'l' or 'r'. */
    to: string;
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
}

export interface TileAnimationData {
    /** Number of frames. */
    l: number;
    /** Delay between two frames, in ms. */
    d?: number;
}

export interface MusicAreaData {
    x: number;
    y: number;
    w: number;
    h: number;
    /** Name of the music. */
    id: string;
}

/** The message sent to the map worker: the absolute URL of the client map JSON file. */
export type MapWorkerRequest = string;

/** The message sent back by the map worker: the map, with its grids generated. */
export interface MapWorkerResponse extends ClientMapData {
    /** grid[y][x] is 1 when the tile cannot be walked on, 0 otherwise. */
    grid: number[][];
    /** plateauGrid[y][x] is 1 when the tile is on a plateau, 0 otherwise. */
    plateauGrid: number[][];
}

/** Where a door leads to. */
export interface DoorDestination {
    x: number;
    y: number;
    orientation: Orientation;
    cameraX?: number;
    cameraY?: number;
    portal: boolean;
}

export type Checkpoint = Area & { id: number };

export default class Map {
    game: Game;
    data: (number | number[])[];
    isLoaded: boolean;
    tilesetsLoaded: boolean;
    mapLoaded: boolean;
    loadMultiTilesheets: boolean;
    ready_func?: () => void;

    // Set once the map file is loaded.
    width!: number;
    height!: number;
    tilesize!: number;
    blocking!: number[];
    plateau!: number[];
    musicAreas!: MusicAreaData[];
    collisions!: number[];
    high!: number[];
    animated!: Record<string, TileAnimationData>;
    /** Door destinations, by tile index (starting at 1) of the door. */
    doors!: Record<number, DoorDestination>;
    checkpoints!: Checkpoint[];
    /** grid[y][x] is 1 when the tile cannot be walked on, 0 otherwise. */
    grid?: number[][];
    /** plateauGrid[y][x] is 1 when the tile is on a plateau, 0 otherwise. */
    plateauGrid?: number[][];

    /** Number of tilesets which are still loading. */
    tilesetCount!: number;
    /** The tilesets by scale - 1; only those which fit the device are loaded. */
    tilesets!: (HTMLImageElement | undefined)[];

    constructor(loadMultiTilesheets: boolean, game: Game) {
        this.game = game;
    	this.data = [];
    	this.isLoaded = false;
    	this.tilesetsLoaded = false;
    	this.mapLoaded = false;
    	this.loadMultiTilesheets = loadMultiTilesheets;

    	const useWorker = !(this.game.renderer.mobile || this.game.renderer.tablet);

    	this._loadMap(useWorker);
    	this._initTilesets();
    }

    _checkReady(): void {
        if(this.tilesetsLoaded && this.mapLoaded) {
            this.isLoaded = true;
            if(this.ready_func) {
    	    	this.ready_func();
    	    }
    	}
    }

    _loadMap(useWorker: boolean): void {
    	const self = this,
    	    filepath = "maps/world_client.json";

    	if(useWorker) {
    	    log.info("Loading map with web worker.");
            const worker = new Worker(new URL('./mapworker.ts', import.meta.url), { type: 'module' });
            // The worker fetches the map itself: give it an absolute URL since
            // its own location differs between dev and build.
            const request: MapWorkerRequest = new URL(filepath, document.baseURI).href;
            worker.postMessage(request);

            worker.onmessage = function(event: MessageEvent<MapWorkerResponse>) {
                const map = event.data;
                self._initMap(map);
                self.grid = map.grid;
                self.plateauGrid = map.plateauGrid;
                self.mapLoaded = true;
                self._checkReady();
            };
        } else {
            log.info("Loading map via Ajax.");
            $.get(filepath, function (data: ClientMapData) {
                self._initMap(data);
                self._generateCollisionGrid();
                self._generatePlateauGrid();
                self.mapLoaded = true;
                self._checkReady();
            }, 'json');
        }
    }

    _initTilesets(): void {
        let tileset1: HTMLImageElement | undefined,
            tileset2: HTMLImageElement | undefined,
            tileset3: HTMLImageElement | undefined;

        if(!this.loadMultiTilesheets) {
            this.tilesetCount = 1;
            tileset1 = this._loadTileset('img/1/tilesheet.png');
        } else {
            if(this.game.renderer.mobile || this.game.renderer.tablet) {
                this.tilesetCount = 1;
                tileset2 = this._loadTileset('img/2/tilesheet.png');
            } else {
                this.tilesetCount = 2;
                tileset2 = this._loadTileset('img/2/tilesheet.png');
                tileset3 = this._loadTileset('img/3/tilesheet.png');
            }
        }

        this.tilesets = [tileset1, tileset2, tileset3];
    }

    _initMap(map: ClientMapData): void {
        this.width = map.width;
        this.height = map.height;
        this.tilesize = map.tilesize;
        this.data = map.data;
        this.blocking = map.blocking || [];
        this.plateau = map.plateau || [];
        this.musicAreas = map.musicAreas || [];
        this.collisions = map.collisions;
        this.high = map.high;
        this.animated = map.animated;

        this.doors = this._getDoors(map);
        this.checkpoints = this._getCheckpoints(map);
    }

    _getDoors(map: ClientMapData): Record<number, DoorDestination> {
        const doors: Record<number, DoorDestination> = {},
            self = this;

        map.doors.forEach(function(door) {
            let o: Orientation;

            switch(door.to) {
                case 'u': o = Types.Orientations.UP;
                    break;
                case 'd': o = Types.Orientations.DOWN;
                    break;
                case 'l': o = Types.Orientations.LEFT;
                    break;
                case 'r': o = Types.Orientations.RIGHT;
                    break;
                default : o = Types.Orientations.DOWN;
            }

            doors[self.GridPositionToTileIndex(door.x, door.y)] = {
                x: door.tx,
                y: door.ty,
                orientation: o,
                cameraX: door.tcx,
                cameraY: door.tcy,
                portal: door.p === 1,
            };
        });

        return doors;
    }

    _loadTileset(filepath: string): HTMLImageElement {
    	const self = this;
	    const tileset = new Image();

    	tileset.src = filepath;

        log.info("Loading tileset: "+filepath);

    	tileset.onload = function() {
            if(tileset.width % self.tilesize > 0) {
                throw Error("Tileset size should be a multiple of "+ self.tilesize);
            }
            log.info("Map tileset loaded.");

            self.tilesetCount -= 1;
            if(self.tilesetCount === 0) {
                log.debug("All map tilesets loaded.")

        		self.tilesetsLoaded = true;
        		self._checkReady();
        	}
    	};

    	return tileset;
    }

    ready(f: () => void): void {
    	this.ready_func = f;
    }

    tileIndexToGridPosition(tileNum: number): { x: number; y: number } {
        let x = 0,
            y = 0;

        const getX = function(num: number, w: number): number {
            if(num == 0) {
                return 0;
            }
            return (num % w == 0) ? w - 1 : (num % w) - 1;
        }

        tileNum -= 1;
        x = getX(tileNum + 1, this.width);
        y = Math.floor(tileNum / this.width);

        return { x: x, y: y };
    }

    GridPositionToTileIndex(x: number, y: number): number {
        return (y * this.width) + x + 1;
    }

    isColliding(x: number, y: number): boolean {
        if(this.isOutOfBounds(x, y) || !this.grid) {
            return false;
        }
        return (this.grid[y][x] === 1);
    }

    isPlateau(x: number, y: number): boolean {
        if(this.isOutOfBounds(x, y) || !this.plateauGrid) {
            return false;
        }
        return (this.plateauGrid[y][x] === 1);
    }

    _generateCollisionGrid(): void {
        const self = this,
            grid: number[][] = [];

        this.grid = grid;
        for(let j, i = 0; i < this.height; i++) {
            grid[i] = [];
            for(j = 0; j < this.width; j++) {
                grid[i][j] = 0;
            }
        }

        this.collisions.forEach(function(tileIndex) {
            const pos = self.tileIndexToGridPosition(tileIndex+1);
            grid[pos.y][pos.x] = 1;
        });

        this.blocking.forEach(function(tileIndex) {
            const pos = self.tileIndexToGridPosition(tileIndex+1);
            if(grid[pos.y] !== undefined) {
                grid[pos.y][pos.x] = 1;
            }
        });
        log.info("Collision grid generated.");
    }

    _generatePlateauGrid(): void {
        let tileIndex = 0;
        const plateauGrid: number[][] = [];

        this.plateauGrid = plateauGrid;
        for(let j, i = 0; i < this.height; i++) {
            plateauGrid[i] = [];
            for(j = 0; j < this.width; j++) {
                if(this.plateau.includes(tileIndex)) {
                    plateauGrid[i][j] = 1;
                } else {
                    plateauGrid[i][j] = 0;
                }
                tileIndex += 1;
            }
        }
        log.info("Plateau grid generated.");
    }

    /**
     * Returns true if the given position is located within the dimensions of the map.
     *
     * @returns {Boolean} Whether the position is out of bounds.
     */
    isOutOfBounds(x: number, y: number): boolean {
        return isInt(x) && isInt(y) && (x < 0 || x >= this.width || y < 0 || y >= this.height);
    }

    /**
     * Returns true if the given tile id is "high", i.e. above all entities.
     * Used by the renderer to know which tiles to draw after all the entities
     * have been drawn.
     *
     * @param {Number} id The tile id in the tileset
     * @see Renderer.drawHighTiles
     */
    isHighTile(id: number): boolean {
        return this.high.indexOf(id+1) >= 0;
    }

    /**
     * Returns true if the tile is animated. Used by the renderer.
     * @param {Number} id The tile id in the tileset
     */
    isAnimatedTile(id: number): boolean {
        return id+1 in this.animated;
    }

    /**
     *
     */
    getTileAnimationLength(id: number): number {
        return this.animated[id+1].l;
    }

    /**
     *
     */
    getTileAnimationDelay(id: number): number {
        const animProperties = this.animated[id+1];
        if(animProperties.d) {
            return animProperties.d;
        } else {
            return 100;
        }
    }

    isDoor(x: number, y: number): boolean {
        return this.doors[this.GridPositionToTileIndex(x, y)] !== undefined;
    }

    /** Only defined when there is a door at this position: see isDoor. */
    getDoorDestination(x: number, y: number): DoorDestination {
        return this.doors[this.GridPositionToTileIndex(x, y)];
    }

    _getCheckpoints(map: ClientMapData): Checkpoint[] {
        const checkpoints: Checkpoint[] = [];
        map.checkpoints.forEach(function(cp) {
            const area = new Area(cp.x, cp.y, cp.w, cp.h) as Checkpoint;
            area.id = cp.id;
            checkpoints.push(area);
        });
        return checkpoints;
    }

    getCurrentCheckpoint(entity: GridPositioned | null | undefined): Checkpoint | undefined {
        return this.checkpoints.find(function(checkpoint) {
            return checkpoint.contains(entity);
        });
    }
}
