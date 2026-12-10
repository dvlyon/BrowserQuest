import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import { Entities, isArmor, isWeapon } from '../../shared/src/gametypes.ts';

/** What the server keeps of a character between two visits. */
export interface Character {
    readonly id: number;
    name: string;
    /** Armor kind. */
    armor: number;
    /** Weapon kind. */
    weapon: number;
    /** Id of the last checkpoint the character went through, where it comes back to. */
    checkpoint: number | null;
}

/** Longest token a client may send. The server's own are 32 characters long. */
export const MAX_TOKEN_LENGTH = 64;

/** Passed as the file path to keep the characters in memory only. */
export const IN_MEMORY = ':memory:';

const SCHEMA_VERSION = 1;

/**
 * Characters, kept in an SQLite file.
 *
 * A character belongs to whoever holds its token: a random secret the server
 * hands out with a new character, and which the client sends back to play it
 * again. Only a hash of the token is stored, so that the file alone does not
 * give access to the characters.
 */
export default class CharacterStore {
    private readonly db: DatabaseSync;
    private readonly insertStatement: StatementSync;
    private readonly findStatement: StatementSync;
    private readonly saveStatement: StatementSync;
    private readonly seenStatement: StatementSync;
    /** For each character being played, what ends its session. */
    private readonly sessions = new Map<number, () => void>();

    constructor(filepath: string) {
        if(filepath !== IN_MEMORY) {
            fs.mkdirSync(path.dirname(filepath), { recursive: true });
        }
        this.db = new DatabaseSync(filepath);
        this.db.exec("PRAGMA journal_mode = WAL");
        this.migrate();

        this.insertStatement = this.db.prepare(
            "INSERT INTO characters (token_hash, name, armor, weapon, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?)");
        this.findStatement = this.db.prepare(
            "SELECT id, name, armor, weapon, checkpoint FROM characters WHERE token_hash = ?");
        this.saveStatement = this.db.prepare(
            "UPDATE characters SET name = ?, armor = ?, weapon = ?, checkpoint = ? WHERE id = ?");
        this.seenStatement = this.db.prepare("UPDATE characters SET seen_at = ? WHERE id = ?");
    }

    private migrate(): void {
        const row = this.db.prepare("PRAGMA user_version").get();
        const version = Number(row?.["user_version"] ?? 0);

        if(version > SCHEMA_VERSION) {
            throw new Error("The character database was written by a newer server (schema " + version + ")");
        }
        if(version < 1) {
            this.db.exec(`
                BEGIN;
                CREATE TABLE characters (
                    id INTEGER PRIMARY KEY,
                    token_hash TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    armor INTEGER NOT NULL,
                    weapon INTEGER NOT NULL,
                    checkpoint INTEGER,
                    created_at INTEGER NOT NULL,
                    seen_at INTEGER NOT NULL
                ) STRICT;
                PRAGMA user_version = 1;
                COMMIT;
            `);
        }
    }

    private static hash(token: string): string {
        return crypto.createHash('sha256').update(token).digest('hex');
    }

    /** Creates a character with the starting equipment, and the token which gives access to it. */
    create(name: string): { character: Character; token: string } {
        const token = crypto.randomBytes(24).toString('base64url');
        const now = Date.now();
        const armor = Entities.CLOTHARMOR;
        const weapon = Entities.SWORD1;
        const { lastInsertRowid } = this.insertStatement.run(CharacterStore.hash(token), name, armor, weapon, now, now);

        return { character: { id: Number(lastInsertRowid), name, armor, weapon, checkpoint: null }, token };
    }

    /** The character this token gives access to, if there is one. */
    find(token: string): Character | undefined {
        if(token === "" || token.length > MAX_TOKEN_LENGTH) {
            return undefined;
        }

        const row = this.findStatement.get(CharacterStore.hash(token));

        if(!row) {
            return undefined;
        }

        const armor = Number(row["armor"]);
        const weapon = Number(row["weapon"]);
        const id = Number(row["id"]);

        this.seenStatement.run(Date.now(), id);
        return {
            id,
            name: String(row["name"]),
            // Kinds which are no longer an armor or a weapon fall back to the starting equipment.
            armor: isArmor(armor) ? armor : Entities.CLOTHARMOR,
            weapon: isWeapon(weapon) ? weapon : Entities.SWORD1,
            checkpoint: row["checkpoint"] === null ? null : Number(row["checkpoint"])
        };
    }

    save(character: Character): void {
        this.saveStatement.run(character.name, character.armor, character.weapon, character.checkpoint, character.id);
    }

    /**
     * Marks a character as being played, and ends the session which was
     * playing it until now: a character is in one place at a time.
     */
    startSession(id: number, end: () => void): void {
        const endPrevious = this.sessions.get(id);

        this.sessions.set(id, end);
        endPrevious?.();
    }

    /** Called when a session is over, with what was given to startSession(). */
    endSession(id: number, end: () => void): void {
        if(this.sessions.get(id) === end) {
            this.sessions.delete(id);
        }
    }

    close(): void {
        this.db.close();
    }
}
