/**
 * Messages sent by the server. Each class captures what it needs when it is
 * created and produces the wire format (see shared/src/protocol.ts) on serialize().
 */
import { Messages as M } from "../../shared/src/gametypes.ts";
import type * as Protocol from "../../shared/src/protocol.ts";
import type Entity from "./entity.ts";
import type Item from "./item.ts";
import type Mob from "./mob.ts";

export interface Message {
    serialize(): Protocol.ServerMessage;
}

export class Spawn implements Message {
    private readonly entity: Entity;

    constructor(entity: Entity) {
        this.entity = entity;
    }

    serialize(): Protocol.SpawnMessage {
        return [M.SPAWN, ...this.entity.getState()];
    }
}

export class Despawn implements Message {
    private readonly entityId: number;

    constructor(entityId: number) {
        this.entityId = entityId;
    }

    serialize(): Protocol.DespawnMessage {
        return [M.DESPAWN, this.entityId];
    }
}

export class Move implements Message {
    private readonly entity: Entity;

    constructor(entity: Entity) {
        this.entity = entity;
    }

    serialize(): Protocol.MoveMessage {
        return [M.MOVE, this.entity.id, this.entity.x, this.entity.y];
    }
}

export class LootMove implements Message {
    private readonly entity: Entity;
    private readonly item: Entity;

    constructor(entity: Entity, item: Entity) {
        this.entity = entity;
        this.item = item;
    }

    serialize(): Protocol.LootMoveMessage {
        return [M.LOOTMOVE, this.entity.id, this.item.id];
    }
}

export class Attack implements Message {
    private readonly attackerId: number;
    private readonly targetId: number | null;

    constructor(attackerId: number, targetId: number | null) {
        this.attackerId = attackerId;
        this.targetId = targetId;
    }

    serialize(): Protocol.AttackMessage {
        return [M.ATTACK, this.attackerId, this.targetId];
    }
}

export class Health implements Message {
    private readonly points: number;
    private readonly isRegen: boolean;

    constructor(points: number, isRegen: boolean) {
        this.points = points;
        this.isRegen = isRegen;
    }

    serialize(): Protocol.HealthMessage {
        return this.isRegen ? [M.HEALTH, this.points, 1] : [M.HEALTH, this.points];
    }
}

export class HitPoints implements Message {
    private readonly maxHitPoints: number;

    constructor(maxHitPoints: number) {
        this.maxHitPoints = maxHitPoints;
    }

    serialize(): Protocol.HitPointsMessage {
        return [M.HP, this.maxHitPoints];
    }
}

export class EquipItem implements Message {
    private readonly playerId: number;
    private readonly itemKind: number;

    constructor(player: Entity, itemKind: number) {
        this.playerId = player.id;
        this.itemKind = itemKind;
    }

    serialize(): Protocol.EquipMessage {
        return [M.EQUIP, this.playerId, this.itemKind];
    }
}

export class Drop implements Message {
    private readonly mob: Mob;
    private readonly item: Item;

    constructor(mob: Mob, item: Item) {
        this.mob = mob;
        this.item = item;
    }

    serialize(): Protocol.DropMessage {
        return [M.DROP, this.mob.id, this.item.id, this.item.kind, this.mob.hatelist.map((hated) => hated.id)];
    }
}

export class Chat implements Message {
    private readonly playerId: number;
    private readonly message: string;

    constructor(player: Entity, message: string) {
        this.playerId = player.id;
        this.message = message;
    }

    serialize(): Protocol.ChatMessage {
        return [M.CHAT, this.playerId, this.message];
    }
}

export class Teleport implements Message {
    private readonly entity: Entity;

    constructor(entity: Entity) {
        this.entity = entity;
    }

    serialize(): Protocol.TeleportMessage {
        return [M.TELEPORT, this.entity.id, this.entity.x, this.entity.y];
    }
}

export class Damage implements Message {
    private readonly entity: Entity;
    private readonly points: number;

    constructor(entity: Entity, points: number) {
        this.entity = entity;
        this.points = points;
    }

    serialize(): Protocol.DamageMessage {
        return [M.DAMAGE, this.entity.id, this.points];
    }
}

export class Population implements Message {
    private readonly world: number;
    private readonly total: number | undefined;

    constructor(world: number, total?: number) {
        this.world = world;
        this.total = total;
    }

    serialize(): Protocol.PopulationMessage {
        // An undefined total is serialized as null, as it always was: the client
        // then keeps showing the last total it was told about.
        return [M.POPULATION, this.world, this.total];
    }
}

export class Kill implements Message {
    private readonly mob: Entity;

    constructor(mob: Entity) {
        this.mob = mob;
    }

    serialize(): Protocol.KillMessage {
        return [M.KILL, this.mob.kind];
    }
}

export class Achievement implements Message {
    private readonly id: number;

    constructor(id: number) {
        this.id = id;
    }

    serialize(): Protocol.AchievementMessage {
        return [M.ACHIEVEMENT, this.id];
    }
}

export class List implements Message {
    private readonly ids: number[];

    constructor(ids: number[]) {
        this.ids = ids;
    }

    serialize(): Protocol.ListMessage {
        return [M.LIST, ...this.ids];
    }
}

export class Destroy implements Message {
    private readonly entity: Entity;

    constructor(entity: Entity) {
        this.entity = entity;
    }

    serialize(): Protocol.DestroyMessage {
        return [M.DESTROY, this.entity.id];
    }
}

export class Blink implements Message {
    private readonly item: Entity;

    constructor(item: Entity) {
        this.item = item;
    }

    serialize(): Protocol.BlinkMessage {
        return [M.BLINK, this.item.id];
    }
}
