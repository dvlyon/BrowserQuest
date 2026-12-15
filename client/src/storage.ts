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

/** What is persisted in localStorage.data, as JSON. */
export interface StorageData {
    hasAlreadyPlayed: boolean;
    player: StoredPlayer;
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

        const player = data?.player;

        if(data
        && typeof data.hasAlreadyPlayed === "boolean"
        && player
        && [player.name, player.weapon, player.armor, player.image].every((value) => typeof value === "string")) {
            // Only what is still kept here: achievements were, before the server
            // kept them, and so was nothing of the token before it kept characters.
            return {
                hasAlreadyPlayed: data.hasAlreadyPlayed,
                player: {
                    name: player.name,
                    weapon: player.weapon,
                    armor: player.armor,
                    image: player.image,
                    token: typeof player.token === "string" ? player.token : ""
                }
            };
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

    /**
     * Takes over a character which was played in another browser: its token
     * was typed here as a recovery code. Its picture comes the next time it is played.
     */
    adoptPlayer(name: string, token: string, armor: string, weapon: string): void {
        this.data = { hasAlreadyPlayed: true, player: { name, weapon, armor, image: "", token } };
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
}

export default Storage;
