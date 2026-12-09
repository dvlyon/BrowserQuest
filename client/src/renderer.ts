
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import Detect from './detect.ts';
import Camera from './camera.ts';
import Item from './item.ts';
import Character from './character.ts';
import Player from './player.ts';
import Timer from './timer.ts';
import type Game from './game.ts';
import type Entity from './entity.ts';
import type { Rect } from './entity.ts';
import type Sprite from './sprite.ts';
import type { SpriteVariant } from './sprite.ts';
import type AnimatedTile from './tile.ts';
import type { DamageInfo } from './infomanager.ts';

type Context = CanvasRenderingContext2D;

export default class Renderer {
    game: Game;
    /** Context of the canvas the entities are drawn on. */
    context: Context;
    /** Context of the canvas the terrain is drawn on. */
    background: Context;
    /** Context of the canvas the high tiles are drawn on (mobile and tablet only). */
    foreground: Context;
    canvas: HTMLCanvasElement;
    backcanvas: HTMLCanvasElement;
    forecanvas: HTMLCanvasElement;
    FPS!: number;
    /** Size of a tile, in (unscaled) pixels. */
    tilesize: number;
    upscaledRendering: boolean;
    supportsSilhouettes: boolean;
    /** Whether the window is small enough to get the mobile layout: see getScaleFactor(). */
    mobile!: boolean;
    tablet: boolean;
    /** Number of canvas pixels per pixel of the 1x sprites and tiles: 2 or 3. */
    scale!: number;
    camera!: Camera;
    tileset?: HTMLImageElement;
    lastTime: Date;
    frameCount: number;
    maxFPS: number;
    realFPS: number;
    isDebugInfoVisible: boolean;
    animatedTileCount: number;
    highTileCount: number;
    fixFlickeringTimer: Timer;
    /** Grid position of the last target cell drawn (mobile and tablet only). */
    lastTargetPos?: { x: number; y: number };
    /** Set by the game. */
    targetRect?: Rect;

    constructor(game: Game, canvas: HTMLCanvasElement, background: HTMLCanvasElement, foreground: HTMLCanvasElement) {
        this.game = game;
        this.context = ((canvas && canvas.getContext) ? canvas.getContext("2d") : null)!;
        this.background = ((background && background.getContext) ? background.getContext("2d") : null)!;
        this.foreground = ((foreground && foreground.getContext) ? foreground.getContext("2d") : null)!;
    
        this.canvas = canvas;
        this.backcanvas = background;
        this.forecanvas = foreground;

        this.initFPS();
        this.tilesize = 16;
    
        // Upscaled rendering (drawing 1x sprites scaled up without smoothing) was only ever
        // enabled through the prefixed mozImageSmoothingEnabled property, which no current
        // browser exposes. All browsers now use the pre-scaled spritesheets (img/2, img/3).
        this.upscaledRendering = false;
        this.supportsSilhouettes = this.upscaledRendering;
    
        this.rescale(this.getScaleFactor());
    
        this.lastTime = new Date();
        this.frameCount = 0;
        this.maxFPS = this.FPS;
        this.realFPS = 0;
        this.isDebugInfoVisible = false;
    
        this.animatedTileCount = 0;
        this.highTileCount = 0;
    
        this.tablet = Detect.isTablet(window.innerWidth);
        
        this.fixFlickeringTimer = new Timer(100);
    }

    getWidth(): number {
        return this.canvas.width;
    }

    getHeight(): number {
        return this.canvas.height;
    }

    setTileset(tileset: HTMLImageElement | undefined): void {
        this.tileset = tileset;
    }

    getScaleFactor(): number {
        const w = window.innerWidth,
            h = window.innerHeight;
        let scale: number;
    
        this.mobile = false;
    
        if(w <= 1000) {
            scale = 2;
            this.mobile = true;
        }
        else if(w <= 1500 || h <= 870) {
            scale = 2;
        }
        else {
            scale = 3;
        }
    
        return scale;
    }

    rescale(factor?: number): void {
        this.scale = this.getScaleFactor();
    
        this.createCamera();
    
        this.initFont();
        this.initFPS();
    
        if(!this.upscaledRendering && this.game.map && this.game.map.tilesets) {
            this.setTileset(this.game.map.tilesets[this.scale - 1]);
        }
        if(this.game.renderer) {
            this.game.setSpriteScale(this.scale);
        }
    }

    createCamera(): void {
        this.camera = new Camera(this);
        this.camera.rescale();
    
        this.canvas.width = this.camera.gridW * this.tilesize * this.scale;
        this.canvas.height = this.camera.gridH * this.tilesize * this.scale;
        log.debug("#entities set to "+this.canvas.width+" x "+this.canvas.height);
    
        this.backcanvas.width = this.canvas.width;
        this.backcanvas.height = this.canvas.height;
        log.debug("#background set to "+this.backcanvas.width+" x "+this.backcanvas.height);
    
        this.forecanvas.width = this.canvas.width;
        this.forecanvas.height = this.canvas.height;
        log.debug("#foreground set to "+this.forecanvas.width+" x "+this.forecanvas.height);
    }

    initFPS(): void {
        this.FPS = this.mobile ? 50 : 50;
    }

    initFont(): void {
        let fontsize: number | undefined;
    
        switch(this.scale) {
            case 1:
                fontsize = 10; break;
            case 2:
                fontsize = Detect.isWindows() ? 10 : 13; break;
            case 3:
                fontsize = 20;
        }
        this.setFontSize(fontsize!);
    }

    setFontSize(size: number): void {
        const font = size+"px GraphicPixel";
    
        this.context.font = font;
        this.background.font = font;
    }

    drawText(text: string | number, x: number, y: number, centered: boolean, color?: string, strokeColor?: string): void {
        const ctx = this.context;
        
        let strokeSize: number | undefined;
    
        switch(this.scale) {
            case 1:
                strokeSize = 3; break;
            case 2:
                strokeSize = 3; break;
            case 3:
                strokeSize = 5;
        }
        
        if(text && x && y) {
            ctx.save();
            if(centered) {
                ctx.textAlign = "center";
            }
            ctx.strokeStyle = strokeColor || "#373737";
            ctx.lineWidth = strokeSize!;
            ctx.strokeText(String(text), x, y);
            ctx.fillStyle = color || "white";
            ctx.fillText(String(text), x, y);
            ctx.restore();
        }
    }

    drawCellRect(x: number, y: number, color: string): void {
        this.context.save();
        this.context.lineWidth = 2*this.scale;
        this.context.strokeStyle = color;
        this.context.translate(x+2, y+2);
        this.context.strokeRect(0, 0, (this.tilesize * this.scale) - 4, (this.tilesize * this.scale) - 4);
        this.context.restore();
    }

    drawCellHighlight(x: number, y: number, color: string): void {
        const s = this.scale,
            ts = this.tilesize,
            tx = x * ts * s,
            ty = y * ts * s;
    
        this.drawCellRect(tx, ty, color);
    }

    drawTargetCell(): void {
        const mouse = this.game.getMouseGridPosition();
    
        if(this.game.targetCellVisible && !(mouse.x === this.game.selectedX && mouse.y === this.game.selectedY)) {
            this.drawCellHighlight(mouse.x, mouse.y, this.game.targetColor);
        }
    }

    drawAttackTargetCell(): void {
        const mouse = this.game.getMouseGridPosition(),
            entity = this.game.getEntityAt(mouse.x, mouse.y),
            s = this.scale;
    
        if(entity) {
            this.drawCellRect(entity.x * s, entity.y * s, "rgba(255, 0, 0, 0.5)");
        }
    }

    drawOccupiedCells(): void {
        const positions = this.game.grids.entityGrid;
    
        if(positions) {
            for(let i=0; i < positions.length; i += 1) {
                for(let j=0; j < positions[i].length; j += 1) {
                    if(positions[i][j] !== null) {
                        this.drawCellHighlight(i, j, "rgba(50, 50, 255, 0.5)");
                    }
                }
            }
        }
    }

    drawPathingCells(): void {
        const grid = this.game.grids.pathingGrid;
    
        if(grid && this.game.debugPathing) {
            for(let y=0; y < grid.length; y += 1) {
                for(let x=0; x < grid[y].length; x += 1) {
                    if(grid[y][x] === 1 && this.game.camera.isVisiblePosition(x, y)) {
                        this.drawCellHighlight(x, y, "rgba(50, 50, 255, 0.5)");
                    }
                }
            }
        }
    }

    drawSelectedCell(): void {
        const sprite = this.game.spriteLoader.cursors["target"],
            anim = this.game.spriteLoader.targetAnimation,
            os = this.upscaledRendering ? 1 : this.scale,
            ds = this.upscaledRendering ? this.scale : 1;
    
        if(this.game.selectedCellVisible) {
            if(this.mobile || this.tablet) {
                if(this.game.drawTarget) {
                    const x = this.game.selectedX,
                        y = this.game.selectedY;
                    
                    this.drawCellHighlight(this.game.selectedX, this.game.selectedY, "rgb(51, 255, 0)");
                    this.lastTargetPos = { x: x,
                                           y: y };
                    this.game.drawTarget = false;
                }
            } else {
                if(sprite && anim) {
                    const frame = anim.currentFrame,
                        s = this.scale,
                        x = frame.x * os,
                        y = frame.y * os,
                        w = sprite.width * os,
                        h = sprite.height * os,
                        ts = 16,
                        dx = this.game.selectedX * ts * s,
                        dy = this.game.selectedY * ts * s,
                        dw = w * ds,
                        dh = h * ds;

                    this.context.save();
                    this.context.translate(dx, dy);
                    this.context.drawImage(sprite.image, x, y, w, h, 0, 0, dw, dh);
                    this.context.restore();
                }
            }
        }
    }

    clearScaledRect(ctx: Context, x: number, y: number, w: number, h: number): void {
        const s = this.scale;
    
        ctx.clearRect(x * s, y * s, w * s, h * s);
    }

    drawCursor(): void {
        const mx = this.game.input.mouse.x,
            my = this.game.input.mouse.y,
            s = this.scale,
            os = this.upscaledRendering ? 1 : this.scale;
    
        this.context.save();
        if(this.game.input.currentCursor && this.game.input.currentCursor.isLoaded) {
            this.context.drawImage(this.game.input.currentCursor.image, 0, 0, 14 * os, 14 * os, mx, my, 14*s, 14*s);
        }
        this.context.restore();
    }

    drawScaledImage(ctx: Context, image: CanvasImageSource, x: number, y: number, w: number, h: number, dx: number, dy: number): void {
        const s = this.upscaledRendering ? 1 : this.scale;
        const args: unknown[] = [ctx, image, x, y, w, h, dx, dy];
        args.forEach(function(arg) {
            if(arg === undefined || (typeof arg === "number" && (isNaN(arg) || arg < 0)) || arg === null) {
                log.error("x:"+x+" y:"+y+" w:"+w+" h:"+h+" dx:"+dx+" dy:"+dy, true);
                throw Error("A problem occured when trying to draw on the canvas");
            }
        });
    
        ctx.drawImage(image,
                      x * s,
                      y * s,
                      w * s,
                      h * s,
                      dx * this.scale,
                      dy * this.scale,
                      w * this.scale,
                      h * this.scale);
    }

    drawTile(ctx: Context, tileid: number, tileset: CanvasImageSource, setW: number, gridW: number, cellid: number): void {
        const s = this.upscaledRendering ? 1 : this.scale;
        if(tileid !== -1) { // -1 when tile is empty in Tiled. Don't attempt to draw it.
            this.drawScaledImage(ctx,
                                 tileset,
                                 getX(tileid + 1, (setW / s)) * this.tilesize,
                                 Math.floor(tileid / (setW / s)) * this.tilesize,
                                 this.tilesize,
                                 this.tilesize,
                                 getX(cellid + 1, gridW) * this.tilesize,
                                 Math.floor(cellid / gridW) * this.tilesize);
        }
    }

    clearTile(ctx: Context, gridW: number, cellid: number): void {
        const s = this.scale,
            ts = this.tilesize,
            x = getX(cellid + 1, gridW) * ts * s,
            y = Math.floor(cellid / gridW) * ts * s,
            w = ts * s,
            h = w;
    
        ctx.clearRect(x, y, h, w);
    }

    drawEntity(entity: Entity): void {
        const sprite = entity.sprite,
            shadow = this.game.spriteLoader.shadows["small"],
            anim = entity.currentAnimation,
            os = this.upscaledRendering ? 1 : this.scale,
            ds = this.upscaledRendering ? this.scale : 1;
    
        if(anim && sprite) {
            const frame = anim.currentFrame,
                s = this.scale,
                x = frame.x * os,
                y = frame.y * os,
                w = sprite.width * os,
                h = sprite.height * os,
                ox = sprite.offsetX * s,
                oy = sprite.offsetY * s,
                dx = entity.x * s,
                dy = entity.y * s,
                dw = w * ds,
                dh = h * ds;
        
            if(entity.isFading) {
                this.context.save();
                this.context.globalAlpha = entity.fadingAlpha!;
            }
        
            if(!this.mobile && !this.tablet) {
                this.drawEntityName(entity);
            }
        
            this.context.save();
            if(entity.flipSpriteX) {
                this.context.translate(dx + this.tilesize*s, dy);
                this.context.scale(-1, 1);
            }
            else if(entity.flipSpriteY) {
                this.context.translate(dx, dy + dh);
                this.context.scale(1, -1);
            }
            else {
                this.context.translate(dx, dy);
            }
        
            if(entity.isVisible()) {
                if(entity.hasShadow()) {
                    this.context.drawImage(shadow.image, 0, 0, shadow.width * os, shadow.height * os,
                                           0,
                                           entity.shadowOffsetY * ds,
                                           shadow.width * os * ds, shadow.height * os * ds);
                }
            
                this.context.drawImage(sprite.image, x, y, w, h, ox, oy, dw, dh);

                if(entity instanceof Item && entity.kind !== Types.Entities.CAKE) {
                    const sparks = this.game.spriteLoader.sprites["sparks"],
                        anim = this.game.spriteLoader.sparksAnimation,
                        frame = anim.currentFrame,
                        sx = sparks.width * frame.index * os,
                        sy = sparks.height * anim.row * os,
                        sw = sparks.width * os,
                        sh = sparks.width * os;

                    this.context.drawImage(sparks.image, sx, sy, sw, sh,
                                           sparks.offsetX * s,
                                           sparks.offsetY * s,
                                           sw * ds, sh * ds);
                }
            }
        
            if(entity instanceof Character && !entity.isDead && entity.hasWeapon()) {
                // Only players have a weapon.
                const weapon = this.game.spriteLoader.sprites[(entity as Player).getWeaponName()!];
    
                if(weapon) {
                    const weaponAnimData = weapon.animationData[anim.name],
                        index = frame.index < weaponAnimData.length ? frame.index : frame.index % weaponAnimData.length,
                        wx = weapon.width * index * os,
                        wy = weapon.height * anim.row * os,
                        ww = weapon.width * os,
                        wh = weapon.height * os;

                    this.context.drawImage(weapon.image, wx, wy, ww, wh,
                                           weapon.offsetX * s,
                                           weapon.offsetY * s,
                                           ww * ds, wh * ds);
                }
            }
        
            this.context.restore();
        
            if(entity.isFading) {
                this.context.restore();
            }
        }
    }

    drawEntities(dirtyOnly?: boolean): void {
        const self = this;
    
        this.game.forEachVisibleEntityByDepth(function(entity: Entity) {
            if(entity.isLoaded) {
                if(dirtyOnly) {
                    if(entity.isDirty) {
                        self.drawEntity(entity);
                        
                        entity.isDirty = false;
                        entity.oldDirtyRect = entity.dirtyRect;
                        entity.dirtyRect = null;
                    }
                } else {
                    self.drawEntity(entity);
                }
            }
        });
    }
    
    drawDirtyEntities(): void {
        this.drawEntities(true);
    }
    
    clearDirtyRect(r: Rect): void {
        this.context.clearRect(r.x, r.y, r.w, r.h);
    }

    clearDirtyRects(): void {
        const self = this;
        let count = 0;
        
        this.game.forEachVisibleEntityByDepth(function(entity: Entity) {
            if(entity.isDirty && entity.oldDirtyRect) {
                self.clearDirtyRect(entity.oldDirtyRect);
                count += 1;
            }
        });
        
        this.game.forEachAnimatedTile(function(tile: AnimatedTile) {
            if(tile.isDirty) {
                self.clearDirtyRect(tile.dirtyRect!);
                count += 1;
            }
        });
        
        if(this.game.clearTarget && this.lastTargetPos) {
            const last = this.lastTargetPos,
                rect = this.getTargetBoundingRect(last.x, last.y);
            
            this.clearDirtyRect(rect);
            this.game.clearTarget = false;
            count += 1;
        }
        
        if(count > 0) {
            //log.debug("count:"+count);
        }
    }
    
    getEntityBoundingRect(entity: Entity): Rect {
        const rect = {} as Rect,
            s = this.scale;
        let spr: Sprite | SpriteVariant | null | undefined;
            
        if(entity instanceof Player && entity.hasWeapon()) {
            const weapon = this.game.spriteLoader.sprites[entity.getWeaponName()!];
            spr = weapon;
        } else {
            spr = entity.sprite;
        }

        if(spr) {
            rect.x = (entity.x + spr.offsetX - this.camera.x) * s;
            rect.y = (entity.y + spr.offsetY - this.camera.y) * s;
            rect.w = spr.width * s;
            rect.h = spr.height * s;
            rect.left = rect.x;
            rect.right = rect.x + rect.w;
            rect.top = rect.y;
            rect.bottom = rect.y + rect.h;
        }
        return rect;
    }
    
    getTileBoundingRect(tile: AnimatedTile): Rect {
        const rect = {} as Rect,
            gridW = this.game.map.width,
            s = this.scale,
            ts = this.tilesize,
            cellid = tile.index;
        
        rect.x = ((getX(cellid + 1, gridW) * ts) - this.camera.x) * s;
        rect.y = ((Math.floor(cellid / gridW) * ts) - this.camera.y) * s;
        rect.w = ts * s;
        rect.h = ts * s;
        rect.left = rect.x;
        rect.right = rect.x + rect.w;
        rect.top = rect.y;
        rect.bottom = rect.y + rect.h;
        
        return rect;
    }
    
    getTargetBoundingRect(x?: number, y?: number): Rect {
        const rect = {} as Rect,
            s = this.scale,
            ts = this.tilesize,
            tx = x || this.game.selectedX,
            ty = y || this.game.selectedY;
        
        rect.x = ((tx * ts) - this.camera.x) * s;
        rect.y = ((ty * ts) - this.camera.y) * s;
        rect.w = ts * s;
        rect.h = ts * s;
        rect.left = rect.x;
        rect.right = rect.x + rect.w;
        rect.top = rect.y;
        rect.bottom = rect.y + rect.h;
        
        return rect;
    }
    
    isIntersecting(rect1: Rect, rect2: Rect): boolean {
        return !((rect2.left > rect1.right) ||
                 (rect2.right < rect1.left) ||
                 (rect2.top > rect1.bottom) ||
                 (rect2.bottom < rect1.top));
    }
    
    drawEntityName(entity: Entity): void {
        this.context.save();
        if(entity.name && entity instanceof Player) {
            const color = (entity.id === this.game.playerId) ? "#fcda5c" : "white";
            this.drawText(entity.name,
                          (entity.x + 8) * this.scale,
                          (entity.y + entity.nameOffsetY) * this.scale,
                          true,
                          color);
        }
        this.context.restore();
    }

    drawTerrain(): void {
        const self = this,
            m = this.game.map,
            tilesetwidth = this.tileset!.width / m.tilesize;
    
        this.game.forEachVisibleTile(function (id: number, index: number) {
            if(!m.isHighTile(id) && !m.isAnimatedTile(id)) { // Don't draw unnecessary tiles
                self.drawTile(self.background, id, self.tileset!, tilesetwidth, m.width, index);
            }
        }, 1);
    }

    drawAnimatedTiles(dirtyOnly?: boolean): void {
        const self = this,
            m = this.game.map,
            tilesetwidth = this.tileset!.width / m.tilesize;
    
        this.animatedTileCount = 0;
        this.game.forEachAnimatedTile(function (tile: AnimatedTile) {
            if(dirtyOnly) {
                if(tile.isDirty) {
                    self.drawTile(self.context, tile.id, self.tileset!, tilesetwidth, m.width, tile.index);
                    tile.isDirty = false;
                }
            } else {
                self.drawTile(self.context, tile.id, self.tileset!, tilesetwidth, m.width, tile.index);
                self.animatedTileCount += 1;
            }
        });
    }
    
    drawDirtyAnimatedTiles(): void {
        this.drawAnimatedTiles(true);
    }

    drawHighTiles(ctx: Context): void {
        const self = this,
            m = this.game.map,
            tilesetwidth = this.tileset!.width / m.tilesize;
    
        this.highTileCount = 0;
        this.game.forEachVisibleTile(function (id: number, index: number) {
            if(m.isHighTile(id)) {
                self.drawTile(ctx, id, self.tileset!, tilesetwidth, m.width, index);
                self.highTileCount += 1;
            }
        }, 1);
    }

    drawBackground(ctx: Context, color: string): void {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    drawFPS(): void {
        const nowTime = new Date(),
            diffTime = nowTime.getTime() - this.lastTime.getTime();

        if (diffTime >= 1000) {
            this.realFPS = this.frameCount;
            this.frameCount = 0;
            this.lastTime = nowTime;
        }
        this.frameCount++;
    
        //this.drawText("FPS: " + this.realFPS + " / " + this.maxFPS, 30, 30, false);
        this.drawText("FPS: " + this.realFPS, 30, 30, false);
    }

    drawDebugInfo(): void {
        if(this.isDebugInfoVisible) {
            this.drawFPS();
            this.drawText("A: " + this.animatedTileCount, 100, 30, false);
            this.drawText("H: " + this.highTileCount, 140, 30, false);
        }
    }

    drawCombatInfo(): void {
        const self = this;
    
        switch(this.scale) {
            case 2: this.setFontSize(20); break;
            case 3: this.setFontSize(30); break;
        }
        this.game.infoManager.forEachInfo(function(info: DamageInfo) {
            self.context.save();
            self.context.globalAlpha = info.opacity;
            self.drawText(info.value, (info.x + 8) * self.scale, Math.floor(info.y * self.scale), true, info.fillColor, info.strokeColor);
            self.context.restore();
        });
        this.initFont();
    }

    setCameraView(ctx: Context): void {
        ctx.translate(-this.camera.x * this.scale, -this.camera.y * this.scale);
    }

    clearScreen(ctx: Context): void {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    getPlayerImage(): string {
        const canvas = document.createElement('canvas'),
	        ctx = canvas.getContext('2d')!,
	        os = this.upscaledRendering ? 1 : this.scale,
	        player = this.game.player!,
	        sprite = player.getArmorSprite() as Sprite,
	        spriteAnim = sprite.animationData["idle_down"],
	        // character
	        row = spriteAnim.row,
            w = sprite.width * os,
            h = sprite.height * os,
	        y = row * h,
	        // weapon
	        weapon = this.game.spriteLoader.sprites[this.game.player!.getWeaponName()!],
	        ww = weapon.width * os,
	        wh = weapon.height * os,
	        wy = wh * row,
	        offsetX = (weapon.offsetX - sprite.offsetX) * os,
	        offsetY = (weapon.offsetY - sprite.offsetY) * os,
	        // shadow
	        shadow = this.game.spriteLoader.shadows["small"],
	        sw = shadow.width * os,
	        sh = shadow.height * os,
	        ox = -sprite.offsetX * os,
	        oy = -sprite.offsetY * os;
	    
	    canvas.width = w;
	    canvas.height = h;
	    
	    ctx.clearRect(0, 0, w, h);
	    ctx.drawImage(shadow.image, 0, 0, sw, sh, ox, oy, sw, sh);
	    ctx.drawImage(sprite.image, 0, y, w, h, 0, 0, w, h);
        ctx.drawImage(weapon.image, 0, wy, ww, wh, offsetX, offsetY, ww, wh);
    
        return canvas.toDataURL("image/png");
    }

    renderStaticCanvases(): void {
        this.background.save();
            this.setCameraView(this.background);
            this.drawTerrain();
        this.background.restore();
    
        if(this.mobile || this.tablet) {
            this.clearScreen(this.foreground);
            this.foreground.save();
                this.setCameraView(this.foreground);
                this.drawHighTiles(this.foreground);
            this.foreground.restore();
        }
    }

    renderFrame(): void {
        if(this.mobile || this.tablet) {
            this.renderFrameMobile();
        }
        else {
            this.renderFrameDesktop();
        }
    }

    renderFrameDesktop(): void {
        this.clearScreen(this.context);
    
        this.context.save();
            this.setCameraView(this.context);
            this.drawAnimatedTiles();
        
            if(this.game.started) {
                this.drawSelectedCell();
                this.drawTargetCell();
            }

            //this.drawOccupiedCells();
            this.drawPathingCells();
            this.drawEntities();
            this.drawCombatInfo();
            this.drawHighTiles(this.context);
        this.context.restore();
    
        // Overlay UI elements
        this.drawCursor();
        this.drawDebugInfo();
    }

    renderFrameMobile(): void {
        this.clearDirtyRects();
        this.preventFlickeringBug();

        this.context.save();
            this.setCameraView(this.context);
            
            this.drawDirtyAnimatedTiles();
            this.drawSelectedCell();
            this.drawDirtyEntities();
        this.context.restore();
    }
    
    preventFlickeringBug(): void {
        if(this.fixFlickeringTimer.isOver(this.game.currentTime)) {
            this.background.fillRect(0, 0, 0, 0);
            this.context.fillRect(0, 0, 0, 0);
            this.foreground.fillRect(0, 0, 0, 0);
        }
    }
}

const getX = function(id: number, w: number): number {
    if(id == 0) {
        return 0;
    }
    return (id % w == 0) ? w - 1 : (id % w) - 1;
};
