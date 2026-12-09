
/**
 * Camera zoning: moving the camera to the next zone when the player reaches the edge of the screen.
 * Owns the queue of pending zonings and the transition in progress.
 */
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import Transition from './transition.ts';
import type Game from './game.ts';
import type { Position } from './game.ts';

class Zoning {
    game: Game;

    zoningQueue: Position[] = [];
    currentZoning: Transition | null = null;
    zoningOrientation?: Orientation | "";

    constructor(game: Game) {
        this.game = game;
    }

    /**
     * 
     */
    isZoningTile(x: number, y: number): boolean {
        const c = this.game.camera;
    
        x = x - c.gridX;
        y = y - c.gridY;
        
        if(x === 0 || y === 0 || x === c.gridW-1 || y === c.gridH-1) {
            return true;
        }
        return false;
    }

    /**
     * 
     */
    getZoningOrientation(x: number, y: number): Orientation | "" {
        let orientation: Orientation | "" = "";
        const c = this.game.camera;

        x = x - c.gridX;
        y = y - c.gridY;
   
        if(x === 0) {
            orientation = Types.Orientations.LEFT;
        }
        else if(y === 0) {
            orientation = Types.Orientations.UP;
        }
        else if(x === c.gridW-1) {
            orientation = Types.Orientations.RIGHT;
        }
        else if(y === c.gridH-1) {
            orientation = Types.Orientations.DOWN;
        }
    
        return orientation;
    }

    startZoningFrom(x: number, y: number): void {
        this.zoningOrientation = this.getZoningOrientation(x, y);
    
        if(this.game.renderer.mobile || this.game.renderer.tablet) {
            const z = this.zoningOrientation,
                c = this.game.camera,
                ts = this.game.renderer.tilesize,
                xoffset = (c.gridW - 2) * ts,
                yoffset = (c.gridH - 2) * ts;

            x = c.x;
            y = c.y;
        
            if(z === Types.Orientations.LEFT || z === Types.Orientations.RIGHT) {
                x = (z === Types.Orientations.LEFT) ? c.x - xoffset : c.x + xoffset;
            } else if(z === Types.Orientations.UP || z === Types.Orientations.DOWN) {
                y = (z === Types.Orientations.UP) ? c.y - yoffset : c.y + yoffset;
            }
            c.setPosition(x, y);
        
            this.game.renderer.clearScreen(this.game.renderer.context);
            this.endZoning();
            
            // Force immediate drawing of all visible entities in the new zone
            this.game.forEachVisibleEntityByDepth((entity) => {
                entity.setDirty();
            });
        }
        else {
            this.currentZoning = new Transition();
        }
        this.game.bubbleManager.clean();
        this.game.client.sendZone();
    }
    
    enqueueZoningFrom(x: number, y: number): void {
        this.zoningQueue.push({x: x, y: y});
        
        if(this.zoningQueue.length === 1) {
            this.startZoningFrom(x, y);
        }
    }

    endZoning(): void {
        this.currentZoning = null;
        this.resetZone();
        this.zoningQueue.shift();
        
        if(this.zoningQueue.length > 0) {
            const pos = this.zoningQueue[0];
            this.startZoningFrom(pos.x, pos.y);
        }
    }

    isZoning(): boolean {
        return this.currentZoning !== null;
    }

    resetZone(): void {
        this.game.bubbleManager.clean();
        this.game.initAnimatedTiles();
        this.game.renderer.renderStaticCanvases();
    }
}

export default Zoning;
