import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client, eventually, rootDir, runServerToExit, startServer } from './helpers.js';
import { E, M, TILES, sleep, useServer } from './protocol-harness.js';

describe('game server protocol', () => {
    const { server, connect, join, whereIs, walkTo, arrive } = useServer();

    describe('HTTP', () => {
        test('GET /status lists the player count of every world', async () => {
            assert.deepEqual(await server.status(), [0, 0]);
        });

        test('other paths answer 404', async () => {
            const response = await fetch(`${server.httpUrl}/nope`);
            assert.equal(response.status, 404);
        });
    });

    describe('handshake', () => {
        test('server sends "go", then answers HELLO with WELCOME', async () => {
            const player = await join('alice');

            assert.equal(typeof player.id, 'number');
            assert.equal(player.name, 'alice');
            assert.equal(player.hitPoints, 80); // cloth armor
            assert.ok(server.config.nb_worlds > 0);
            assert.ok(Number.isInteger(player.x) && Number.isInteger(player.y));
        });

        test('player starts inside one of the map starting areas', async () => {
            const player = await join();

            // Starting checkpoints of the bundled map all lie in this rectangle.
            assert.ok(player.x >= 13 && player.x <= 73, `x = ${player.x}`);
            assert.ok(player.y >= 208 && player.y <= 237, `y = ${player.y}`);
        });

        test('a new character has the starting equipment, and a token to play it again', async () => {
            const player = await join();

            assert.equal(player.armor, E.CLOTHARMOR);
            assert.equal(player.weapon, E.SWORD1);
            assert.match(player.newToken, /^[\w-]{32}$/);
        });

        test('name is stripped of markup and truncated to 15 characters', async () => {
            const tagged = await join('<b>bob</b>');
            assert.equal(tagged.name, 'bob');

            const long = await join('abcdefghijklmnopqrstuvwxyz');
            assert.equal(long.name, 'abcdefghijklmno');
        });

        test('an empty name gets a default', async () => {
            const player = await join('<script>alert(1)</script>');
            assert.equal(player.name, 'lorem ipsum');
        });

        test('player receives the population and the list of nearby entities', async () => {
            const player = await join();

            const population = await player.nextOfType(M.POPULATION);
            assert.equal(population[1], 1);

            const list = await player.nextOfType(M.LIST);
            assert.ok(list.length > 1, 'entity list should not be empty');
            assert.ok(!list.slice(1).includes(player.id), 'list should not contain the player itself');
        });

        test('every player gets a distinct id', async () => {
            const players = await Promise.all(Array.from({ length: 40 }, (_, i) => join(`player${i}`)));
            const ids = new Set(players.map((player) => player.id));

            assert.equal(ids.size, players.length);
        });

        test('/status counts connected players and forgets them when they leave', async () => {
            const player = await join();
            await join();
            assert.deepEqual(await server.status(), [2, 0]);

            await player.close();
            await eventually(async () => (await server.status())[0] === 1, 'player count to drop');
        });
    });

    describe('rejected input', () => {
        test('a first message other than HELLO closes the connection', async () => {
            const client = connect();
            await client.next((m) => m === 'go');
            client.send([M.MOVE, 1, 1]);
            await client.waitForClose();
        });

        test('a second HELLO closes the connection', async () => {
            const player = await join();
            player.send([M.HELLO, 'again', player.token]);
            await player.waitForClose();
        });

        test('invalid JSON closes the connection', async () => {
            const client = connect();
            await client.next((m) => m === 'go');
            client.sendRaw('{not json');
            await client.waitForClose();
        });

        test('JSON which is not an array closes the connection', async () => {
            const client = connect();
            await client.next((m) => m === 'go');
            client.sendRaw('{"hello": 1}');
            await client.waitForClose();
        });

        test('a message with the wrong parameters closes the connection', async () => {
            const wrongCount = await join();
            wrongCount.send([M.MOVE, 1]);
            await wrongCount.waitForClose();

            const wrongType = await join();
            wrongType.send([M.MOVE, '1', '2']);
            await wrongType.waitForClose();
        });

        test('a client can no longer say which equipment it has: such a HELLO closes the connection', async () => {
            const client = connect();

            await client.next((m) => m === 'go');
            client.send([M.HELLO, 'cheater', E.GOLDENARMOR, E.GOLDENSWORD]);
            await client.waitForClose();
        });

        test('a HELLO with a token longer than any the server gives closes the connection', async () => {
            const client = connect();

            await client.next((m) => m === 'go');
            client.send([M.HELLO, 'tester', 'x'.repeat(65)]);
            await client.waitForClose();
        });

        test('a message type sent as a string closes the connection', async () => {
            const player = await join();
            player.send([String(M.MOVE), player.x, player.y]);
            await player.waitForClose();
        });

        test('an unknown message type closes the connection', async () => {
            const player = await join();
            player.send([999]);
            await player.waitForClose();
        });
    });

    describe('characters', () => {
        test('the token gives the character back, whatever name is sent with it', async () => {
            const alice = await join('alice');
            await alice.close();

            const back = await join('mallory', alice.token);
            assert.equal(back.name, 'alice');
            assert.equal(back.newToken, '', 'the token is still the right one');
        });

        test('a token the server does not know starts a new character, with a new token', async () => {
            const player = await join('bob', 'not-a-token-the-server-gave');

            assert.equal(player.name, 'bob');
            assert.match(player.newToken, /^[\w-]{32}$/);
        });

        test('each new character gets its own token', async () => {
            const players = await Promise.all([join('one'), join('two')]);

            assert.notEqual(players[0].token, players[1].token);
        });

        test('a character is played in one place at a time: the earlier connection is closed', async () => {
            const first = await join('alice');
            const second = await join('alice', first.token);

            await first.waitForClose();
            await eventually(async () => (await server.status())[0] === 1, 'the earlier player to leave');
            // The later one plays on.
            const position = await whereIs(second, second.id);
            assert.deepEqual([position.x, position.y], [second.x, second.y]);
        });

        describe('recovery code', () => {
            /** Asks which character a code is the code of, as a browser which was given one does. */
            async function ask(code) {
                const client = connect();

                await client.next((m) => m === 'go');
                client.send([M.CHARACTER, code]);
                const answer = await client.nextOfType(M.CHARACTER);
                await client.waitForClose();
                return answer;
            }

            test('the token of a character tells which one it is, without entering the game', async () => {
                const player = await join('wanderer');
                await player.close();
                await eventually(async () => (await server.status())[0] === 0, 'the player to leave');

                assert.deepEqual(await ask(player.token), [M.CHARACTER, 'wanderer', E.CLOTHARMOR, E.SWORD1]);
                assert.deepEqual(await server.status(), [0, 0]);

                // Another browser can then play it with that token, as the first one does.
                const elsewhere = await join('whoever', player.token);
                assert.equal(elsewhere.name, 'wanderer');
                assert.equal(elsewhere.newToken, '');
            });

            test('a code which is not one tells nothing, and starts no character', async () => {
                assert.deepEqual(await ask('not-a-real-code'), [M.CHARACTER]);
                assert.deepEqual(await ask(''), [M.CHARACTER]);
                assert.deepEqual(await ask('x'.repeat(65)), [M.CHARACTER]);

                // Had the question started a character, the code would now be its token.
                const player = await join('tester', 'not-a-real-code');
                assert.match(player.newToken, /^[\w-]{32}$/);
            });

            test('asking is for a browser which is not in the game: a player who does is closed', async () => {
                const player = await join();

                player.send([M.CHARACTER, player.token]);
                await player.waitForClose();
            });

            test('a question with anything but a code closes the connection', async () => {
                const client = connect();

                await client.next((m) => m === 'go');
                client.send([M.CHARACTER, 12345]);
                await client.waitForClose();
            });
        });

        test('equipment picked up is kept with the character', async () => {
            const player = await join();

            await walkTo(player, TILES.hub, TILES.north);
            await arrive(player);
            player.send([M.ZONE]);

            // The sword comes back 30 seconds after an earlier test took it.
            const isSword = (m) => Array.isArray(m) && m[0] === M.SPAWN && m[2] === E.SWORD2
                                   && m[3] === TILES.sword[0] && m[4] === TILES.sword[1];
            let sword;
            await eventually(async () => {
                player.send([M.WHO, ...Array.from({ length: 400 }, (_, n) => Number('9' + n))]);
                sword = await player.next(isSword, 'spawn of the sword', 1000).catch(() => undefined);
                return sword !== undefined;
            }, 'the sword to lie on its tile', 40000);

            player.send([M.LOOTMOVE, ...TILES.sword, sword[1]]);
            await sleep(7 * 120);
            player.send([M.LOOT, sword[1]]);
            player.send([M.WHO, player.id]);
            await player.next((m) => Array.isArray(m) && m[0] === M.SPAWN && m[1] === player.id && m[8] === E.SWORD2,
                              'the player holding the sword');
            await player.close();

            const back = await join('tester', player.token);
            assert.equal(back.weapon, E.SWORD2);
            assert.equal(back.armor, E.CLOTHARMOR);
        });
    });
});

describe('server startup', () => {
    test('exits with an error when its port is already in use', async () => {
        const server = await startServer();

        try {
            const second = await runServerToExit({ port: server.port });

            assert.equal(second.code, 1);
            assert.match(second.output, /Could not listen on port/);
            // The first server is unaffected.
            assert.deepEqual(await server.status(), [0, 0]);
        } finally {
            await server.stop();
        }
    });
});

describe('server capacity', () => {
    test('connections are refused once every world is full', async () => {
        const server = await startServer({ nb_worlds: 1, nb_players_per_world: 1 });
        const first = new Client(server.wsUrl);
        let second;

        try {
            await first.next((m) => m === 'go');
            first.send([M.HELLO, 'first', '']);
            await first.nextOfType(M.WELCOME);

            // A world only counts players who completed the handshake.
            second = new Client(server.wsUrl);
            await second.waitForClose();
            assert.deepEqual(await server.status(), [1]);
        } finally {
            await first.close();
            if(second) {
                await second.close();
            }
            await server.stop();
        }
    });
});

describe('server restart', () => {
    test('characters are still there when the server starts again', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserquest-characters-'));
        const options = { database_filepath: path.join(dir, 'characters.sqlite') };

        async function hello(server, token) {
            const client = new Client(server.wsUrl);

            try {
                await client.next((m) => m === 'go');
                client.send([M.HELLO, 'stranger', token]);
                return await client.nextOfType(M.WELCOME);
            } finally {
                await client.close();
            }
        }

        try {
            let server = await startServer(options);
            let token;

            try {
                token = (await hello(server, ''))[8];
            } finally {
                await server.stop();
            }

            server = await startServer(options);
            try {
                const welcome = await hello(server, token);

                assert.equal(welcome[2], 'stranger');
                assert.equal(welcome[8], '', 'the server should still know the token');
            } finally {
                await server.stop();
            }
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('exits with an error when the character database cannot be opened', async () => {
        const result = await runServerToExit({ database_filepath: path.join(rootDir, 'package.json', 'characters.sqlite') });

        assert.notEqual(result.code, 0);
    });
});
