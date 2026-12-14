import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';

/** What the files of the built client are served as. Anything else is a download. */
const CONTENT_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.jpg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.eot': 'application/vnd.ms-fontobject'
};

function answer(response: http.ServerResponse, status: number, text: string): void {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(text);
}

/**
 * The file a URL path stands for, or undefined when it is not one to serve:
 * outside of the directory, hidden, or not a path at all.
 */
export function resolveFile(root: string, urlPath: string): string | undefined {
    let decoded: string;

    try {
        decoded = decodeURIComponent(urlPath);
    } catch(e) {
        return undefined;
    }

    const segments = decoded.split('/');

    // No file of the client is hidden or has such a name: such a path is looking for something else.
    if(decoded.includes('\0') || decoded.includes('\\') || segments.some((segment) => segment.startsWith('.'))) {
        return undefined;
    }

    const file = path.join(root, ...segments, decoded.endsWith('/') ? 'index.html' : '');

    return (file === root || file.startsWith(root + path.sep)) ? file : undefined;
}

/**
 * Answers a request with a file of the directory: the built client. The game
 * server can then be all there is to run, with the page and its websocket on
 * the same address.
 */
export function serveStatic(root: string, urlPath: string, request: http.IncomingMessage, response: http.ServerResponse): void {
    if(request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('Allow', 'GET, HEAD');
        answer(response, 405, "Method not allowed");
        return;
    }

    const file = resolveFile(root, urlPath);

    if(!file) {
        answer(response, 404, "Not found");
        return;
    }

    fs.stat(file, (error, stats) => {
        if(error || !stats.isFile()) {
            answer(response, 404, "Not found");
            return;
        }

        const relative = path.relative(root, file);
        const since = Date.parse(request.headers['if-modified-since'] ?? '');

        // The header has no milliseconds.
        if(!Number.isNaN(since) && Math.floor(stats.mtimeMs / 1000) * 1000 <= since) {
            response.writeHead(304);
            response.end();
            return;
        }

        response.writeHead(200, {
            'Content-Type': CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
            'Content-Length': stats.size,
            // The build names the files of assets/ after their content: they never change.
            // The others keep their name from one build to the next, and are checked again.
            'Cache-Control': relative.startsWith('assets' + path.sep) ? 'public, max-age=31536000, immutable' : 'no-cache',
            'Last-Modified': stats.mtime.toUTCString(),
            'X-Content-Type-Options': 'nosniff'
        });
        if(request.method === 'HEAD') {
            response.end();
            return;
        }

        const stream = fs.createReadStream(file);

        stream.on('error', () => response.destroy());
        stream.pipe(response);
    });
}
