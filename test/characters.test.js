import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, test } from 'node:test';
import Types from '../shared/src/gametypes.ts';
import CharacterStore, { IN_MEMORY } from '../server/src/characters.ts';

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
                         { id: undefined, name: 'alice', armor: E.CLOTHARMOR, weapon: E.SWORD1, checkpoint: null });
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
