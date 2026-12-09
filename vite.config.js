import { cpSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const clientDir = resolve(repoRoot, 'client');
const outDir = resolve(repoRoot, 'client-build');

// Directories (relative to client/) whose files are requested by the game at
// runtime through URLs built in JavaScript (sprites and tilesheets in
// img/<scale>/, audio/sounds/*, maps/world_client.json). The bundler cannot
// see those references, so the directories stay where they are: the dev server
// serves them straight from client/, and the build copies them as they are
// next to index.html so that the same relative URLs keep working.
const runtimeAssets = [
    { dir: 'img' },
    { dir: 'audio' },
    // world_client.js was only used by the old importScripts() map worker
    { dir: 'maps', filter: (src) => !src.endsWith('.js') }
];

function copyRuntimeAssets() {
    return {
        name: 'browserquest:copy-runtime-assets',
        apply: 'build',
        closeBundle() {
            for (const { dir, filter } of runtimeAssets) {
                cpSync(resolve(clientDir, dir), resolve(outDir, dir), {
                    recursive: true,
                    filter: (src) => !src.endsWith('.DS_Store') && (!filter || filter(src))
                });
            }
        }
    };
}

export default defineConfig({
    root: clientDir,
    // Relative base: the build can be served from any directory.
    base: './',
    // .env files (VITE_BQ_HOST, VITE_BQ_PORT, VITE_BQ_DISPATCHER) live at the repo root
    envDir: repoRoot,
    // Static files are served/copied by the plugin above instead
    publicDir: false,
    // No SPA fallback: a missing asset is a 404, not index.html
    appType: 'mpa',
    plugins: [copyRuntimeAssets()],
    server: {
        port: 5173,
        strictPort: true,
        fs: {
            // client code imports ../shared/src/gametypes.ts
            allow: [repoRoot]
        }
    },
    preview: {
        port: 4173,
        strictPort: true
    },
    build: {
        outDir,
        emptyOutDir: true
    }
});
