import { random } from './utils.ts';
import type { Position } from './utils.ts';
// Types only: mob.ts and world.ts depend on the area modules at run time.
import type Mob from './mob.ts';
import type World from './world.ts';

/** A rectangle of the map with the mobs which live in it. */
export default class Area {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    protected readonly world: World;
    entities: Mob[] = [];
    private nbEntities = 0;
    private hasCompletelyRespawned = true;
    private empty_callback: (() => void) | null = null;

    constructor(id: number, x: number, y: number, width: number, height: number, world: World) {
        this.id = id;
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
        this.world = world;
    }

    protected getRandomPositionInsideArea(): Position {
        for(;;) {
            const pos = {
                x: this.x + random(this.width + 1),
                y: this.y + random(this.height + 1)
            };

            if(this.world.isValidPosition(pos.x, pos.y)) {
                return pos;
            }
        }
    }

    removeFromArea(mob: Mob): void {
        const i = this.entities.findIndex((entity) => entity.id === mob.id);

        if(i !== -1) {
            this.entities.splice(i, 1);
        }

        if(this.isEmpty() && this.hasCompletelyRespawned && this.empty_callback) {
            this.hasCompletelyRespawned = false;
            this.empty_callback();
        }
    }

    addToArea(mob: Mob): void {
        this.entities.push(mob);
        mob.area = this;
        this.world.addMob(mob);

        if(this.isFull()) {
            this.hasCompletelyRespawned = true;
        }
    }

    setNumberOfEntities(nb: number): void {
        this.nbEntities = nb;
    }

    isEmpty(): boolean {
        return !this.entities.some((entity) => !entity.isDead);
    }

    isFull(): boolean {
        return !this.isEmpty() && (this.nbEntities === this.entities.length);
    }

    onEmpty(callback: () => void): void {
        this.empty_callback = callback;
    }

    /**
     * Called when one of the mobs of the area died. Returns true when the area
     * takes care of bringing the mob back.
     */
    handleMobDeath(_mob: Mob, _respawnDelay: number): boolean {
        return false;
    }
}
