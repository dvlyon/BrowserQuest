Deploying BrowserQuest
======================

The game is one process: the game server, which can also serve the built client. The page and its WebSocket are then on the same address, and the only other thing to run is something which speaks HTTPS in front of it.


With the container image
------------------------

    docker build -t browserquest .
    docker run -d --name browserquest \
        -p 127.0.0.1:8000:8000 \
        -v browserquest-data:/data \
        -e ALLOWED_ORIGINS=https://play.example.com \
        browserquest

The port is published on `127.0.0.1` only, for a reverse proxy on the same machine. Do not publish it as `-p 8000:8000` on a machine reachable from the internet: Docker would open it on every interface, usually past the firewall of the host, and clients could reach the server around the proxy.

The image builds the client, installs the server's only dependency, and runs as an unprivileged user with the settings of `deploy/config.json`:

- the game and the client on port 8000 (or `PORT`, when the environment sets it);
- the characters in `/data/characters.sqlite`: mount a volume there, or they are lost with the container;
- logs as JSON lines on standard output;
- `GET /status` as the health check, and `GET /metrics` for Prometheus;
- `trust_proxy` on: **the container expects to be behind a reverse proxy**, and takes the address of each client from `X-Forwarded-For`. Reached directly, clients could claim any address and escape the per-address limits, and read `/metrics`. Only the proxy should be able to reach the port.

`docker stop` sends SIGTERM: the server closes the connections, closes the database and exits within a few seconds.

To change other settings, mount your own file over `/app/deploy/config.json`. They are described in `server/README.md`.


Without a container
-------------------

    npm ci
    npm run build
    cp deploy/config.json server/config_local.json   # then edit it: at least database_filepath
    npm run server

Node.js 22.18 or later is needed. `npm ci --omit=dev` is enough on a machine which gets `client-build/` from elsewhere.


What production needs
---------------------

- **HTTPS.** The server speaks plain HTTP and WebSocket; a reverse proxy in front of it holds the certificate. The client uses `wss://` by itself when the page is served over HTTPS.
- **`ALLOWED_ORIGINS`** (or `allowed_origins` in the file): the address of the page, such as `https://play.example.com`. Without it, a page of any other site can connect its visitors to the server.
- **`trust_proxy`** on behind a proxy, off otherwise.
- **A volume, and backups, for the characters.** There is no other copy, and a player whose character is lost cannot get it back. Copy `characters.sqlite` together with `characters.sqlite-wal`, or stop the server first.
- **One instance.** The worlds are in the memory of the process, and the database is a local file: two instances would be two separate games, each with its own characters.
- **The port of the server closed to the internet**, so that the proxy is the only way in: publish it on `127.0.0.1` as above, or keep it on a private network when the proxy is on another machine.
- **`/metrics` kept private**, if you would rather not show player counts and memory use to everyone: block the path in the proxy, as below.


A reverse proxy
---------------

With [Caddy](https://caddyserver.com), which gets and renews the certificate by itself, the whole configuration is:

    play.example.com {
        @private path /metrics
        respond @private 404
        reverse_proxy localhost:8000
    }

Caddy proxies WebSocket connections without more configuration, and appends the address of the client to `X-Forwarded-For`. With nginx, the proxied location needs:

    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 1h;

Hosting platforms which give an HTTPS address to a container (Fly.io, Railway, Render and the like) are that proxy: set `ALLOWED_ORIGINS` to the address they give, attach a volume at `/data`, and run a single instance.


Updating
--------

The client and the server change together: a page loaded before an update may be disconnected by the new server, and works again once reloaded. Characters are kept across updates; the server refuses to start on a database written by a newer version, so going back to an older version needs the backup made before the update.
