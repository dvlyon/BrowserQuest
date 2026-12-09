
import log from './lib/log.ts';
import type Renderer from './renderer.ts';

/** Anything which has a position on the map grid, in tiles. */
export interface GridPositioned {
    gridX: number;
    gridY: number;
}

/** Anything which has a position on the map, in (unscaled) pixels. */
export interface PixelPositioned {
    x: number;
    y: number;
}

export default class Camera {
    renderer: Renderer;
    /** Position of the top left corner, in (unscaled) pixels. */
    x: number;
    y: number;
    /** Position of the top left corner, in tiles. */
    gridX: number;
    gridY: number;
    offset: number;
    /** Size of the view, in tiles. */
    gridW!: number;
    gridH!: number;

    constructor(renderer: Renderer) {
        this.renderer = renderer;
        this.x = 0;
        this.y = 0;
        this.gridX = 0;
        this.gridY = 0;
        this.offset = 0.5;
        this.rescale();
    }

    rescale(): void {
        const factor = this.renderer.mobile ? 1 : 2;

        this.gridW = 15 * factor;
        this.gridH = 7 * factor;

        log.debug("---------");
        log.debug("Factor:"+factor);
        log.debug("W:"+this.gridW + " H:" + this.gridH);
    }

    setPosition(x: number, y: number): void {
        this.x = x;
        this.y = y;

        this.gridX = Math.floor( x / 16 );
        this.gridY = Math.floor( y / 16 );
    }

    setGridPosition(x: number, y: number): void {
        this.gridX = x;
        this.gridY = y;

        this.x = this.gridX * 16;
        this.y = this.gridY * 16;
    }

    lookAt(entity: PixelPositioned): void {
        const r = this.renderer,
            x = Math.round( entity.x - (Math.floor(this.gridW / 2) * r.tilesize) ),
            y = Math.round( entity.y - (Math.floor(this.gridH / 2) * r.tilesize) );

        this.setPosition(x, y);
    }

    forEachVisiblePosition(callback: (x: number, y: number) => void, extra?: number): void {
        extra = extra || 0;
        for(let y=this.gridY-extra, maxY=this.gridY+this.gridH+(extra*2); y < maxY; y += 1) {
            for(let x=this.gridX-extra, maxX=this.gridX+this.gridW+(extra*2); x < maxX; x += 1) {
                callback(x, y);
            }
        }
    }

    isVisible(entity: GridPositioned): boolean {
        return this.isVisiblePosition(entity.gridX, entity.gridY);
    }

    isVisiblePosition(x: number, y: number): boolean {
        if(y >= this.gridY && y < this.gridY + this.gridH
        && x >= this.gridX && x < this.gridX + this.gridW) {
            return true;
        } else {
            return false;
        }
    }

    focusEntity(entity: GridPositioned): void {
        const w = this.gridW - 2,
            h = this.gridH - 2,
            x = Math.floor((entity.gridX - 1) / w) * w,
            y = Math.floor((entity.gridY - 1) / h) * h;

        this.setGridPosition(x, y);
    }
}
