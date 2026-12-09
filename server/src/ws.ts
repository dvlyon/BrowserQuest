import http from 'node:http';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import log from "./log.ts";
import type { ServerFrame } from "../../shared/src/protocol.ts";

/**
 * Wire format
 *
 * Every frame is a UTF-8 text frame.
 * - Game messages are JSON arrays, in both directions.
 *   The world server sends batches: a JSON array of message arrays.
 * - WebsocketConnection.sendUTF8 sends a raw (non-JSON) string, which is only
 *   used for the "go" handshake signal and the "timeout" notice.
 *
 * See shared/src/protocol.ts for the messages themselves.
 */

/**
 * Websocket server built on top of the `ws` package (RFC 6455).
 * The same HTTP server also answers GET /status requests.
 */
export class WebsocketServer {
    readonly port: number;
    private readonly keepaliveInterval = 20000;
    private readonly maxReceivedMessageSize = 0x100000;
    private readonly connections: Record<string, WebsocketConnection> = {};
    private counter = 0;
    private readonly httpServer: http.Server;
    private readonly wsServer: WebSocketServer;

    private connection_callback: ((connection: WebsocketConnection) => void) | null = null;
    private error_callback: ((message: string) => void) | null = null;
    private status_callback: (() => string) | null = null;

    constructor(port: number) {
        this.port = port;

        this.httpServer = http.createServer((request, response) => {
            const path = new URL(request.url ?? '/', 'http://localhost').pathname;

            if(path === '/status' && this.status_callback) {
                response.writeHead(200);
                response.write(this.status_callback());
            } else {
                response.writeHead(404);
            }
            response.end();
        });
        this.httpServer.on('error', (e) => {
            if(!this.httpServer.listening) {
                // The port could not be bound (already in use, not permitted...):
                // there is nothing this process can do without it.
                log.error("Could not listen on port "+port+": " + e.message);
                process.exit(1);
            }
            this.handleError("HTTP server error: " + e.message);
        });
        this.httpServer.listen(port, () => {
            log.info("Server is listening on port "+port);
        });

        this.wsServer = new WebSocketServer({
            server: this.httpServer,
            maxPayload: this.maxReceivedMessageSize
        });
        this.wsServer.on('connection', (socket, request) => {
            const connection = new WebsocketConnection(this.createId(), socket, request.socket.remoteAddress, this);

            this.connection_callback?.(connection);
            this.connections[connection.id] = connection;
        });
        this.wsServer.on('error', (e) => {
            this.handleError("WebSocket server error: " + e.message);
        });

        // Keepalive: ping every client, drop those which did not answer the previous ping.
        setInterval(() => {
            this.forEachConnection((connection) => {
                connection.keepalive();
            });
        }, this.keepaliveInterval);
    }

    private createId(): string {
        // Entity ids are numbers whose first digit tells the kind of entity apart
        // (1 and 7: mobs, 8: npcs, 9: items). Players, which use their connection id, get 5.
        // A plain counter keeps them unique for the lifetime of the server.
        return '5' + (this.counter++);
    }

    handleError(message: string): void {
        if(this.error_callback) {
            this.error_callback(message);
        } else {
            log.error(message);
        }
    }

    onConnect(callback: (connection: WebsocketConnection) => void): void {
        this.connection_callback = callback;
    }

    onError(callback: (message: string) => void): void {
        this.error_callback = callback;
    }

    /** Registers the function which produces the body of GET /status. */
    onRequestStatus(callback: () => string): void {
        this.status_callback = callback;
    }

    forEachConnection(callback: (connection: WebsocketConnection) => void): void {
        Object.values(this.connections).forEach(callback);
    }

    removeConnection(id: string): void {
        delete this.connections[id];
    }

    getConnection(id: string | number): WebsocketConnection | undefined {
        return this.connections[id];
    }
}

/** One client, on top of a `ws` socket. */
export class WebsocketConnection {
    readonly id: string;
    private readonly socket: WebSocket;
    private readonly remoteAddress: string | undefined;
    private readonly server: WebsocketServer;
    private isAlive = true;

    private listen_callback: ((message: unknown[]) => void) | null = null;
    private close_callback: (() => void) | null = null;

    constructor(id: string, socket: WebSocket, remoteAddress: string | undefined, server: WebsocketServer) {
        this.id = id;
        this.socket = socket;
        this.remoteAddress = remoteAddress;
        this.server = server;

        this.socket.on('message', (data, isBinary) => {
            if(!this.listen_callback || isBinary) {
                return;
            }

            let message: unknown;

            try {
                message = JSON.parse(data.toString());
            } catch(e) {
                if(e instanceof SyntaxError) {
                    this.close("Received message was not valid JSON.");
                    return;
                }
                throw e;
            }
            if(!Array.isArray(message)) {
                this.close("Received message was not a JSON array.");
                return;
            }
            this.listen_callback(message);
        });

        this.socket.on('pong', () => {
            this.isAlive = true;
        });

        this.socket.on('error', (e) => {
            server.handleError("Connection "+this.id+" error: " + e.message);
        });

        this.socket.on('close', () => {
            this.close_callback?.();
            this.server.removeConnection(this.id);
        });
    }

    onClose(callback: () => void): void {
        this.close_callback = callback;
    }

    /** Registers the function called with every JSON array received from the client. */
    listen(callback: (message: unknown[]) => void): void {
        this.listen_callback = callback;
    }

    /** Pings the client, or drops it when it did not answer the previous ping. */
    keepalive(): void {
        if(!this.isAlive) {
            log.info("Dropping unresponsive connection to "+this.remoteAddress);
            this.socket.terminate();
            return;
        }
        this.isAlive = false;
        if(this.socket.readyState === this.socket.OPEN) {
            this.socket.ping();
        }
    }

    send(message: ServerFrame): void {
        this.sendUTF8(JSON.stringify(message));
    }

    sendUTF8(data: string): void {
        if(this.socket.readyState === this.socket.OPEN) {
            this.socket.send(data);
        }
    }

    close(logError: string): void {
        log.info("Closing connection to "+this.remoteAddress+". Error: "+logError);
        this.socket.close();
    }
}
