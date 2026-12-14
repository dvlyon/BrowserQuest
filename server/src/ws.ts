import http from 'node:http';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import log from "./log.ts";
import { TokenBucket } from "./ratelimit.ts";
import { serveStatic } from "./static.ts";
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

/** What the server accepts from the network. */
export interface WebsocketServerOptions {
    /**
     * Origins of the pages allowed to connect, such as "https://play.example.com".
     * A browser tells which page opens a connection, so this keeps other sites
     * from connecting their visitors. Any origin is allowed when it is not set.
     * Programs which are not browsers send no origin, and are not concerned.
     */
    allowedOrigins?: string[] | undefined;
    /** Connections one address can have open at the same time. */
    maxConnectionsPerAddress: number;
    /** Messages a connection can send per second, on average. It can send twice as many in a burst. */
    maxMessagesPerSecond: number;
    /**
     * Whether the server is behind a reverse proxy, which tells the address of
     * each client in the X-Forwarded-For header. Otherwise that header is
     * whatever the client wants it to be, and is ignored.
     */
    trustProxy: boolean;
    /** Directory of the built client, which the server then serves. Only the game is served when it is not set. */
    clientDir?: string | undefined;
}

/** What happened on the network since the server started. */
export interface NetworkStats {
    /** Connections open right now. */
    connections: number;
    connectionsAccepted: number;
    connectionsRefusedByOrigin: number;
    connectionsRefusedByAddressLimit: number;
    /** Connections closed for sending messages too fast. */
    connectionsClosedByMessageLimit: number;
    messagesReceived: number;
}

/** Largest frame a client can send, in bytes. The longest real message, a WHO with many ids, is far below. */
const MAX_MESSAGE_SIZE = 16 * 1024;
/** How long the connections get to close when the server shuts down, in ms, before they are cut. */
const SHUTDOWN_GRACE_MS = 2000;
/** Close code telling a client that the server is going away (RFC 6455). */
const CLOSE_GOING_AWAY = 1001;

/**
 * Websocket server built on top of the `ws` package (RFC 6455).
 * The same HTTP server also answers GET /status requests.
 */
export class WebsocketServer {
    readonly port: number;
    private readonly keepaliveInterval = 20000;
    private readonly options: WebsocketServerOptions;
    private readonly connections: Record<string, WebsocketConnection> = {};
    /** Number of open connections of each address. */
    private readonly connectionCounts = new Map<string, number>();
    private readonly keepaliveTimer: NodeJS.Timeout;
    private counter = 0;
    private readonly httpServer: http.Server;
    private readonly wsServer: WebSocketServer;

    private connection_callback: ((connection: WebsocketConnection) => void) | null = null;
    private error_callback: ((message: string) => void) | null = null;
    private status_callback: (() => string) | null = null;
    private metrics_callback: (() => string) | null = null;
    private readonly stats: NetworkStats = {
        connections: 0,
        connectionsAccepted: 0,
        connectionsRefusedByOrigin: 0,
        connectionsRefusedByAddressLimit: 0,
        connectionsClosedByMessageLimit: 0,
        messagesReceived: 0
    };

    constructor(port: number, options: WebsocketServerOptions) {
        this.port = port;
        this.options = options;

        this.httpServer = http.createServer((request, response) => {
            const path = new URL(request.url ?? '/', 'http://localhost').pathname;

            if(path === '/status' && this.status_callback) {
                response.writeHead(200);
                response.end(this.status_callback());
            } else if(path === '/metrics' && this.metrics_callback) {
                response.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
                response.end(this.metrics_callback());
            } else if(options.clientDir) {
                serveStatic(options.clientDir, path, request, response);
            } else {
                response.writeHead(404);
                response.end();
            }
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
            maxPayload: MAX_MESSAGE_SIZE,
            verifyClient: ({ origin, req }, answer) => {
                const address = this.addressOf(req);

                if(!this.isAllowedOrigin(origin)) {
                    log.info("Refusing connection from "+address+": origin "+origin+" is not allowed");
                    this.stats.connectionsRefusedByOrigin += 1;
                    answer(false, 403, "Origin not allowed");
                } else if((this.connectionCounts.get(address) ?? 0) >= options.maxConnectionsPerAddress) {
                    log.info("Refusing connection from "+address+": too many connections from this address");
                    this.stats.connectionsRefusedByAddressLimit += 1;
                    answer(false, 429, "Too many connections");
                } else {
                    answer(true);
                }
            }
        });
        this.wsServer.on('connection', (socket, request) => {
            const address = this.addressOf(request);
            const connection = new WebsocketConnection(this.createId(), socket, address, this, options.maxMessagesPerSecond);

            this.stats.connectionsAccepted += 1;
            this.stats.connections += 1;
            this.connectionCounts.set(address, (this.connectionCounts.get(address) ?? 0) + 1);
            socket.once('close', () => {
                this.stats.connections -= 1;

                const count = (this.connectionCounts.get(address) ?? 1) - 1;

                if(count > 0) {
                    this.connectionCounts.set(address, count);
                } else {
                    this.connectionCounts.delete(address);
                }
            });

            this.connection_callback?.(connection);
            this.connections[connection.id] = connection;
        });
        this.wsServer.on('error', (e) => {
            this.handleError("WebSocket server error: " + e.message);
        });

        // Keepalive: ping every client, drop those which did not answer the previous ping.
        this.keepaliveTimer = setInterval(() => {
            this.forEachConnection((connection) => {
                connection.keepalive();
            });
        }, this.keepaliveInterval);
    }

    /** The address a request comes from: the one the proxy saw when there is one, the socket's otherwise. */
    private addressOf(request: http.IncomingMessage): string {
        if(this.options.trustProxy) {
            const header = request.headers['x-forwarded-for'];
            // Each proxy appends the address it got the request from: the last one is the one ours saw.
            const forwarded = (Array.isArray(header) ? header.join(',') : header)?.split(',').pop()?.trim();

            if(forwarded) {
                return forwarded;
            }
        }
        return request.socket.remoteAddress ?? "unknown";
    }

    private isAllowedOrigin(origin: string | undefined): boolean {
        const allowed = this.options.allowedOrigins;

        return !allowed || origin === undefined || allowed.includes(origin);
    }

    /**
     * Stops taking connections and closes the open ones, telling the clients
     * that the server is going away. Resolves once they are all closed.
     */
    shutdown(): Promise<void> {
        clearInterval(this.keepaliveTimer);

        return new Promise((resolve) => {
            // Connections which do not answer the close are cut after a while.
            const timer = setTimeout(() => {
                for(const socket of this.wsServer.clients) {
                    socket.terminate();
                }
            }, SHUTDOWN_GRACE_MS);

            this.wsServer.close(() => {
                clearTimeout(timer);
                resolve();
            });
            this.httpServer.close();
            this.httpServer.closeIdleConnections();
            for(const socket of this.wsServer.clients) {
                socket.close(CLOSE_GOING_AWAY, "Server is shutting down");
            }
        });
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

    /** Registers the function which produces the body of GET /metrics. There is no such page without it. */
    onRequestMetrics(callback: () => string): void {
        this.metrics_callback = callback;
    }

    getStats(): Readonly<NetworkStats> {
        return this.stats;
    }

    /** Called by a connection for every message it gets; says whether it was one too many. */
    countMessage(isOverLimit: boolean): void {
        this.stats.messagesReceived += 1;
        if(isOverLimit) {
            this.stats.connectionsClosedByMessageLimit += 1;
        }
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
    /** Where the client connects from, to limit what one address can do. */
    readonly remoteAddress: string;
    private readonly server: WebsocketServer;
    private readonly messageBucket: TokenBucket;
    private isAlive = true;

    private listen_callback: ((message: unknown[]) => void) | null = null;
    private close_callback: (() => void) | null = null;

    constructor(id: string, socket: WebSocket, remoteAddress: string, server: WebsocketServer, maxMessagesPerSecond: number) {
        this.id = id;
        this.socket = socket;
        this.remoteAddress = remoteAddress;
        this.server = server;
        this.messageBucket = new TokenBucket(2 * maxMessagesPerSecond, maxMessagesPerSecond, performance.now());

        this.socket.on('message', (data, isBinary) => {
            // Messages still on their way when the connection was closed are not for anyone.
            if(!this.listen_callback || isBinary || this.socket.readyState !== this.socket.OPEN) {
                return;
            }

            const isOverLimit = !this.messageBucket.take(performance.now());

            server.countMessage(isOverLimit);
            if(isOverLimit) {
                this.close("Too many messages");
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
