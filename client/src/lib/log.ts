
export type LogLevel = "debug" | "info" | "error";

class Logger {
    level: LogLevel;

    constructor(level: LogLevel) {
        this.level = level;
    }

    info(_message: unknown): void {}
    debug(_message: unknown): void {}
    error(_message: unknown, _stacktrace?: boolean): void {}
}

// Logging is only active in development (vite dev server), as it was
// stripped from the production build before.
if(import.meta.env.DEV) {
    Logger.prototype.info = function(this: Logger, message: unknown): void {
        if(this.level === "debug" || this.level === "info") {
            console.info(message);
        }
    };

    Logger.prototype.debug = function(this: Logger, message: unknown): void {
        if(this.level === "debug") {
            console.log(message);
        }
    };

    Logger.prototype.error = function(this: Logger, message: unknown, stacktrace?: boolean): void {
        console.error(message);
        if(stacktrace !== undefined && stacktrace === true) {
            console.error(new Error().stack);
            console.error('-----------------------------');
        }
    };
}

const log = new Logger("debug");

export type { Logger };
export default log;
