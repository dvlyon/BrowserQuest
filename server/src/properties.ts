import { getArmorRank, getKindAsString, getWeaponRank, isMob } from "../../shared/src/gametypes.ts";

export interface MobProperties {
    /** Chance, in percent, of dropping each kind of item (by kind name). */
    drops: Record<string, number>;
    hp: number;
    armor: number;
    weapon: number;
    /**
     * How close a player has to come for the mob to go after it, in tiles.
     * 0 for a mob which only fights back.
     */
    aggroRange: number;
}

const mobs: Record<string, MobProperties> = {
    rat: {
        drops: {
            flask: 40,
            burger: 10,
            firepotion: 5
        },
        hp: 25,
        armor: 1,
        weapon: 1,
        aggroRange: 0
    },
    
    skeleton: {
        drops: {
            flask: 40,
            mailarmor: 10,
            axe: 20,
            firepotion: 5
        },
        hp: 110,
        armor: 2,
        weapon: 2,
        aggroRange: 1
    },
    
    goblin: {
        drops: {
            flask: 50,
            leatherarmor: 20,
            axe: 10,
            firepotion: 5
        },
        hp: 90,
        armor: 2,
        weapon: 1,
        aggroRange: 1
    },
    
    ogre: {
        drops: {
            burger: 10,
            flask: 50,
            platearmor: 20,
            morningstar: 20,
            firepotion: 5
        },
        hp: 200,
        armor: 3,
        weapon: 2,
        aggroRange: 1
    },
    
    spectre: {
        drops: {
            flask: 30,
            redarmor: 40,
            redsword: 30,
            firepotion: 5
        },
        hp: 250,
        armor: 2,
        weapon: 4,
        aggroRange: 1
    },
    
    deathknight: {
        drops: {
            burger: 95,
            firepotion: 5
        },
        hp: 250,
        armor: 3,
        weapon: 3,
        aggroRange: 3
    },
    
    crab: {
        drops: {
            flask: 50,
            axe: 20,
            leatherarmor: 10,
            firepotion: 5
        },
        hp: 60,
        armor: 2,
        weapon: 1,
        aggroRange: 1
    },
    
    snake: {
        drops: {
            flask: 50,
            mailarmor: 10,
            morningstar: 10,
            firepotion: 5
        },
        hp: 150,
        armor: 3,
        weapon: 2,
        aggroRange: 1
    },
    
    skeleton2: {
        drops: {
            flask: 60,
            platearmor: 15,
            bluesword: 15,
            firepotion: 5
        },
        hp: 200,
        armor: 3,
        weapon: 3,
        aggroRange: 1
    },
    
    eye: {
        drops: {
            flask: 50,
            redarmor: 20,
            redsword: 10,
            firepotion: 5
        },
        hp: 200,
        armor: 3,
        weapon: 3,
        aggroRange: 1
    },
    
    bat: {
        drops: {
            flask: 50,
            axe: 10,
            firepotion: 5
        },
        hp: 80,
        armor: 2,
        weapon: 1,
        aggroRange: 0
    },
    
    wizard: {
        drops: {
            flask: 50,
            platearmor: 20,
            firepotion: 5
        },
        hp: 100,
        armor: 2,
        weapon: 6,
        aggroRange: 1
    },
    
    boss: {
        drops: {
            goldensword: 100
        },
        hp: 700,
        armor: 6,
        weapon: 7,
        aggroRange: 3
    }
};

/** Properties of a kind of mob. Throws when the kind is not a mob. */
export function getMobProperties(kind: number): MobProperties {
    const name = getKindAsString(kind);
    const properties = name === undefined ? undefined : mobs[name];

    if(!properties) {
        throw new Error("No properties for entity kind: " + kind + " (" + name + ")");
    }
    return properties;
}

/**
 * Armor level of a mob, or of a kind of armor worn by a player.
 * Kinds which are not ranked armors (the firefox costume, for instance) are level 0.
 */
export function getArmorLevel(kind: number): number {
    if(isMob(kind)) {
        return getMobProperties(kind).armor;
    }
    return getArmorRank(kind) + 1;
}

/**
 * Weapon level of a mob, or of a kind of weapon wielded by a player.
 * Kinds which are not ranked weapons are level 0.
 */
export function getWeaponLevel(kind: number): number {
    if(isMob(kind)) {
        return getMobProperties(kind).weapon;
    }
    return getWeaponRank(kind) + 1;
}

export function getAggroRange(kind: number): number {
    return getMobProperties(kind).aggroRange;
}

export function getHitPoints(kind: number): number {
    return getMobProperties(kind).hp;
}
