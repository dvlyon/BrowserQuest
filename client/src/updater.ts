
import Types from '../../shared/src/gametypes.ts';
import Character from './character.ts';
import Timer from './timer.ts';
import type Game from './game.ts';
import type Entity from './entity.ts';
import type AnimatedTile from './tile.ts';
import type { TransitionUpdate, TransitionStop } from './transition.ts';

export default class Updater {
    game: Game;
    playerAggroTimer: Timer;
    /** Only ever set by updateEntityFading(). */
    isFading?: boolean;

    constructor(game: Game) {
        this.game = game;
        this.playerAggroTimer = new Timer(1000);
    }

    update(): void {
        this.updateZoning();
        this.updateCharacters();
        this.updatePlayerAggro();
        this.updateTransitions();
        this.updateAnimations();
        this.updateAnimatedTiles();
        this.updateChatBubbles();
        this.updateInfos();
    }

    updateCharacters(): void {
        this.game.forEachEntity((entity: Entity) => {
            if(entity.isLoaded) {
                if(entity instanceof Character) {
                    this.updateCharacter(entity);
                    this.game.onCharacterUpdate(entity);
                }
                this.updateEntityFading(entity);
            }
        });
    }

    updatePlayerAggro(): void {
        const t = this.game.currentTime,
            player = this.game.player;

        // Check player aggro every 1s when not moving nor attacking
        if(player && !player.isMoving() && !player.isAttacking()  && this.playerAggroTimer.isOver(t)) {
            player.checkAggro();
        }
    }

    updateEntityFading(entity: Entity | null | undefined): void {
        if(entity && entity.isFading) {
            const duration = 1000,
                t = this.game.currentTime,
                dt = t - entity.startFadingTime!;

            if(dt > duration) {
                this.isFading = false;
                entity.fadingAlpha = 1;
            } else {
                entity.fadingAlpha = dt / duration;
            }
        }
    }

    updateTransitions(): void {
        const z = this.game.zoning.currentZoning;

        this.game.forEachEntity((entity: Entity) => {
            // Only characters move.
            const m = (entity as Partial<Character>).movement;
            if(m) {
                if(m.inProgress) {
                    m.step(this.game.currentTime);
                }
            }
        });

        if(z) {
            if(z.inProgress) {
                z.step(this.game.currentTime);
            }
        }
    }

    updateZoning(): void {
        const g = this.game,
            c = g.camera,
            z = g.zoning.currentZoning,
            ts = 16,
            speed = 500;

        if(z && z.inProgress === false) {
            const orientation = this.game.zoning.zoningOrientation;
            let startValue = 0,
                endValue = 0,
                offset = 0,
                updateFunc: TransitionUpdate | null = null,
                endFunc: TransitionStop | null = null;

            if(orientation === Types.Orientations.LEFT || orientation === Types.Orientations.RIGHT) {
                offset = (c.gridW - 2) * ts;
                startValue = (orientation === Types.Orientations.LEFT) ? c.x - ts : c.x + ts;
                endValue = (orientation === Types.Orientations.LEFT) ? c.x - offset : c.x + offset;
                updateFunc = function(x) {
                    c.setPosition(x, c.y);
                    g.initAnimatedTiles();
                    g.renderer.renderStaticCanvases();
                }
                endFunc = function() {
                    c.setPosition(z.endValue, c.y);
                    g.endZoning();
                }
            } else if(orientation === Types.Orientations.UP || orientation === Types.Orientations.DOWN) {
                offset = (c.gridH - 2) * ts;
                startValue = (orientation === Types.Orientations.UP) ? c.y - ts : c.y + ts;
                endValue = (orientation === Types.Orientations.UP) ? c.y - offset : c.y + offset;
                updateFunc = function(y) {
                    c.setPosition(c.x, y);
                    g.initAnimatedTiles();
                    g.renderer.renderStaticCanvases();
                }
                endFunc = function() {
                    c.setPosition(c.x, z.endValue);
                    g.endZoning();
                }
            }

            z.start(this.game.currentTime, updateFunc, endFunc, startValue, endValue, speed);
        }
    }

    updateCharacter(c: Character): void {
        // Estimate of the movement distance for one update
        const tick = Math.round(16 / Math.round((c.moveSpeed / (1000 / this.game.renderer.FPS))));

        if(c.isMoving() && c.movement.inProgress === false) {
            if(c.orientation === Types.Orientations.LEFT) {
                c.movement.start(this.game.currentTime,
                                 function(x) {
                                    c.x = x;
                                    c.hasMoved();
                                 },
                                 function() {
                                    c.x = c.movement.endValue;
                                    c.hasMoved();
                                    c.nextStep();
                                 },
                                 c.x - tick,
                                 c.x - 16,
                                 c.moveSpeed);
            }
            else if(c.orientation === Types.Orientations.RIGHT) {
                c.movement.start(this.game.currentTime,
                                 function(x) {
                                    c.x = x;
                                    c.hasMoved();
                                 },
                                 function() {
                                    c.x = c.movement.endValue;
                                    c.hasMoved();
                                    c.nextStep();
                                 },
                                 c.x + tick,
                                 c.x + 16,
                                 c.moveSpeed);
            }
            else if(c.orientation === Types.Orientations.UP) {
                c.movement.start(this.game.currentTime,
                                 function(y) {
                                    c.y = y;
                                    c.hasMoved();
                                 },
                                 function() {
                                    c.y = c.movement.endValue;
                                    c.hasMoved();
                                    c.nextStep();
                                 },
                                 c.y - tick,
                                 c.y - 16,
                                 c.moveSpeed);
            }
            else if(c.orientation === Types.Orientations.DOWN) {
                c.movement.start(this.game.currentTime,
                                 function(y) {
                                    c.y = y;
                                    c.hasMoved();
                                 },
                                 function() {
                                    c.y = c.movement.endValue;
                                    c.hasMoved();
                                    c.nextStep();
                                 },
                                 c.y + tick,
                                 c.y + 16,
                                 c.moveSpeed);
            }
        }
    }

    updateAnimations(): void {
        const t = this.game.currentTime;

        this.game.forEachEntity((entity: Entity) => {
            const anim = entity.currentAnimation;

            if(anim) {
                if(anim.update(t)) {
                    entity.setDirty();
                }
            }
        });

        const sparks = this.game.spriteLoader.sparksAnimation;
        if(sparks) {
            sparks.update(t);
        }

        const target = this.game.spriteLoader.targetAnimation;
        if(target) {
            target.update(t);
        }
    }

    updateAnimatedTiles(): void {
        const t = this.game.currentTime;

        this.game.forEachAnimatedTile((tile: AnimatedTile) => {
            if(tile.animate(t)) {
                tile.isDirty = true;
                tile.dirtyRect = this.game.renderer.getTileBoundingRect(tile);

                if(this.game.renderer.mobile || this.game.renderer.tablet) {
                    this.game.checkOtherDirtyRects(tile.dirtyRect, tile, tile.x!, tile.y!);
                }
            }
        });
    }

    updateChatBubbles(): void {
        const t = this.game.currentTime;

        this.game.bubbleManager.update(t);
    }

    updateInfos(): void {
        const t = this.game.currentTime;

        this.game.infoManager.update(t);
    }
}
