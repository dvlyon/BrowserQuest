BrowserQuest server documentation
=================================

The game server runs on Node.js 22.15 or later as ES modules. Its only runtime dependencies are `ws` and `underscore`, installed with `npm install` from the project root.


Running
-------

From the project root:

    npm run server

This runs `node server/js/main.js`. A different config file can be passed as the first argument:

    node server/js/main.js path/to/config.json


Configuration
-------------

The server settings (port, number of worlds, number of players per world, etc.) can be configured.
Copy `config_local.json-dist` to a new `config_local.json` file, then edit it. The server will use this file instead of the default `config.json`.

Note: the memcache-based metrics of the original server have been removed. `metrics_enabled` is ignored.


Protocol
--------

Clients connect with a standard WebSocket. The server sends the text frame `go`, the client answers with a HELLO message, and from then on every frame is a JSON array (a single message, or an array of messages when batched). Message types are defined in `shared/js/gametypes.js`.


Deployment
----------

Copy the `server` and `shared` directories along with `package.json` and `package-lock.json`, run `npm install --omit=dev`, then start the server as above.


Monitoring
----------

The server has a status URL which can be used as a health check or simply as a way to monitor player population.

Send a GET request to: `http://[host]:[port]/status`

It will return a JSON array containing the number of players in all instanced worlds on this game server.
