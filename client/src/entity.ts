
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import type Sprite from './sprite.ts';
import type { SpriteVariant } from './sprite.ts';
import type Animation from './animation.ts';

/** Entity ids are numbers given by the server; the local player is "player" until it is welcomed. */
export type EntityId = number | string;

/** A bounding rectangle on the canvas, in pixels, as computed by the renderer. */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
}

export default class Entity {
    id: EntityId;
    kind: number;
    name?: string;

    // Renderer
    sprite: Sprite | SpriteVariant | null;
    normalSprite!: Sprite;
    hurtSprite?: SpriteVariant;
    flipSpriteX: boolean;
    flipSpriteY: boolean;
    animations: Record<string, Animation> | null;
    currentAnimation: Animation | null;
    shadowOffsetY: number;

    // Position
    x!: number;
    y!: number;
    gridX!: number;
    gridY!: number;

    // Modes
    isLoaded: boolean;
    isHighlighted: boolean;
    visible: boolean;
    isFading: boolean;
    isDirty!: boolean;
    startFadingTime?: number;
    /** Opacity while fading in (set by the updater). */
    fadingAlpha?: number;
    /** Area to redraw for this entity (set by the game and the renderer). */
    dirtyRect?: Rect | null;
    oldDirtyRect?: Rect | null;
    blinking?: ReturnType<typeof setInterval>;

    ready_func?: () => void;
    dirty_callback?: (entity: Entity) => void;

    constructor(id: EntityId, kind: number) {
        this.id = id;
        this.kind = kind;

        // Renderer
        this.sprite = null;
        this.flipSpriteX = false;
        this.flipSpriteY = false;
        this.animations = null;
        this.currentAnimation = null;
        this.shadowOffsetY = 0;

        // Position
        this.setGridPosition(0, 0);

        // Modes
        this.isLoaded = false;
        this.isHighlighted = false;
        this.visible = true;
        this.isFading = false;
        this.setDirty();
    }

    /** Only characters have an idle animation to go back to. */
    idle?(orientation?: Orientation): void;

    setName(name: string): void {
        this.name = name;
    }

    setPosition(x: number, y: number): void {
        this.x = x;
        this.y = y;
    }

    setGridPosition(x: number, y: number): void {
        this.gridX = x;
        this.gridY = y;

        this.setPosition(x * 16, y * 16);
    }

    setSprite(sprite: Sprite): void {
        if(!sprite) {
            log.error(this.id + " : sprite is null", true);
            throw "Error";
        }

        if(this.sprite && this.sprite.name === sprite.name) {
            return;
        }

        this.sprite = sprite;
        this.normalSprite = sprite;

        if(Types.isMob(this.kind) || Types.isPlayer(this.kind)) {
            this.hurtSprite = sprite.getHurtSprite();
        }

        this.animations = sprite.createAnimations();

        this.isLoaded = true;
        if(this.ready_func) {
            this.ready_func();
        }
    }

    getSprite(): Sprite | SpriteVariant | null {
        return this.sprite;
    }

    getSpriteName(): string {
        return Types.getKindAsString(this.kind)!;
    }

    getAnimationByName(name: string): Animation | null {
        let animation = null;

        if(name in this.animations!) {
            animation = this.animations![name];
        }
        else {
            log.error("No animation called "+ name);
        }
        return animation;
    }

    setAnimation(name: string, speed: number, count?: number, onEndCount?: () => void): void {
        const self = this;

        if(this.isLoaded) {
            if(this.currentAnimation && this.currentAnimation.name === name) {
                return;
            }

            const a = this.getAnimationByName(name);

            if(a) {
                this.currentAnimation = a;
                if(name.substr(0, 3) === "atk") {
                    this.currentAnimation.reset();
                }
                this.currentAnimation.setSpeed(speed);
                this.currentAnimation.setCount(count ? count : 0, onEndCount || function() {
                    self.idle!();
                });
            }
        }
        else {
            this.log_error("Not ready for animation");
        }
    }

    hasShadow(): boolean {
        return false;
    }

    ready(f: () => void): void {
        this.ready_func = f;
    }

    clean(): void {
        this.stopBlinking();
    }

    log_info(message: string): void {
        log.info("["+this.id+"] " + message);
    }

    log_error(message: string): void {
        log.error("["+this.id+"] " + message);
    }

    setHighlight(value: boolean): void {
        if(value === true) {
            this.sprite = this.sprite!.silhouetteSprite!;
            this.isHighlighted = true;
        }
        else {
            this.sprite = this.normalSprite;
            this.isHighlighted = false;
        }
    }

    setVisible(value: boolean): void {
        this.visible = value;
    }

    isVisible(): boolean {
        return this.visible;
    }

    toggleVisibility(): void {
        if(this.visible) {
            this.setVisible(false);
        } else {
            this.setVisible(true);
        }
    }

    /**
     * 
     */
    getDistanceToEntity(entity: Entity): number {
        const distX = Math.abs(entity.gridX - this.gridX);
        const distY = Math.abs(entity.gridY - this.gridY);

        return (distX > distY) ? distX : distY;
    }

    isCloseTo(entity: Entity | null | undefined): boolean {
        let dx, dy, close = false;
        if(entity) {
            dx = Math.abs(entity.gridX - this.gridX);
            dy = Math.abs(entity.gridY - this.gridY);

            if(dx < 30 && dy < 14) {
                close = true;
            }
        }
        return close;
    }

    /**
     * Returns true if the entity is adjacent to the given one.
     * @returns {Boolean} Whether these two entities are adjacent.
     */
    isAdjacent(entity: Entity | null | undefined): boolean {
        let adjacent = false;

        if(entity) {
            adjacent = this.getDistanceToEntity(entity) > 1 ? false : true;
        }
        return adjacent;
    }

    /**
     * 
     */
    isAdjacentNonDiagonal(entity: Entity | null | undefined): boolean {
        let result = false;

        // isAdjacent() is false when there is no entity
        if(this.isAdjacent(entity) && !(this.gridX !== entity!.gridX && this.gridY !== entity!.gridY)) {
            result = true;
        }

        return result;
    }

    isDiagonallyAdjacent(entity: Entity | null | undefined): boolean {
        return this.isAdjacent(entity) && !this.isAdjacentNonDiagonal(entity);
    }

    forEachAdjacentNonDiagonalPosition(callback: (x: number, y: number, orientation: Orientation) => void): void {
        callback(this.gridX - 1, this.gridY, Types.Orientations.LEFT);
        callback(this.gridX, this.gridY - 1, Types.Orientations.UP);
        callback(this.gridX + 1, this.gridY, Types.Orientations.RIGHT);
        callback(this.gridX, this.gridY + 1, Types.Orientations.DOWN);

    }

    fadeIn(currentTime: number): void {
        this.isFading = true;
        this.startFadingTime = currentTime;
    }

    blink(speed: number, callback?: () => void): void {
        const self = this;

        this.blinking = setInterval(function() {
            self.toggleVisibility();
        }, speed);
    }

    stopBlinking(): void {
        if(this.blinking) {
            clearInterval(this.blinking);
        }
        this.setVisible(true);
    }

    setDirty(): void {
        this.isDirty = true;
        if(this.dirty_callback) {
            this.dirty_callback(this);
        }
    }

    onDirty(dirty_callback: (entity: Entity) => void): void {
        this.dirty_callback = dirty_callback;
    }
}
