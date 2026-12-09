import Entity from "./entity.ts";
import type { EntityState, EntityType } from "./entity.ts";
import * as Messages from "./message.ts";
import { randomOrientation } from "./utils.ts";
import log from "./log.ts";
import type { Orientation } from "../../shared/src/gametypes.ts";
import type Mob from "./mob.ts";

/** An entity which fights: a player or a mob. */
export default class Character extends Entity {
    orientation: Orientation;
    /** Mobs currently attacking this character, by id. */
    attackers: Record<number, Mob> = {};
    /** Id of the entity this character is attacking. */
    target: number | null = null;
    hitPoints = 0;
    maxHitPoints = 0;
    armorLevel = 0;
    weaponLevel = 0;

    constructor(id: string | number, type: EntityType, kind: number, x: number, y: number) {
        super(id, type, kind, x, y);
        this.orientation = randomOrientation();
    }

    override getState(): EntityState {
        const state: EntityState = [...this.getBaseState(), this.orientation];

        if(this.target) {
            state.push(this.target);
        }
        return state;
    }

    resetHitPoints(maxHitPoints: number): void {
        this.maxHitPoints = maxHitPoints;
        this.hitPoints = this.maxHitPoints;
    }

    regenHealthBy(value: number): void {
        const hp = this.hitPoints;
        const max = this.maxHitPoints;

        if(hp < max) {
            this.hitPoints = Math.min(hp + value, max);
        }
    }

    hasFullHealth(): boolean {
        return this.hitPoints === this.maxHitPoints;
    }

    setTarget(entity: Entity): void {
        this.target = entity.id;
    }

    clearTarget(): void {
        this.target = null;
    }

    hasTarget(): boolean {
        return this.target !== null;
    }

    attack(): Messages.Attack {
        return new Messages.Attack(this.id, this.target);
    }

    health(): Messages.Health {
        return new Messages.Health(this.hitPoints, false);
    }

    regen(): Messages.Health {
        return new Messages.Health(this.hitPoints, true);
    }

    addAttacker(mob: Mob): void {
        this.attackers[mob.id] = mob;
    }

    removeAttacker(mob: Mob): void {
        if(mob.id in this.attackers) {
            delete this.attackers[mob.id];
            log.debug(this.id +" REMOVED ATTACKER "+ mob.id);
        }
    }

    forEachAttacker(callback: (mob: Mob) => void): void {
        for(const id in this.attackers) {
            callback(this.attackers[id]!);
        }
    }
}
