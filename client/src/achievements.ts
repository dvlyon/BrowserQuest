
/**
 * The achievements of the game: what they are called. The server decides when
 * a character gets one, and tells.
 */
import { Achievements } from '../../shared/src/achievements.ts';
import type { AchievementName } from '../../shared/src/achievements.ts';

export interface Achievement {
    id: number;
    name: string;
    desc: string;
    /** Hidden achievements only reveal their name and description once unlocked. */
    hidden: boolean;
}

/** An achievement as it is declared, before the defaults are filled in. */
type AchievementDefinition = Pick<Achievement, "name" | "desc"> & Partial<Achievement>;

/** Builds the achievements, by name, in the order the game lists them. */
export function createAchievements(): Record<string, Achievement> {
    const definitions: Record<AchievementName, AchievementDefinition> = {
        A_TRUE_WARRIOR: {
            name: "A True Warrior",
            desc: "Find a new weapon"
        },
        INTO_THE_WILD: {
            name: "Into the Wild",
            desc: "Venture outside the village"
        },
        ANGRY_RATS: {
            name: "Angry Rats",
            desc: "Kill 10 rats"
        },
        SMALL_TALK: {
            name: "Small Talk",
            desc: "Talk to a non-player character"
        },
        FAT_LOOT: {
            name: "Fat Loot",
            desc: "Get a new armor set"
        },
        UNDERGROUND: {
            name: "Underground",
            desc: "Explore at least one cave"
        },
        AT_WORLDS_END: {
            name: "At World's End",
            desc: "Reach the south shore"
        },
        COWARD: {
            name: "Coward",
            desc: "Successfully escape an enemy"
        },
        TOMB_RAIDER: {
            name: "Tomb Raider",
            desc: "Find the graveyard"
        },
        SKULL_COLLECTOR: {
            name: "Skull Collector",
            desc: "Kill 10 skeletons"
        },
        NINJA_LOOT: {
            name: "Ninja Loot",
            desc: "Get hold of an item you didn't fight for"
        },
        NO_MANS_LAND: {
            name: "No Man's Land",
            desc: "Travel through the desert"
        },
        HUNTER: {
            name: "Hunter",
            desc: "Kill 50 enemies"
        },
        STILL_ALIVE: {
            name: "Still Alive",
            desc: "Revive your character five times"
        },
        MEATSHIELD: {
            name: "Meatshield",
            desc: "Take 5,000 points of damage"
        },
        HOT_SPOT: {
            name: "Hot Spot",
            desc: "Enter the volcanic mountains"
        },
        HERO: {
            name: "Hero",
            desc: "Defeat the final boss"
        },
        FOXY: {
            name: "Foxy",
            desc: "Find the Firefox costume",
            hidden: true
        },
        FOR_SCIENCE: {
            name: "For Science",
            desc: "Enter into a portal",
            hidden: true
        },
        RICKROLLD: {
            name: "Rickroll'd",
            desc: "Take some singing lessons",
            hidden: true
        }
    };

    const achievements: Record<string, Achievement> = {};

    for(const [name, definition] of Object.entries(definitions)) {
        achievements[name] = { hidden: false, ...definition, id: Achievements[name as AchievementName] };
    }
    return achievements;
}
