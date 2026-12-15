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

    describe('walk from a tile to another', () => {
        const hub = { x: 41, y: 222 };
        // Behind a wall as seen from the hub: 32 tiles away, 58 steps around the wall.
        const behindWall = { x: 59, y: 208 };
        const steps = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

        before(() => map.generateCollisionGrid());

        test('goes straight across open ground', () => {
            const { path } = map.findPath(hub, { x: 41, y: 209 }, 1000);

            assert.equal(path.length - 1, 13);
            assert.deepEqual(path[0], hub);
            assert.deepEqual(path.at(-1), { x: 41, y: 209 });
        });

        test('goes around obstacles, one walkable tile at a time', () => {
            const { path } = map.findPath(hub, behindWall, 5000);

            assert.equal(path.length - 1, 58);
            assert.ok(path.length - 1 > steps(hub, behindWall));
            path.forEach((tile, i) => {
                assert.ok(map.isWalkable(tile.x, tile.y), `(${tile.x}, ${tile.y}) cannot be walked on`);
                if(i > 0) {
                    assert.equal(steps(tile, path[i - 1]), 1, `step ${i} is not to a tile beside the last one`);
                }
            });
        });

        test('is the shortest there is', () => {
            // findRouteNextTo looks in every direction, one step further at a time.
            const route = map.findRouteNextTo(hub, 58, 207, 150);

            assert.equal(map.findPath(hub, route, 5000).path.length - 1, route.steps);
        });

        test('stays on the tile when it is already there', () => {
            assert.deepEqual(map.findPath(hub, hub, 1000).path, [hub]);
        });

        test('finds none between two parts of the map cut off from each other, at no cost', () => {
            // Inside a house, which only a door leads to; then a walled garden.
            assert.deepEqual(map.findPath(hub, { x: 154, y: 143 }, 100000), { path: undefined, visited: 0 });
            assert.deepEqual(map.findPath({ x: 15, y: 210 }, { x: 5, y: 210 }, 100000), { path: undefined, visited: 0 });
            assert.equal(map.areConnected({ x: 15, y: 210 }, { x: 5, y: 210 }), false);
        });

        test('finds none to or from a tile which cannot be walked on', () => {
            assert.equal(map.isWalkable(57, 208), false);
            assert.equal(map.findPath(hub, { x: 57, y: 208 }, 100000).path, undefined);
            assert.equal(map.findPath({ x: 57, y: 208 }, hub, 100000).path, undefined);
            assert.equal(map.findPath(hub, { x: -3, y: 222 }, 100000).path, undefined);
        });

        test('gives up after looking at as many tiles as allowed, and says how many', () => {
            const whole = map.findPath(hub, behindWall, 100000);

            assert.ok(whole.visited > 100);
            assert.deepEqual(map.findPath(hub, behindWall, 100), { path: undefined, visited: 100 });
            assert.deepEqual(map.findPath(hub, behindWall, 0), { path: undefined, visited: 0 });
        });
    });
});
