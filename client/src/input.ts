
/**
 * Mouse input: where the mouse is, what it is hovering, which cursor to show, and what a click does.
 */
import log from './lib/log.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import Item from './item.ts';
import Mob from './mob.ts';
import Npc from './npc.ts';
import Chest from './chest.ts';
import type Game from './game.ts';
import type { Position } from './game.ts';
import type Entity from './entity.ts';
import type Sprite from './sprite.ts';

class Input {
    game: Game;

    currentCursor: Sprite | null = null;
    currentCursorOrientation?: Orientation;
    /** Mouse position on the canvas, in pixels. */
    mouse: Position = { x: 0, y: 0 };
    previousClickPosition: Partial<Position> = {};
    hoveringTarget = false;
    hoveringMob = false;
    hoveringItem = false;
    hoveringCollidingTile = false;
    hoveringNpc?: boolean;
    hoveringChest?: boolean;
    hoveringPlateauTile?: boolean;
    lastHovered?: Entity | null;

    constructor(game: Game) {
        this.game = game;
    }

    setCursor(name: string, orientation?: Orientation): void {
        if(name in this.game.spriteLoader.cursors) {
            this.currentCursor = this.game.spriteLoader.cursors[name];
            this.currentCursorOrientation = orientation;
        } else {
            log.error("Unknown cursor name :"+name);
        }
    }

    updateCursorLogic(): void {
        if(this.hoveringCollidingTile && this.game.started) {
            this.game.targetColor = "rgba(255, 50, 50, 0.5)";
        }
        else {
            this.game.targetColor = "rgba(255, 255, 255, 0.5)";
        }
    
        if(this.hoveringMob && this.game.started) {
            this.setCursor("sword");
            this.hoveringTarget = false;
            this.game.targetCellVisible = false;
        }
        else if(this.hoveringNpc && this.game.started) {
            this.setCursor("talk");
            this.hoveringTarget = false;
            this.game.targetCellVisible = false;
        }
        else if((this.hoveringItem || this.hoveringChest) && this.game.started) {
            this.setCursor("loot");
            this.hoveringTarget = false;
            this.game.targetCellVisible = true;
        }
        else {
            this.setCursor("hand");
            this.hoveringTarget = false;
            this.game.targetCellVisible = true;
        }
    }

    /**
     * Converts the current mouse position on the screen to world grid coordinates.
     * @returns {Object} An object containing x and y properties.
     */
    getMouseGridPosition(): Position {
        const mx = this.mouse.x,
            my = this.mouse.y,
            c = this.game.renderer.camera,
            s = this.game.renderer.scale,
            ts = this.game.renderer.tilesize,
            offsetX = mx % (ts * s),
            offsetY = my % (ts * s),
            x = ((mx - offsetX) / (ts * s)) + c.gridX,
            y = ((my - offsetY) / (ts * s)) + c.gridY;
    
            return { x: x, y: y };
    }

    /**
     * 
     */
    movecursor(): void {
        const mouse = this.getMouseGridPosition(),
            x = mouse.x,
            y = mouse.y;

        if(this.game.player && !this.game.renderer.mobile && !this.game.renderer.tablet) {
            this.hoveringCollidingTile = this.game.map.isColliding(x, y);
            this.hoveringPlateauTile = this.game.player.isOnPlateau ? !this.game.map.isPlateau(x, y) : this.game.map.isPlateau(x, y);
            this.hoveringMob = this.game.grids.isMobAt(x, y);
            this.hoveringItem = this.game.grids.isItemAt(x, y);
            this.hoveringNpc = this.game.grids.isNpcAt(x, y);
            this.hoveringChest = this.game.grids.isChestAt(x, y);
    
            if(this.hoveringMob || this.hoveringNpc || this.hoveringChest) {
                const entity = this.game.grids.getEntityAt(x, y)!;
        
                if(!entity.isHighlighted && this.game.renderer.supportsSilhouettes) {
                    if(this.lastHovered) {
                        this.lastHovered.setHighlight(false);
                    }
                    this.lastHovered = entity;
                    entity.setHighlight(true);
                }
            }
            else if(this.lastHovered) {
                this.lastHovered.setHighlight(false);
                this.lastHovered = null;
            }
        }
    }

    /**
     * Processes game logic when the user triggers a click/touch event during the game.
     */
    click(): void {
        const pos = this.getMouseGridPosition();
        let entity;
        
        if(pos.x === this.previousClickPosition.x
        && pos.y === this.previousClickPosition.y) {
            return;
        } else {
            this.previousClickPosition = pos;
        }
	        
	    if(this.game.started
	    && this.game.player
	    && !this.game.zoning.isZoning()
	    && !this.game.zoning.isZoningTile(this.game.player.nextGridX, this.game.player.nextGridY)
	    && !this.game.player.isDead
	    && !this.hoveringCollidingTile
	    && !this.hoveringPlateauTile) {
    	    entity = this.game.grids.getEntityAt(pos.x, pos.y);
	    
    	    if(entity instanceof Mob) {
    	        this.game.makePlayerAttack(entity);
    	    }
    	    else if(entity instanceof Item) {
    	        this.game.makePlayerGoToItem(entity);
    	    }
    	    else if(entity instanceof Npc) {
    	        if(this.game.player.isAdjacentNonDiagonal(entity) === false) {
                    this.game.makePlayerTalkTo(entity);
    	        } else {
                    this.game.makeNpcTalk(entity);
    	        }
    	    }
    	    else if(entity instanceof Chest) {
    	        this.game.makePlayerOpenChest(entity);
    	    }
    	    else {
    	        this.game.makePlayerGoTo(pos.x, pos.y);
    	    }
    	}
    }

    /**
     * Fake a mouse move event in order to update the cursor.
     *
     * For instance, to get rid of the sword cursor in case the mouse is still hovering over a dying mob.
     * Also useful when the mouse is hovering a tile where an item is appearing.
     */
    updateCursor(): void {
        this.movecursor();
        this.updateCursorLogic();
    }
}

export default Input;
