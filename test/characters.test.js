import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, test } from 'node:test';
import Types from '../shared/src/gametypes.ts';
import CharacterStore, { IN_MEMORY } from '../server/src/characters.ts';
import { Achievements } from '../shared/src/achievements.ts';

const NO_PROGRESS = { unlocked: [], ratKills: 0, skeletonKills: 0, kills: 0, damageTaken: 0, revives: 0 };

const E = Types.Entities;

describe('character store', () => {
    let dir;
    let filepath;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserquest-store-'));
        // The store creates the directories its file is in.
        filepath = path.join(dir, 'data', 'characters.sqlite');
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    test('a new character has the starting equipment and no checkpoint', () => {
        const store = new CharacterStore(IN_MEMORY);
        const { character, token } = store.create('alice');

        assert.deepEqual({ ...character, id: undefined },
                         { id: undefined, name: 'alice', armor: E.CLOTHARMOR, weapon: E.SWORD1, checkpoint: null,
                           progress: NO_PROGRESS });
        assert.deepEqual(store.find(token), character);
        store.close();
    });

    test('only the right token finds a character', () => {
        const store = new CharacterStore(IN_MEMORY);
        const { token } = store.create('alice');

        assert.equal(store.find(''), undefined);
        assert.equal(store.find(token + 'x'), undefined);
        assert.equal(store.find(token.slice(1)), undefined);
        assert.equal(store.find('x'.repeat(10000)), undefined);
        store.close();
    });

    test('what is saved is there when the file is opened again', () => {
        let store = new CharacterStore(filepath);
        const { character, token } = store.create('alice');

        character.armor = E.PLATEARMOR;
        character.weapon = E.AXE;
        character.checkpoint = 8;
        character.progress = { unlocked: [Achievements.FAT_LOOT, Achievements.HERO], ratKills: 3, skeletonKills: 10,
                               kills: 42, damageTaken: 1234, revives: 2 };
        store.save(character);
        store.close();

        store = new CharacterStore(filepath);
        assert.deepEqual(store.find(token), character);
        assert.notEqual(store.create('bob').character.id, character.id);
        store.close();
    });

    test('the file does not hold the tokens themselves', () => {
        const store = new CharacterStore(filepath);
        const { token } = store.create('alice');
        store.close();

        const db = new DatabaseSync(filepath);
        const row = db.prepare('SELECT * FROM characters').get();
        db.close();

        assert.ok(!Object.values(row).includes(token));
        assert.match(row.token_hash, /^[0-9a-f]{64}$/);
    });

    test('kinds which are not an armor or a weapon fall back to the starting equipment', () => {
        const store = new CharacterStore(filepath);
        const { character, token } = store.create('alice');

        store.save({ ...character, armor: E.RAT, weapon: 9999 });
        const found = store.find(token);

        assert.equal(found.armor, E.CLOTHARMOR);
        assert.equal(found.weapon, E.SWORD1);
        store.close();
    });

    test('achievements which no longer exist are dropped, and counts are kept within their goal', () => {
        const store = new CharacterStore(filepath);
        const { character, token } = store.create('alice');

        store.save({ ...character, progress: { unlocked: [Achievements.COWARD, 999, Achievements.COWARD, 'x'],
                                               ratKills: 50, skeletonKills: -4, kills: 7, damageTaken: 99999,
                                               revives: 5 } });
        assert.deepEqual(store.find(token).progress,
                         { unlocked: [Achievements.COWARD], ratKills: 10, skeletonKills: 0, kills: 7,
                           damageTaken: 5000, revives: 5 });
        store.close();

        // A list which is not one at all.
        const db = new DatabaseSync(filepath);
        db.exec("UPDATE characters SET achievements = 'nonsense'");
        db.close();

        const reopened = new CharacterStore(filepath);
        assert.deepEqual(reopened.find(token).progress.unlocked, []);
        reopened.close();
    });

    test('a file from before the server kept achievements is brought up to date, characters included', () => {
        const plain = filepath.replace('data' + path.sep, '');
        const db = new DatabaseSync(plain);

        // Schema 1, as the server first wrote it.
        db.exec(`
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
        `);
        db.prepare('INSERT INTO characters (token_hash, name, armor, weapon, checkpoint, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(crypto.createHash('sha256').update('old-token').digest('hex'), 'veteran', E.PLATEARMOR, E.AXE, 3, 1, 1);
        db.close();

        let store = new CharacterStore(plain);
        const veteran = store.find('old-token');

        assert.deepEqual({ ...veteran, id: undefined },
                         { id: undefined, name: 'veteran', armor: E.PLATEARMOR, weapon: E.AXE, checkpoint: 3,
                           progress: NO_PROGRESS });
        veteran.progress.unlocked.push(Achievements.HUNTER);
        store.save(veteran);
        store.close();

        // Opening it again changes nothing more.
        store = new CharacterStore(plain);
        assert.deepEqual(store.find('old-token').progress.unlocked, [Achievements.HUNTER]);
        store.close();
    });

    test('a file written by a newer server is refused rather than misread', () => {
        const db = new DatabaseSync(filepath.replace('data' + path.sep, ''));
        db.exec('PRAGMA user_version = 99');
        db.close();

        assert.throws(() => new CharacterStore(filepath.replace('data' + path.sep, '')), /newer server/);
    });

    test('starting a session ends the one which was playing the character', () => {
        const store = new CharacterStore(IN_MEMORY);
        const ended = [];
        const first = () => ended.push('first');
        const second = () => ended.push('second');

        store.startSession(1, first);
        store.startSession(2, () => ended.push('other'));
        store.startSession(1, second);
        assert.deepEqual(ended, ['first']);

        // The first session ending late does not free the character for a third to take silently.
        store.endSession(1, first);
        store.startSession(1, () => {});
        assert.deepEqual(ended, ['first', 'second']);
        store.close();
    });
});
