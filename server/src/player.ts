import Character from "./character.ts";
import Chest from "./chest.ts";
import Item from "./item.ts";
import Mob from "./mob.ts";
import Npc from "./npc.ts";
import { achievementsForTile, completedCounts, countKill, GOALS, isInCave } from "./achievements.ts";
import { Achievements } from "../../shared/src/achievements.ts";
import * as Messages from "./message.ts";
import * as Formulas from "./formulas.ts";
import * as Properties from "./properties.ts";
import { check } from "./format.ts";
import Travel from "./travel.ts";
import { MAX_TOKEN_LENGTH } from "./characters.ts";
import { distanceTo, sanitize } from "./utils.ts";
import log from "./log.ts";
import {
    Entities, Messages as M, getKindAsString, getMessageTypeAsString,
    isArmor, isHealingItem, isItem, isWeapon
} from "../../shared/src/gametypes.ts";
import type { ClientMessage, ServerMessage } from "../../shared/src/protocol.ts";
import type CharacterStore from "./characters.ts";
import { Budget } from "./ratelimit.ts";
import type { WindowLimiter } from "./ratelimit.ts";
import type { Character as StoredCharacter } from "./characters.ts";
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
/** How long a new connection gets to say HELLO, in ms. The client does as soon as it is told to. */
const HANDSHAKE_TIMEOUT = 1000 * 10;

/** Shortest time between two hits, in ms. The client waits 800 ms. */
const HIT_INTERVAL = 600;
/**
 * How far a mob can be from the player hitting it, in tiles. They stand next
 * to each other; the margin is for a mob the server just moved.
 */
const HIT_RANGE = 3;
/** How far an item can be from the player picking it up: the player stands on it. */
const LOOT_RANGE = 1;
/** How far a chest can be from the player opening it: the player stands next to it. */
const OPEN_RANGE = 2;
/** How far a non-player character can be from the player talking to it: the player stands next to it. */
const TALK_RANGE = 2;
/**
 * How far a checkpoint can be from the walk of the player reporting it, in
 * tiles. The player walks through it; the margin is for the detours of its
 * real path, which the server does not know.
 */
const CHECKPOINT_RANGE = 4;
/**
 * How many tiles the server looks at to find the ways of one player: this
 * many at once, and this many more each second. A walk across open ground
 * costs a few dozen; the longest detours of the map cost 15,000, and take the
 * player half a minute to walk. Only a client which asks for such detours
 * many times a second, which a player cannot, runs out and is refused.
 */
const PATH_SEARCH_BURST = 100000;
const PATH_SEARCH_PER_SECOND = 50000;

export default class Player extends Character {
    private readonly server: World;
    private readonly connection: WebsocketConnection;
    private readonly characters: CharacterStore;
    /** Counts the characters each address creates. */
    private readonly newCharacters: WindowLimiter;
    /** What is kept of this player between two visits, once it has said HELLO. */
    private stored: StoredCharacter | null = null;
    /** Whether the same character started playing on another connection, which now owns it. */
    private isReplaced = false;
    private readonly endSession = (): void => {
        // What it did since it was last written down is for the connection which takes over.
        this.save();
        this.isReplaced = true;
        this.connection.close("Character " + this.name + " is now played on another connection");
    };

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
    /** Mobs cannot hurt the player while a firepotion lasts. */
    isInvincible = false;
    /** Where the player is walking, to check what it asks for against where it can be. */
    private readonly travel = new Travel();
    /** Bounds the work the player can make the server do to find its ways. */
    private readonly pathSearches = new Budget(PATH_SEARCH_BURST, PATH_SEARCH_PER_SECOND, performance.now());
    private lastHitAt = -Infinity;

    private exit_callback: (() => void) | null = null;
    private move_callback: MoveCallback | null = null;
    private lootmove_callback: MoveCallback | null = null;
    private zone_callback: (() => void) | null = null;
    private broadcast_callback: BroadcastCallback | null = null;
    private broadcastzone_callback: BroadcastCallback | null = null;
    private requestpos_callback: (() => Position) | null = null;

    constructor(connection: WebsocketConnection, worldServer: World, characters: CharacterStore, newCharacters: WindowLimiter) {
        super(connection.id, "player", Entities.WARRIOR, 0, 0);

        this.server = worldServer;
        this.connection = connection;
        this.characters = characters;
        this.newCharacters = newCharacters;

        this.connection.listen((message) => {
            const action = Number(message[0]);

            log.debug("Received: "+message);
            if(!check(message)) {
                this.connection.close("Invalid "+getMessageTypeAsString(action)+" message format: "+message);
                return;
            }

            // HELLO must be the first message, unless the connection is only there to ask about a character.
            if(!this.hasEnteredGame && action !== M.HELLO && action !== M.CHARACTER) {
                this.connection.close("Invalid handshake message: "+message);
                return;
            }
            if(this.hasEnteredGame && action === M.CHARACTER) {
                this.connection.close("Cannot ask about a character once in the game: "+message);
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
            this.stopFirepotion();
            clearTimeout(this.disconnectTimeout);
            // The counts towards achievements are only written down now and then.
            this.save();
            if(this.stored) {
                this.characters.endSession(this.stored.id, this.endSession);
            }
            this.exit_callback?.();
        });

        // A connection which says nothing would otherwise stay open for nothing.
        this.disconnectTimeout = setTimeout(() => {
            this.connection.close("No handshake message in time");
        }, HANDSHAKE_TIMEOUT);

        this.connection.sendUTF8("go"); // Notify client that the HELLO/WELCOME handshake can start
    }

    private handleMessage(message: ClientMessage): void {
        switch(message[0]) {
            case M.HELLO: {
                const [, rawName, token] = message;
                let newToken = "";

                if(token.length > MAX_TOKEN_LENGTH) {
                    this.connection.close("Invalid token in handshake message");
                    return;
                }

                // A player which died says HELLO again, and stays who it was.
                if(!this.stored) {
                    let stored = this.characters.find(token);

                    if(!stored) {
                        if(!this.newCharacters.take(this.connection.remoteAddress, Date.now())) {
                            this.connection.close("Too many new characters from this address");
                            return;
                        }

                        const name = sanitize(rawName);

                        // If name was cleared by the sanitizer, give a default name.
                        // Always ensure that the name is not longer than a maximum length.
                        // (also enforced by the maxlength attribute of the name input element).
                        ({ character: stored, token: newToken } = this.characters.create(
                            (name === "") ? "lorem ipsum" : name.substring(0, 15)));
                    }
                    this.characters.startSession(stored.id, this.endSession);
                    // A connection which was playing the character wrote down its progress as it was ended.
                    stored = (newToken === "" ? this.characters.find(token) : undefined) ?? stored;
                    this.stored = stored;

                    this.name = stored.name;
                    this.equipArmor(stored.armor);
                    this.equipWeapon(stored.weapon);
                    this.lastCheckpoint = (stored.checkpoint === null)
                        ? null
                        : this.server.map.getCheckpoint(stored.checkpoint) ?? null;
                } else {
                    const progress = this.stored.progress;

                    progress.revives = Math.min(GOALS.revives, progress.revives + 1);
                }

                this.kind = Entities.WARRIOR;
                this.updateHitPoints();
                this.updatePosition();
                this.travel.reset(this.x, this.y);
                this.lastHitAt = -Infinity;

                this.server.addPlayer(this);
                this.server.handlePlayerEnter(this);

                this.send([M.WELCOME, this.id, this.name, this.x, this.y, this.hitPoints,
                           this.armor, this.weapon, newToken, [...this.stored.progress.unlocked]]);
                this.hasEnteredGame = true;
                this.isDead = false;
                this.unlockCompletedCounts();
                break;
            }
            case M.CHARACTER: {
                // The token of a character is also its recovery code: a browser which
                // was given one asks what it is the code of, before keeping it.
                const stored = this.characters.find(message[1]);

                this.send(stored ? [M.CHARACTER, stored.name, stored.armor, stored.weapon] : [M.CHARACTER]);
                this.connection.close("Answered a question about a character");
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

                if(this.move_callback && this.server.isValidPosition(x, y) && this.canReach(x, y) && this.walkTo(x, y)) {
                    this.clearTarget();

                    this.broadcast(new Messages.Move(this));
                    this.move_callback(this.x, this.y);
                }
                break;
            }
            case M.LOOTMOVE: {
                const [, x, y, itemId] = message;
                const item = this.server.getEntityById(itemId);

                // The client walks onto the item.
                if(this.lootmove_callback && item && isItem(item.kind) && item.x === x && item.y === y
                && this.server.isValidPosition(x, y) && this.canReach(x, y) && this.walkTo(x, y)) {
                    this.clearTarget();

                    this.broadcast(new Messages.LootMove(this, item));
                    this.lootmove_callback(this.x, this.y);
                }
                break;
            }
            case M.ATTACK: {
                const target = this.server.getEntityById(message[1]);

                if(target && this.canReach(target.x, target.y)) {
                    this.setTarget(target);
                    this.server.broadcastAttacker(this);

                    if(target instanceof Mob) {
                        this.walkNextTo(target);
                    }
                }
                break;
            }
            case M.HIT: {
                const mob = this.server.getEntityById(message[1]);
                const now = performance.now();

                if(!(mob instanceof Mob) || now - this.lastHitAt < HIT_INTERVAL) {
                    break;
                }
                if(!this.isWithin(HIT_RANGE, mob)) {
                    // The client follows its target when it moves, without saying so.
                    if(this.target !== mob.id || !this.canReach(mob.x, mob.y) || !this.walkNextTo(mob)) {
                        break;
                    }
                }
                // The position is where the player is going: it also has to be there by now.
                if(!this.travel.hasArrived(now)) {
                    break;
                }

                const dmg = Formulas.dmg(this.weaponLevel, mob.armorLevel);

                this.lastHitAt = now;
                if(dmg > 0) {
                    mob.receiveDamage(dmg);
                    this.server.handleMobHate(mob.id, this.id, dmg);
                    this.server.handleHurtEntity(mob, this, dmg);
                }
                break;
            }
            case M.LOOT: {
                const item = this.server.getEntityById(message[1]);

                if(item && isItem(item.kind) && this.hasWalkedWithin(LOOT_RANGE, item)) {
                    this.loot(item);
                }
                break;
            }
            case M.TELEPORT: {
                const [, x, y] = message;
                // The client walks onto the door, then asks for what is behind it.
                const door = this.server.map.getDoor(this.x, this.y);

                if(door && door.tx === x && door.ty === y && this.server.isValidPosition(x, y) && this.travel.hasArrived(performance.now())) {
                    this.checkPlaces();
                    // Mobs do not follow through a door.
                    if(Object.keys(this.attackers).length > 0) {
                        this.unlock(Achievements.COWARD);
                    }
                    if(isInCave(x, y)) {
                        this.unlock(Achievements.UNDERGROUND);
                    }
                    this.setPosition(x, y);
                    this.travel.reset(x, y);
                    this.clearTarget();

                    this.broadcast(new Messages.Teleport(this));

                    this.server.handlePlayerVanish(this);
                    this.server.pushRelevantEntityListTo(this);
                }
                break;
            }
            case M.OPEN: {
                const chest = this.server.getEntityById(message[1]);

                if(chest instanceof Chest && this.hasWalkedWithin(OPEN_RANGE, chest)) {
                    this.server.handleOpenedChest(chest);
                }
                break;
            }
            case M.TALK: {
                const npc = this.server.getEntityById(message[1]);

                // Talking happens on the client: the server only hears that it did.
                if(npc instanceof Npc && this.hasWalkedWithin(TALK_RANGE, npc)) {
                    this.unlock(Achievements.SMALL_TALK);
                    if(npc.kind === Entities.RICK) {
                        this.unlock(Achievements.RICKROLLD);
                    }
                }
                break;
            }
            case M.CHECK: {
                const checkpoint = this.server.map.getCheckpoint(message[1]);

                // The client reports a checkpoint as it walks through it.
                if(checkpoint && this.travel.passesNear(checkpoint.x, checkpoint.y, checkpoint.width,
                                                        checkpoint.height, CHECKPOINT_RANGE)) {
                    this.lastCheckpoint = checkpoint;
                    this.save();
                }
                break;
            }
        }
    }

    /** Whether (x, y) is within reach of where the player can be by now. */
    private canReach(x: number, y: number): boolean {
        return this.travel.canReach(x, y, performance.now());
    }

    private isWithin(range: number, entity: Entity): boolean {
        return distanceTo(this.x, this.y, entity.x, entity.y) <= range;
    }

    /** Whether the player walked to the entity and had the time to get there. */
    private hasWalkedWithin(range: number, entity: Entity): boolean {
        return this.isWithin(range, entity) && this.travel.hasArrived(performance.now());
    }

    /**
     * Starts the walk to a tile, when there is a way there from where the
     * player is estimated to be. The player's position is where it is going:
     * the client only tells where each walk ends.
     */
    private walkTo(x: number, y: number): boolean {
        // What the walk under way went through counts, before it is forgotten.
        this.checkPlaces();

        const now = performance.now();
        const search = this.server.map.findPath(this.travel.estimate(now), { x, y }, this.pathSearches.available(now));

        this.pathSearches.spend(search.visited);
        if(!search.path) {
            return false;
        }
        this.travel.start(search.path, now);
        this.setPosition(x, y);
        return true;
    }

    /**
     * Follows the player to the mob it attacks, on the closest side of it the
     * player can walk to. The client walks next to its target without sending
     * a MOVE, and other clients work that out from the ATTACK they get, so
     * nothing is broadcast. False when the player has no way to the mob.
     */
    private walkNextTo(mob: Mob): boolean {
        if(this.isWithin(1, mob)) {
            return true;
        }

        const from = this.travel.estimate(performance.now());
        const steps = (tile: Position): number => Math.abs(tile.x - from.x) + Math.abs(tile.y - from.y);
        const sides = [{ x: mob.x, y: mob.y - 1 }, { x: mob.x, y: mob.y + 1 }, { x: mob.x - 1, y: mob.y }, { x: mob.x + 1, y: mob.y }]
            .filter((tile) => this.server.isValidPosition(tile.x, tile.y))
            .sort((a, b) => steps(a) - steps(b));

        for(const side of sides) {
            if(this.walkTo(side.x, side.y)) {
                this.move_callback?.(side.x, side.y);
                return true;
            }
        }
        return false;
    }

    /** Takes a hit from a mob. */
    receiveDamage(points: number): void {
        this.hitPoints -= points;
        if(this.stored) {
            const progress = this.stored.progress;

            progress.damageTaken = Math.min(GOALS.damageTaken, progress.damageTaken + Math.max(0, points));
            this.unlockCompletedCounts();
        }

        if(this.hitPoints <= 0) {
            // The tiles it got to before dying count: the world no longer looks once it is dead.
            this.checkPlaces();
            this.isDead = true;
            this.stopFirepotion();
        }
    }

    /** The tile the player is estimated to be on, which is on its way when it is walking. */
    estimatedPosition(): Position {
        return this.travel.estimate(performance.now());
    }

    /** Whether the player can be standing where the server has it, rather than still walking there. */
    hasArrived(): boolean {
        return this.travel.hasArrived(performance.now());
    }

    private stopFirepotion(): void {
        if(this.firepotionTimeout) {
            clearTimeout(this.firepotionTimeout);
            this.firepotionTimeout = null;
        }
        this.isInvincible = false;
    }

    /** Gives the character an achievement, unless it has it already, and tells its player. */
    private unlock(id: number): void {
        const progress = this.stored?.progress;

        if(progress && !this.isReplaced && !progress.unlocked.includes(id)) {
            progress.unlocked.push(id);
            this.save();
            this.server.pushToPlayer(this, new Messages.Achievement(id));
        }
    }

    /** Gives the achievements for doing something a number of times, when the count is there. */
    private unlockCompletedCounts(): void {
        if(this.stored) {
            for(const id of completedCounts(this.stored.progress)) {
                this.unlock(id);
            }
        }
    }

    /** Gives the achievements for the places the player walked through since this was last called. */
    checkPlaces(): void {
        for(const tile of this.travel.takeReached(performance.now())) {
            for(const id of achievementsForTile(tile.x, tile.y)) {
                this.unlock(id);
            }
        }
    }

    /** Called by the world when the player killed a mob. */
    recordKill(mobKind: number): void {
        if(this.stored) {
            countKill(this.stored.progress, mobKind);
            this.unlockCompletedCounts();
        }
        if(mobKind === Entities.BOSS) {
            this.unlock(Achievements.HERO);
        }
    }

    /** Called by the world when a mob which was after the player gave up the chase. */
    recordEscape(): void {
        this.unlock(Achievements.COWARD);
    }

    /** Takes an item off the ground and applies its effect. */
    private loot(item: Entity): void {
        const kind = item.kind;

        if(isWeapon(kind)) {
            this.unlock(Achievements.A_TRUE_WARRIOR);
        } else if(isArmor(kind)) {
            this.unlock(Achievements.FAT_LOOT);
        } else if(kind === Entities.CAKE) {
            this.unlock(Achievements.FOR_SCIENCE);
        } else if(kind === Entities.FIREPOTION) {
            this.unlock(Achievements.FOXY);
        }
        if(item instanceof Item && item.fighters && !item.fighters.includes(this.id)) {
            this.unlock(Achievements.NINJA_LOOT);
        }

        this.broadcast(item.despawn());
        this.server.removeEntity(item);

        if(kind === Entities.FIREPOTION) {
            this.updateHitPoints();
            this.broadcast(this.equip(Entities.FIREFOX));
            this.stopFirepotion();
            this.isInvincible = true;
            this.firepotionTimeout = setTimeout(() => {
                this.broadcast(this.equip(this.armor)); // return to normal after 15 sec
                this.stopFirepotion();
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
        this.save();
    }

    /**
     * Writes down what the player keeps between two visits: when its equipment
     * or its checkpoint changes, when it gets an achievement, and when it leaves.
     */
    private save(): void {
        if(this.stored && !this.isReplaced) {
            this.stored.armor = this.armor;
            this.stored.weapon = this.weapon;
            this.stored.checkpoint = this.lastCheckpoint?.id ?? null;
            this.characters.save(this.stored);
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
