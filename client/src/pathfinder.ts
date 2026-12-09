
import AStar from './lib/astar.ts';
import type { Grid, Path, Point } from './lib/astar.ts';
import type { GridPositioned } from './camera.ts';

/** What the pathfinder needs to know about an entity to let paths go through it. */
export interface IgnorableEntity extends GridPositioned {
    nextGridX: number;
    nextGridY: number;
    isMoving(): boolean;
}

export default class Pathfinder {
    width: number;
    height: number;
    /** The grid of the last path search. */
    grid: Grid | null;
    blankGrid: Grid;
    ignored: IgnorableEntity[];

    constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
        this.grid = null;
        this.blankGrid = [];
        this.initBlankGrid_();
        this.ignored = [];
    }

    initBlankGrid_(): void {
        for(let i=0; i < this.height; i += 1) {
            this.blankGrid[i] = [];
            for(let j=0; j < this.width; j += 1) {
                this.blankGrid[i][j] = 0;
            }
        }
    }

    findPath(grid: Grid, entity: GridPositioned, x: number, y: number, findIncomplete?: boolean): Path {
        const start: Point = [entity.gridX, entity.gridY],
    		end: Point = [x, y];
        let path: Path;

        this.grid = grid;
    	this.applyIgnoreList_(true);
        path = AStar(this.grid, start, end);

        if(path.length === 0 && findIncomplete === true) {
            // If no path was found, try and find an incomplete one
            // to at least get closer to destination.
            path = this.findIncompletePath_(start, end);
        }

        return path;
    }

    /**
     * Finds a path which leads the closest possible to an unreachable x, y position.
     *
     * Whenever A* returns an empty path, it means that the destination tile is unreachable.
     * We would like the entities to move the closest possible to it though, instead of
     * staying where they are without moving at all. That's why we have this function which
     * returns an incomplete path to the chosen destination.
     *
     * @private
     * @returns {Array} The incomplete path towards the end position
     */
    findIncompletePath_(start: Point, end: Point): Path {
        let x: number, y: number,
            incomplete: Path = [];

        const perfect = AStar(this.blankGrid, start, end);

        for(let i=perfect.length-1; i > 0; i -= 1) {
            x = perfect[i][0];
            y = perfect[i][1];

            if(this.grid![y][x] === 0) {
                incomplete = AStar(this.grid!, start, [x, y]);
                break;
            }
        }
        return incomplete;
    }

    /**
     * Removes colliding tiles corresponding to the given entity's position in the pathing grid.
     */
    ignoreEntity(entity: IgnorableEntity | null | undefined): void {
        if(entity) {
            this.ignored.push(entity);
        }
    }

    applyIgnoreList_(ignored: boolean): void {
        let x: number, y: number;

        this.ignored.forEach((entity) => {
            x = entity.isMoving() ? entity.nextGridX : entity.gridX;
            y = entity.isMoving() ? entity.nextGridY : entity.gridY;

            if(x >= 0 && y >= 0) {
                this.grid![y][x] = ignored ? 0 : 1;
            }
        });
    }

    clearIgnoreList(): void {
        this.applyIgnoreList_(false);
        this.ignored = [];
    }
}
