/**
 * Game constants and helpers shared by the server, the client and the map exporter.
 *
 * This file only uses erasable TypeScript syntax, so that Node.js can run it
 * directly (type stripping) and Vite can bundle it for the client.
 */

/** Wire message types. See protocol.ts for the shape of each message. */
export const Messages = {
    HELLO: 0,
    WELCOME: 1,
    SPAWN: 2,
    DESPAWN: 3,
    MOVE: 4,
    LOOTMOVE: 5,
    // 6 was AGGRO, by which a client reported coming close to a mob: the server watches for it now.
    ATTACK: 7,
    HIT: 8,
    // 9 was HURT, by which a client reported a mob's hit: the server times the hits now.
    HEALTH: 10,
    CHAT: 11,
    LOOT: 12,
    EQUIP: 13,
    DROP: 14,
    TELEPORT: 15,
    DAMAGE: 16,
    POPULATION: 17,
    KILL: 18,
    LIST: 19,
    WHO: 20,
    ZONE: 21,
    DESTROY: 22,
    HP: 23,
    BLINK: 24,
    OPEN: 25,
    CHECK: 26,
    TALK: 27,
    ACHIEVEMENT: 28,
    CHARACTER: 29
} as const;

export type MessageType = (typeof Messages)[keyof typeof Messages];

export const Entities = {
    WARRIOR: 1,
    
    // Mobs
    RAT: 2,
    SKELETON: 3,
    GOBLIN: 4,
    OGRE: 5,
    SPECTRE: 6,
    CRAB: 7,
    BAT: 8,
    WIZARD: 9,
    EYE: 10,
    SNAKE: 11,
    SKELETON2: 12,
    BOSS: 13,
    DEATHKNIGHT: 14,
    
    // Armors
    FIREFOX: 20,
    CLOTHARMOR: 21,
    LEATHERARMOR: 22,
    MAILARMOR: 23,
    PLATEARMOR: 24,
    REDARMOR: 25,
    GOLDENARMOR: 26,
    
    // Objects
    FLASK: 35,
    BURGER: 36,
    CHEST: 37,
    FIREPOTION: 38,
    CAKE: 39,
    
    // NPCs
    GUARD: 40,
    KING: 41,
    OCTOCAT: 42,
    VILLAGEGIRL: 43,
    VILLAGER: 44,
    PRIEST: 45,
    SCIENTIST: 46,
    AGENT: 47,
    RICK: 48,
    NYAN: 49,
    SORCERER: 50,
    BEACHNPC: 51,
    FORESTNPC: 52,
    DESERTNPC: 53,
    LAVANPC: 54,
    CODER: 55,
    
    // Weapons
    SWORD1: 60,
    SWORD2: 61,
    REDSWORD: 62,
    GOLDENSWORD: 63,
    MORNINGSTAR: 64,
    AXE: 65,
    BLUESWORD: 66
} as const;

export type EntityKind = (typeof Entities)[keyof typeof Entities];

export const Orientations = {
    UP: 1,
    DOWN: 2,
    LEFT: 3,
    RIGHT: 4
} as const;

export type Orientation = (typeof Orientations)[keyof typeof Orientations];

export type KindCategory = "player" | "mob" | "weapon" | "armor" | "object" | "npc";

const kinds: Record<string, readonly [EntityKind, KindCategory]> = {
    warrior: [Entities.WARRIOR, "player"],
    
    rat: [Entities.RAT, "mob"],
    skeleton: [Entities.SKELETON , "mob"],
    goblin: [Entities.GOBLIN, "mob"],
    ogre: [Entities.OGRE, "mob"],
    spectre: [Entities.SPECTRE, "mob"],
    deathknight: [Entities.DEATHKNIGHT, "mob"],
    crab: [Entities.CRAB, "mob"],
    snake: [Entities.SNAKE, "mob"],
    bat: [Entities.BAT, "mob"],
    wizard: [Entities.WIZARD, "mob"],
    eye: [Entities.EYE, "mob"],
    skeleton2: [Entities.SKELETON2, "mob"],
    boss: [Entities.BOSS, "mob"],

    sword1: [Entities.SWORD1, "weapon"],
    sword2: [Entities.SWORD2, "weapon"],
    axe: [Entities.AXE, "weapon"],
    redsword: [Entities.REDSWORD, "weapon"],
    bluesword: [Entities.BLUESWORD, "weapon"],
    goldensword: [Entities.GOLDENSWORD, "weapon"],
    morningstar: [Entities.MORNINGSTAR, "weapon"],
    
    firefox: [Entities.FIREFOX, "armor"],
    clotharmor: [Entities.CLOTHARMOR, "armor"],
    leatherarmor: [Entities.LEATHERARMOR, "armor"],
    mailarmor: [Entities.MAILARMOR, "armor"],
    platearmor: [Entities.PLATEARMOR, "armor"],
    redarmor: [Entities.REDARMOR, "armor"],
    goldenarmor: [Entities.GOLDENARMOR, "armor"],

    flask: [Entities.FLASK, "object"],
    cake: [Entities.CAKE, "object"],
    burger: [Entities.BURGER, "object"],
    chest: [Entities.CHEST, "object"],
    firepotion: [Entities.FIREPOTION, "object"],

    guard: [Entities.GUARD, "npc"],
    villagegirl: [Entities.VILLAGEGIRL, "npc"],
    villager: [Entities.VILLAGER, "npc"],
    coder: [Entities.CODER, "npc"],
    scientist: [Entities.SCIENTIST, "npc"],
    priest: [Entities.PRIEST, "npc"],
    king: [Entities.KING, "npc"],
    rick: [Entities.RICK, "npc"],
    nyan: [Entities.NYAN, "npc"],
    sorcerer: [Entities.SORCERER, "npc"],
    agent: [Entities.AGENT, "npc"],
    octocat: [Entities.OCTOCAT, "npc"],
    beachnpc: [Entities.BEACHNPC, "npc"],
    forestnpc: [Entities.FORESTNPC, "npc"],
    desertnpc: [Entities.DESERTNPC, "npc"],
    lavanpc: [Entities.LAVANPC, "npc"]
};

/** Category of an entity kind, or undefined when the kind does not exist. */
function getCategory(kind: number): KindCategory | undefined {
    const name = getKindAsString(kind);

    return name === undefined ? undefined : kinds[name]![1];
}

export const rankedWeapons: readonly EntityKind[] = [
    Entities.SWORD1,
    Entities.SWORD2,
    Entities.AXE,
    Entities.MORNINGSTAR,
    Entities.BLUESWORD,
    Entities.REDSWORD,
    Entities.GOLDENSWORD
];

export const rankedArmors: readonly EntityKind[] = [
    Entities.CLOTHARMOR,
    Entities.LEATHERARMOR,
    Entities.MAILARMOR,
    Entities.PLATEARMOR,
    Entities.REDARMOR,
    Entities.GOLDENARMOR
];

/** Index in rankedWeapons, or -1 when the kind is not a ranked weapon. */
export function getWeaponRank(weaponKind: number): number {
    return rankedWeapons.indexOf(weaponKind as EntityKind);
}

/** Index in rankedArmors, or -1 when the kind is not a ranked armor. */
export function getArmorRank(armorKind: number): number {
    return rankedArmors.indexOf(armorKind as EntityKind);
}

export function isPlayer(kind: number): boolean {
    return getCategory(kind) === "player";
}

export function isMob(kind: number): boolean {
    return getCategory(kind) === "mob";
}

export function isNpc(kind: number): boolean {
    return getCategory(kind) === "npc";
}

export function isCharacter(kind: number): boolean {
    return isMob(kind) || isNpc(kind) || isPlayer(kind);
}

export function isArmor(kind: number): boolean {
    return getCategory(kind) === "armor";
}

export function isWeapon(kind: number): boolean {
    return getCategory(kind) === "weapon";
}

export function isObject(kind: number): boolean {
    return getCategory(kind) === "object";
}

export function isChest(kind: number): boolean {
    return kind === Entities.CHEST;
}

export function isItem(kind: number): boolean {
    return isWeapon(kind)
        || isArmor(kind)
        || (isObject(kind) && !isChest(kind));
}

export function isHealingItem(kind: number): boolean {
    return kind === Entities.FLASK
        || kind === Entities.BURGER;
}

export function isExpendableItem(kind: number): boolean {
    return isHealingItem(kind)
        || kind === Entities.FIREPOTION
        || kind === Entities.CAKE;
}

export function getKindFromString(kind: string): EntityKind | undefined {
    return Object.hasOwn(kinds, kind) ? kinds[kind]![0] : undefined;
}

export function getKindAsString(kind: number): string | undefined {
    for(const name in kinds) {
        if(kinds[name]![0] === kind) {
            return name;
        }
    }
    return undefined;
}

type KindCallback = (kind: EntityKind, kindName: string) => void;

export function forEachKind(callback: KindCallback): void {
    for(const name in kinds) {
        callback(kinds[name]![0], name);
    }
}

export function forEachArmorKind(callback: KindCallback): void {
    forEachKind((kind, kindName) => {
        if(isArmor(kind)) {
            callback(kind, kindName);
        }
    });
}

export function forEachMobOrNpcKind(callback: KindCallback): void {
    forEachKind((kind, kindName) => {
        if(isMob(kind) || isNpc(kind)) {
            callback(kind, kindName);
        }
    });
}

export function getOrientationAsString(orientation: number): "left" | "right" | "up" | "down" | undefined {
    switch(orientation) {
        case Orientations.LEFT: return "left";
        case Orientations.RIGHT: return "right";
        case Orientations.UP: return "up";
        case Orientations.DOWN: return "down";
        default: return undefined;
    }
}

/** A random weapon or armor, the starting equipment excepted. */
export function getRandomItemKind(): EntityKind {
    const forbidden: EntityKind[] = [Entities.SWORD1, Entities.CLOTHARMOR];
    const itemKinds = [...rankedWeapons, ...rankedArmors].filter((kind) => !forbidden.includes(kind));

    return itemKinds[Math.floor(Math.random() * itemKinds.length)]!;
}

export function getMessageTypeAsString(type: number): string {
    for(const [name, value] of Object.entries(Messages)) {
        if(value === type) {
            return name;
        }
    }
    return "UNKNOWN";
}

/**
 * Everything above as a single object, which is how the client code and the
 * map exporter use it (Types.Messages.HELLO, Types.isMob(kind)...).
 */
const Types = {
    Messages,
    Entities,
    Orientations,
    rankedWeapons,
    rankedArmors,
    getWeaponRank,
    getArmorRank,
    isPlayer,
    isMob,
    isNpc,
    isCharacter,
    isArmor,
    isWeapon,
    isObject,
    isChest,
    isItem,
    isHealingItem,
    isExpendableItem,
    getKindFromString,
    getKindAsString,
    forEachKind,
    forEachArmor: forEachArmorKind,
    forEachArmorKind,
    forEachMobOrNpcKind,
    getOrientationAsString,
    getRandomItemKind,
    getMessageTypeAsString
};

export default Types;
