import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, test } from 'node:test';
import GameMap from '../server/src/map.ts';
import { rootDir } from './helpers.js';

describe('server map', () => {
    let map;

    before(async () => {
        map = new GameMap(path.join(rootDir, 'server/maps/world_server.json'));
        await new Promise((resolve) => map.ready(resolve));
    });

    test('a group is adjacent to its eight neighbours and itself', () => {
        const positions = map.getAdjacentGroupPositions('2-2').map((p) => `${p.x}-${p.y}`);

        for(const id of ['1-1', '2-1', '3-1', '1-2', '2-2', '3-2', '1-3', '2-3', '3-3']) {
            assert.ok(positions.includes(id), `${id} should be adjacent to 2-2`);
        }
    });

    test('adjacent groups never lie outside the map', () => {
        for(const id of ['0-0', `${map.groupWidth - 1}-${map.groupHeight - 1}`]) {
            for(const p of map.getAdjacentGroupPositions(id)) {
                assert.ok(p.x >= 0 && p.x < map.groupWidth && p.y >= 0 && p.y < map.groupHeight,
                          `${p.x}-${p.y} (adjacent to ${id}) is outside the map`);
            }
        }
    });

    test('groups connected by a door are adjacent, each listed once', () => {
        let connections = 0;

        for(const [id, connected] of Object.entries(map.connectedGroups)) {
            const adjacent = map.getAdjacentGroupPositions(id).map((p) => `${p.x}-${p.y}`);

            assert.equal(new Set(adjacent).size, adjacent.length, `duplicates in groups adjacent to ${id}`);
            for(const position of connected) {
                assert.ok(adjacent.includes(`${position.x}-${position.y}`),
                          `${position.x}-${position.y} should be adjacent to ${id} (door)`);
                connections += 1;
            }
        }
        assert.ok(connections > 0, 'the map should have doors');
    });
});
