
/** A sprite definition, as stored in client/sprites/*.json. */
export interface SpriteData {
    id: string;
    width: number;
    height: number;
    animations: Record<string, SpriteAnimationData>;
    offset_x?: number;
    offset_y?: number;
}

export interface SpriteAnimationData {
    /** Number of frames. */
    length: number;
    /** Row of the animation in the sprite sheet. */
    row: number;
}

// Every sprite definition in client/sprites/*.json is bundled at build time.
const modules = import.meta.glob<SpriteData>('../sprites/*.json', { eager: true, import: 'default' });

const sprites: Record<string, SpriteData> = {};

Object.values(modules).forEach(function(sprite) {
    sprites[sprite.id] = sprite;
});

export default sprites;
