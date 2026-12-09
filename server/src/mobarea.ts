import Area from './area.ts';
import Mob from './mob.ts';
import { getKindFromString } from "../../shared/src/gametypes.ts";
import type World from './world.ts';

/** A "roaming" area: it holds a fixed number of mobs of one kind and respawns them. */
export default class MobArea extends Area {
    private readonly nb: number;
    private readonly kind: number;

    constructor(id: number, nb: number, kindName: string, x: number, y: number, width: number, height: number, world: World) {
        const kind = getKindFromString(kindName);

        if(kind === undefined) {
            throw new Error("Unknown kind of mob in roaming area " + id + ": " + kindName);
        }
        super(id, x, y, width, height, world);
        this.nb = nb;
        this.kind = kind;
        this.setNumberOfEntities(this.nb);
    }

    spawnMobs(): void {
        for(let i = 0; i < this.nb; i += 1) {
            this.addToArea(this.createMobInsideArea());
        }
    }

    private createMobInsideArea(): Mob {
        const pos = this.getRandomPositionInsideArea();
        const mob = new Mob('1' + this.id + '' + this.kind + '' + this.entities.length, this.kind, pos.x, pos.y);

        mob.onMove(this.world.onMobMoveCallback.bind(this.world));

        return mob;
    }

    /** Takes the dead mob out, and puts it back somewhere in the area after the delay. */
    override handleMobDeath(mob: Mob, respawnDelay: number): boolean {
        this.removeFromArea(mob);

        setTimeout(() => {
            const pos = this.getRandomPositionInsideArea();

            mob.x = pos.x;
            mob.y = pos.y;
            mob.isDead = false;
            this.addToArea(mob);
        }, respawnDelay);
        return true;
    }
}
