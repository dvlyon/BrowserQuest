
/**
 * The grids of the map: which cells cannot be walked through, and which entities and items are in each cell.
 * Owns the four grids, the registration of entity positions in them, and the lookups by position.
 */
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import Item from './item.ts';
import Mob from './mob.ts';
import Npc from './npc.ts';
import Player from './player.ts';
import Character from './character.ts';
import Chest from './chest.ts';
import type Game from './game.ts';
import type Entity from './entity.ts';

/** For each cell of the map (indexed [y][x]), the entities of that cell by id. */
export type EntityGrid<T extends Entity = Entity> = Record<string, T>[][];

class EntityGrids {
    game: Game;

    entityGrid: EntityGrid | null = null;
    /** For each cell of the map (indexed [y][x]), 1 when it cannot be walked through. */
    pathingGrid: number[][] | null = null;
    renderingGrid: EntityGrid | null = null;
    itemGrid: EntityGrid<Item> | null = null;

    constructor(game: Game) {
        this.game = game;
    }

    initPathingGrid(): void {
        this.pathingGrid = [];
        for(let i=0; i < this.game.map.height; i += 1) {
            this.pathingGrid[i] = [];
            for(let j=0; j < this.game.map.width; j += 1) {
                this.pathingGrid[i][j] = this.game.map.grid![i][j];
            }
        }
        log.info("Initialized the pathing grid with static colliding cells.");
    }

    initEntityGrid(): void {
        this.entityGrid = [];
        for(let i=0; i < this.game.map.height; i += 1) {
            this.entityGrid[i] = [];
            for(let j=0; j < this.game.map.width; j += 1) {
                this.entityGrid[i][j] = {};
            }
        }
        log.info("Initialized the entity grid.");
    }

    initRenderingGrid(): void {
        this.renderingGrid = [];
        for(let i=0; i < this.game.map.height; i += 1) {
            this.renderingGrid[i] = [];
            for(let j=0; j < this.game.map.width; j += 1) {
                this.renderingGrid[i][j] = {};
            }
        }
        log.info("Initialized the rendering grid.");
    }

    initItemGrid(): void {
        this.itemGrid = [];
        for(let i=0; i < this.game.map.height; i += 1) {
            this.itemGrid[i] = [];
            for(let j=0; j < this.game.map.width; j += 1) {
                this.itemGrid[i][j] = {};
            }
        }
        log.info("Initialized the item grid.");
    }

    addToRenderingGrid(entity: Entity, x: number, y: number): void {
        if(!this.game.map.isOutOfBounds(x, y)) {
            this.renderingGrid![y][x][entity.id] = entity;
        }
    }

    removeFromRenderingGrid(entity: Entity | null, x: number, y: number): void {
        if(entity && this.renderingGrid![y][x] && entity.id in this.renderingGrid![y][x]) {
            delete this.renderingGrid![y][x][entity.id];
        }
    }

    removeFromEntityGrid(entity: Entity, x: number, y: number): void {
        if(this.entityGrid![y][x][entity.id]) {
            delete this.entityGrid![y][x][entity.id];
        }
    }
    
    removeFromItemGrid(item: Item | null, x: number, y: number): void {
        if(item && this.itemGrid![y][x][item.id]) {
            delete this.itemGrid![y][x][item.id];
        }
    }

    removeFromPathingGrid(x: number, y: number): void {
        this.pathingGrid![y][x] = 0;
    }

    /**
     * Registers the entity at two adjacent positions on the grid at the same time.
     * This situation is temporary and should only occur when the entity is moving.
     * This is useful for the hit testing algorithm used when hovering entities with the mouse cursor.
     *
     * @param {Entity} entity The moving entity
     */
    registerEntityDualPosition(entity: Character | null): void {
        if(entity) {
            this.entityGrid![entity.gridY][entity.gridX][entity.id] = entity;
        
            this.addToRenderingGrid(entity, entity.gridX, entity.gridY);
        
            if(entity.nextGridX >= 0 && entity.nextGridY >= 0) {
                this.entityGrid![entity.nextGridY][entity.nextGridX][entity.id] = entity;
                if(!(entity instanceof Player)) {
                    this.pathingGrid![entity.nextGridY][entity.nextGridX] = 1;
                }
            }
        }
    }

    /**
     * Clears the position(s) of this entity in the entity grid.
     *
     * @param {Entity} entity The moving entity
     */
    unregisterEntityPosition(entity: Entity | null): void {
        if(entity) {
            this.removeFromEntityGrid(entity, entity.gridX, entity.gridY);
            this.removeFromPathingGrid(entity.gridX, entity.gridY);
        
            this.removeFromRenderingGrid(entity, entity.gridX, entity.gridY);
        
            // Only characters have a next position: for other entities it is undefined, and the test is false.
            const { nextGridX, nextGridY } = entity as Character;
            if(nextGridX >= 0 && nextGridY >= 0) {
                this.removeFromEntityGrid(entity, nextGridX, nextGridY);
                this.removeFromPathingGrid(nextGridX, nextGridY);
            }
        }
    }

    registerEntityPosition(entity: Entity): void {
        const x = entity.gridX,
            y = entity.gridY;
    
        if(entity) {
            if(entity instanceof Character || entity instanceof Chest) {
                this.entityGrid![y][x][entity.id] = entity;
                if(!(entity instanceof Player)) {
                    this.pathingGrid![y][x] = 1;
                }
            }
            if(entity instanceof Item) {
                this.itemGrid![y][x][entity.id] = entity;
            }
        
            this.addToRenderingGrid(entity, x, y);
        }
    }

    /**
     * Returns the entity located at the given position on the world grid.
     * @returns {Entity} the entity located at (x, y) or null if there is none.
     */
    getEntityAt(x: number, y: number): Entity | null {
        if(this.game.map.isOutOfBounds(x, y) || !this.entityGrid) {
            return null;
        }
        
        const entities = this.entityGrid[y][x];
        let entity: Entity | null = null;
        if(Object.keys(entities).length > 0) {
            entity = entities[Object.keys(entities)[0]];
        } else {
            entity = this.getItemAt(x, y);
        }
        return entity;
    }

    getMobAt(x: number, y: number): Mob | null {
        const entity = this.getEntityAt(x, y);
        if(entity && (entity instanceof Mob)) {
            return entity;
        }
        return null;
    }

    getNpcAt(x: number, y: number): Npc | null {
        const entity = this.getEntityAt(x, y);
        if(entity && (entity instanceof Npc)) {
            return entity;
        }
        return null;
    }

    getChestAt(x: number, y: number): Chest | null {
        const entity = this.getEntityAt(x, y);
        if(entity && (entity instanceof Chest)) {
            return entity;
        }
        return null;
    }

    getItemAt(x: number, y: number): Item | null {
        if(this.game.map.isOutOfBounds(x, y) || !this.itemGrid) {
            return null;
        }
        const items = this.itemGrid[y][x];
        let item: Item | null = null;

        if(Object.keys(items).length > 0) {
            // If there are potions/burgers stacked with equipment items on the same tile, always get expendable items first.
            for(const id of Object.keys(items)) {
                const i = items[id];
                if(Types.isExpendableItem(i.kind)) {
                    item = i;
                };
            }

            // Else, get the first item of the stack
            if(!item) {
                item = items[Object.keys(items)[0]];
            }
        }
        return item;
    }

    /**
     * Returns true if an entity is located at the given position on the world grid.
     * @returns {Boolean} Whether an entity is at (x, y).
     */
    isEntityAt(x: number, y: number): boolean {
        return this.getEntityAt(x, y) !== null;
    }

    isMobAt(x: number, y: number): boolean {
        return this.getMobAt(x, y) !== null;
    }

    isItemAt(x: number, y: number): boolean {
        return this.getItemAt(x, y) !== null;
    }

    isNpcAt(x: number, y: number): boolean {
        return this.getNpcAt(x, y) !== null;
    }

    isChestAt(x: number, y: number): boolean {
        return this.getChestAt(x, y) !== null;
    }

    forEachEntityAround(x: number, y: number, r: number, callback: (entity: Entity) => void): void {
        for(let i = x-r, max_i = x+r; i <= max_i; i += 1) {
            for(let j = y-r, max_j = y+r; j <= max_j; j += 1) {
                if(!this.game.map.isOutOfBounds(i, j)) {
                    const entities = this.renderingGrid![j][i];
                    for(const id of Object.keys(entities)) {
                        const entity = entities[id];

                        if(entity) { // not removed by a previous callback
                            callback(entity);
                        }
                    }
                }
            }
        }
    }
}

export default EntityGrids;
