
import http from 'http';
import _ from 'underscore';
import { WebSocketServer } from 'ws';
import cls from "./lib/class.js";
import log from "./log.js";

var WS = {};

/**
 * Wire format
 *
 * Every frame is a UTF-8 text frame.
 * - Game messages are JSON arrays, in both directions.
 *   The world server sends batches: a JSON array of message arrays.
 * - Connection.sendUTF8 sends a raw (non-JSON) string, which is only used
 *   for the "go" handshake signal and the "timeout" notice.
 */


/**
 * Abstract Server and Connection classes
 */
var Server = cls.Class.extend({
    init: function(port) {
        this.port = port;
    },

    onConnect: function(callback) {
        this.connection_callback = callback;
    },

    onError: function(callback) {
        this.error_callback = callback;
    },

    broadcast: function(message) {
        throw new Error("Not implemented");
    },

    forEachConnection: function(callback) {
        _.each(this._connections, callback);
    },

    addConnection: function(connection) {
        this._connections[connection.id] = connection;
    },

    removeConnection: function(id) {
        delete this._connections[id];
    },

    getConnection: function(id) {
        return this._connections[id];
    }
});


var Connection = cls.Class.extend({
    init: function(id, connection, server) {
        this._connection = connection;
        this._server = server;
        this.id = id;
    },

    onClose: function(callback) {
        this.close_callback = callback;
    },

    listen: function(callback) {
        this.listen_callback = callback;
    },

    broadcast: function(message) {
        throw new Error("Not implemented");
    },

    send: function(message) {
        throw new Error("Not implemented");
    },

    sendUTF8: function(data) {
        throw new Error("Not implemented");
    },

    close: function(logError) {
        log.info("Closing connection to "+this._connection.remoteAddress+". Error: "+logError);
        this._connection.close();
    }
});



/**
 * WebsocketServer
 *
 * Websocket server built on top of the `ws` package (RFC 6455).
 * The same HTTP server also answers GET /status requests.
 */
WS.WebsocketServer = Server.extend({
    keepaliveInterval: 20000,
    maxReceivedMessageSize: 0x100000,
    _connections: {},
    _counter: 0,

    init: function(port) {
        var self = this;

        this._super(port);

        this._httpServer = http.createServer(function(request, response) {
            var path = new URL(request.url, 'http://localhost').pathname;
            switch(path) {
                case '/status':
                    if(self.status_callback) {
                        response.writeHead(200);
                        response.write(self.status_callback());
                        break;
                    }
                default:
                    response.writeHead(404);
            }
            response.end();
        });
        this._httpServer.on('error', function(e) {
            if(!self._httpServer.listening) {
                // The port could not be bound (already in use, not permitted...):
                // there is nothing this process can do without it.
                log.error("Could not listen on port "+port+": " + e.message);
                process.exit(1);
            }
            self._handleError("HTTP server error: " + e.message);
        });
        this._httpServer.listen(port, function() {
            log.info("Server is listening on port "+port);
        });

        this._wsServer = new WebSocketServer({
            server: this._httpServer,
            maxPayload: this.maxReceivedMessageSize
        });
        this._wsServer.on('connection', function(socket, request) {
            // Add remoteAddress property
            socket.remoteAddress = request.socket.remoteAddress;

            var c = new WS.WebsocketConnection(self._createId(), socket, self);

            if(self.connection_callback) {
                self.connection_callback(c);
            }
            self.addConnection(c);
        });
        this._wsServer.on('error', function(e) {
            self._handleError("WebSocket server error: " + e.message);
        });

        // Keepalive: ping every client, drop those which did not answer the previous ping.
        this._keepaliveTimer = setInterval(function() {
            self.forEachConnection(function(connection) {
                connection.keepalive();
            });
        }, this.keepaliveInterval);
    },

    _createId: function() {
        // Entity ids are numbers whose first digit tells the kind of entity apart
        // (1 and 7: mobs, 8: npcs, 9: items). Players, which use their connection id, get 5.
        // A plain counter keeps them unique for the lifetime of the server.
        return '5' + (this._counter++);
    },

    _handleError: function(message) {
        if(this.error_callback) {
            this.error_callback(message);
        } else {
            log.error(message);
        }
    },

    broadcast: function(message) {
        this.forEachConnection(function(connection) {
            connection.send(message);
        });
    },

    onRequestStatus: function(status_callback) {
        this.status_callback = status_callback;
    }
});


/**
 * Connection class for the `ws` package
 * https://github.com/websockets/ws
 */
WS.WebsocketConnection = Connection.extend({
    init: function(id, connection, server) {
        var self = this;

        this._super(id, connection, server);

        this.isAlive = true;

        this._connection.on('message', function(data, isBinary) {
            var message;

            if(self.listen_callback && !isBinary) {
                try {
                    message = JSON.parse(data.toString());
                } catch(e) {
                    if(e instanceof SyntaxError) {
                        self.close("Received message was not valid JSON.");
                        return;
                    } else {
                        throw e;
                    }
                }
                if(!_.isArray(message)) {
                    self.close("Received message was not a JSON array.");
                    return;
                }
                self.listen_callback(message);
            }
        });

        this._connection.on('pong', function() {
            self.isAlive = true;
        });

        this._connection.on('error', function(e) {
            server._handleError("Connection "+self.id+" error: " + e.message);
        });

        this._connection.on('close', function() {
            if(self.close_callback) {
                self.close_callback();
            }
            self._server.removeConnection(self.id);
        });
    },

    keepalive: function() {
        if(!this.isAlive) {
            log.info("Dropping unresponsive connection to "+this._connection.remoteAddress);
            this._connection.terminate();
            return;
        }
        this.isAlive = false;
        if(this._connection.readyState === this._connection.OPEN) {
            this._connection.ping();
        }
    },

    send: function(message) {
        this.sendUTF8(JSON.stringify(message));
    },

    sendUTF8: function(data) {
        if(this._connection.readyState === this._connection.OPEN) {
            this._connection.send(data);
        }
    }
});

export default WS;
