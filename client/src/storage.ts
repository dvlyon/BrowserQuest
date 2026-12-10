import log from './lib/log.ts';

export interface StoredPlayer {
    name: string;
    /** Weapon sprite name, e.g. "sword1". */
    weapon: string;
    /** Armor sprite name, e.g. "clotharmor". */
    armor: string;
    /** Data URL of the player's avatar. */
    image: string;
    /**
     * The secret the server gave with the character, which gives access to it.
     * Empty until the server has given one.
     */
    token: string;
}

export interface StoredAchievements {
    /** Ids of the unlocked achievements. */
    unlocked: number[];
    ratCount: number;
    skeletonCount: number;
    totalKills: number;
    totalDmg: number;
    totalRevives: number;
}

/** What is persisted in localStorage.data, as JSON. */
export interface StorageData {
    hasAlreadyPlayed: boolean;
    player: StoredPlayer;
    achievements: StoredAchievements;
}

const supportsLocalStorage = (function() {
    try {
        localStorage.setItem('bq-test', 'bq-test');
        localStorage.removeItem('bq-test');
        return true;
    } catch(e) {
        return false;
    }
})();

class Storage {
    data!: StorageData;

    constructor() {
        this.resetData();

        if(this.hasLocalStorage() && localStorage.data) {
            const stored = Storage.parse(localStorage.data);

            if(stored) {
                this.data = stored;
            } else {
                log.error("Ignoring saved data that cannot be read.");
            }
        }
    }

    /** The saved data, or null when it is not what save() writes. */
    static parse(json: string): StorageData | null {
        let data: Partial<StorageData> | null;

        try {
            data = JSON.parse(json);
        } catch(e) {
            return null;
        }

        const player = data?.player,
            achievements = data?.achievements,
            counters = ["ratCount", "skeletonCount", "totalKills", "totalDmg", "totalRevives"] as const;

        if(data
        && typeof data.hasAlreadyPlayed === "boolean"
        && player
        && [player.name, player.weapon, player.armor, player.image].every((value) => typeof value === "string")
        && achievements
        && Array.isArray(achievements.unlocked)
        && counters.every((counter) => typeof achievements[counter] === "number")) {
            // Data saved before the server kept the characters has no token.
            if(typeof player.token !== "string") {
                player.token = "";
            }
            return data as StorageData;
        }
        return null;
    }

    resetData(): void {
        this.data = {
            hasAlreadyPlayed: false,
            player: {
                name: "",
                weapon: "",
                armor: "",
                image: "",
                token: ""
            },
            achievements: {
                unlocked: [],
                ratCount: 0,
                skeletonCount: 0,
                totalKills: 0,
                totalDmg: 0,
                totalRevives: 0
            }
        };
    }

    hasLocalStorage(): boolean {
        return supportsLocalStorage;
    }

    save(): void {
        if(this.hasLocalStorage()) {
            localStorage.data = JSON.stringify(this.data);
        }
    }

    clear(): void {
        if(this.hasLocalStorage()) {
            localStorage.data = "";
            this.resetData();
        }
    }

    // Player

    hasAlreadyPlayed(): boolean {
        return this.data.hasAlreadyPlayed;
    }

    initPlayer(name: string): void {
        this.data.hasAlreadyPlayed = true;
        this.setPlayerName(name);
    }
    
    setPlayerName(name: string): void {
        this.data.player.name = name;
        this.save();
    }

    setPlayerToken(token: string): void {
        this.data.player.token = token;
        this.save();
    }

    setPlayerImage(img: string): void {
        this.data.player.image = img;
        this.save();
    }

    setPlayerArmor(armor: string): void {
        this.data.player.armor = armor;
        this.save();
    }

    setPlayerWeapon(weapon: string): void {
        this.data.player.weapon = weapon;
        this.save();
    }

    savePlayer(img: string, armor: string, weapon: string): void {
        this.setPlayerImage(img);
        this.setPlayerArmor(armor);
        this.setPlayerWeapon(weapon);
    }

    // Achievements

    hasUnlockedAchievement(id: number): boolean {
        return this.data.achievements.unlocked.includes(id);
    }

    unlockAchievement(id: number): boolean {
        if(!this.hasUnlockedAchievement(id)) {
            this.data.achievements.unlocked.push(id);
            this.save();
            return true;
        }
        return false;
    }

    getAchievementCount(): number {
        return this.data.achievements.unlocked.length;
    }

    // Angry rats
    getRatCount(): number {
        return this.data.achievements.ratCount;
    }

    incrementRatCount(): void {
        if(this.data.achievements.ratCount < 10) {
            this.data.achievements.ratCount++;
            this.save();
        }
    }
    
    // Skull Collector
    getSkeletonCount(): number {
        return this.data.achievements.skeletonCount;
    }

    incrementSkeletonCount(): void {
        if(this.data.achievements.skeletonCount < 10) {
            this.data.achievements.skeletonCount++;
            this.save();
        }
    }

    // Meatshield
    getTotalDamageTaken(): number {
        return this.data.achievements.totalDmg;
    }

    addDamage(damage: number): void {
        if(this.data.achievements.totalDmg < 5000) {
            this.data.achievements.totalDmg += damage;
            this.save();
        }
    }
    
    // Hunter
    getTotalKills(): number {
        return this.data.achievements.totalKills;
    }

    incrementTotalKills(): void {
        if(this.data.achievements.totalKills < 50) {
            this.data.achievements.totalKills++;
            this.save();
        }
    }

    // Still Alive
    getTotalRevives(): number {
        return this.data.achievements.totalRevives;
    }

    incrementRevives(): void {
        if(this.data.achievements.totalRevives < 5) {
            this.data.achievements.totalRevives++;
            this.save();
        }
    }
}

export default Storage;
