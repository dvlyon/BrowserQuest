
import type { Rect } from './entity.ts';

class Tile {
}

class AnimatedTile extends Tile {
    startId: number;
    id: number;
    length: number;
    speed: number;
    /** Index of the tile in the map. */
    index: number;
    lastTime: number;
    // Grid position and rendering state, set by the game, the updater and the renderer.
    x?: number;
    y?: number;
    isDirty?: boolean;
    dirtyRect?: Rect | null;

    constructor(id: number, length: number, speed: number, index: number) {
        super();
        this.startId = id;
        this.id = id;
        this.length = length;
        this.speed = speed;
        this.index = index;
        this.lastTime = 0;
    }

    tick(): void {
        if((this.id - this.startId) < this.length - 1) {
            this.id += 1;
        } else {
            this.id = this.startId;
        }
    }

    animate(time: number): boolean {
        if((time - this.lastTime) > this.speed) {
            this.tick();
            this.lastTime = time;
            return true;
        } else {
            return false;
        }
    }
}

export default AnimatedTile;
