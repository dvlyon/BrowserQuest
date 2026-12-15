/**
 * The wire protocol, as types.
 *
 * Every frame is UTF-8 text. Two frames are raw strings sent by the server:
 * "go" (the client may start the handshake) and "timeout" (the client was idle
 * for too long). Everything else is a JSON array whose first element is the
 * message type:
 *
 * - the client sends one ClientMessage per frame;
 * - the server sends either one ServerMessage (the WELCOME answer) or a batch,
 *   an array of ServerMessage, every few milliseconds.
 */
import { Messages } from "./gametypes.ts";

type M = typeof Messages;

// ======= Client to server ========

/**
 * First message of a connection. The token is the one the server gave with the
 * character to play, or "" to start a new character with this name.
 */
export type HelloMessage = [type: M["HELLO"], name: string, token: string];
/** Asks for the SPAWN state of the listed entities. */
export type WhoMessage = [type: M["WHO"], ...ids: number[]];
/** The player crossed a zone boundary. */
export type ZoneMessage = [type: M["ZONE"]];
export type ChatRequest = [type: M["CHAT"], text: string];
export type MoveRequest = [type: M["MOVE"], x: number, y: number];
export type LootMoveRequest = [type: M["LOOTMOVE"], x: number, y: number, itemId: number];
export type AttackRequest = [type: M["ATTACK"], targetId: number];
/** The player landed a hit on a mob. */
export type HitMessage = [type: M["HIT"], mobId: number];
export type LootMessage = [type: M["LOOT"], itemId: number];
export type TeleportRequest = [type: M["TELEPORT"], x: number, y: number];
export type OpenMessage = [type: M["OPEN"], chestId: number];
export type CheckMessage = [type: M["CHECK"], checkpointId: number];
/** The player talked to a non-player character it stands next to. */
export type TalkMessage = [type: M["TALK"], npcId: number];
/**
 * Sent in place of HELLO, by a browser which was given the token of a character
 * as a recovery code: asks which character it is, without entering the game.
 */
export type CharacterRequest = [type: M["CHARACTER"], token: string];

export type ClientMessage =
    | HelloMessage
    | WhoMessage
    | ZoneMessage
    | ChatRequest
    | MoveRequest
    | LootMoveRequest
    | AttackRequest
    | HitMessage
    | LootMessage
    | TeleportRequest
    | OpenMessage
    | CheckMessage
    | TalkMessage
    | CharacterRequest;

// ======= Server to client ========

/**
 * The character the player enters the game with. The token is the secret to
 * keep and send in later HELLO messages to play this character again; it is ""
 * when the one the client sent is still the right one. The achievements are
 * the ids of those the character already has.
 */
export type WelcomeMessage = [type: M["WELCOME"], id: number, name: string, x: number, y: number, hitPoints: number,
                              armor: number, weapon: number, token: string, achievements: number[]];
/**
 * State of an entity. What follows the position depends on the entity:
 * - mobs: orientation, then the target id when there is one;
 * - players: name, orientation, armor kind, weapon kind, then the target id when there is one;
 * - items, chests and npcs: nothing.
 */
export type SpawnMessage = [type: M["SPAWN"], id: number, kind: number, x: number, y: number, ...state: (string | number)[]];
export type DespawnMessage = [type: M["DESPAWN"], id: number];
export type MoveMessage = [type: M["MOVE"], id: number, x: number, y: number];
export type LootMoveMessage = [type: M["LOOTMOVE"], id: number, itemId: number];
export type AttackMessage = [type: M["ATTACK"], attackerId: number, targetId: number | null];
/** Hit points of the receiving player; isRegen is 1 when they come from regeneration. */
export type HealthMessage = [type: M["HEALTH"], points: number, isRegen?: 1];
/** New maximum hit points of the receiving player. */
export type HitPointsMessage = [type: M["HP"], maxHitPoints: number];
export type EquipMessage = [type: M["EQUIP"], playerId: number, itemKind: number];
/** A dying mob dropped an item; playersInvolved are those who fought the mob. */
export type DropMessage = [type: M["DROP"], mobId: number, itemId: number, itemKind: number, playersInvolved: number[]];
export type ChatMessage = [type: M["CHAT"], playerId: number, text: string];
export type TeleportMessage = [type: M["TELEPORT"], id: number, x: number, y: number];
/** Damage the receiving player inflicted to a mob. */
export type DamageMessage = [type: M["DAMAGE"], mobId: number, points: number];
export type PopulationMessage = [type: M["POPULATION"], worldPlayers: number, totalPlayers?: number];
/** The receiving player killed a mob of this kind. */
export type KillMessage = [type: M["KILL"], mobKind: number];
/** Ids of the entities around the receiving player. */
export type ListMessage = [type: M["LIST"], ...ids: number[]];
export type DestroyMessage = [type: M["DESTROY"], id: number];
/** An item is about to disappear. */
export type BlinkMessage = [type: M["BLINK"], itemId: number];
/** The receiving player just got an achievement. */
export type AchievementMessage = [type: M["ACHIEVEMENT"], id: number];
/**
 * The answer to a CHARACTER request, after which the server closes the
 * connection: the character the token gives access to, or nothing but the
 * type when there is none.
 */
export type CharacterMessage = [type: M["CHARACTER"], name: string, armor: number, weapon: number] | [type: M["CHARACTER"]];

export type ServerMessage =
    | WelcomeMessage
    | SpawnMessage
    | DespawnMessage
    | MoveMessage
    | LootMoveMessage
    | AttackMessage
    | HealthMessage
    | HitPointsMessage
    | EquipMessage
    | DropMessage
    | ChatMessage
    | TeleportMessage
    | DamageMessage
    | PopulationMessage
    | KillMessage
    | ListMessage
    | DestroyMessage
    | BlinkMessage
    | AchievementMessage
    | CharacterMessage;

/** What the server puts in one frame. */
export type ServerFrame = ServerMessage | ServerMessage[];
