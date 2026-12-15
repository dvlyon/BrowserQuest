/**
 * Keyboard play: walking with the arrow keys or WASD, and one key to attack,
 * talk and open chests.
 *
 * Everything here goes through what a click does (Game.makePlayerGoTo,
 * makePlayerAttack and the like), one tile at a time. The server checks each
 * move against a walking path of its own and does not say when it refuses
 * one, so the keyboard only asks for what a click could ask for.
 */
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import Mob from './mob.ts';
import Npc from './npc.ts';
import Chest from './chest.ts';
import type Game from './game.ts';
import type { Position } from './game.ts';
import type Entity from './entity.ts';

/** The keys by where they are on the keyboard, so that WASD is the same cluster on every layout. */
const DIRECTIONS: Record<string, Orientation> = {
    ArrowUp: Types.Orientations.UP,
    ArrowDown: Types.Orientations.DOWN,
    ArrowLeft: Types.Orientations.LEFT,
    ArrowRight: Types.Orientations.RIGHT,
    KeyW: Types.Orientations.UP,
    KeyS: Types.Orientations.DOWN,
    KeyA: Types.Orientations.LEFT,
    KeyD: Types.Orientations.RIGHT,
};
const ACTION = 'Space';

/**
 * How long a direction is held before the walk goes on by itself, in ms.
 * A tile takes 120 ms to cross and a tap on a key can last longer than that:
 * without the wait, a slow tap would walk two tiles.
 */
const HOLD_DELAY = 180;
/** How far the action key looks for a mob when none is next to the player, in tiles. */
const ATTACK_RANGE = 6;
/** What takes the keys for itself: text is typed there, or Enter and Space press it. */
const CONTROLS = 'input, textarea, select, button, a[href], [role=button], [contenteditable]';

function offset(orientation: Orientation): Position {
    switch(orientation) {
        case Types.Orientations.UP: return { x: 0, y: -1 };
        case Types.Orientations.DOWN: return { x: 0, y: 1 };
        case Types.Orientations.LEFT: return { x: -1, y: 0 };
        default: return { x: 1, y: 0 };
    }
}

class Keyboard {
    game: Game;

    /** The direction keys which are down, the latest last: it is the one which counts. */
    private held: string[] = [];
    private heldSince = 0;
    private frame: number | null = null;
    /** The destination a held key gave to a player already walking, for the end of its step. */
    private queued: Position | null = null;
    /** The same for the presses: several of them during one step add up. */
    private pressed: Position | null = null;

    constructor(game: Game) {
        this.game = game;
    }

    /** Starts listening. The world gets the keys only when no control has them. */
    listen(): void {
        document.addEventListener('keydown', (event) => this.keydown(event));
        document.addEventListener('keyup', (event) => this.keyup(event));
        // A key released while the window is elsewhere is never heard of again.
        window.addEventListener('blur', () => this.releaseAll());
        // Focus can go to the chat while a key is down: its release is then typed there.
        document.addEventListener('focusin', (event) => {
            if(this.isControl(event.target)) {
                this.releaseAll();
            }
        });
    }

    private isControl(target: EventTarget | null): boolean {
        return target instanceof Element && target.closest(CONTROLS) !== null;
    }

    private keydown(event: KeyboardEvent): void {
        const isOurs = event.code in DIRECTIONS || event.code === ACTION;

        if(!isOurs || !this.game.started || this.isControl(event.target)
        || event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }
        // The arrows and Space would scroll the page.
        event.preventDefault();

        if(event.repeat) {
            return;
        }
        if(event.code === ACTION) {
            this.act();
            return;
        }

        if(this.held.length === 0) {
            this.heldSince = performance.now();
        }
        this.held = this.held.filter((code) => code !== event.code);
        this.held.push(event.code);
        this.walk(DIRECTIONS[event.code], true);

        if(this.frame === null) {
            this.frame = requestAnimationFrame(() => this.update());
        }
    }

    private keyup(event: KeyboardEvent): void {
        if(!this.held.includes(event.code)) {
            return;
        }
        this.held = this.held.filter((code) => code !== event.code);
        // The step after this one was asked for because the key was held: it is not wanted any more.
        this.forget();
    }

    private releaseAll(): void {
        this.held = [];
        this.forget();
    }

    /** Takes back the destination a held key gave for the end of the current step, if it is still the one. */
    private forget(): void {
        const player = this.game.player,
            queued = this.queued;

        this.queued = null;
        if(player && queued && this.isAwaited(queued)) {
            player.newDestination = null;
        }
    }

    /** Whether the player is still to take up this destination at the end of its step. */
    private isAwaited(destination: Position | null): boolean {
        const awaited = this.game.player!.newDestination;

        return !!destination && !!awaited && awaited.x === destination.x && awaited.y === destination.y;
    }

    /** While a direction is held, keeps the player walking: once per frame. */
    private update(): void {
        this.frame = null;

        if(this.held.length === 0) {
            return;
        }
        if(performance.now() - this.heldSince >= HOLD_DELAY) {
            this.walk(DIRECTIONS[this.held[this.held.length - 1]], false);
        }
        this.frame = requestAnimationFrame(() => this.update());
    }

    /** The conditions under which a click is listened to: see Input.click. */
    private canPlay(): boolean {
        const game = this.game,
            player = game.player;

        return game.started
            && !!player
            && !player.isDead
            && !game.zoning.isZoning()
            && !game.zoning.isZoningTile(player.nextGridX, player.nextGridY);
    }

    /** Whether a click on this tile would be refused for being on another level than the player. */
    private isOnOtherLevel(x: number, y: number): boolean {
        return this.game.map.isPlateau(x, y) !== !!this.game.player!.isOnPlateau;
    }

    /** Whether the player can step on this tile: no wall, and nobody who blocks the way. */
    private isWalkable(x: number, y: number): boolean {
        const game = this.game;

        return !game.map.isOutOfBounds(x, y)
            && !game.map.isColliding(x, y)
            && !this.isOnOtherLevel(x, y)
            && game.grids.pathingGrid![y][x] === 0;
    }

    /** Whether the player must come to a stop on this tile for something to happen there. */
    private isStop(x: number, y: number): boolean {
        return this.game.grids.isItemAt(x, y) || this.game.map.isDoor(x, y);
    }

    /**
     * Walks one tile, or turns to face what is in the way.
     *
     * A player who is already walking is given its next destination, taken up
     * at the end of its step: this is what a click does, and what makes a
     * held key a continuous walk. Each press is worth one tile, so presses
     * made during a step go on from one another; a held key only ever asks
     * for the tile after the step, and takes it back when it is released.
     */
    private walk(orientation: Orientation, isPress: boolean): void {
        if(!this.canPlay()) {
            return;
        }

        const game = this.game,
            player = game.player!,
            moving = player.isMoving(),
            // A walking player is counted where its step ends, or where the presses already lead it.
            from = !moving ? { x: player.gridX, y: player.gridY }
                : isPress && this.isAwaited(this.pressed) ? this.pressed!
                : { x: player.nextGridX, y: player.nextGridY },
            d = offset(orientation),
            to = { x: from.x + d.x, y: from.y + d.y };

        // A click on the same tile twice in a row is ignored: the keyboard has moved the player since.
        game.input.previousClickPosition = {};

        if(!moving) {
            if(!this.isWalkable(to.x, to.y)) {
                // Turning stops the animation of a blow: the fight keeps the player turned to its target anyway.
                if(player.orientation !== orientation && !player.isAttacking()) {
                    player.turnTo(orientation);
                }
                return;
            }
            const item = game.grids.getItemAt(to.x, to.y);

            if(item) {
                game.makePlayerGoToItem(item);
            } else {
                game.makePlayerGoTo(to.x, to.y);
            }
            return;
        }

        // Items are picked up, and doors gone through, where a walk ends: the
        // player stops there even with the key held, and goes on from there.
        // It also stops in front of what it cannot walk through.
        const next = this.isStop(from.x, from.y) || !this.isWalkable(to.x, to.y) ? from : to;

        if(this.isAwaited(next)) {
            return;
        }
        // Nothing is sent before the step ends, so a held key can still take this back when it is released.
        game.makePlayerGoTo(next.x, next.y);
        this.queued = isPress ? null : next;
        this.pressed = isPress ? next : null;
    }

    /**
     * Attacks, talks or opens: what a click on the entity would do. The tile
     * the player faces comes first, then the ones around, then the nearest
     * mob the player has a way to.
     */
    private act(): void {
        if(!this.canPlay()) {
            return;
        }

        const game = this.game,
            player = game.player!,
            facing = offset(player.orientation),
            tiles: Position[] = [{ x: player.gridX + facing.x, y: player.gridY + facing.y }];

        // A mob can stand on the tile of the player.
        tiles.push({ x: player.gridX, y: player.gridY });
        player.forEachAdjacentNonDiagonalPosition((x, y) => tiles.push({ x, y }));

        game.input.previousClickPosition = {};

        for(const tile of tiles) {
            const entity = game.grids.getEntityAt(tile.x, tile.y);

            if(entity && !this.isOnOtherLevel(tile.x, tile.y) && this.use(entity)) {
                return;
            }
        }

        const mob = this.nearestMob();

        if(mob) {
            game.makePlayerAttack(mob);
        }
    }

    /** Does what a click on an entity next to the player does. False when there is nothing to do with it. */
    private use(entity: Entity): boolean {
        const game = this.game,
            player = game.player!;

        if(entity instanceof Mob) {
            // Attacking again the mob already fought would only start the fight over.
            if(!(player.isAttacking() && player.target === entity)) {
                game.makePlayerAttack(entity);
            }
            return true;
        }
        if(entity instanceof Npc) {
            if(!player.isMoving()) {
                player.turnTo(player.getOrientationTo(entity));
            }
            game.makeNpcTalk(entity);
            return true;
        }
        if(entity instanceof Chest) {
            game.makePlayerOpenChest(entity);
            return true;
        }
        return false;
    }

    /** The closest mob on screen, within range, which the player can walk to. */
    private nearestMob(): Mob | null {
        const game = this.game,
            player = game.player!,
            mobs: Mob[] = [];

        game.forEachMob((mob) => {
            if(!mob.isDead && game.camera.isVisible(mob) && player.getDistanceToEntity(mob) <= ATTACK_RANGE
            && !this.isOnOtherLevel(mob.gridX, mob.gridY)) {
                mobs.push(mob);
            }
        });
        mobs.sort((a, b) => player.getDistanceToEntity(a) - player.getDistanceToEntity(b));

        // An attack on a mob with no way to it is refused by the server, and the client would wait for ever.
        return mobs.find((mob) => game.findPath(player, mob.gridX, mob.gridY, [player, mob]).length > 1) ?? null;
    }
}

export default Keyboard;
