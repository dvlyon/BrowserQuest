import log from "./log.ts";
import Character from "./character.ts";
import Chest from "./chest.ts";
import ChestArea from "./chestarea.ts";
import GameMap from "./map.ts";
import Item from "./item.ts";
import Mob from "./mob.ts";
import MobArea from "./mobarea.ts";
import Npc from "./npc.ts";
import Player from "./player.ts";
import * as Messages from "./message.ts";
import { getMobProperties } from "./properties.ts";
import * as Formulas from "./formulas.ts";
import { random } from "./utils.ts";
import { Entities, getKindAsString, getKindFromString, isItem, isMob, isNpc } from "../../shared/src/gametypes.ts";
import type { ServerMessage } from "../../shared/src/protocol.ts";
import type Entity from "./entity.ts";
import type { Message } from "./message.ts";
import type { WebsocketServer } from "./ws.ts";

/**
 * A zone group: the entities of one zone of the map.
 * Players are told about what happens in their group and in the adjacent ones.
 */
interface Group {
    /** Entities of this group and of the adjacent ones, by id. */
    entities: Record<number, Entity>;
    /** Ids of the players inside this group. */
    players: number[];
    /** Entities which entered the group since the last tick, to announce to its players. */
    incoming: Entity[];
}

// ======= GAME SERVER ========

/** How much a mob hates a player for coming close: less than for any hit worth the name. */
const AGGRO_HATE = 5;
/** Time between two checks of which players came close to which mobs, in ms. */
const AGGRO_CHECK_INTERVAL = 200;

/** Longest walk a mob takes to get to its target, in steps. Mobs give up 50 tiles from home. */
const MOB_CHASE_STEPS = 150;

/** Whether two entities stand side by side: mobs do not hit diagonally. */
function isBeside(a: Entity, b: Entity): boolean {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
}

export default class World {
    readonly id: string;
    readonly maxPlayers: number;
    private readonly server: WebsocketServer;
    /** Updates per second: how often queued messages are sent. */
    private readonly ups = 50;

    map!: GameMap;

    private entities: Record<number, Entity> = {};
    private players: Record<number, Player> = {};
    private mobs: Record<number, Mob> = {};
    private items: Record<number, Item> = {};
    private npcs: Record<number, Npc> = {};
    private mobAreas: MobArea[] = [];
    private chestAreas: ChestArea[] = [];
    private groups: Record<string, Group> = {};

    /** Messages waiting to be sent to each player, by player id. */
    private outgoingQueues: Record<number, ServerMessage[]> = {};

    private itemCount = 0;
    playerCount = 0;

    private zoneGroupsReady = false;

    constructor(id: string, maxPlayers: number, websocketServer: WebsocketServer) {
        this.id = id;
        this.maxPlayers = maxPlayers;
        this.server = websocketServer;
    }

    /** Called when a client connected, before its handshake. */
    handlePlayerConnect(player: Player): void {
        player.onRequestPosition(() => {
            if(player.lastCheckpoint) {
                return player.lastCheckpoint.getRandomPosition();
            }
            return this.map.getRandomStartingPosition();
        });
    }

    /** Called when a player enters the game: after its HELLO, and again each time it respawns. */
    handlePlayerEnter(player: Player): void {
        log.info(player.name + " has joined "+ this.id);

        if(!player.hasEnteredGame) {
            this.incrementPlayerCount();
        }

        // Number of players in this world
        this.pushToPlayer(player, new Messages.Population(this.playerCount));
        this.pushRelevantEntityListTo(player);

        const move_callback = (x: number, y: number): void => {
            log.debug(player.name + " is moving to (" + x + ", " + y + ").");

            player.forEachAttacker((mob) => {
                const target = mob.target === null ? undefined : this.getEntityById(mob.target);

                if(target) {
                    if(mob.distanceToSpawningPoint(target.x, target.y) > 50) {
                        mob.clearTarget();
                        mob.forgetEveryone();
                        player.removeAttacker(mob);
                        player.recordEscape();
                    } else {
                        this.moveMobNextTo(mob, target);
                    }
                }
            });
        };

        player.onMove(move_callback);
        player.onLootMove(move_callback);

        player.onZone(() => {
            const hasChangedGroups = this.handleEntityGroupMembership(player);

            if(hasChangedGroups) {
                this.pushToPreviousGroups(player, new Messages.Destroy(player));
                this.pushRelevantEntityListTo(player);
            }
        });

        player.onBroadcast((message, ignoreSelf) => {
            this.pushToAdjacentGroups(player.group, message, ignoreSelf ? player.id : null);
        });

        player.onBroadcastToZone((message, ignoreSelf) => {
            if(player.group) {
                this.pushToGroup(player.group, message, ignoreSelf ? player.id : null);
            }
        });

        player.onExit(() => {
            log.info(player.name + " has left the game.");
            this.removePlayer(player);
            this.decrementPlayerCount();
        });
    }

    /** Called when a character starts attacking: a mob walks up to its target. */
    private handleEntityAttack(attacker: Character): void {
        if(attacker instanceof Mob && attacker.target !== null) {
            const target = this.getEntityById(attacker.target);

            if(target) {
                this.moveMobNextTo(attacker, target);
            }
        }
    }

    /**
     * Puts a mob beside its target, on the closest side it can walk to. Its
     * clients see it walk there, so it only hits once it had the time to. A mob
     * which has no way to its target stays where it is, and cannot hit.
     */
    private moveMobNextTo(mob: Mob, target: Entity): void {
        const route = this.map.findRouteNextTo(mob, target.x, target.y, MOB_CHASE_STEPS);

        if(route && route.steps > 0) {
            mob.delayAttackByWalk(route.steps, performance.now());
            this.moveEntity(mob, route.x, route.y);
        }
    }

    /**
     * Makes aggressive mobs go after the players who come close to them,
     * wherever those are on their walk.
     */
    private handleMobAggro(): void {
        for(const playerId in this.players) {
            const player = this.players[playerId]!;

            if(player.isDead || !player.hasEnteredGame) {
                continue;
            }
            const position = player.estimatedPosition();

            for(const mobId in this.mobs) {
                const mob = this.mobs[mobId]!;

                if(mob.noticesPlayerAt(position.x, position.y)) {
                    this.handleMobHate(mob.id, player.id, AGGRO_HATE);
                }
            }
        }
    }

    /** Notes the places the players walk through, for the achievements about those. */
    private handlePlayerPlaces(): void {
        for(const id in this.players) {
            const player = this.players[id]!;

            if(player.hasEnteredGame && !player.isDead) {
                player.checkPlaces();
            }
        }
    }

    /**
     * Lets every mob which stands next to its target hit it. Mobs hit on the
     * server's clock: what a client says or keeps quiet about changes nothing.
     */
    private handleMobAttacks(): void {
        const now = performance.now();

        for(const id in this.mobs) {
            const mob = this.mobs[id]!;

            if(!mob.canAttack(now)) {
                continue;
            }
            const target = this.entities[mob.target!];

            // A player on its way somewhere is not hit: its attackers are still chasing it.
            if(target instanceof Player && !target.isDead && !target.isInvincible && target.hasArrived()
            && isBeside(mob, target)) {
                mob.restAfterAttack(now);
                target.receiveDamage(Formulas.dmg(mob.weaponLevel, target.armorLevel));
                this.handleHurtEntity(target);
            }
        }
    }

    private handleRegenTick(): void {
        this.forEachCharacter((character) => {
            if(!character.hasFullHealth()) {
                character.regenHealthBy(Math.floor(character.maxHitPoints / 25));

                if(character.type === 'player') {
                    this.pushToPlayer(character, character.regen());
                }
            }
        });
    }

    /** Loads the map, populates the world and starts its update loop. */
    run(mapFilePath: string): void {
        this.map = new GameMap(mapFilePath);

        this.map.ready(() => {
            this.initZoneGroups();

            this.map.generateCollisionGrid();

            // Populate all mob "roaming" areas
            for(const a of this.map.mobAreas) {
                const area = new MobArea(a.id, a.nb, a.type, a.x, a.y, a.width, a.height, this);

                area.spawnMobs();
                this.mobAreas.push(area);
            }

            // Create all chest areas
            this.map.chestAreas.forEach((a, index) => {
                const area = new ChestArea(index, a.x, a.y, a.w, a.h, a.tx, a.ty, a.i, this);

                this.chestAreas.push(area);
                area.onEmpty(() => this.handleEmptyChestArea(area));
            });

            // Spawn static chests
            for(const chest of this.map.staticChests) {
                this.addStaticItem(this.createChest(chest.x, chest.y, chest.i));
            }

            // Spawn static entities
            this.spawnStaticEntities();

            // Set maximum number of entities contained in each chest area
            for(const area of this.chestAreas) {
                area.setNumberOfEntities(area.entities.length);
            }
        });

        const regenCount = this.ups * 2;
        let updateCount = 0;
        let nextAggroCheckAt = 0;

        setInterval(() => {
            if(performance.now() >= nextAggroCheckAt) {
                nextAggroCheckAt = performance.now() + AGGRO_CHECK_INTERVAL;
                this.handleMobAggro();
            }
            this.handleMobAttacks();
            this.handlePlayerPlaces();
            this.processGroups();
            this.processQueues();

            if(updateCount < regenCount) {
                updateCount += 1;
            } else {
                this.handleRegenTick();
                updateCount = 0;
            }
        }, 1000 / this.ups);

        log.info(""+this.id+" created (capacity: "+this.maxPlayers+" players).");
    }

    /** Tells a player which entities are around it. */
    pushRelevantEntityListTo(player: Player): void {
        if(player.group && (player.group in this.groups)) {
            const ids = Object.keys(this.groups[player.group]!.entities)
                .map((id) => parseInt(id))
                .filter((id) => id !== player.id);

            this.pushToPlayer(player, new Messages.List(ids));
        }
    }

    pushSpawnsToPlayer(player: Player, ids: number[]): void {
        for(const id of ids) {
            const entity = this.getEntityById(id);

            if(entity && this.isInSurroundingsOf(player, entity)) {
                this.pushToPlayer(player, new Messages.Spawn(entity));
            }
        }

        log.debug("Pushed "+ids.length+" new spawns to "+player.id);
    }

    /** Whether the entity is in the zone groups the player is told about: its own and those around it. */
    private isInSurroundingsOf(player: Player, entity: Entity): boolean {
        if(entity.id === player.id) {
            return true;
        }
        if(!player.group || !entity.group) {
            return false;
        }
        return this.map.getAdjacentGroupPositions(player.group)
            .some((position) => position.x + '-' + position.y === entity.group);
    }

    pushToPlayer(player: Entity | undefined, message: Message): void {
        if(player && player.id in this.outgoingQueues) {
            this.outgoingQueues[player.id]!.push(message.serialize());
        } else {
            log.error("pushToPlayer: player was undefined");
        }
    }

    pushToGroup(groupId: string, message: Message, ignoredPlayer?: number | null): void {
        const group = this.groups[groupId];

        if(group) {
            for(const playerId of group.players) {
                if(playerId !== ignoredPlayer) {
                    this.pushToPlayer(this.getEntityById(playerId), message);
                }
            }
        } else {
            log.error("groupId: "+groupId+" is not a valid group");
        }
    }

    pushToAdjacentGroups(groupId: string | null, message: Message, ignoredPlayer?: number | null): void {
        this.map.forEachAdjacentGroup(groupId, (id) => {
            this.pushToGroup(id, message, ignoredPlayer);
        });
    }

    /**
     * Pushes a message to all the groups which are not going to be updated
     * anymore about the player, since it left them.
     */
    private pushToPreviousGroups(player: Player, message: Message): void {
        for(const id of player.recentlyLeftGroups) {
            this.pushToGroup(id, message);
        }
        player.recentlyLeftGroups = [];
    }

    /** Pushes a message to every player of the world. */
    private pushBroadcast(message: Message): void {
        for(const id in this.outgoingQueues) {
            this.outgoingQueues[id]!.push(message.serialize());
        }
    }

    /** Sends each player the messages queued for it, as one batch. */
    private processQueues(): void {
        for(const id in this.outgoingQueues) {
            const queue = this.outgoingQueues[id]!;

            if(queue.length > 0) {
                this.server.getConnection(id)?.send(queue);
                this.outgoingQueues[id] = [];
            }
        }
    }

    private addEntity(entity: Entity): void {
        this.entities[entity.id] = entity;
        this.handleEntityGroupMembership(entity);
    }

    removeEntity(entity: Entity): void {
        delete this.entities[entity.id];
        delete this.mobs[entity.id];
        delete this.items[entity.id];

        if(entity instanceof Mob) {
            this.clearMobAggroLink(entity);
            this.clearMobHateLinks(entity);
        }

        entity.destroy();
        this.removeFromGroups(entity);
        log.debug("Removed "+ getKindAsString(entity.kind) +" : "+ entity.id);
    }

    addPlayer(player: Player): void {
        this.addEntity(player);
        this.players[player.id] = player;
        this.outgoingQueues[player.id] = [];
    }

    private removePlayer(player: Player): void {
        player.broadcast(player.despawn());
        this.removeEntity(player);
        delete this.players[player.id];
        delete this.outgoingQueues[player.id];
    }

    addMob(mob: Mob): void {
        this.addEntity(mob);
        this.mobs[mob.id] = mob;
    }

    private addNpc(kind: number, x: number, y: number): Npc {
        const npc = new Npc('8'+x+''+y, kind, x, y);

        this.addEntity(npc);
        this.npcs[npc.id] = npc;

        return npc;
    }

    private addItem<T extends Item>(item: T): T {
        this.addEntity(item);
        this.items[item.id] = item;

        return item;
    }

    private nextItemId(): string {
        return '9' + this.itemCount++;
    }

    private createItem(kind: number, x: number, y: number): Item {
        if(kind === Entities.CHEST) {
            return new Chest(this.nextItemId(), x, y);
        }
        return new Item(this.nextItemId(), kind, x, y);
    }

    private createChest(x: number, y: number, items: number[]): Chest {
        const chest = new Chest(this.nextItemId(), x, y);

        chest.setItems(items);
        return chest;
    }

    private addStaticItem(item: Item): Item {
        item.isStatic = true;
        item.onRespawn(() => this.addStaticItem(item));

        return this.addItem(item);
    }

    private addItemFromChest(kind: number, x: number, y: number): Item {
        const item = this.createItem(kind, x, y);

        item.isFromChest = true;

        return this.addItem(item);
    }

    /**
     * The mob will no longer be registered as an attacker of its current target.
     */
    private clearMobAggroLink(mob: Mob): void {
        if(mob.target) {
            const target = this.getEntityById(mob.target);

            if(target instanceof Character) {
                target.removeAttacker(mob);
            }
        }
    }

    private clearMobHateLinks(mob: Mob): void {
        for(const hated of mob.hatelist) {
            const player = this.getEntityById(hated.id);

            if(player instanceof Player) {
                player.removeHater(mob);
            }
        }
    }

    private forEachCharacter(callback: (character: Character) => void): void {
        for(const id in this.players) {
            callback(this.players[id]!);
        }
        for(const id in this.mobs) {
            callback(this.mobs[id]!);
        }
    }

    /** Makes a mob hate a player more, and attack whoever it now hates the most. */
    handleMobHate(mobId: number, playerId: number, hatePoints: number): void {
        const mob = this.getEntityById(mobId);
        const player = this.getEntityById(playerId);

        if(player instanceof Player && mob instanceof Mob) {
            mob.increaseHateFor(playerId, hatePoints);
            player.addHater(mob);

            if(mob.hitPoints > 0) { // only choose a target if still alive
                this.chooseMobTarget(mob);
            }
        }
    }

    private chooseMobTarget(mob: Mob, hateRank?: number): void {
        const playerId = mob.getHatedPlayerId(hateRank);
        const player = playerId === undefined ? undefined : this.getEntityById(playerId);

        // If the mob is not already attacking the player, create an attack link between them.
        if(player instanceof Player && !(mob.id in player.attackers)) {
            this.clearMobAggroLink(mob);

            player.addAttacker(mob);
            mob.setTarget(player);

            this.broadcastAttacker(mob);
            log.debug(mob.id + " is now attacking " + player.id);
        }
    }

    getEntityById(id: number): Entity | undefined {
        const entity = this.entities[id];

        if(!entity) {
            log.error("Unknown entity : " + id);
        }
        return entity;
    }

    broadcastAttacker(character: Character): void {
        this.pushToAdjacentGroups(character.group, character.attack(), character.id);
        this.handleEntityAttack(character);
    }

    /**
     * Called after a character lost hit points: tells the players concerned,
     * and removes the character from the world when it died.
     */
    handleHurtEntity(entity: Player): void;
    handleHurtEntity(entity: Mob, attacker: Player, damage: number): void;
    handleHurtEntity(entity: Player | Mob, attacker?: Player, damage?: number): void {
        if(entity instanceof Player) {
            // A player is only aware of his own hitpoints
            this.pushToPlayer(entity, entity.health());
        } else {
            // Let the mob's attacker (player) know how much damage was inflicted
            this.pushToPlayer(attacker, new Messages.Damage(entity, damage!));
        }

        // If the entity is about to die
        if(entity.hitPoints <= 0) {
            if(entity instanceof Mob) {
                const item = this.getDroppedItem(entity);

                if(item) {
                    item.fighters = entity.hatelist.map((hated) => hated.id);
                }
                this.pushToPlayer(attacker, new Messages.Kill(entity));
                attacker?.recordKill(entity.kind);
                this.pushToAdjacentGroups(entity.group, entity.despawn()); // Despawn must be enqueued before the item drop
                if(item) {
                    this.pushToAdjacentGroups(entity.group, entity.drop(item));
                    this.handleItemDespawn(item);
                }
            } else {
                this.handlePlayerVanish(entity);
                this.pushToAdjacentGroups(entity.group, entity.despawn());
            }

            this.removeEntity(entity);
        }
    }

    /** Creates the npcs, mobs and items which are placed on the map itself. */
    private spawnStaticEntities(): void {
        let count = 0;

        for(const [tid, kindName] of Object.entries(this.map.staticEntities)) {
            const kind = getKindFromString(kindName);
            const pos = this.map.tileIndexToGridPosition(Number(tid));

            if(kind === undefined) {
                log.error("Unknown kind of static entity: " + kindName);
                continue;
            }

            if(isNpc(kind)) {
                this.addNpc(kind, pos.x + 1, pos.y);
            }
            if(isMob(kind)) {
                const mob = new Mob('7' + kind + count++, kind, pos.x + 1, pos.y);

                mob.onRespawn(() => {
                    mob.isDead = false;
                    this.addMob(mob);
                    if(mob.area instanceof ChestArea) {
                        mob.area.addToArea(mob);
                    }
                });
                mob.onMove(this.onMobMoveCallback.bind(this));
                this.addMob(mob);
                this.tryAddingMobToChestArea(mob);
            }
            if(isItem(kind)) {
                this.addStaticItem(this.createItem(kind, pos.x + 1, pos.y));
            }
        }
    }

    /** Whether a character can stand on the tile at (x, y). */
    isValidPosition(x: number, y: number): boolean {
        return Number.isInteger(x) && Number.isInteger(y)
            && !this.map.isOutOfBounds(x, y) && !this.map.isColliding(x, y);
    }

    handlePlayerVanish(player: Player): void {
        const previousAttackers: Mob[] = [];

        // When a player dies or teleports, all of his attackers go and attack their second most hated player.
        player.forEachAttacker((mob) => {
            previousAttackers.push(mob);
            this.chooseMobTarget(mob, 2);
        });

        for(const mob of previousAttackers) {
            player.removeAttacker(mob);
            mob.clearTarget();
            mob.forgetPlayer(player.id, 1000);
        }

        this.handleEntityGroupMembership(player);
    }

    private incrementPlayerCount(): void {
        this.playerCount += 1;
    }

    private decrementPlayerCount(): void {
        if(this.playerCount > 0) {
            this.playerCount -= 1;
        }
    }

    /** Rolls the dice for the item a dying mob drops, and adds it to the world. */
    private getDroppedItem(mob: Mob): Item | null {
        const drops = getMobProperties(mob.kind).drops;
        const v = random(100);
        let p = 0;

        for(const itemName in drops) {
            p += drops[itemName]!;
            if(v <= p) {
                const kind = getKindFromString(itemName);

                if(kind === undefined) {
                    log.error("Unknown kind of dropped item: " + itemName);
                    return null;
                }
                return this.addItem(this.createItem(kind, mob.x, mob.y));
            }
        }

        return null;
    }

    onMobMoveCallback(mob: Mob): void {
        this.pushToAdjacentGroups(mob.group, new Messages.Move(mob));
        this.handleEntityGroupMembership(mob);
    }

    private initZoneGroups(): void {
        this.map.forEachGroup((id) => {
            this.groups[id] = { entities: {}, players: [], incoming: [] };
        });
        this.zoneGroupsReady = true;
    }

    private removeFromGroups(entity: Entity): string[] {
        const oldGroups: string[] = [];

        if(entity.group) {
            const group = this.groups[entity.group];

            if(group && entity instanceof Player) {
                group.players = group.players.filter((id) => id !== entity.id);
            }

            this.map.forEachAdjacentGroup(entity.group, (id) => {
                const adjacent = this.groups[id];

                if(adjacent && entity.id in adjacent.entities) {
                    delete adjacent.entities[entity.id];
                    oldGroups.push(id);
                }
            });
            entity.group = null;
        }
        return oldGroups;
    }

    /**
     * Registers an entity as "incoming" into several groups, meaning that it just entered them.
     * All players inside these groups will receive a Spawn message when processGroups is called.
     */
    private addAsIncomingToGroup(entity: Entity, groupId: string): void {
        const isChest = entity instanceof Chest;
        const isDroppedItem = entity instanceof Item && !entity.isStatic && !entity.isFromChest;

        this.map.forEachAdjacentGroup(groupId, (id) => {
            const group = this.groups[id];

            if(group) {
                if(!(entity.id in group.entities)
                //  Items dropped off of mobs are handled differently via DROP messages. See handleHurtEntity.
                && (isChest || !isDroppedItem)) {
                    group.incoming.push(entity);
                }
            }
        });
    }

    private addToGroup(entity: Entity, groupId: string): string[] {
        const newGroups: string[] = [];

        if(groupId in this.groups) {
            this.map.forEachAdjacentGroup(groupId, (id) => {
                this.groups[id]!.entities[entity.id] = entity;
                newGroups.push(id);
            });
            entity.group = groupId;

            if(entity instanceof Player) {
                this.groups[groupId]!.players.push(entity.id);
            }
        }
        return newGroups;
    }

    /**
     * Moves an entity to the group of its current position, if it changed.
     * Returns whether it did.
     */
    private handleEntityGroupMembership(entity: Entity): boolean {
        const groupId = this.map.getGroupIdFromPosition(entity.x, entity.y);

        if(entity.group === groupId) {
            return false;
        }

        this.addAsIncomingToGroup(entity, groupId);

        const oldGroups = this.removeFromGroups(entity);
        const newGroups = this.addToGroup(entity, groupId);

        if(oldGroups.length > 0) {
            entity.recentlyLeftGroups = oldGroups.filter((id) => !newGroups.includes(id));
            log.debug("group diff: " + entity.recentlyLeftGroups);
        }
        return true;
    }

    /** Announces the entities which entered a group to the players of that group. */
    private processGroups(): void {
        if(this.zoneGroupsReady) {
            this.map.forEachGroup((id) => {
                const group = this.groups[id]!;

                if(group.incoming.length > 0) {
                    for(const entity of group.incoming) {
                        if(entity instanceof Player) {
                            this.pushToGroup(id, new Messages.Spawn(entity), entity.id);
                        } else {
                            this.pushToGroup(id, new Messages.Spawn(entity));
                        }
                    }
                    group.incoming = [];
                }
            });
        }
    }

    private moveEntity(entity: Entity, x: number, y: number): void {
        entity.setPosition(x, y);
        this.handleEntityGroupMembership(entity);
    }

    private handleItemDespawn(item: Item): void {
        item.handleDespawn({
            beforeBlinkDelay: 10000,
            blinkCallback: () => {
                this.pushToAdjacentGroups(item.group, new Messages.Blink(item));
            },
            blinkingDuration: 4000,
            despawnCallback: () => {
                this.pushToAdjacentGroups(item.group, new Messages.Destroy(item));
                this.removeEntity(item);
            }
        });
    }

    private handleEmptyChestArea(area: ChestArea): void {
        const chest = this.addItem(this.createChest(area.chestX, area.chestY, area.items));

        this.handleItemDespawn(chest);
    }

    handleOpenedChest(chest: Chest): void {
        this.pushToAdjacentGroups(chest.group, chest.despawn());
        this.removeEntity(chest);

        const kind = chest.getRandomItem();

        if(kind) {
            const item = this.addItemFromChest(kind, chest.x, chest.y);

            this.handleItemDespawn(item);
        }
    }

    private tryAddingMobToChestArea(mob: Mob): void {
        for(const area of this.chestAreas) {
            if(area.contains(mob)) {
                area.addToArea(mob);
            }
        }
    }

    /** Tells every player how many players this world has, and how many there are in total. */
    updatePopulation(totalPlayers?: number): void {
        this.pushBroadcast(new Messages.Population(this.playerCount, totalPlayers ? totalPlayers : this.playerCount));
    }
}
