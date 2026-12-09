
import log from './lib/log.ts';
import Animation from './animation.ts';
import sprites from './sprites.ts';
import type { SpriteData, SpriteAnimationData } from './sprites.ts';

/**
 * A recoloured copy of a sprite sheet (hurt flash, hover silhouette), which an
 * entity shows in place of the sprite it was made from. It has none of the
 * sprite's metadata.
 */
export interface SpriteVariant {
    image: HTMLCanvasElement;
    isLoaded: boolean;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    name?: never;
    id?: never;
    silhouetteSprite?: never;
}

export default class Sprite {
    name: string;
    scale: number;
    isLoaded: boolean;
    offsetX: number;
    offsetY: number;
    id!: string;
    filepath!: string;
    animationData!: Record<string, SpriteAnimationData>;
    width!: number;
    height!: number;
    image!: HTMLImageElement;
    onload_func?: () => void;
    whiteSprite?: SpriteVariant;
    /** A hurt sprite was asked for before the image had loaded. */
    hurtSpritePending = false;
    silhouetteSprite?: SpriteVariant;

    constructor(name: string, scale: number) {
        this.name = name;
        this.scale = scale;
        this.isLoaded = false;
        this.offsetX = 0;
        this.offsetY = 0;
        this.loadJSON(sprites[name]);
    }

    loadJSON(data: SpriteData): void {
        this.id = data.id;
        this.filepath = "img/" + this.scale + "/" + this.id + ".png";
        this.animationData = data.animations;
        this.width = data.width;
        this.height = data.height;
        this.offsetX = (data.offset_x !== undefined) ? data.offset_x : -16;
        this.offsetY = (data.offset_y !== undefined) ? data.offset_y : -16;

        this.load();
    }

    load(): void {
        const self = this;

        this.image = new Image();
        this.image.src = this.filepath;

        this.image.onload = function() {
            self.isLoaded = true;

            if(self.hurtSpritePending) {
                self.hurtSpritePending = false;
                self.createHurtSprite();
            }

            if(self.onload_func) {
                self.onload_func();
            }
        };
    }

    createAnimations(): Record<string, Animation> {
        const animations: Record<string, Animation> = {};

        for(const name in this.animationData) {
            const a = this.animationData[name];
            animations[name] = new Animation(name, a.length, a.row, this.width, this.height);
        }

        return animations;
    }

    createHurtSprite(): void {
        if(!this.isLoaded) {
            // There are no pixels to read yet.
            this.hurtSpritePending = true;
            return;
        }

        const canvas = document.createElement('canvas'),
            ctx = canvas.getContext('2d')!,
            width = this.image.width,
            height = this.image.height;
        let spriteData, data;

        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(this.image, 0, 0, width, height);

        try {
            spriteData = ctx.getImageData(0, 0, width, height);

            data = spriteData.data;

            for(let i=0; i < data.length; i += 4) {
                data[i] = 255;
                data[i+1] = data[i+2] = 75;
            }

            ctx.putImageData(spriteData, 0, 0);

            this.whiteSprite = {
                image: canvas,
                isLoaded: true,
                offsetX: this.offsetX,
                offsetY: this.offsetY,
                width: this.width,
                height: this.height
            };
        } catch(e) {
            log.error("Error getting image data for sprite : "+this.name);
        }
    }

    getHurtSprite(): SpriteVariant | undefined {
        return this.whiteSprite;
    }

    createSilhouette(): void {
        const canvas = document.createElement('canvas'),
            ctx = canvas.getContext('2d')!,
            width = this.image.width,
            height = this.image.height;

        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(this.image, 0, 0, width, height);
        const data = ctx.getImageData(0, 0, width, height).data;
        const finalData = ctx.getImageData(0, 0, width, height);
        const fdata = finalData.data;

        const getIndex = function(x: number, y: number): number {
            return ((width * (y-1)) + x - 1) * 4;
        };

        const getPosition = function(i: number): { x: number; y: number } {
            i = (i / 4) + 1;
            const x = i % width;
            const y = ((i - x) / width) + 1;

            return { x: x, y: y };
        };

        const hasAdjacentPixel = function(i: number): boolean {
            const pos = getPosition(i);

            if(pos.x < width && !isBlankPixel(getIndex(pos.x + 1, pos.y))) {
                return true;
            }
            if(pos.x > 1 && !isBlankPixel(getIndex(pos.x - 1, pos.y))) {
                return true;
            }
            if(pos.y < height && !isBlankPixel(getIndex(pos.x, pos.y + 1))) {
                return true;
            }
            if(pos.y > 1 && !isBlankPixel(getIndex(pos.x, pos.y - 1))) {
                return true;
            }
            return false;
        };

        const isBlankPixel = function(i: number): boolean {
            if(i < 0 || i >= data.length) {
                return true;
            }
            return data[i] === 0 && data[i+1] === 0 && data[i+2] === 0 && data[i+3] === 0;
        };

        for(let i=0; i < data.length; i += 4) {
            if(isBlankPixel(i) && hasAdjacentPixel(i)) {
                fdata[i] = fdata[i+1] = 255;
                fdata[i+2] = 150;
                fdata[i+3] = 150;
            }
        }

        ctx.putImageData(finalData, 0, 0);

        this.silhouetteSprite = {
            image: canvas,
            isLoaded: true,
            offsetX: this.offsetX,
            offsetY: this.offsetY,
            width: this.width,
            height: this.height
        };
    }
}
