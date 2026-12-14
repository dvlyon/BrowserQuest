import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import Types from '../shared/src/gametypes.ts';
import { resolveFile } from '../server/src/static.ts';
import { formatMetrics } from '../server/src/metrics.ts';
import { Client, getFreePort, runServerToExit, startServer } from './helpers.js';

const M = Types.Messages;

/** A GET which sends the path as it is: fetch() would tidy it up first. */
function rawGet(server, rawPath) {
    return new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: server.port, path: rawPath }, (response) => {
            response.resume();
            response.on('end', () => resolve(response.statusCode));
        }).on('error', reject);
    });
}

describe('serving the client', () => {
    let dir;
    let server;

    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browserquest-client-'));
        fs.mkdirSync(path.join(dir, 'client', 'assets'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'client', 'img'));
        fs.writeFileSync(path.join(dir, 'client', 'index.html'), '<!doctype html><title>game</title>');
        fs.writeFileSync(path.join(dir, 'client', 'assets', 'index-abc123.js'), 'console.log("game")');
        fs.writeFileSync(path.join(dir, 'client', 'img', 'rat.png'), 'not really a picture');
        fs.writeFileSync(path.join(dir, 'client', '.env'), 'SECRET=1');
        fs.writeFileSync(path.join(dir, 'secret.txt'), 'outside of the client');
        server = await startServer({ client_dir: path.join(dir, 'client') });
    });

    after(async () => {
        await server.stop();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    test('the page is at the root, and files are served with their type', async () => {
        const page = await fetch(server.httpUrl + '/');

        assert.equal(page.status, 200);
        assert.match(page.headers.get('content-type'), /^text\/html/);
        assert.match(await page.text(), /<title>game<\/title>/);

        const script = await fetch(server.httpUrl + '/assets/index-abc123.js');
        assert.match(script.headers.get('content-type'), /^text\/javascript/);
        assert.equal(script.headers.get('x-content-type-options'), 'nosniff');

        const picture = await fetch(server.httpUrl + '/img/rat.png');
        assert.equal(picture.headers.get('content-type'), 'image/png');
        assert.equal(await picture.text(), 'not really a picture');
    });

    test('files named after their content are cached for good, the others are checked again', async () => {
        const script = await fetch(server.httpUrl + '/assets/index-abc123.js');
        assert.match(script.headers.get('cache-control'), /immutable/);

        const picture = await fetch(server.httpUrl + '/img/rat.png');
        assert.equal(picture.headers.get('cache-control'), 'no-cache');

        const again = await fetch(server.httpUrl + '/img/rat.png',
                                  { headers: { 'If-Modified-Since': picture.headers.get('last-modified') } });
        assert.equal(again.status, 304);
        assert.equal(await again.text(), '');
    });

    test('nothing outside of the directory, and no hidden file, is served', async () => {
        assert.equal(await rawGet(server, '/secret.txt'), 404);
        assert.equal(await rawGet(server, '/../secret.txt'), 404);
        assert.equal(await rawGet(server, '/img/../../secret.txt'), 404);
        assert.equal(await rawGet(server, '/%2e%2e/secret.txt'), 404);
        assert.equal(await rawGet(server, '/..%2fsecret.txt'), 404);
        assert.equal(await rawGet(server, '/img/..%5c..%5csecret.txt'), 404);
        assert.equal(await rawGet(server, '/.env'), 404);
        assert.equal(await rawGet(server, '/%'), 404);
        assert.equal(await rawGet(server, '/img'), 404, 'a directory is not a file');
        assert.equal(await rawGet(server, '/nope.html'), 404);
    });

    test('files can only be read', async () => {
        const post = await fetch(server.httpUrl + '/index.html', { method: 'POST', body: 'x' });
        assert.equal(post.status, 405);

        const head = await fetch(server.httpUrl + '/index.html', { method: 'HEAD' });
        assert.equal(head.status, 200);
        assert.equal(await head.text(), '');
    });

    test('the game and its status are still there, on the same port', async () => {
        assert.deepEqual(await server.status(), [0, 0]);

        const client = new Client(server.wsUrl);
        try {
            await client.next((m) => m === 'go', '"go"');
            client.send([M.HELLO, 'tester', '']);
            await client.nextOfType(M.WELCOME);
        } finally {
            await client.close();
        }
    });

    test('a directory without the client stops the server from starting', async () => {
        const result = await runServerToExit({ client_dir: dir });

        assert.equal(result.code, 1);
        assert.match(result.output, /client_dir has no index\.html/);
    });

    test('paths are resolved inside of the directory or not at all', () => {
        const root = path.resolve('/srv/client');

        assert.equal(resolveFile(root, '/'), path.join(root, 'index.html'));
        assert.equal(resolveFile(root, '/img/1/rat.png'), path.join(root, 'img', '1', 'rat.png'));
        assert.equal(resolveFile(root, '/img/'), path.join(root, 'img', 'index.html'));
        assert.equal(resolveFile(root, '/a%20b.png'), path.join(root, 'a b.png'));
        for(const bad of ['/..', '/../x', '/a/../../x', '/%2e%2e/x', '/.git/config', '/a/.hidden', '/a%00b', '/a\\..\\b', '/%zz']) {
            assert.equal(resolveFile(root, bad), undefined, bad);
        }
    });
});

describe('without a client directory', () => {
    test('the server serves the game only', async () => {
        const server = await startServer();

        try {
            assert.equal((await fetch(server.httpUrl + '/')).status, 404);
            assert.equal((await fetch(server.httpUrl + '/index.html')).status, 404);
        } finally {
            await server.stop();
        }
    });
});

describe('metrics', () => {
    let server;

    afterEach(async () => {
        await server?.stop();
        server = undefined;
    });

    test('GET /metrics tells about players and connections, in the Prometheus text format', async () => {
        server = await startServer({ metrics_enabled: true, max_connections_per_address: 1 });

        const client = new Client(server.wsUrl);
        try {
            await client.next((m) => m === 'go', '"go"');
            client.send([M.HELLO, 'tester', '']);
            await client.nextOfType(M.WELCOME);
            assert.equal(await new Client(server.wsUrl).refused, 429);

            const response = await fetch(server.httpUrl + '/metrics');
            const text = await response.text();

            assert.match(response.headers.get('content-type'), /^text\/plain; version=0\.0\.4/);
            assert.match(text, /^# TYPE browserquest_players gauge$/m);
            assert.match(text, /^browserquest_players\{world="world1"\} 1$/m);
            assert.match(text, /^browserquest_players\{world="world2"\} 0$/m);
            assert.match(text, /^browserquest_connections 1$/m);
            assert.match(text, /^browserquest_connections_accepted_total 1$/m);
            assert.match(text, /^browserquest_connections_refused_total\{reason="address_limit"\} 1$/m);
            assert.match(text, /^browserquest_messages_received_total 1$/m);
            assert.match(text, /^process_resident_memory_bytes \d+$/m);
        } finally {
            await client.close();
        }
    });

    test('there is no such page unless metrics are enabled', async () => {
        server = await startServer();

        assert.equal((await fetch(server.httpUrl + '/metrics')).status, 404);
    });

    test('label values are escaped', () => {
        const text = formatMetrics([{ name: 'm', help: 'A metric.', type: 'gauge',
                                      samples: [{ labels: { a: 'x"y\\z\n' }, value: 2 }, { value: 3 }] }]);

        assert.equal(text, '# HELP m A metric.\n# TYPE m gauge\nm{a="x\\"y\\\\z\\n"} 2\nm 3\n');
    });
});

describe('settings from the environment', () => {
    test('PORT is where the server listens, whatever its file says', async () => {
        const port = await getFreePort();
        // Port 1 cannot be listened on: the server only starts if PORT wins.
        const server = await startServer({ port: 1, env: { PORT: String(port) } });

        try {
            assert.deepEqual(await server.status(), [0, 0]);
        } finally {
            await server.stop();
        }
    });

    test('a PORT which is not one stops the server from starting', async () => {
        const result = await runServerToExit({ env: { PORT: 'eighty' } });

        assert.equal(result.code, 1);
        assert.match(result.output, /port must be a number/);
    });

    test('ALLOWED_ORIGINS is the list of allowed origins, separated by commas', async () => {
        const server = await startServer({ env: { ALLOWED_ORIGINS: 'https://a.example.com, https://b.example.com' } });
        const clients = ['https://a.example.com', 'https://b.example.com', 'https://c.example.com']
            .map((origin) => new Client(server.wsUrl, { origin }));

        try {
            await clients[0].next((m) => m === 'go', '"go"');
            await clients[1].next((m) => m === 'go', '"go"');
            assert.equal(await clients[2].refused, 403);
        } finally {
            await Promise.all(clients.map((client) => client.close()));
            await server.stop();
        }
    });
});
