import { Orientations } from "../../shared/src/gametypes.ts";
import type { Orientation } from "../../shared/src/gametypes.ts";

const htmlEntities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
};

/**
 * Strips html tags, then escapes what is left as html entities, so that the
 * result is safe to insert as HTML.
 */
export function sanitize(text: string): string {
    return String(text)
        // elements whose content must not survive either
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
        // comments, doctypes and any remaining opening/closing tags
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<\/?[a-zA-Z!?][^>]*>/g, '')
        .replace(/[&<>"']/g, (c) => htmlEntities[c]!);
}

/** A random integer in [0, range). */
export function random(range: number): number {
    return Math.floor(Math.random() * range);
}

/** A random integer in [min, max]. */
export function randomInt(min: number, max: number): number {
    return min + Math.floor(Math.random() * (max - min + 1));
}

export function randomOrientation(): Orientation {
    const orientations = [Orientations.LEFT, Orientations.RIGHT, Orientations.UP, Orientations.DOWN];

    return orientations[random(4)]!;
}

/** Chebyshev distance: the number of moves when diagonals are allowed. */
export function distanceTo(x: number, y: number, x2: number, y2: number): number {
    return Math.max(Math.abs(x - x2), Math.abs(y - y2));
}

export interface Position {
    x: number;
    y: number;
}
