
// Game server connection settings.
//
// By default the client connects to the host the page was served from. A
// build expects the game server on the port of the page too: the server which
// serves it (see client_dir in the server documentation), or a proxy in front
// of both. The dev server is not the game server, which is then expected on
// port 8000. Neither is `npm run preview`, which serves a build: set
// VITE_BQ_PORT=8000 when building for it. The connection is secure (wss) when
// the page is (https).
//
// This can be overridden at dev/build time with Vite env vars (e.g. in a
// .env.local file next to vite.config.js, or on the command line):
//
//   VITE_BQ_HOST=play.example.com VITE_BQ_PORT=8000 npm run build
//
// Set VITE_BQ_DISPATCHER=true if host/port point to a dispatcher which
// replies with the address of the actual game server.
const env = import.meta.env;

const host: string | undefined = env.VITE_BQ_HOST;
const port: string | undefined = env.VITE_BQ_PORT;
const dispatcher: string | undefined = env.VITE_BQ_DISPATCHER;

export interface Config {
    host: string;
    port: number;
    /** True when host/port point to a dispatcher instead of a game server. */
    dispatcher: boolean;
}

/** The port the page was served from; browsers leave it out of the address when it is the usual one. */
function pagePort(): number {
    return parseInt(window.location.port, 10) || (window.location.protocol === "https:" ? 443 : 80);
}

const config: Config = {
    host: host || window.location.hostname,
    port: parseInt(port ?? '', 10) || (env.DEV ? 8000 : pagePort()),
    dispatcher: dispatcher === 'true'
};

export default config;
