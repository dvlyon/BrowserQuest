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

Note: the memcache-based metrics of the original server have been removed. `metrics_enabled` is ignored.


Characters
----------

The server keeps each character (its name, armor, weapon and last checkpoint) in an SQLite file, through Node's built-in `node:sqlite`. The file is `server/data/characters.sqlite` by default; whichever directory the server is started from; set `database_filepath` in the config file to put it elsewhere (a relative path is taken from the directory the server is started from), or to `:memory:` to forget the characters when the server stops. Back this file up (with its `-wal` companion, or after stopping the server) to keep the characters.

A character belongs to whoever holds its token: a random secret the server sends in WELCOME when it creates the character, which the client keeps in the browser's local storage and sends back in HELLO. A HELLO without a token, or with one the server does not know, starts a new character. The file only holds a hash of each token. There is no password and no way to recover a lost token: clearing the browser's storage loses the character. A character is played on one connection at a time; joining with its token closes the earlier connection.

Node 22 prints an `ExperimentalWarning` about SQLite when the server starts. It is harmless.


Protocol
--------

Clients connect with a standard WebSocket. The server sends the text frame `go`, the client answers with a HELLO message (its name and its character's token), and from then on every frame is a JSON array (a single message, or an array of messages when batched). Message types are defined in `shared/src/gametypes.ts`, and the shape of every message in `shared/src/protocol.ts`.


Deployment
----------

Copy the `server` and `shared` directories along with `package.json` and `package-lock.json`, run `npm install --omit=dev`, then start the server as above.


Monitoring
----------

The server has a status URL which can be used as a health check or simply as a way to monitor player population.

Send a GET request to: `http://[host]:[port]/status`

It will return a JSON array containing the number of players in all instanced worlds on this game server.
