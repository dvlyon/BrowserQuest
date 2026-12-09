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

    describe('route to the side of a tile', () => {
        const hub = { x: 41, y: 222 };

        before(() => map.generateCollisionGrid());

        test('ends above, below, left or right of the tile, on the closest side', () => {
            assert.deepEqual(map.findRouteNextTo(hub, 45, 222, 150), { x: 44, y: 222, steps: 3 });
            // The door of a house: walls on both sides, so the only way in is from below.
            assert.deepEqual(map.findRouteNextTo({ x: 50, y: 206 }, 51, 205, 150), { x: 51, y: 206, steps: 1 });
        });

        test('takes no step when already beside the tile', () => {
            assert.deepEqual(map.findRouteNextTo({ x: 44, y: 222 }, 45, 222, 150), { x: 44, y: 222, steps: 0 });
        });

        test('counts the steps around obstacles, not the straight distance', () => {
            const route = map.findRouteNextTo(hub, 58, 207, 150);

            assert.deepEqual(route, { x: 59, y: 207, steps: 57 });
            assert.ok(route.steps > Math.abs(route.x - hub.x) + Math.abs(route.y - hub.y));
        });

        test('is undefined when the tile cannot be walked to, or is too far', () => {
            // Inside a house, which only a door leads to.
            assert.equal(map.findRouteNextTo(hub, 154, 143, 150), undefined);
            assert.equal(map.findRouteNextTo(hub, 58, 207, 56), undefined);
        });
    });
});
