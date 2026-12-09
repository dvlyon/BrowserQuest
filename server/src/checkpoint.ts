import { randomInt } from './utils.ts';
import type { Position } from './utils.ts';

export default class Checkpoint {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;

    constructor(id: number, x: number, y: number, width: number, height: number) {
        this.id = id;
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
    }

    getRandomPosition(): Position {
        return {
            x: this.x + randomInt(0, this.width - 1),
            y: this.y + randomInt(0, this.height - 1)
        };
    }
}
