import * as Messages from './message.ts';

export type EntityType = "player" | "mob" | "npc" | "item";

/** Id, kind and position: the part of the SPAWN state every entity has. */
export type BaseState = [id: number, kind: number, x: number, y: number];
export type EntityState = [...BaseState, ...(string | number)[]];

export default class Entity {
    readonly id: number;
    readonly type: EntityType;
    kind: number;
    x: number;
    y: number;
    /** Id of the zone group the entity is in, once the world placed it. */
    group: string | null = null;
    /** Groups the entity was in before its last change of group and is no longer part of. */
    recentlyLeftGroups: string[] = [];

    constructor(id: string | number, type: EntityType, kind: number, x: number, y: number) {
        this.id = parseInt(String(id));
        this.type = type;
        this.kind = kind;
        this.x = x;
        this.y = y;
    }

    /** Called by the world when the entity is removed from it. */
    destroy(): void {
    }

    protected getBaseState(): BaseState {
        return [this.id, this.kind, this.x, this.y];
    }

    getState(): EntityState {
        return this.getBaseState();
    }

    spawn(): Messages.Spawn {
        return new Messages.Spawn(this);
    }

    despawn(): Messages.Despawn {
        return new Messages.Despawn(this.id);
    }

    setPosition(x: number, y: number): void {
        this.x = x;
        this.y = y;
    }
}
