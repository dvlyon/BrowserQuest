
import $ from 'jquery';
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import type {
    ClientMessage,
    ServerMessage,
    WelcomeMessage,
    SpawnMessage,
    DespawnMessage,
    MoveMessage,
    LootMoveMessage,
    AttackMessage,
    HealthMessage,
    HitPointsMessage,
    EquipMessage,
    DropMessage,
    ChatMessage,
    TeleportMessage,
    DamageMessage,
    PopulationMessage,
    KillMessage,
    ListMessage,
    DestroyMessage,
    BlinkMessage,
    AchievementMessage,
    WhoMessage
} from '../../shared/src/protocol.ts';
import Player from './player.ts';
import EntityFactory from './entityfactory.ts';
import type Entity from './entity.ts';
import type Character from './character.ts';
import type Item from './item.ts';
import type Chest from './chest.ts';

/** The dispatcher answered with the address of a game server. */
export type DispatchedCallback = (host: string, port: number) => void;
/** The server sent "go": the handshake may start. */
export type ConnectedCallback = () => void;
export type DisconnectedCallback = (message: string) => void;
export type WelcomeCallback = (id: number, name: string, x: number, y: number, hp: number,
                               armor: number, weapon: number, token: string, achievements: number[]) => void;
export type AchievementCallback = (id: number) => void;
/** orientation is undefined for npcs; targetId is only set for a mob or a player with a target. */
export type SpawnCharacterCallback = (entity: Character, x: number, y: number, orientation: Orientation | undefined, targetId: number | undefined) => void;
export type SpawnItemCallback = (item: Item, x: number, y: number) => void;
export type SpawnChestCallback = (chest: Chest, x: number, y: number) => void;
export type DespawnEntityCallback = (entityId: number) => void;
export type EntityMoveCallback = (id: number, x: number, y: number) => void;
export type EntityAttackCallback = (attackerId: number, targetId: number | null) => void;
export type PlayerChangeHealthCallback = (points: number, isRegen: boolean) => void;
export type PlayerEquipItemCallback = (playerId: number, itemKind: number) => void;
export type PlayerMoveToItemCallback = (playerId: number, itemId: number) => void;
export type PlayerTeleportCallback = (id: number, x: number, y: number) => void;
export type ChatMessageCallback = (entityId: number, message: string) => void;
export type DropItemCallback = (item: Item, mobId: number) => void;
export type PlayerDamageMobCallback = (mobId: number, points: number) => void;
export type PlayerKillMobCallback = (kind: number) => void;
export type PopulationChangeCallback = (worldPlayers: number, totalPlayers: number | undefined) => void;
export type EntityListCallback = (ids: number[]) => void;
export type EntityDestroyCallback = (id: number) => void;
export type PlayerChangeMaxHitPointsCallback = (hp: number) => void;
export type ItemBlinkCallback = (id: number) => void;

/** One handler per server message type, called with the client as `this`. */
type MessageHandlers = {
    [K in ServerMessage[0]]?: (this: GameClient, data: Extract<ServerMessage, { 0: K }>) => void;
};

/** What a dispatcher answers when the client connects in dispatcher mode. */
interface DispatcherReply {
    status: string;
    host: string;
    port: number;
}

class GameClient {
    connection: WebSocket | null = null;
    host: string;
    port: number;
    isListening!: boolean;
    isTimeout?: boolean;

    connected_callback: ConnectedCallback | null = null;
    spawn_callback: unknown = null;
    movement_callback: unknown = null;
    dispatched_callback?: DispatchedCallback;
    disconnected_callback?: DisconnectedCallback;
    welcome_callback?: WelcomeCallback;
    spawn_character_callback?: SpawnCharacterCallback;
    spawn_item_callback?: SpawnItemCallback;
    spawn_chest_callback?: SpawnChestCallback;
    despawn_callback?: DespawnEntityCallback;
    move_callback?: EntityMoveCallback;
    attack_callback?: EntityAttackCallback;
    health_callback?: PlayerChangeHealthCallback;
    equip_callback?: PlayerEquipItemCallback;
    lootmove_callback?: PlayerMoveToItemCallback;
    teleport_callback?: PlayerTeleportCallback;
    chat_callback?: ChatMessageCallback;
    drop_callback?: DropItemCallback;
    dmg_callback?: PlayerDamageMobCallback;
    kill_callback?: PlayerKillMobCallback;
    achievement_callback?: AchievementCallback;
    population_callback?: PopulationChangeCallback;
    list_callback?: EntityListCallback;
    destroy_callback?: EntityDestroyCallback;
    hp_callback?: PlayerChangeMaxHitPointsCallback;
    blink_callback?: ItemBlinkCallback;

    /** A sparse array indexed by message type. */
    handlers: MessageHandlers = [] as MessageHandlers;

    constructor(host: string, port: number) {
        this.host = host;
        this.port = port;

        this.handlers[Types.Messages.WELCOME] = this.receiveWelcome;
        this.handlers[Types.Messages.MOVE] = this.receiveMove;
        this.handlers[Types.Messages.LOOTMOVE] = this.receiveLootMove;
        this.handlers[Types.Messages.ATTACK] = this.receiveAttack;
        this.handlers[Types.Messages.SPAWN] = this.receiveSpawn;
        this.handlers[Types.Messages.DESPAWN] = this.receiveDespawn;
        this.handlers[Types.Messages.HEALTH] = this.receiveHealth;
        this.handlers[Types.Messages.CHAT] = this.receiveChat;
        this.handlers[Types.Messages.EQUIP] = this.receiveEquipItem;
        this.handlers[Types.Messages.DROP] = this.receiveDrop;
        this.handlers[Types.Messages.TELEPORT] = this.receiveTeleport;
        this.handlers[Types.Messages.DAMAGE] = this.receiveDamage;
        this.handlers[Types.Messages.POPULATION] = this.receivePopulation;
        this.handlers[Types.Messages.LIST] = this.receiveList;
        this.handlers[Types.Messages.DESTROY] = this.receiveDestroy;
        this.handlers[Types.Messages.KILL] = this.receiveKill;
        this.handlers[Types.Messages.HP] = this.receiveHitPoints;
        this.handlers[Types.Messages.BLINK] = this.receiveBlink;
        this.handlers[Types.Messages.ACHIEVEMENT] = this.receiveAchievement;
    
        this.enable();
    }

    enable(): void {
        this.isListening = true;
    }

    disable(): void {
        this.isListening = false;
    }
    
    connect(dispatcherMode?: boolean): void {
        var protocol = (window.location.protocol === "https:") ? "wss://" : "ws://",
            url = protocol + this.host +":"+ this.port +"/",
            self = this;
        
        log.info("Trying to connect to server : "+url);

        this.connection = new WebSocket(url);
        
        if(dispatcherMode) {
            this.connection.onmessage = function(e) {
                var reply = JSON.parse(e.data) as DispatcherReply;

                if(reply.status === 'OK') {
                    self.dispatched_callback!(reply.host, reply.port);
                } else if(reply.status === 'FULL') {
                    alert("BrowserQuest is currently at maximum player population. Please retry later.");
                } else {
                    alert("Unknown error while connecting to BrowserQuest.");
                }
            };
        } else {
            this.connection.onopen = function(e) {
                log.info("Connected to server "+self.host+":"+self.port);
            };

            this.connection.onmessage = function(e) {
                if(e.data === "go") {
                    if(self.connected_callback) {
                        self.connected_callback();
                    }
                    return;
                }
                if(e.data === 'timeout') {
                    self.isTimeout = true;
                    return;
                }
                
                self.receiveMessage(e.data);
            };

            this.connection.onerror = function(e) {
                log.error(e, true);
            };

            this.connection.onclose = function() {
                log.debug("Connection closed");
                $('#container').addClass('error');
                
                if(self.disconnected_callback) {
                    if(self.isTimeout) {
                        self.disconnected_callback("You have been disconnected for being inactive for too long");
                    } else {
                        self.disconnected_callback("The connection to BrowserQuest has been lost");
                    }
                }
            };
        }
    }

    sendMessage(json: ClientMessage): void {
        var data;
        if(this.connection!.readyState === 1) {
            data = JSON.stringify(json);
            this.connection!.send(data);
        }
    }

    receiveMessage(message: string): void {
        var data: unknown;
    
        if(this.isListening) {
            data = JSON.parse(message);

            log.debug("data: " + message);

            if(data instanceof Array) {
                if(data[0] instanceof Array) {
                    // Multiple actions received
                    this.receiveActionBatch(data as ServerMessage[]);
                } else {
                    // Only one action received
                    this.receiveAction(data as ServerMessage);
                }
            }
        }
    }

    receiveAction(data: ServerMessage): void {
        var action = data[0],
            handler = this.handlers[action] as ((this: GameClient, data: ServerMessage) => void) | undefined;
        if(handler && typeof handler === 'function') {
            handler.call(this, data);
        }
        else {
            log.error("Unknown action : " + action);
        }
    }

    receiveActionBatch(actions: ServerMessage[]): void {
        var self = this;

        actions.forEach(function(action) {
            self.receiveAction(action);
        });
    }

    receiveWelcome(data: WelcomeMessage): void {
        var id = data[1],
            name = data[2],
            x = data[3],
            y = data[4],
            hp = data[5],
            armor = data[6],
            weapon = data[7],
            token = data[8],
            achievements = data[9];
    
        if(this.welcome_callback) {
            this.welcome_callback(id, name, x, y, hp, armor, weapon, token, achievements);
        }
    }

    receiveMove(data: MoveMessage): void {
        var id = data[1],
            x = data[2],
            y = data[3];
    
        if(this.move_callback) {
            this.move_callback(id, x, y);
        }
    }

    receiveLootMove(data: LootMoveMessage): void {
        var id = data[1], 
            item = data[2];
    
        if(this.lootmove_callback) {
            this.lootmove_callback(id, item);
        }
    }

    receiveAttack(data: AttackMessage): void {
        var attacker = data[1], 
            target = data[2];
    
        if(this.attack_callback) {
            this.attack_callback(attacker, target);
        }
    }

    receiveSpawn(data: SpawnMessage): void {
        var id = data[1],
            kind = data[2],
            x = data[3],
            y = data[4];
    
        if(Types.isItem(kind)) {
            var item = EntityFactory.createEntity(kind, id) as Item;
        
            if(this.spawn_item_callback) {
                this.spawn_item_callback(item, x, y);
            }
        } else if(Types.isChest(kind)) {
            var chest = EntityFactory.createEntity(kind, id) as Chest;
        
            if(this.spawn_chest_callback) {
                this.spawn_chest_callback(chest, x, y);
            }
        } else {
            var name: string | undefined,
                orientation: Orientation | undefined,
                target: number | undefined,
                weapon: number | undefined,
                armor: number | undefined;
        
            if(Types.isPlayer(kind)) {
                name = data[5] as string;
                orientation = data[6] as Orientation;
                armor = data[7] as number;
                weapon = data[8] as number;
                if(data.length > 9) {
                    target = data[9] as number;
                }
            }
            else if(Types.isMob(kind)) {
                orientation = data[5] as Orientation;
                if(data.length > 6) {
                    target = data[6] as number;
                }
            }

            var character = EntityFactory.createEntity(kind, id, name) as Character;
        
            if(character instanceof Player) {
                character.weaponName = Types.getKindAsString(weapon!) as string;
                character.spriteName = Types.getKindAsString(armor!) as string;
            }
        
            if(this.spawn_character_callback) {
                this.spawn_character_callback(character, x, y, orientation, target);
            }
        }
    }

    receiveDespawn(data: DespawnMessage): void {
        var id = data[1];
    
        if(this.despawn_callback) {
            this.despawn_callback(id);
        }
    }

    receiveHealth(data: HealthMessage): void {
        var points = data[1],
            isRegen = false;
    
        if(data[2]) {
            isRegen = true;
        }
    
        if(this.health_callback) {
            this.health_callback(points, isRegen);
        }
    }

    receiveChat(data: ChatMessage): void {
        var id = data[1],
            text = data[2];
    
        if(this.chat_callback) {
            this.chat_callback(id, text);
        }
    }

    receiveEquipItem(data: EquipMessage): void {
        var id = data[1],
            itemKind = data[2];
    
        if(this.equip_callback) {
            this.equip_callback(id, itemKind);
        }
    }

    receiveDrop(data: DropMessage): void {
        var mobId = data[1],
            id = data[2],
            kind = data[3];
    
        var item = EntityFactory.createEntity(kind, id) as Item;
        item.wasDropped = true;
        item.playersInvolved = data[4];
    
        if(this.drop_callback) {
            this.drop_callback(item, mobId);
        }
    }

    receiveTeleport(data: TeleportMessage): void {
        var id = data[1],
            x = data[2],
            y = data[3];
    
        if(this.teleport_callback) {
            this.teleport_callback(id, x, y);
        }
    }

    receiveDamage(data: DamageMessage): void {
        var id = data[1],
            dmg = data[2];
    
        if(this.dmg_callback) {
            this.dmg_callback(id, dmg);
        }
    }

    receivePopulation(data: PopulationMessage): void {
        var worldPlayers = data[1],
            totalPlayers = data[2];
    
        if(this.population_callback) {
            this.population_callback(worldPlayers, totalPlayers);
        }
    }

    receiveAchievement(data: AchievementMessage): void {
        this.achievement_callback?.(data[1]);
    }

    receiveKill(data: KillMessage): void {
        var mobKind = data[1];
    
        if(this.kill_callback) {
            this.kill_callback(mobKind);
        }
    }

    receiveList(data: ListMessage): void {
        data.shift();
    
        if(this.list_callback) {
            this.list_callback(data);
        }
    }

    receiveDestroy(data: DestroyMessage): void {
        var id = data[1];
    
        if(this.destroy_callback) {
            this.destroy_callback(id);
        }
    }

    receiveHitPoints(data: HitPointsMessage): void {
        var maxHp = data[1];
    
        if(this.hp_callback) {
            this.hp_callback(maxHp);
        }
    }

    receiveBlink(data: BlinkMessage): void {
        var id = data[1];
    
        if(this.blink_callback) {
            this.blink_callback(id);
        }
    }
    
    onDispatched(callback: DispatchedCallback): void {
        this.dispatched_callback = callback;
    }

    onConnected(callback: ConnectedCallback): void {
        this.connected_callback = callback;
    }
    
    onDisconnected(callback: DisconnectedCallback): void {
        this.disconnected_callback = callback;
    }

    onAchievement(callback: AchievementCallback): void {
        this.achievement_callback = callback;
    }

    onWelcome(callback: WelcomeCallback): void {
        this.welcome_callback = callback;
    }

    onSpawnCharacter(callback: SpawnCharacterCallback): void {
        this.spawn_character_callback = callback;
    }

    onSpawnItem(callback: SpawnItemCallback): void {
        this.spawn_item_callback = callback;
    }

    onSpawnChest(callback: SpawnChestCallback): void {
        this.spawn_chest_callback = callback;
    }

    onDespawnEntity(callback: DespawnEntityCallback): void {
        this.despawn_callback = callback;
    }

    onEntityMove(callback: EntityMoveCallback): void {
        this.move_callback = callback;
    }

    onEntityAttack(callback: EntityAttackCallback): void {
        this.attack_callback = callback;
    }

    onPlayerChangeHealth(callback: PlayerChangeHealthCallback): void {
        this.health_callback = callback;
    }

    onPlayerEquipItem(callback: PlayerEquipItemCallback): void {
        this.equip_callback = callback;
    }

    onPlayerMoveToItem(callback: PlayerMoveToItemCallback): void {
        this.lootmove_callback = callback;
    }

    onPlayerTeleport(callback: PlayerTeleportCallback): void {
        this.teleport_callback = callback;
    }

    onChatMessage(callback: ChatMessageCallback): void {
        this.chat_callback = callback;
    }

    onDropItem(callback: DropItemCallback): void {
        this.drop_callback = callback;
    }

    onPlayerDamageMob(callback: PlayerDamageMobCallback): void {
        this.dmg_callback = callback;
    }

    onPlayerKillMob(callback: PlayerKillMobCallback): void {
        this.kill_callback = callback;
    }

    onPopulationChange(callback: PopulationChangeCallback): void {
        this.population_callback = callback;
    }

    onEntityList(callback: EntityListCallback): void {
        this.list_callback = callback;
    }

    onEntityDestroy(callback: EntityDestroyCallback): void {
        this.destroy_callback = callback;
    }

    onPlayerChangeMaxHitPoints(callback: PlayerChangeMaxHitPointsCallback): void {
        this.hp_callback = callback;
    }

    onItemBlink(callback: ItemBlinkCallback): void {
        this.blink_callback = callback;
    }

    /** Asks to play the character the token gives access to, or a new one with this name when there is none. */
    sendHello(player: Player, token: string): void {
        this.sendMessage([Types.Messages.HELLO, player.name!, token]);
    }

    sendMove(x: number, y: number): void {
        this.sendMessage([Types.Messages.MOVE,
                          x,
                          y]);
    }

    sendLootMove(item: Item, x: number, y: number): void {
        this.sendMessage([Types.Messages.LOOTMOVE,
                          x,
                          y,
                          item.id as number]);
    }

    sendAttack(mob: Entity): void {
        this.sendMessage([Types.Messages.ATTACK,
                          mob.id as number]);
    }

    sendHit(mob: Entity): void {
        this.sendMessage([Types.Messages.HIT,
                          mob.id as number]);
    }

    sendChat(text: string): void {
        this.sendMessage([Types.Messages.CHAT,
                          text]);
    }

    sendLoot(item: Item): void {
        this.sendMessage([Types.Messages.LOOT,
                          item.id as number]);
    }

    sendTeleport(x: number, y: number): void {
        this.sendMessage([Types.Messages.TELEPORT,
                          x,
                          y]);
    }

    sendWho(ids: number[]): void {
        ids.unshift(Types.Messages.WHO);
        this.sendMessage(ids as WhoMessage);
    }

    sendZone(): void {
        this.sendMessage([Types.Messages.ZONE]);
    }

    sendOpen(chest: Entity): void {
        this.sendMessage([Types.Messages.OPEN,
                          chest.id as number]);
    }

    /** Tells the server that the player talked to a non-player character, which only happens here. */
    sendTalk(npc: Entity): void {
        this.sendMessage([Types.Messages.TALK,
                          npc.id as number]);
    }

    sendCheck(id: number): void {
        this.sendMessage([Types.Messages.CHECK,
                          id]);
    }
}

export default GameClient;
