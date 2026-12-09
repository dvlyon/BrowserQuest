BrowserQuest map exporter
=========================

Converts the Tiled map of the BrowserQuest world (`tmx/map.tmx`) into the map files loaded by the game client and the game server.


Editing the map
---------------

Install the Tiled editor: https://www.mapeditor.org/

Open the `tmx/map.tmx` file in Tiled and start editing.

**Note:** there currently is no documentation on how to edit BrowserQuest-specific objects/layers in Tiled. Please refer to `tmx/map.tmx` as an example if you want to create your own map.


Using the exporter
------------------

Run the exporter from the command line after the TMX file has been saved from Tiled.

**Prerequisites:** Node.js (see `engines` in the root `package.json`) and `npm install` at the root of the repository. Nothing else: no Python, no temporary files.

**Usage:**

    npm run export-maps                      # client and server maps
    npm run export-maps -- client            # client map only
    npm run export-maps -- server            # server map only

or, equivalently, from any directory:

    node tools/maps/export.js [client|server|all] [options]

| Option               | Default                  | Meaning                                              |
|----------------------|--------------------------|------------------------------------------------------|
| `client`, `server`, `all` | `all`                    | Which map file(s) to export                          |
| `--src <tmx>`        | `tools/maps/tmx/map.tmx` | The Tiled map to export                              |
| `--out-client <dir>` | `client/maps`            | Where `world_client.json` and `world_client.js` go   |
| `--out-server <dir>` | `server/maps`            | Where `world_server.json` goes                       |

The defaults are resolved relative to the script, so they do not depend on the current directory. Relative paths given on the command line are resolved against the current directory. Use `--out-client`/`--out-server` to try an export without overwriting the files the game uses.

Exporting both maps from the 64 MB `map.tmx` takes about 4 seconds and around 1 GB of memory.


Things to know
--------------

The client map export creates two files with the same content: `world_client.json`, and `world_client.js` which is the same JSON prefixed with `var mapData = `.
The game now only loads `world_client.json` (from a web worker on desktop, via Ajax on mobile). `world_client.js` is still written for compatibility but is no longer used by the client.

The client map file contains data about terrain tile layers, collision cells, doors, music areas, etc.
The server map file contains data about static entity spawning points, spawning areas, collision cells, etc.

Depending on what you changed, it is therefore not always necessary to export both maps. Also, each `world_server.json` change requires a server restart.

**How the exporting process works:**

1. `export.js` parses the TMX file (with `fast-xml-parser`) and converts it, in memory, to a plain object: attributes become properties (digit-only values become numbers), and child elements are grouped by tag name. See the comment above `tmxToJson()` in `export.js` for the exact rules; `processmap.js` relies on them.
2. This object is processed by `processmap.js`, which returns the map object. It has different properties depending on whether the client or the server map is being exported.
3. The map object is saved as the final world map file(s) in the output directories.

**Layer data formats:** `tmx/map.tmx` stores its layers in Tiled's old XML format (one `<tile gid="..."/>` element per cell, hence the file size). The exporter also reads the formats written by current versions of Tiled: CSV, and base64 either uncompressed or compressed with zlib, gzip or zstd. Re-saving the map in one of those shrinks it from 64 MB to as little as 0.2 MB and gives the same export. Infinite (chunked) maps are not supported.


Known bugs
----------

- There needs to be an empty layer at the bottom of the Tiled layer stack, or else the first terrain layer will be missing: the exporter never reads the bottom-most tile layer.
  (ie. if you remove the "don't remove this layer" layer from the `map.tmx` file, the 'sand' tiles will be missing on the beach.)
  This still applies: the processing logic was deliberately kept identical to the original tool so that its output does not change.

- A property, object or tile that is alone in its parent is read as a single object, while several are read as a list, and `processmap.js` does not always handle both. For instance a door needs at least two custom properties, and an object layer with a single object in it will not be exported properly.


Ideas for improvement
---------------------

- Fix the known bugs above.

- Write documentation about map editing in the Tiled editor (ie. editing BrowserQuest-specific properties of doors, chests, spawning areas, etc.)

- Write documentation about the BrowserQuest map JSON format, both for client and server map types.


**Additional resources:**

- Tiled documentation: https://doc.mapeditor.org/
- TMX map format documentation: https://doc.mapeditor.org/en/stable/reference/tmx-map-format/
