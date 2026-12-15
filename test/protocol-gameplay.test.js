import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { eventually } from './helpers.js';
import { E, FIRST_RAT_ID, M, TILES, isType, sleep, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { join, whereIs, walkTo, arrive, attack } = useServer();

    describe('gameplay', () => {
        test('WHO answers with the spawn state of the requested entities', async () => {
            const alice = await join('alice');
            const bob = await join('bob');

            await walkTo(alice, TILES.hub);
            await walkTo(bob, TILES.hub);
            bob.send([M.ZONE]);

            const { kind, x, y, spawn } = await whereIs(bob, alice.id);
            assert.equal(kind, E.WARRIOR);
            assert.deepEqual([x, y], TILES.hub);
            assert.equal(spawn[5], 'alice');
            assert.equal(spawn[7], E.CLOTHARMOR);
            assert.equal(spawn[8], E.SWORD1);
        });

        test('MOVE updates the position, and is ignored when out of bounds or between tiles', async () => {
            const alice = await join('alice');
            const bob = await join('bob');
            const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            let moved = false;

            alice.send([M.MOVE, -5, -5]);
            alice.send([M.MOVE, 100000, 100000]);
            alice.send([M.MOVE, alice.x + 0.5, alice.y]);
            // Alice asks about herself: on one connection the server handles her
            // MOVE before her WHO, which is not guaranteed across two connections.
            let position = await whereIs(alice, alice.id);
            assert.deepEqual([position.x, position.y], [alice.x, alice.y]);

            // At least one tile next to a starting position is walkable.
            for(const [dx, dy] of neighbours) {
                alice.send([M.MOVE, alice.x + dx, alice.y + dy]);
                position = await whereIs(alice, alice.id);
                if(position.x === alice.x + dx && position.y === alice.y + dy) {
                    moved = true;
                    break;
                }
            }
            assert.ok(moved, 'player should have moved to a neighbouring tile');

            // Another player nearby sees the same position. Retried, since an older
            // spawn announcement of Alice may still be on its way to Bob.
            await walkTo(bob, TILES.hub);
            bob.send([M.ZONE]);
            await eventually(async () => {
                const seenByBob = await whereIs(bob, alice.id);
                return seenByBob.x === position.x && seenByBob.y === position.y;
            }, "Bob to see the new position of Alice");
        });

        test('a player is announced to another one only when entering their surroundings', async () => {
            const alice = await join('alice');
            const bob = await join('bob');
            const isAliceSpawn = (m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === alice.id;
            // Like the real client, send ZONE after a move: that is when the server
            // updates which zone group a player belongs to.
            const settle = async (player, tile) => {
                player.send([M.ZONE]);
                const position = await whereIs(player, player.id);
                assert.deepEqual([position.x, position.y], tile);
            };

            await walkTo(bob, TILES.hub, TILES.north);
            await settle(bob, TILES.north);

            // Entering Bob's surroundings from elsewhere: Bob is told about Alice.
            await walkTo(alice, TILES.hub, TILES.farSouth);
            await settle(alice, TILES.farSouth);
            bob.discard(isAliceSpawn);
            await walkTo(alice, TILES.southWest, TILES.west);
            await settle(alice, TILES.west);
            const spawn = await bob.next(isAliceSpawn, 'spawn of Alice');
            assert.deepEqual(spawn.slice(3, 5), TILES.west);

            // Moving between two groups which both surround Bob: he already knows
            // Alice, so he gets her move but no second announcement.
            bob.discard(isAliceSpawn);
            await walkTo(alice, TILES.hub, TILES.southEast);
            await settle(alice, TILES.southEast);
            assert.deepEqual(await bob.next((m) => Array.isArray(m) && m[0] === M.MOVE && m[1] === alice.id
                                                   && m[2] === TILES.southEast[0], 'move of Alice'),
                             [M.MOVE, alice.id, ...TILES.southEast]);
            await assert.rejects(bob.next(isAliceSpawn, 'a second spawn of Alice', 300), /Timed out/);
        });

        test('CHAT is echoed to the zone, sanitised and truncated', async () => {
            const player = await join();

            player.send([M.CHAT, 'hello <i>world</i> & co']);
            assert.deepEqual(await player.nextOfType(M.CHAT), [M.CHAT, player.id, 'hello world &amp; co']);

            player.send([M.CHAT, 'x'.repeat(100)]);
            assert.equal((await player.nextOfType(M.CHAT))[2].length, 60);
        });

        test('hitting a mob reports damage, then the kill', async () => {
            const player = await join();
            let killed = false;

            await walkTo(player, TILES.hub, TILES.west);
            player.send([M.ZONE]);
            assert.equal((await whereIs(player, FIRST_RAT_ID)).kind, E.RAT);

            await attack(player, FIRST_RAT_ID);
            for(let i = 0; i < 20 && !killed; i += 1) {
                await sleep(650); // the server ignores hits less than 600 ms apart
                player.send([M.HIT, FIRST_RAT_ID]);

                const damage = await player.nextOfType(M.DAMAGE);
                assert.equal(damage[1], FIRST_RAT_ID);
                assert.ok(damage[2] > 0);

                killed = await player.nextOfType(M.KILL, 200).then(
                    (kill) => { assert.equal(kill[1], E.RAT); return true; },
                    () => false
                );
            }
            assert.ok(killed, 'rat should die within 20 hits');
        });

        test('TELEPORT through a door moves the player and sends the entities around the destination', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.north, TILES.door);
            await arrive(player);
            player.discard(isType(M.LIST));
            player.send([M.TELEPORT, ...TILES.indoors]);

            const list = await player.nextOfType(M.LIST);
            assert.ok(list.length > 1);

            const position = await whereIs(player, player.id);
            assert.deepEqual([position.x, position.y], TILES.indoors);
        });

        test('a client can no longer report its own damage', async () => {
            const player = await join();

            player.send([9, FIRST_RAT_ID]); // 9 was HURT
            await player.waitForClose();
        });

        test('a client can no longer report which mobs it came close to', async () => {
            const player = await join();

            player.send([6, FIRST_RAT_ID]); // 6 was AGGRO
            await player.waitForClose();
        });
    });
});
