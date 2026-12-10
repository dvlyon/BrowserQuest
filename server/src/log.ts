/**
 * Tiny logger with level filtering.
 *
 * The default export is the logger instance shared by the whole server;
 * main.ts sets its level from the configuration file.
 */

// Same numeric levels as the `log` npm package this replaces
const levels = {
    ERROR: 3,
    INFO: 6,
    DEBUG: 7
} as const;

type LevelName = keyof typeof levels;

export type LogLevel = "error" | "info" | "debug";
/** "text" is for people to read; "json" is one JSON object per line, for a log collector. */
export type LogFormat = "text" | "json";

export class Log {
    private level: number = levels.INFO;
    private format: LogFormat = "text";

    constructor(level: LogLevel = "info") {
        this.setLevel(level);
    }

    setLevel(level: LogLevel): void {
        this.level = levels[level.toUpperCase() as LevelName] ?? levels.INFO;
    }

    setFormat(format: LogFormat): void {
        this.format = format;
    }

    private log(levelName: LevelName, args: unknown[]): void {
        if(levels[levelName] <= this.level) {
            const out = (levels[levelName] <= levels.ERROR) ? console.error : console.log;
            const time = new Date().toISOString();
            const message = args.join(' ');

            if(this.format === "json") {
                out(JSON.stringify({ time, level: levelName.toLowerCase(), message }));
            } else {
                out('[' + time + '] ' + levelName + ' ' + message);
            }
        }
    }

    error(...args: unknown[]): void {
        this.log('ERROR', args);
    }

    info(...args: unknown[]): void {
        this.log('INFO', args);
    }

    debug(...args: unknown[]): void {
        this.log('DEBUG', args);
    }
}

const log = new Log();

export default log;
