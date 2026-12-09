
/**
 * Tiny logger with level filtering.
 * Local replacement for the `log` npm package (same .debug/.info/.error API).
 *
 * The default export is the logger instance shared by the whole server;
 * main.js sets its level from the configuration file.
 */
import cls from "./lib/class.js";

var Log = cls.Class.extend({
    init: function(level) {
        this.setLevel(level);
    },

    setLevel: function(level) {
        if(typeof level === 'string') {
            level = Log[level.toUpperCase()];
        }
        this.level = (level === undefined) ? Log.INFO : level;
    },

    log: function(levelName, args) {
        if(Log[levelName] <= this.level) {
            var out = (Log[levelName] <= Log.ERROR) ? console.error : console.log;

            out('[' + new Date().toISOString() + '] ' + levelName + ' ' + Array.prototype.join.call(args, ' '));
        }
    },

    error: function() {
        this.log('ERROR', arguments);
    },

    info: function() {
        this.log('INFO', arguments);
    },

    debug: function() {
        this.log('DEBUG', arguments);
    }
});

// Same numeric levels as the original `log` package
Log.ERROR = 3;
Log.INFO = 6;
Log.DEBUG = 7;

var log = new Log(Log.INFO);

export { Log };
export default log;
