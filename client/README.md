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

By default the client connects to the host the page was served from, on port 8000. To change this, set these variables in the environment or in a `.env.local` file in the project root:

    VITE_BQ_HOST=game.example.com
    VITE_BQ_PORT=8000

The values are read at build time (and at startup for the dev server).


Production build
----------------

    npm run build

This creates a `client-build/` directory containing a production-ready version of the client. It has no dependencies on any other file or folder in the repository and can be deployed to any static host. Use `npm run preview` to try the build locally.


Notes
-----

- The background music files (`client/audio/music`) are not part of this repository. The game runs without them; only sound effects will play.
