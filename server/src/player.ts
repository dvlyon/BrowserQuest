import Character from "./character.ts";
import Chest from "./chest.ts";
import Mob from "./mob.ts";
import * as Messages from "./message.ts";
import * as Formulas from "./formulas.ts";
import * as Properties from "./properties.ts";
import { check } from "./format.ts";
import { sanitize } from "./utils.ts";
import log from "./log.ts";
import {
    Entities, Messages as M, getKindAsString, getMessageTypeAsString,
    isArmor, isHealingItem, isItem, isWeapon
} from "../../shared/src/gametypes.ts";
import type { ClientMessage, ServerMessage } from "../../shared/src/protocol.ts";
import type Checkpoint from "./checkpoint.ts";
import type Entity from "./entity.ts";
import type { EntityState } from "./entity.ts";
import type { Message } from "./message.ts";
import type { Position } from "./utils.ts";
import type World from "./world.ts";
import type { WebsocketConnection } from "./ws.ts";

type MoveCallback = (x: number, y: number) => void;
type BroadcastCallback = (message: Message, ignoreSelf: boolean) => void;

/** Idle time after which a player is disconnected, in ms. */
const IDLE_TIMEOUT = 1000 * 60 * 15;

export default class Player extends Character {
    private readonly server: World;
    private readonly connection: WebsocketConnection;

    name = "";
    armor = 0;
    weapon = 0;
    hasEnteredGame = false;
    isDead = false;
    /** Mobs which have a grudge against this player, by id. */
    private haters: Record<number, Mob> = {};
    lastCheckpoint: Checkpoint | null = null;
    private disconnectTimeout: NodeJS.Timeout | undefined;
    private firepotionTimeout: NodeJS.Timeout | null = null;

    private exit_callback: (() => void) | null = null;
    private move_callback: MoveCallback | null = null;
    private lootmove_callback: MoveCallback | null = null;
    private zone_callback: (() => void) | null = null;
    private broadcast_callback: BroadcastCallback | null = null;
    private broadcastzone_callback: BroadcastCallback | null = null;
    private requestpos_callback: (() => Position) | null = null;

    constructor(connection: WebsocketConnection, worldServer: World) {
        super(connection.id, "player", Entities.WARRIOR, 0, 0);

        this.server = worldServer;
        this.connection = connection;

        this.connection.listen((message) => {
            const action = Number(message[0]);

            log.debug("Received: "+message);
            if(!check(message)) {
                this.connection.close("Invalid "+getMessageTypeAsString(action)+" message format: "+message);
                return;
            }

            if(!this.hasEnteredGame && action !== M.HELLO) { // HELLO must be the first message
                this.connection.close("Invalid handshake message: "+message);
                return;
            }
            if(this.hasEnteredGame && !this.isDead && action === M.HELLO) { // HELLO can be sent only once
                this.connection.close("Cannot initiate handshake twice: "+message);
                return;
            }

            this.resetTimeout();
            this.handleMessage(message);
        });

        this.connection.onClose(() => {
            if(this.firepotionTimeout) {
                clearTimeout(this.firepotionTimeout);
            }
            clearTimeout(this.disconnectTimeout);
            this.exit_callback?.();
        });

        this.connection.sendUTF8("go"); // Notify client that the HELLO/WELCOME handshake can start
    }

    private handleMessage(message: ClientMessage): void {
        switch(message[0]) {
            case M.HELLO: {
                const [, rawName, armor, weapon] = message;

                if(!isArmor(armor) || !isWeapon(weapon)) {
                    this.connection.close("Invalid equipment in handshake message: "+message);
                    return;
                }

                const name = sanitize(rawName);

                // If name was cleared by the sanitizer, give a default name.
                // Always ensure that the name is not longer than a maximum length.
                // (also enforced by the maxlength attribute of the name input element).
                this.name = (name === "") ? "lorem ipsum" : name.substring(0, 15);

                this.kind = Entities.WARRIOR;
                this.equipArmor(armor);
                this.equipWeapon(weapon);
                this.updateHitPoints();
                this.updatePosition();

                this.server.addPlayer(this);
                this.server.handlePlayerEnter(this);

                this.send([M.WELCOME, this.id, this.name, this.x, this.y, this.hitPoints]);
                this.hasEnteredGame = true;
                this.isDead = false;
                break;
            }
            case M.WHO: {
                const [, ...ids] = message;

                this.server.pushSpawnsToPlayer(this, ids);
                break;
            }
            case M.ZONE:
                this.zone_callback?.();
                break;
            case M.CHAT: {
                const msg = sanitize(message[1]);

                // Sanitized messages may become empty. No need to broadcast empty chat messages.
                if(msg !== "") {
                    // Enforce maxlength of chat input
                    this.broadcastToZone(new Messages.Chat(this, msg.substring(0, 60)), false);
                }
                break;
            }
            case M.MOVE: {
                const [, x, y] = message;

                if(this.move_callback && this.server.isValidPosition(x, y)) {
                    this.setPosition(x, y);
                    this.clearTarget();

                    this.broadcast(new Messages.Move(this));
                    this.move_callback(this.x, this.y);
                }
                break;
            }
            case M.LOOTMOVE: {
                const [, x, y, itemId] = message;

                if(this.lootmove_callback) {
                    this.setPosition(x, y);

                    const item = this.server.getEntityById(itemId);

                    if(item) {
                        this.clearTarget();

                        this.broadcast(new Messages.LootMove(this, item));
                        this.lootmove_callback(this.x, this.y);
                    }
                }
                break;
            }
            case M.AGGRO:
                if(this.move_callback) {
                    this.server.handleMobHate(message[1], this.id, 5);
                }
                break;
            case M.ATTACK: {
                const target = this.server.getEntityById(message[1]);

                if(target) {
                    this.setTarget(target);
                    this.server.broadcastAttacker(this);
                }
                break;
            }
            case M.HIT: {
                const mob = this.server.getEntityById(message[1]);

                if(mob instanceof Mob) {
                    const dmg = Formulas.dmg(this.weaponLevel, mob.armorLevel);

                    if(dmg > 0) {
                        mob.receiveDamage(dmg);
                        this.server.handleMobHate(mob.id, this.id, dmg);
                        this.server.handleHurtEntity(mob, this, dmg);
                    }
                }
                break;
            }
            case M.HURT: {
                const mob = this.server.getEntityById(message[1]);

                if(mob instanceof Mob && this.hitPoints > 0) {
                    this.hitPoints -= Formulas.dmg(mob.weaponLevel, this.armorLevel);
                    this.server.handleHurtEntity(this);

                    if(this.hitPoints <= 0) {
                        this.isDead = true;
                        if(this.firepotionTimeout) {
                            clearTimeout(this.firepotionTimeout);
                        }
                    }
                }
                break;
            }
            case M.LOOT: {
                const item = this.server.getEntityById(message[1]);

                if(item && isItem(item.kind)) {
                    this.loot(item);
                }
                break;
            }
            case M.TELEPORT: {
                const [, x, y] = message;

                if(this.server.isValidPosition(x, y)) {
                    this.setPosition(x, y);
                    this.clearTarget();

                    this.broadcast(new Messages.Teleport(this));

                    this.server.handlePlayerVanish(this);
                    this.server.pushRelevantEntityListTo(this);
                }
                break;
            }
            case M.OPEN: {
                const chest = this.server.getEntityById(message[1]);

                if(chest instanceof Chest) {
                    this.server.handleOpenedChest(chest);
                }
                break;
            }
            case M.CHECK: {
                const checkpoint = this.server.map.getCheckpoint(message[1]);

                if(checkpoint) {
                    this.lastCheckpoint = checkpoint;
                }
                break;
            }
        }
    }

    /** Takes an item off the ground and applies its effect. */
    private loot(item: Entity): void {
        const kind = item.kind;

        this.broadcast(item.despawn());
        this.server.removeEntity(item);

        if(kind === Entities.FIREPOTION) {
            this.updateHitPoints();
            this.broadcast(this.equip(Entities.FIREFOX));
            this.firepotionTimeout = setTimeout(() => {
                this.broadcast(this.equip(this.armor)); // return to normal after 15 sec
                this.firepotionTimeout = null;
            }, 15000);
            this.send(new Messages.HitPoints(this.maxHitPoints).serialize());
        } else if(isHealingItem(kind)) {
            const amount = (kind === Entities.FLASK) ? 40 : 100; // a flask or a burger

            if(!this.hasFullHealth()) {
                this.regenHealthBy(amount);
                this.server.pushToPlayer(this, this.health());
            }
        } else if(isArmor(kind) || isWeapon(kind)) {
            this.equipItem(item);
            this.broadcast(this.equip(kind));
        }
    }

    /** Called by the world when the player is removed from it. */
    override destroy(): void {
        this.forEachAttacker((mob) => {
            mob.clearTarget();
        });
        this.attackers = {};

        this.forEachHater((mob) => {
            mob.forgetPlayer(this.id);
        });
        this.haters = {};
    }

    override getState(): EntityState {
        const state: EntityState = [...this.getBaseState(), this.name, this.orientation, this.armor, this.weapon];

        if(this.target) {
            state.push(this.target);
        }
        return state;
    }

    send(message: ServerMessage): void {
        this.connection.send(message);
    }

    /** Sends a message to the players around this one. */
    broadcast(message: Message, ignoreSelf = true): void {
        this.broadcast_callback?.(message, ignoreSelf);
    }

    /** Sends a message to the players in the same zone as this one. */
    broadcastToZone(message: Message, ignoreSelf = true): void {
        this.broadcastzone_callback?.(message, ignoreSelf);
    }

    onExit(callback: () => void): void {
        this.exit_callback = callback;
    }

    onMove(callback: MoveCallback): void {
        this.move_callback = callback;
    }

    onLootMove(callback: MoveCallback): void {
        this.lootmove_callback = callback;
    }

    onZone(callback: () => void): void {
        this.zone_callback = callback;
    }

    onBroadcast(callback: BroadcastCallback): void {
        this.broadcast_callback = callback;
    }

    onBroadcastToZone(callback: BroadcastCallback): void {
        this.broadcastzone_callback = callback;
    }

    equip(itemKind: number): Messages.EquipItem {
        return new Messages.EquipItem(this, itemKind);
    }

    addHater(mob: Mob): void {
        if(!(mob.id in this.haters)) {
            this.haters[mob.id] = mob;
        }
    }

    removeHater(mob: Mob): void {
        delete this.haters[mob.id];
    }

    private forEachHater(callback: (mob: Mob) => void): void {
        for(const mob of Object.values(this.haters)) {
            callback(mob);
        }
    }

    private equipArmor(kind: number): void {
        this.armor = kind;
        this.armorLevel = Properties.getArmorLevel(kind);
    }

    private equipWeapon(kind: number): void {
        this.weapon = kind;
        this.weaponLevel = Properties.getWeaponLevel(kind);
    }

    private equipItem(item: Entity): void {
        log.debug(this.name + " equips " + getKindAsString(item.kind));

        if(isArmor(item.kind)) {
            this.equipArmor(item.kind);
            this.updateHitPoints();
            this.send(new Messages.HitPoints(this.maxHitPoints).serialize());
        } else if(isWeapon(item.kind)) {
            this.equipWeapon(item.kind);
        }
    }

    private updateHitPoints(): void {
        this.resetHitPoints(Formulas.hp(this.armorLevel));
    }

    private updatePosition(): void {
        if(this.requestpos_callback) {
            const pos = this.requestpos_callback();

            this.setPosition(pos.x, pos.y);
        }
    }

    onRequestPosition(callback: () => Position): void {
        this.requestpos_callback = callback;
    }

    private resetTimeout(): void {
        clearTimeout(this.disconnectTimeout);
        this.disconnectTimeout = setTimeout(() => this.timeout(), IDLE_TIMEOUT);
    }

    private timeout(): void {
        this.connection.sendUTF8("timeout");
        this.connection.close("Player was idle for too long");
    }
}
