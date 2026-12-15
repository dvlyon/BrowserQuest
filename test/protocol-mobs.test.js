import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { E, FIRST_RAT_ID, M, TILES, WAY_TO_GOBLINS, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { server, join, whereIs, walkTo, arrive, attack, die } = useServer();

    describe('mobs', () => {
        test('a player hurt to death can enter the game again', async () => {
            const player = await join();

            await walkTo(player, TILES.hub);
            assert.ok(await die(player) <= 0, 'player should be dead');

            // A dead player is no longer in the world...
            const witness = await join('witness');
            witness.send([M.WHO, player.id]);
            await assert.rejects(witness.next((m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === player.id,
                                              'spawn of the dead player', 200), /Timed out/);

            // ...until it says HELLO again, on the same connection.
            player.send([M.HELLO, 'phoenix', player.token]);
            const welcome = await player.nextOfType(M.WELCOME);
            assert.equal(welcome[1], player.id);
            assert.equal(welcome[2], 'tester', 'it stays who it was');
            assert.equal(welcome[5], 80);
            assert.deepEqual(await server.status(), [2, 0]);
        });

        test('an aggressive mob goes after a player who comes close, and hits it, without the client saying so', async () => {
            const player = await join();
            const isAttackOnPlayer = (m) => Array.isArray(m) && m[0] === M.ATTACK && m[2] === player.id;

            // ZONE on the way, as the client sends it: attacks are only announced
            // to the players of the zones around.
            await walkTo(player, TILES.hub, ...WAY_TO_GOBLINS.slice(0, -1));
            player.send([M.ZONE]);
            await walkTo(player, WAY_TO_GOBLINS.at(-1));
            player.send([M.ZONE]);
            const [, mobId] = await player.next(isAttackOnPlayer, 'a mob attacking the player', 15000);
            assert.equal((await whereIs(player, mobId)).kind, E.GOBLIN);

            const [, health, isRegen] = await player.nextOfType(M.HEALTH, 15000);
            assert.ok(health < player.hitPoints, `health should be under ${player.hitPoints}, got ${health}`);
            assert.ok(!isRegen);
        });

        test('a mob which is not aggressive leaves a player standing next to it alone', async () => {
            const player = await join();
            const isAttackOnPlayer = (m) => Array.isArray(m) && m[0] === M.ATTACK && m[2] === player.id;

            // Rats only fight back.
            await walkTo(player, TILES.hub, TILES.west);
            player.send([M.ZONE]);
            await arrive(player);
            const rat = await whereIs(player, FIRST_RAT_ID + 2);
            await walkTo(player, [rat.x, rat.y]);
            await arrive(player);

            await assert.rejects(player.next(isAttackOnPlayer, 'a mob attacking the player', 1500), /Timed out/);
        });

        test('a mob which has to chase the player does not hit before it can get there', async () => {
            const player = await join();
            const isHurt = (m) => Array.isArray(m) && m[0] === M.HEALTH && !m[2];

            // Make a rat angry, then walk away: 26 tiles, which takes a rat 9 s.
            await walkTo(player, TILES.hub, TILES.west);
            player.send([M.ZONE]);
            await attack(player, FIRST_RAT_ID + 2);
            player.send([M.HIT, FIRST_RAT_ID + 2]);
            await player.nextOfType(M.DAMAGE);

            await walkTo(player, TILES.hub);
            await arrive(player);
            player.discard(isHurt);
            await assert.rejects(player.next(isHurt, 'a hit', 2000), /Timed out/);
        });
    });
});
