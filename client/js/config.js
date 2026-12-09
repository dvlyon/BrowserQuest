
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
var env = import.meta.env;

var config = {
    host: env.VITE_BQ_HOST || window.location.hostname,
    port: parseInt(env.VITE_BQ_PORT, 10) || 8000,
    dispatcher: env.VITE_BQ_DISPATCHER === 'true'
};

export default config;
