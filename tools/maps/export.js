#!/usr/bin/env node

// BrowserQuest map exporter.
//
// Converts the Tiled map (tmx/map.tmx) into the world map files used by the
// game client and the game server. See README.md.
//
// Usage: node tools/maps/export.js [client|server|all]
//                                  [--src <tmx>]
//                                  [--out-client <dir>] [--out-server <dir>]

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';
import processMap from './processmap.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULTS = {
    src: path.join(HERE, 'tmx', 'map.tmx'),
    outClient: path.join(HERE, '..', '..', 'client', 'maps'),
    outServer: path.join(HERE, '..', '..', 'server', 'maps')
};
const USAGE = `Usage: node tools/maps/export.js [client|server|all] [options]

  client|server|all    which map file(s) to export (default: all)
  --src <tmx>          Tiled map to export (default: tools/maps/tmx/map.tmx)
  --out-client <dir>   where world_client.json/.js are written (default: client/maps)
  --out-server <dir>   where world_server.json is written (default: server/maps)
  -h, --help           show this help`;

// ---------------------------------------------------------------------------
// TMX -> JSON
//
// processmap.js was written against the output of the old tmx2json.py, a
// generic XML->JSON conversion with these rules, reproduced here exactly:
//
//   - an element becomes an object holding its attributes;
//   - attribute values made only of digits become numbers, all others stay
//     strings ("" and "-1" and "0.99" included);
//   - an element with MORE THAN ONE child element gets one key per child tag
//     name, each holding an ARRAY of the converted children with that tag
//     (even when only one child has that tag);
//   - an element with EXACTLY ONE child element gets that child merged in as
//     a plain OBJECT under its tag name (not an array);
//   - child keys override attributes of the same name; text is ignored.
//
// So `properties.property` is an object for one property and an array for
// several, `data.tile` is an array of {gid}, and so on.
//
// The one addition: old Tiled files store layer data as <tile gid=""/>
// elements, which is what the rules above expect. Newer Tiled versions
// write CSV or base64 (optionally zlib/gzip/zstd compressed) text instead;
// that is decoded here into the same {tile: [{gid}, ...]} shape.
// ---------------------------------------------------------------------------

const ATTRS = ':@';
const TEXT = '#text';

function tagOf(node) {
    for (const key in node) {
        if (key !== ATTRS) {
            return key;
        }
    }
    return undefined;
}

function isElement(node) {
    const tag = tagOf(node);
    return tag !== undefined && tag !== TEXT && tag[0] !== '?' && tag[0] !== '!';
}

function convertAttributes(node) {
    const attrs = {};
    const raw = node[ATTRS];

    for (const name in raw) {
        const value = raw[name];
        attrs[name] = /^[0-9]+$/.test(value) ? parseInt(value, 10) : value;
    }
    return attrs;
}

function decodeLayerData(node, children) {
    const raw = node[ATTRS] || {};
    const encoding = raw.encoding;
    const compression = raw.compression;
    const text = children
        .filter((child) => tagOf(child) === TEXT)
        .map((child) => String(child[TEXT]))
        .join('');
    let gids;

    if (children.some((child) => tagOf(child) === 'chunk')) {
        throw new Error('Infinite maps (chunked layer data) are not supported.');
    }

    if (encoding === 'csv') {
        gids = text.split(',').map((s) => s.trim()).filter((s) => s !== '').map(Number);
    } else if (encoding === 'base64') {
        let bytes = Buffer.from(text.replace(/\s+/g, ''), 'base64');

        if (compression === 'zlib') {
            bytes = zlib.inflateSync(bytes);
        } else if (compression === 'gzip') {
            bytes = zlib.gunzipSync(bytes);
        } else if (compression === 'zstd') {
            bytes = zlib.zstdDecompressSync(bytes);
        } else if (compression) {
            throw new Error('Unsupported layer data compression: ' + compression);
        }
        if (bytes.length % 4 !== 0) {
            throw new Error('Corrupt base64 layer data (length is not a multiple of 4 bytes).');
        }
        gids = new Array(bytes.length / 4);
        for (let i = 0; i < gids.length; i += 1) {
            gids[i] = bytes.readUInt32LE(i * 4);
        }
    } else {
        throw new Error('Unsupported layer data encoding: ' + encoding);
    }

    return { tile: gids.map((gid) => ({ gid })) };
}

function convertElement(node) {
    const tag = tagOf(node);
    const children = node[tag];
    const attrs = convertAttributes(node);

    if (tag === 'data' && node[ATTRS] && node[ATTRS].encoding) {
        return decodeLayerData(node, children);
    }

    const elements = children.filter(isElement);

    if (elements.length > 1) {
        const siblings = {};
        for (const child of elements) {
            const childTag = tagOf(child);
            if (!(childTag in siblings)) {
                siblings[childTag] = [];
            }
            siblings[childTag].push(convertElement(child));
        }
        Object.assign(attrs, siblings);
    } else if (elements.length === 1) {
        attrs[tagOf(elements[0])] = convertElement(elements[0]);
    }
    return attrs;
}

export function tmxToJson(xml) {
    const parser = new XMLParser({
        preserveOrder: true,
        ignoreAttributes: false,
        attributeNamePrefix: '',
        parseAttributeValue: false,
        parseTagValue: false,
        trimValues: true
    });
    const root = parser.parse(xml).find(isElement);

    if (!root || tagOf(root) !== 'map') {
        throw new Error('Not a Tiled TMX file: no <map> root element.');
    }
    return { [tagOf(root)]: convertElement(root) };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function save(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
    console.log('Saved ' + file + ' (' + Buffer.byteLength(contents) + ' bytes)');
}

export function exportMaps({ mode = 'all', src = DEFAULTS.src, outClient = DEFAULTS.outClient, outServer = DEFAULTS.outServer } = {}) {
    const start = Date.now();

    console.log('Reading ' + src + '...');
    const json = tmxToJson(fs.readFileSync(src, 'utf8'));

    if (mode === 'client' || mode === 'all') {
        const jsonMap = JSON.stringify(processMap(json, { mode: 'client' }));

        // map in a .json file for ajax loading
        save(path.join(outClient, 'world_client.json'), jsonMap);
        // map in a .js file for web worker loading
        save(path.join(outClient, 'world_client.js'), 'var mapData = ' + jsonMap);
    }
    if (mode === 'server' || mode === 'all') {
        const jsonMap = JSON.stringify(processMap(json, { mode: 'server' }));

        save(path.join(outServer, 'world_server.json'), jsonMap);
    }
    console.log('Map export complete in ' + ((Date.now() - start) / 1000).toFixed(1) + 's.');
}

function parseArgs(argv) {
    const options = {};
    const flags = { '--src': 'src', '--out-client': 'outClient', '--out-server': 'outServer' };

    for (let i = 0; i < argv.length; i += 1) {
        let arg = argv[i];
        let value;

        if (arg === '-h' || arg === '--help') {
            console.log(USAGE);
            process.exit(0);
        }
        if (arg.startsWith('--') && arg.includes('=')) {
            value = arg.slice(arg.indexOf('=') + 1);
            arg = arg.slice(0, arg.indexOf('='));
        }
        if (arg in flags) {
            if (value === undefined) {
                value = argv[i += 1];
            }
            if (!value) {
                throw new Error('Missing value for ' + arg);
            }
            options[flags[arg]] = path.resolve(value);
        } else if (['client', 'server', 'all'].includes(arg) && !options.mode) {
            options.mode = arg;
        } else {
            throw new Error('Unknown argument: ' + arg);
        }
    }
    return options;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    let options;

    try {
        options = parseArgs(process.argv.slice(2));
    } catch (err) {
        console.error(err.message + '\n\n' + USAGE);
        process.exit(1);
    }
    try {
        exportMaps(options);
    } catch (err) {
        console.error('Map export failed: ' + err.message);
        process.exit(1);
    }
}
