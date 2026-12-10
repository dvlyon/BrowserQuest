import Character from "./character.ts";
import * as Messages from "./message.ts";
import * as Properties from "./properties.ts";
import { distanceTo } from "./utils.ts";
import { getMobTiming } from "../../shared/src/mobtimings.ts";
// Types only: the area modules depend on this one at run time.
import type Area from "./area.ts";
import type Item from "./item.ts";

export interface Hate {
    /** Id of the hated player. */
    id: number;
    hate: number;
}

export default class Mob extends Character {
    readonly spawningX: number;
    readonly spawningY: number;
    /** Players this mob has a grudge against, and how much. */
    hatelist: Hate[] = [];
    isDead = false;
    /** The area the mob lives in, if any. */
    area: Area | null = null;
    /** Time to walk one tile, in ms. */
    readonly moveSpeed: number;
    /** Time between two hits, in ms. */
    readonly attackRate: number;
    /** How close a player has to come for the mob to go after it, in tiles; 0 if it only fights back. */
    readonly aggroRange: number;
    /** When the mob can next hit its target, as a performance.now() time. */
    private nextAttackAt = 0;
    private returnTimeout: NodeJS.Timeout | null = null;
    private respawn_callback: (() => void) | null = null;
    private move_callback: ((mob: Mob) => void) | null = null;

    constructor(id: string | number, kind: number, x: number, y: number) {
        super(id, "mob", kind, x, y);

        this.updateHitPoints();
        this.spawningX = x;
        this.spawningY = y;
        this.armorLevel = Properties.getArmorLevel(this.kind);
        this.weaponLevel = Properties.getWeaponLevel(this.kind);

        this.aggroRange = Properties.getAggroRange(this.kind);

        const timing = getMobTiming(this.kind);
        this.moveSpeed = timing.moveSpeed;
        this.attackRate = timing.attackRate;
    }

    /** Whether the mob goes after a player it has nothing against yet, standing at (x, y). */
    noticesPlayerAt(x: number, y: number): boolean {
        return this.aggroRange > 0 && !this.isDead && this.target === null
            && distanceTo(this.x, this.y, x, y) <= this.aggroRange;
    }

    canAttack(now: number): boolean {
        return !this.isDead && this.target !== null && now >= this.nextAttackAt;
    }

    /** The mob just hit: it waits before hitting again. */
    restAfterAttack(now: number): void {
        this.nextAttackAt = now + this.attackRate;
    }

    /** The mob has to walk `steps` tiles before it can hit. */
    delayAttackByWalk(steps: number, now: number): void {
        this.nextAttackAt = Math.max(this.nextAttackAt, now + steps * this.moveSpeed);
    }

    override destroy(): void {
        this.isDead = true;
        this.hatelist = [];
        this.clearTarget();
        this.updateHitPoints();
        this.resetPosition();

        this.handleRespawn();
    }

    receiveDamage(points: number): void {
        this.hitPoints -= points;
    }

    hates(playerId: number): boolean {
        return this.hatelist.some((hated) => hated.id === playerId);
    }

    increaseHateFor(playerId: number, points: number): void {
        const hated = this.hatelist.find((entry) => entry.id === playerId);

        if(hated) {
            hated.hate += points;
        } else {
            this.hatelist.push({ id: playerId, hate: points });
        }

        if(this.returnTimeout) {
            // Prevent the mob from returning to its spawning position
            // since it has aggroed a new player
            clearTimeout(this.returnTimeout);
            this.returnTimeout = null;
        }
    }

    /**
     * Id of the player the mob hates the most, or of the one at the given rank
     * (1 being the most hated). Undefined when the mob hates nobody.
     */
    getHatedPlayerId(hateRank?: number): number | undefined {
        // Stable sort by increasing hate: the most hated player comes last.
        const sorted = this.hatelist.slice().sort((a, b) => a.hate - b.hate);
        const size = sorted.length;
        const i = (hateRank && hateRank <= size) ? size - hateRank : size - 1;

        return sorted[i]?.id;
    }

    forgetPlayer(playerId: number, duration?: number): void {
        this.hatelist = this.hatelist.filter((hated) => hated.id !== playerId);

        if(this.hatelist.length === 0) {
            this.returnToSpawningPosition(duration);
        }
    }

    forgetEveryone(): void {
        this.hatelist = [];
        this.returnToSpawningPosition(1);
    }

    drop(item: Item): Messages.Drop {
        return new Messages.Drop(this, item);
    }

    private handleRespawn(): void {
        const delay = 30000;

        if(this.area && this.area.handleMobDeath(this, delay)) {
            // The area brings the mob back itself.
            return;
        }
        setTimeout(() => {
            this.respawn_callback?.();
        }, delay);
    }

    onRespawn(callback: () => void): void {
        this.respawn_callback = callback;
    }

    resetPosition(): void {
        this.setPosition(this.spawningX, this.spawningY);
    }

    returnToSpawningPosition(waitDuration?: number): void {
        const delay = waitDuration || 4000;

        this.clearTarget();

        this.returnTimeout = setTimeout(() => {
            this.resetPosition();
            this.move(this.x, this.y);
        }, delay);
    }

    onMove(callback: (mob: Mob) => void): void {
        this.move_callback = callback;
    }

    move(x: number, y: number): void {
        this.setPosition(x, y);
        this.move_callback?.(this);
    }

    updateHitPoints(): void {
        this.resetHitPoints(Properties.getHitPoints(this.kind));
    }

    distanceToSpawningPoint(x: number, y: number): number {
        return distanceTo(x, y, this.spawningX, this.spawningY);
    }
}
