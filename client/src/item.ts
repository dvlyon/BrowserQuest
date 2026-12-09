
import Types from '../../shared/src/gametypes.ts';
import Entity from './entity.ts';
import type { EntityId } from './entity.ts';
import type Player from './player.ts';

export type ItemType = "weapon" | "armor" | "object";

export default class Item extends Entity {
    /** Name of the item's kind, e.g. "sword2". */
    itemKind: string;
    type: ItemType;
    wasDropped: boolean;
    lootMessage?: string;
    /** Ids of the players who fought the mob which dropped this item (set by the game client). */
    playersInvolved?: number[];

    constructor(id: EntityId, kind: number, type: ItemType) {
        super(id, kind);

        this.itemKind = Types.getKindAsString(kind)!;
        this.type = type;
        this.wasDropped = false;
    }

    override hasShadow(): boolean {
        return true;
    }

    onLoot(player: Player): void {
        if(this.type === "weapon") {
            player.switchWeapon(this.itemKind);
        }
        else if(this.type === "armor") {
            player.armorloot_callback!(this.itemKind);
        }
    }

    override getSpriteName(): string {
        return "item-"+ this.itemKind;
    }

    getLootMessage(): string | undefined {
        return this.lootMessage;
    }
}
