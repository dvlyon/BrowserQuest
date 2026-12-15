/**
 * The achievements of the game, by id. The server decides when a character
 * gets one and remembers it; the client knows what they are called.
 */
export const Achievements = {
    A_TRUE_WARRIOR: 1,
    INTO_THE_WILD: 2,
    ANGRY_RATS: 3,
    SMALL_TALK: 4,
    FAT_LOOT: 5,
    UNDERGROUND: 6,
    AT_WORLDS_END: 7,
    COWARD: 8,
    TOMB_RAIDER: 9,
    SKULL_COLLECTOR: 10,
    NINJA_LOOT: 11,
    NO_MANS_LAND: 12,
    HUNTER: 13,
    STILL_ALIVE: 14,
    MEATSHIELD: 15,
    HOT_SPOT: 16,
    HERO: 17,
    FOXY: 18,
    FOR_SCIENCE: 19,
    RICKROLLD: 20
} as const;

export type AchievementName = keyof typeof Achievements;

const ids: ReadonlySet<number> = new Set(Object.values(Achievements));

export function isAchievement(id: unknown): id is number {
    return typeof id === "number" && ids.has(id);
}
