import Area from './area.ts';
import type Entity from './entity.ts';
import type Mob from './mob.ts';
import type World from './world.ts';

/** An area which rewards players with a chest once all of its mobs are dead. */
export default class ChestArea extends Area {
    /** Kinds of the items the chest can contain. */
    readonly items: number[];
    readonly chestX: number;
    readonly chestY: number;

    constructor(id: number, x: number, y: number, width: number, height: number,
                cx: number, cy: number, items: number[], world: World) {
        super(id, x, y, width, height, world);
        this.items = items;
        this.chestX = cx;
        this.chestY = cy;
    }

    contains(entity: Entity): boolean {
        return entity.x >= this.x
            && entity.y >= this.y
            && entity.x < this.x + this.width
            && entity.y < this.y + this.height;
    }

    /** The mob leaves the area until it respawns by itself (see World.spawnStaticEntities). */
    override handleMobDeath(mob: Mob): boolean {
        this.removeFromArea(mob);
        return false;
    }
}
