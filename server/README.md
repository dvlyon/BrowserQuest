BrowserQuest server documentation
=================================

The game server is written in TypeScript and runs on Node.js 22.18 or later, which executes the `.ts` files directly by stripping their types: there is no build step. Its only runtime dependency is `ws`, installed with `npm install` from the project root.

Node does not check the types when it runs the server. `npm run typecheck` does (strict mode, `tsconfig.json` at the project root), and CI runs it on every pull request. Because the sources are run as they are, only erasable TypeScript syntax is allowed: no enums, namespaces or constructor parameter properties, and relative imports spell out the `.ts` extension.


Running
-------

From the project root:

    npm run server

This runs `node server/src/main.ts`. A different config file can be passed as the first argument:

    node server/src/main.ts path/to/config.json


Configuration
-------------

The server settings (port, number of worlds, number of players per world, etc.) can be configured.
Copy `config_local.json-dist` to a new `config_local.json` file, then edit it. The server will use this file instead of the default `config.json`.

These settings are optional, and protect the server from the network. The three limits are whole numbers of at least 1; any other value is ignored, with an error in the log, and the default applies:

| Setting | Default | What it does |
| --- | --- | --- |
| `allowed_origins` | not set | List of the origins of the pages allowed to connect, such as `["https://play.example.com"]`. Not set, pages of any site can connect their visitors: set it in production. Programs which are not browsers send no origin and are let through, so this is no access control. |
| `max_connections_per_address` | 20 | Connections one address can have open at a time. More are refused with HTTP 429. |
| `max_messages_per_second` | 30 | Messages a connection can send per second on average, with bursts of twice as many. A connection sending more is closed. |
| `max_new_characters_per_hour` | 30 | Characters one address can create per hour. Playing existing characters is not limited. |
| `trust_proxy` | `false` | Set it to `true` when the server is behind a reverse proxy which sets `X-Forwarded-For`, so that the limits apply to the address of each client, not to the proxy's. Leave it off otherwise: clients could then claim any address. |
| `log_format` | `"text"` | `"json"` writes each log line as a JSON object with `time`, `level` and `message`. |

The server also closes connections which send a frame larger than 16 KiB, or which do not send HELLO within ten seconds.

On SIGTERM or SIGINT the server stops taking connections, closes the open ones with code 1001 ("going away"), closes the database and exits with code 0.

Two settings can also come from the environment, which wins over the file: `PORT`, and `ALLOWED_ORIGINS` (origins separated by commas). Hosts and containers set these without a file of their own.

`client_dir` is the directory of the built client (`./client-build` after `npm run build`). When it is set, the server serves these files next to the game, so that one address is all a deployment needs. It is not set by default: in development the client comes from `npm run dev`.

`metrics_enabled` adds `GET /metrics`, see Monitoring below. (The memcache-based metrics of the original server are gone.)


Characters
----------

The server keeps each character (its name, armor, weapon, last checkpoint and achievements) in an SQLite file, through Node's built-in `node:sqlite`. The file is `server/data/characters.sqlite` by default; whichever directory the server is started from; set `database_filepath` in the config file to put it elsewhere (a relative path is taken from the directory the server is started from), or to `:memory:` to forget the characters when the server stops. Back this file up (with its `-wal` companion, or after stopping the server) to keep the characters.

A character belongs to whoever holds its token: a random secret the server sends in WELCOME when it creates the character, which the client keeps in the browser's local storage and sends back in HELLO. A HELLO without a token, or with one the server does not know, starts a new character. The file only holds a hash of each token. There is no password. The token is also the character's recovery code: the start screen shows it ("play it in another browser"), and another browser which is given it ("use a recovery code") asks the server which character it is with a CHARACTER message in place of HELLO, then keeps it as its own token. Both browsers can then play the character, and whoever learns the code can too: it cannot be changed. A token which was never noted down cannot be recovered: clearing the browser's storage then loses the character. A character is played on one connection at a time; joining with its token closes the earlier connection.

Achievements are the server's to give: it sees the kills, the damage, the loot, the revives, the escapes and the places a character walks through, and sends ACHIEVEMENT when one is earned. WELCOME lists those the character already has. The one thing it has to be told is that the player talked to a non-player character (TALK), which it only believes from next to that character. The counts towards achievements (kills, damage taken, revives) are written to the file when an achievement is earned and when the player leaves, so a server which is killed rather than stopped can lose a few. A file written before the server kept achievements is brought up to date when it is opened; what a browser had recorded for itself until then is not taken over, since nothing vouches for it.

Node 22 prints an `ExperimentalWarning` about SQLite when the server starts. It is harmless.


Protocol
--------

Clients connect with a standard WebSocket. The server sends the text frame `go`, the client answers with a HELLO message (its name and its character's token), and from then on every frame is a JSON array (a single message, or an array of messages when batched). Message types are defined in `shared/src/gametypes.ts`, and the shape of every message in `shared/src/protocol.ts`.


Deployment
----------

See `DEPLOYING.md` at the root of the project: the container image, what production needs, and the reverse proxy in front.


Monitoring
----------

The server has a status URL which can be used as a health check or simply as a way to monitor player population.

Send a GET request to: `http://[host]:[port]/status`

It will return a JSON array containing the number of players in all instanced worlds on this game server.

With `metrics_enabled` set to `true`, `GET /metrics` answers in the Prometheus text format: players per world (`browserquest_players`), open, accepted and refused connections, connections closed for flooding, messages received, memory and uptime.
