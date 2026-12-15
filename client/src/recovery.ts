import Types from '../../shared/src/gametypes.ts';
import type { Config } from './config.ts';

/** What the server tells of the character a recovery code gives access to. */
export interface RecoveredCharacter {
    name: string;
    /** Armor sprite name, e.g. "clotharmor". */
    armor: string;
    /** Weapon sprite name, e.g. "sword1". */
    weapon: string;
}

/** How long the server gets to answer, in ms. */
const TIMEOUT = 10000;

/** A recovery code as it was typed or pasted: without the spaces and line breaks around or inside it. */
export function cleanCode(typed: string): string {
    return typed.replace(/\s+/g, '');
}

/**
 * Asks the game server which character a recovery code gives access to.
 * Resolves with null when there is none, and rejects when the server cannot
 * be asked. The code is the token of the character: the secret its browser keeps.
 */
export function askCharacter(config: Config, code: string): Promise<RecoveredCharacter | null> {
    return new Promise((resolve, reject) => {
        const protocol = (window.location.protocol === "https:") ? "wss://" : "ws://";
        const connection = new WebSocket(protocol + config.host + ":" + config.port + "/");
        let isAnswered = false;

        const timer = setTimeout(() => connection.close(), TIMEOUT);

        connection.onmessage = (event) => {
            if(event.data === "go") {
                connection.send(JSON.stringify([Types.Messages.CHARACTER, code]));
                return;
            }

            let answer: unknown;

            try {
                answer = JSON.parse(event.data);
            } catch {
                return;
            }
            if(Array.isArray(answer) && answer[0] === Types.Messages.CHARACTER) {
                const [, name, armor, weapon] = answer;

                isAnswered = true;
                resolve(typeof name === "string"
                    ? { name,
                        armor: Types.getKindAsString(armor) ?? "clotharmor",
                        weapon: Types.getKindAsString(weapon) ?? "sword1" }
                    : null);
                connection.close();
            }
        };
        connection.onclose = () => {
            clearTimeout(timer);
            if(!isAnswered) {
                reject(new Error("The server did not answer"));
            }
        };
    });
}
