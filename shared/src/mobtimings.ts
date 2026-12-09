import { Entities } from "./gametypes.ts";

/** How fast a kind of mob walks and hits, in ms. */
export interface MobTiming {
    /** Time to walk one tile when chasing a target. */
    moveSpeed: number;
    /** Time between two hits. */
    attackRate: number;
}

const DEFAULT_ATTACK_RATE = 800;

const timings: Record<number, MobTiming> = {
    [Entities.RAT]: { moveSpeed: 350, attackRate: DEFAULT_ATTACK_RATE },
    [Entities.SKELETON]: { moveSpeed: 350, attackRate: 1300 },
    [Entities.SKELETON2]: { moveSpeed: 200, attackRate: 1300 },
    [Entities.SPECTRE]: { moveSpeed: 150, attackRate: 900 },
    [Entities.DEATHKNIGHT]: { moveSpeed: 220, attackRate: 800 },
    [Entities.GOBLIN]: { moveSpeed: 150, attackRate: 700 },
    [Entities.OGRE]: { moveSpeed: 300, attackRate: DEFAULT_ATTACK_RATE },
    [Entities.CRAB]: { moveSpeed: 200, attackRate: DEFAULT_ATTACK_RATE },
    [Entities.SNAKE]: { moveSpeed: 200, attackRate: DEFAULT_ATTACK_RATE },
    [Entities.EYE]: { moveSpeed: 200, attackRate: DEFAULT_ATTACK_RATE },
    [Entities.BAT]: { moveSpeed: 120, attackRate: DEFAULT_ATTACK_RATE },
    [Entities.WIZARD]: { moveSpeed: 200, attackRate: DEFAULT_ATTACK_RATE },
    [Entities.BOSS]: { moveSpeed: 300, attackRate: 2000 }
};

/**
 * The client animates a mob with these, and the server times its hits with
 * them: both have to agree for a hit to land when it is seen landing.
 */
export function getMobTiming(kind: number): MobTiming {
    return timings[kind] ?? { moveSpeed: 200, attackRate: DEFAULT_ATTACK_RATE };
}
