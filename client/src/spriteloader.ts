
/**
 * Loading of the sprites, and what is derived from them: cursors, shadows, hurt sprites, silhouettes,
 * and the target and sparks animations.
 */
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import Animation from './animation.ts';
import Sprite from './sprite.ts';
import type Game from './game.ts';

class SpriteLoader {
    game: Game;

    cursors: Record<string, Sprite> = {};

    /** The sprites of the current scale, by name. */
    sprites: Record<string, Sprite> = {};
    /** The sprites of each scale: spritesets[scale - 1]. */
    spritesets: Record<string, Sprite>[] = [];
    shadows!: Record<string, Sprite>;
    targetAnimation!: Animation;
    sparksAnimation!: Animation;

    spriteNames = ["hand", "sword", "loot", "target", "talk", "sparks", "shadow16", "rat", "skeleton", "skeleton2", "spectre", "boss", "deathknight",
                   "ogre", "crab", "snake", "eye", "bat", "goblin", "wizard", "guard", "king", "villagegirl", "villager", "coder", "agent", "rick", "scientist", "nyan", "priest",
                   "sorcerer", "octocat", "beachnpc", "forestnpc", "desertnpc", "lavanpc", "clotharmor", "leatherarmor", "mailarmor",
                   "platearmor", "redarmor", "goldenarmor", "firefox", "death", "sword1", "axe", "chest",
                   "sword2", "redsword", "bluesword", "goldensword", "item-sword2", "item-axe", "item-redsword", "item-bluesword", "item-goldensword", "item-leatherarmor", "item-mailarmor",
                   "item-platearmor", "item-redarmor", "item-goldenarmor", "item-flask", "item-cake", "item-burger", "morningstar", "item-morningstar", "item-firepotion"];

    constructor(game: Game) {
        this.game = game;
    }

    initShadows(): void {
        this.shadows = {};
        this.shadows["small"] = this.sprites["shadow16"];
    }

    initCursors(): void {
        this.cursors["hand"] = this.sprites["hand"];
        this.cursors["sword"] = this.sprites["sword"];
        this.cursors["loot"] = this.sprites["loot"];
        this.cursors["target"] = this.sprites["target"];
        this.cursors["talk"] = this.sprites["talk"];
    }

    initAnimations(): void {
        this.targetAnimation = new Animation("idle_down", 4, 0, 16, 16);
        this.targetAnimation.setSpeed(50);

        this.sparksAnimation = new Animation("idle_down", 6, 0, 16, 16);
        this.sparksAnimation.setSpeed(120);
    }

    initHurtSprites(): void {
        Types.forEachArmorKind((kind, kindName) => {
            this.sprites[kindName].createHurtSprite();
        });
    }

    initSilhouettes(): void {
        Types.forEachMobOrNpcKind((kind, kindName) => {
            this.sprites[kindName].createSilhouette();
        });
        this.sprites["chest"].createSilhouette();
        this.sprites["item-cake"].createSilhouette();
    }

    loadSprite(name: string): void {
        if(this.game.renderer.upscaledRendering) {
            this.spritesets[0][name] = new Sprite(name, 1);
        } else {
            this.spritesets[1][name] = new Sprite(name, 2);
            if(!this.game.renderer.mobile && !this.game.renderer.tablet) {
                this.spritesets[2][name] = new Sprite(name, 3);
            }
        }
    }

    setSpriteScale(scale: number): void {
        // Nothing to switch until loadSprites() has run: the window can be
        // resized on the start screen.
        if(this.spritesets.length === 0) {
            return;
        }
        if(this.game.renderer.upscaledRendering) {
            this.sprites = this.spritesets[0];
        } else {
            this.sprites = this.spritesets[scale - 1];

            for(const id of Object.keys(this.game.entities)) {
                const entity = this.game.entities[id];
                entity.sprite = null;
                entity.setSprite(this.sprites[entity.getSpriteName()]);
            }
            this.initHurtSprites();
            this.initShadows();
            this.initCursors();
        }
    }

    loadSprites(): void {
        log.info("Loading sprites...");
        this.spritesets = [];
        this.spritesets[0] = {};
        this.spritesets[1] = {};
        this.spritesets[2] = {};
        this.spriteNames.forEach((name) => {
            this.loadSprite(name);
        });
    }

    spritesLoaded(): boolean {
        if(Object.values(this.sprites).some((sprite) => { return !sprite.isLoaded; })) {
            return false;
        }
        return true;
    }
}

export default SpriteLoader;
