
var Logger = function(level) {
    this.level = level;
};

Logger.prototype.info = function() {};
Logger.prototype.debug = function() {};
Logger.prototype.error = function() {};

// Logging is only active in development (vite dev server), as it was
// stripped from the production build before.
if(import.meta.env.DEV) {
    Logger.prototype.info = function(message) {
        if(this.level === "debug" || this.level === "info") {
            console.info(message);
        }
    };

    Logger.prototype.debug = function(message) {
        if(this.level === "debug") {
            console.log(message);
        }
    };

    Logger.prototype.error = function(message, stacktrace) {
        console.error(message);
        if(stacktrace !== undefined && stacktrace === true) {
            console.error(new Error().stack);
            console.error('-----------------------------');
        }
    };
}

var log = new Logger("debug");

export default log;
