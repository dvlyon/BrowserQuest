
// Game server connection settings.
//
// By default the client connects to the host the page was served from, on
// port 8000. This can be overridden at dev/build time with Vite env vars
// (e.g. in a .env.local file next to vite.config.js, or on the command line):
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

const config: Config = {
    host: host || window.location.hostname,
    port: parseInt(port ?? '', 10) || 8000,
    dispatcher: dispatcher === 'true'
};

export default config;
