BrowserQuest
============

BrowserQuest is a HTML5/JavaScript multiplayer game experiment.


Quick start
-----------

Requires Node.js 22.18 or later.

    npm install
    npm run server   # game server on port 8000
    npm run dev      # client on http://localhost:5173/

Other commands: `npm run typecheck` (TypeScript check of the server, the client and the shared code), `npm test` (protocol tests against a real server on a free port), `npm run build` (production client in `client-build/`) and `npm run export-maps` (regenerate the map files from the Tiled source).


Documentation
-------------

Documentation is located in the client, server and tools/maps directories. `DEPLOYING.md` explains how to put the game online.


License
-------

Code is licensed under MPL 2.0. Content is licensed under CC-BY-SA 3.0.
See the LICENSE file for details.


Credits
-------
Created by [Little Workshop](http://www.littleworkshop.fr):

* Franck Lecollinet - [@whatthefranck](http://twitter.com/whatthefranck)
* Guillaume Lecollinet - [@glecollinet](http://twitter.com/glecollinet)