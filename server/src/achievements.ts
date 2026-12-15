import { Achievements } from '../../shared/src/achievements.ts';
import { Entities } from '../../shared/src/gametypes.ts';

/** What a character has done towards its achievements, kept between two visits. */
export interface Progress {
    /** Ids of the achievements the character has. */
    unlocked: number[];
    ratKills: number;
    skeletonKills: number;
    kills: number;
    damageTaken: number;
    revives: number;
}

export function newProgress(): Progress {
    return { unlocked: [], ratKills: 0, skeletonKills: 0, kills: 0, damageTaken: 0, revives: 0 };
}

/** How much of each it takes. The counts stop there: past it, they say nothing more. */
export const GOALS = {
    ratKills: 10,
    skeletonKills: 10,
    kills: 50,
    damageTaken: 5000,
    revives: 5
} as const;

/** The achievements whose count is complete. */
export function completedCounts(progress: Progress): number[] {
    const completed: number[] = [];

    if(progress.ratKills >= GOALS.ratKills) {
        completed.push(Achievements.ANGRY_RATS);
    }
    if(progress.skeletonKills >= GOALS.skeletonKills) {
        completed.push(Achievements.SKULL_COLLECTOR);
    }
    if(progress.kills >= GOALS.kills) {
        completed.push(Achievements.HUNTER);
    }
    if(progress.damageTaken >= GOALS.damageTaken) {
        completed.push(Achievements.MEATSHIELD);
    }
    if(progress.revives >= GOALS.revives) {
        completed.push(Achievements.STILL_ALIVE);
    }
    return completed;
}

/** Counts a kill. */
export function countKill(progress: Progress, mobKind: number): void {
    progress.kills = Math.min(GOALS.kills, progress.kills + 1);
    if(mobKind === Entities.RAT) {
        progress.ratKills = Math.min(GOALS.ratKills, progress.ratKills + 1);
    }
    if(mobKind === Entities.SKELETON || mobKind === Entities.SKELETON2) {
        progress.skeletonKills = Math.min(GOALS.skeletonKills, progress.skeletonKills + 1);
    }
}

/**
 * The borders of the regions of the map, which are stacked from north to
 * south on its left half: a character which steps on one has left the region
 * before it. Each is one row of tiles, which no walk between the two regions
 * can avoid.
 */
const BORDERS: { y: number; achievement: number }[] = [
    { y: 179, achievement: Achievements.INTO_THE_WILD }, // north of the village, into the forest
    { y: 266, achievement: Achievements.INTO_THE_WILD }, // south of the village, onto the beach
    { y: 293, achievement: Achievements.AT_WORLDS_END },
    { y: 100, achievement: Achievements.NO_MANS_LAND },
    { y: 51, achievement: Achievements.HOT_SPOT }
];
/** The regions are on the columns up to this one; what is further right is indoors. */
const LAST_OUTDOOR_COLUMN = 85;

/** The achievements for being on a tile. */
export function achievementsForTile(x: number, y: number): number[] {
    const found: number[] = [];

    if(x <= LAST_OUTDOOR_COLUMN) {
        for(const border of BORDERS) {
            if(border.y === y) {
                found.push(border.achievement);
            }
        }
    }
    // The graveyard.
    if(x <= 27 && y >= 113 && y <= 123) {
        found.push(Achievements.TOMB_RAIDER);
    }
    return found;
}

/** The parts of the map which are caves: where the client plays the music of caves. */
const CAVES = [
    { x: 112, y: 193, width: 58, height: 50 },
    { x: 110, y: 104, width: 60, height: 20 }
];

/** Whether a tile is in a cave. Caves are only entered through a door. */
export function isInCave(x: number, y: number): boolean {
    return CAVES.some((cave) => x >= cave.x && x < cave.x + cave.width && y >= cave.y && y < cave.y + cave.height);
}
