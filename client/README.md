BrowserQuest client documentation
=================================

The client is written in TypeScript (`client/src`) and built with [Vite](https://vite.dev). All commands are run from the project root after `npm install`.

Vite strips the types without checking them, so a type error does not stop the dev server or the build. `npm run typecheck` checks the client against `client/tsconfig.json` (and the server against the root `tsconfig.json`); CI runs it on every pull request.


Development
-----------

    npm run dev

This serves the client at http://localhost:5173/ with live reload. Start the game server separately with `npm run server`.


Configuring the game server address
-----------------------------------

By default the client connects to the host the page was served from. With `npm run dev` it expects the game server on port 8000. A production build expects it on the same port as the page: either the game server serves the build itself (`client_dir` in the server documentation), or a proxy puts both behind one address. The connection uses `wss://` when the page is served over HTTPS.

To connect somewhere else, set these variables in the environment or in a `.env.local` file in the project root:

    VITE_BQ_HOST=game.example.com
    VITE_BQ_PORT=8000

The values are read at build time (and at startup for the dev server).


Production build
----------------

    npm run build

This creates a `client-build/` directory containing a production-ready version of the client. It has no dependencies on any other file or folder in the repository. The game server can serve it (see `DEPLOYING.md`), or it can be deployed to any static host, in which case set `VITE_BQ_HOST` and `VITE_BQ_PORT` to the game server's address when building. To try the build locally with `npm run preview`, build it for the game server's port first, since the preview server is not the game server:

    VITE_BQ_PORT=8000 npm run build
    npm run preview

Or let the game server serve the build, as it does in production: set `client_dir` to `./client-build` in `server/config_local.json` and open http://localhost:8000/.


Notes
-----

- The background music files (`client/audio/music`) are not part of this repository. The game runs without them; only sound effects will play.
