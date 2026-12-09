
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import InfoManager from './infomanager.ts';
import BubbleManager from './bubble.ts';
import Renderer from './renderer.ts';
import Map from './map.ts';
import AnimatedTile from './tile.ts';
import Warrior from './warrior.ts';
import GameClient from './gameclient.ts';
import AudioManager from './audio.ts';
import Updater from './updater.ts';
import Pathfinder from './pathfinder.ts';
import Item from './item.ts';
import Mob from './mob.ts';
import Npc from './npc.ts';
import Player from './player.ts';
import config from './config.ts';
import { createAchievements } from './achievements.ts';
import EntityGrids from './entitygrids.ts';
import Zoning from './zoning.ts';
import SpriteLoader from './spriteloader.ts';
import Input from './input.ts';
import { registerServerEvents } from './serverevents.ts';
import type { Achievement } from './achievements.ts';
import type App from './app.ts';
import type Camera from './camera.ts';
import type Entity from './entity.ts';
import type { EntityId, Rect } from './entity.ts';
import type Character from './character.ts';
import type { Path } from './character.ts';
import type Chest from './chest.ts';
import type { IgnorableEntity } from './pathfinder.ts';
import type Storage from './storage.ts';

/** A position on the world grid, in tiles. */
export interface Position {
    x: number;
    y: number;
}

/** A grid position next to an entity, with the side of the entity it is on. */
export interface OrientedPosition extends Position {
    o: Orientation;
}

/** Called for each tile of a map cell: the tile id in the tileset, and the index of the cell. */
type TileCallback = (id: number, index: number) => void;

class Game {
    app: App;
    ready = false;
    started = false;
    hasNeverStarted = true;
    /** Set by stop(): the game loop does not schedule another frame. */
    isStopped?: boolean;

    renderer!: Renderer;
    updater!: Updater;
    pathfinder: Pathfinder | null = null;
    chatinput: HTMLElement | null = null;
    bubbleManager!: BubbleManager;
    audioManager!: AudioManager;
    storage!: Storage;
    map!: Map;
    client!: GameClient;
    /** The camera of the renderer. */
    camera!: Camera;

    // Server
    host!: string;
    port!: number;
    username!: string;

    // Player
    /** Null between the end of the death animation and restart(). */
    player: Player | null;
    /** Id given by the server in the welcome message. */
    playerId!: number;

    // Game state
    entities: Record<string, Entity> = {};
    /** Where mobs died, by mob id, until their dropped item is spawned. */
    deathpositions: Record<string, Position> = {};
    /** The pathing, entity, rendering and item grids of the map. */
    grids = new EntityGrids(this);
    /** Entities which left the surroundings of the player, about to be removed. */
    obsoleteEntities?: Entity[] | null;
    /** Time of the current frame, in ms. */
    currentTime!: number;

    /** The mouse, what it is hovering, and the cursor. */
    input = new Input(this);

    selectedX = 0;
    selectedY = 0;
    selectedCellVisible = false;
    targetColor = "rgba(255, 255, 255, 0.5)";
    targetCellVisible = true;
    /** Dirty rects rendering only: the target cell has to be drawn (or cleared). */
    drawTarget?: boolean;
    clearTarget?: boolean;

    // combat
    infoManager: InfoManager;

    // zoning
    zoning = new Zoning(this);

    /** The sprites, cursors and shadows, and the target and sparks animations. */
    spriteLoader = new SpriteLoader(this);

    // tile animation
    animatedTiles: AnimatedTile[] | null = null;

    // debug
    debugPathing = false;

    achievements!: Record<string, Achievement>;

    gamestart_callback!: () => void;
    disconnect_callback?: (message: string) => void;
    playerdeath_callback!: () => void;
    playerhp_callback?: (hitPoints: number, maxHitPoints: number) => void;
    playerhurt_callback?: () => void;
    equipment_callback?: () => void;
    nbplayers_callback?: (worldPlayers: number, totalPlayers: number | undefined) => void;
    notification_callback?: (message: string) => void;
    invincible_callback!: () => void;
    unlock_callback?: (id: number, name: string, desc: string) => void;

    constructor(app: App) {
        this.app = app;
        this.app.config = config;

        // Player
        this.player = new Warrior("player", "");

        // combat
        this.infoManager = new InfoManager(this);
    }

    setup($bubbleContainer: string | HTMLElement | JQuery, canvas: HTMLCanvasElement, background: HTMLCanvasElement, foreground: HTMLCanvasElement, input: HTMLElement | null): void {
		this.setBubbleManager(new BubbleManager($bubbleContainer));
		this.setRenderer(new Renderer(this, canvas, background, foreground));
		this.setChatInput(input);
    }

    setStorage(storage: Storage): void {
        this.storage = storage;
    }

    setRenderer(renderer: Renderer): void {
        this.renderer = renderer;
    }

    setUpdater(updater: Updater): void {
        this.updater = updater;
    }

    setPathfinder(pathfinder: Pathfinder): void {
        this.pathfinder = pathfinder;
    }

    setChatInput(element: HTMLElement | null): void {
        this.chatinput = element;
    }

    setBubbleManager(bubbleManager: BubbleManager): void {
        this.bubbleManager = bubbleManager;
    }

    loadMap(): void {
        this.map = new Map(!this.renderer.upscaledRendering, this);

    	this.map.ready(() => {
            log.info("Map loaded.");
            const tilesetIndex = this.renderer.upscaledRendering ? 0 : this.renderer.scale - 1;
            this.renderer.setTileset(this.map.tilesets[tilesetIndex]);
    	});
    }

    initPlayer(): void {
        if(this.storage.hasAlreadyPlayed()) {
            this.player!.setSpriteName(this.storage.data.player.armor);
            this.player!.setWeaponName(this.storage.data.player.weapon);
        }

    	this.player!.setSprite(this.spriteLoader.sprites[this.player!.getSpriteName()]);
    	this.player!.idle();

	    log.debug("Finished initPlayer");
    }

    initAchievements(): void {
        this.achievements = createAchievements(this);

        this.app.initAchievementList(this.achievements);

        if(this.storage.hasAlreadyPlayed()) {
            this.app.initUnlockedAchievements(this.storage.data.achievements.unlocked);
        }
    }

    getAchievementById(id: EntityId): Achievement | null {
        let found: Achievement | null = null;
        for(const achievement of Object.values(this.achievements)) {
            if(achievement.id === parseInt(String(id))) {
                found = achievement;
            }
        }
        return found;
    }

    setSpriteScale(scale: number): void {
        this.spriteLoader.setSpriteScale(scale);
    }

    focusPlayer(): void {
        this.renderer.camera.lookAt(this.player!);
    }

    addEntity(entity: Entity): void {
        if(this.entities[entity.id] === undefined) {
            this.entities[entity.id] = entity;
            this.grids.registerEntityPosition(entity);
            
            if(!(entity instanceof Item && entity.wasDropped)
            && !(this.renderer.mobile || this.renderer.tablet)) {
                entity.fadeIn(this.currentTime);
            }
            
            if(this.renderer.mobile || this.renderer.tablet) {
                entity.onDirty((e) => {
                    if(this.camera.isVisible(e)) {
                        e.dirtyRect = this.renderer.getEntityBoundingRect(e);
                        this.checkOtherDirtyRects(e.dirtyRect, e, e.gridX, e.gridY);
                    }
                });
            }
        }
        else {
            log.error("This entity already exists : " + entity.id + " ("+entity.kind+")");
        }
    }

    removeEntity(entity: Entity): void {
        if(entity.id in this.entities) {
            this.grids.unregisterEntityPosition(entity);
            delete this.entities[entity.id];
        }
        else {
            log.error("Cannot remove entity. Unknown ID : " + entity.id);
        }
    }

    addItem(item: Item, x: number, y: number): void {
        item.setSprite(this.spriteLoader.sprites[item.getSpriteName()]);
        item.setGridPosition(x, y);
        item.setAnimation("idle", 150);
        this.addEntity(item);
    }

    removeItem(item: Item | null): void {
        if(item) {
            this.grids.removeFromItemGrid(item, item.gridX, item.gridY);
            this.grids.removeFromRenderingGrid(item, item.gridX, item.gridY);
            delete this.entities[item.id];
        } else {
            log.error("Cannot remove item. Unknown ID : " + item);
        }
    }

    /**
     * 
     */
    initAnimatedTiles(): void {
        const m = this.map,
            animatedTiles: AnimatedTile[] = [];

        this.animatedTiles = animatedTiles;
        this.forEachVisibleTile((id, index) => {
            if(m.isAnimatedTile(id)) {
                const tile = new AnimatedTile(id, m.getTileAnimationLength(id), m.getTileAnimationDelay(id), index),
                    pos = this.map.tileIndexToGridPosition(tile.index);
                
                tile.x = pos.x;
                tile.y = pos.y;
                animatedTiles.push(tile);
            }
        }, 1);
        //log.info("Initialized animated tiles.");
    }

    setServerOptions(host: string, port: number, username: string): void {
        this.host = host;
        this.port = port;
        this.username = username;
    }

    loadAudio(): void {
        this.audioManager = new AudioManager(this);
    }

    initMusicAreas(): void {
        this.map.musicAreas.forEach((area) => {
            this.audioManager.addArea(area.x, area.y, area.w, area.h, area.id);
        });
    }

    run(started_callback: () => void): void {
        this.spriteLoader.loadSprites();
        this.setUpdater(new Updater(this));
        this.camera = this.renderer.camera;
    
        this.spriteLoader.setSpriteScale(this.renderer.scale);
    
    	const wait = setInterval(() => {
            if(this.map.isLoaded && this.spriteLoader.spritesLoaded()) {
                this.ready = true;
                log.debug('All sprites loaded.');
                        
                this.loadAudio();
                
                this.initMusicAreas();
                this.initAchievements();
                this.spriteLoader.initCursors();
                this.spriteLoader.initAnimations();
                this.spriteLoader.initShadows();
                this.spriteLoader.initHurtSprites();
            
                if(!this.renderer.mobile
                && !this.renderer.tablet 
                && this.renderer.upscaledRendering) {
                    this.spriteLoader.initSilhouettes();
                }
        
                this.grids.initEntityGrid();
                this.grids.initItemGrid();
                this.grids.initPathingGrid();
                this.grids.initRenderingGrid();
            
                this.setPathfinder(new Pathfinder(this.map.width, this.map.height));
        
                this.initPlayer();
                this.input.setCursor("hand");
                
                this.connect(started_callback);
            
                clearInterval(wait);
            }
    	}, 100);
    }

    tick(): void {
        this.currentTime = new Date().getTime();

        if(this.started) {
            this.input.updateCursorLogic();
            this.updater.update();
            this.renderer.renderFrame();
        }

        if(!this.isStopped) {
            requestAnimationFrame(this.tick.bind(this));
        }
    }

    start(): void {
        this.tick();
        this.hasNeverStarted = false;
        log.info("Game loop started.");
    }

    stop(): void {
        log.info("Game stopped.");
        this.isStopped = true;
    }

    entityIdExists(id: EntityId): boolean {
        return id in this.entities;
    }

    getEntityById(id: EntityId): Entity | undefined {
        if(id in this.entities) {
            return this.entities[id];
        }
        else {
            log.error("Unknown entity id : " + id, true);
        }
    }

    connect(started_callback: () => void): void {
        this.client = new GameClient(this.host, this.port);
        
        this.client.connect(this.app.config.dispatcher); // false if the client connects directly to a game server

        registerServerEvents(this, started_callback);
    }

    /**
     * Links two entities in an attacker<-->target relationship.
     * This is just a utility method to wrap a set of instructions.
     *
     * @param {Entity} attacker The attacker entity
     * @param {Entity} target The target entity
     */
    createAttackLink(attacker: Character, target: Character): void {
        if(attacker.hasTarget()) {
            attacker.removeTarget();
        }
        attacker.engage(target);
        
        if(attacker.id !== this.playerId) {
            target.addAttacker(attacker);
        }
    }

    /**
     * Sends a "hello" message to the server, as a way of initiating the player connection handshake.
     * @see GameClient.sendHello
     */
    sendHello(): void {
        this.client.sendHello(this.player!);
    }

    getMouseGridPosition(): Position {
        return this.input.getMouseGridPosition();
    }

    /**
     * Moves a character to a given location on the world grid.
     *
     * @param {Number} x The x coordinate of the target location.
     * @param {Number} y The y coordinate of the target location.
     */
    makeCharacterGoTo(character: Character, x: number, y: number): void {
        if(!this.map.isOutOfBounds(x, y)) {
            character.go(x, y);
        }
    }

    /**
     *
     */
    makeCharacterTeleportTo(character: Character, x: number, y: number): void {
        if(!this.map.isOutOfBounds(x, y)) {
            this.grids.unregisterEntityPosition(character);

            character.setGridPosition(x, y);
            
            this.grids.registerEntityPosition(character);
            this.assignBubbleTo(character);
        } else {
            log.debug("Teleport out of bounds: "+x+", "+y);
        }
    }

    /**
     * Moves the current player to a given target location.
     * @see makeCharacterGoTo
     */
    makePlayerGoTo(x: number, y: number): void {
        this.makeCharacterGoTo(this.player!, x, y);
    }

    /**
     * Moves the current player towards a specific item.
     * @see makeCharacterGoTo
     */
    makePlayerGoToItem(item: Item | null): void {
        if(item) {
            this.player!.isLootMoving = true;
            this.makePlayerGoTo(item.gridX, item.gridY);
            this.client.sendLootMove(item, item.gridX, item.gridY);
        }
    }

    /**
     *
     */
    makePlayerTalkTo(npc: Npc | null): void {
        if(npc) {
            this.player!.setTarget(npc);
            this.player!.follow(npc);
        }
    }

    makePlayerOpenChest(chest: Chest | null): void {
        if(chest) {
            this.player!.setTarget(chest);
            this.player!.follow(chest);
        }
    }

    /**
     * 
     */
    makePlayerAttack(mob: Mob): void {
        this.createAttackLink(this.player!, mob);
        this.client.sendAttack(mob);
    }

    /**
     *
     */
    makeNpcTalk(npc: Npc | null): void {
        let msg;
    
        if(npc) {
            msg = npc.talk();
            this.input.previousClickPosition = {};
            if(msg) {
                this.createBubble(npc.id, msg);
                this.assignBubbleTo(npc);
                this.audioManager.playSound("npc");
            } else {
                this.destroyBubble(npc.id);
                this.audioManager.playSound("npc-end");
            }
            this.tryUnlockingAchievement("SMALL_TALK");
            
            if(npc.kind === Types.Entities.RICK) {
                this.tryUnlockingAchievement("RICKROLLD");
            }
        }
    }

    /**
     * Loops through all the entities currently present in the game.
     * @param {Function} callback The function to call back (must accept one entity argument).
     */
    forEachEntity(callback: (entity: Entity) => void): void {
        for(const id of Object.keys(this.entities)) {
            const entity = this.entities[id];

            // A callback may remove other entities along the way (looting an item, for instance).
            if(entity) {
                callback(entity);
            }
        }
    }

    /**
     * Same as forEachEntity but only for instances of the Mob subclass.
     * @see forEachEntity
     */
    forEachMob(callback: (mob: Mob) => void): void {
        for(const id of Object.keys(this.entities)) {
            const entity = this.entities[id];
            if(entity instanceof Mob) {
                callback(entity);
            }
        }
    }

    /**
     * Loops through all entities visible by the camera and sorted by depth :
     * Lower 'y' value means higher depth.
     * Note: This is used by the Renderer to know in which order to render entities.
     */
    forEachVisibleEntityByDepth(callback: (entity: Entity) => void): void {
        const m = this.map;
    
        this.camera.forEachVisiblePosition((x, y) => {
            if(!m.isOutOfBounds(x, y)) {
                if(this.grids.renderingGrid![y][x]) {
                    const entities = this.grids.renderingGrid![y][x];
                    for(const id of Object.keys(entities)) {
                        const entity = entities[id];

                        if(entity) { // not removed by a previous callback
                            callback(entity);
                        }
                    }
                }
            }
        }, this.renderer.mobile ? 0 : 2);
    }

    /**
     * 
     */    
    forEachVisibleTileIndex(callback: (tileIndex: number) => void, extra?: number): void {
        const m = this.map;
    
        this.camera.forEachVisiblePosition((x, y) => {
            if(!m.isOutOfBounds(x, y)) {
                callback(m.GridPositionToTileIndex(x, y) - 1);
            }
        }, extra);
    }

    /**
     * 
     */
    forEachVisibleTile(callback: TileCallback, extra?: number): void {
        const m = this.map;
    
        if(m.isLoaded) {
            this.forEachVisibleTileIndex((tileIndex) => {
                const tile = m.data[tileIndex];
                if(Array.isArray(tile)) {
                    tile.forEach((id) => {
                        callback(id-1, tileIndex);
                    });
                }
                else {
                    if(Number.isNaN(tile-1)) {
                        //throw Error("Tile number for index:"+tileIndex+" is NaN");
                    } else {
                        callback(tile-1, tileIndex);
                    }
                }
            }, extra);
        }
    }

    /**
     * 
     */
    forEachAnimatedTile(callback: (tile: AnimatedTile) => void): void {
        if(this.animatedTiles) {
            this.animatedTiles.forEach((tile) => {
                callback(tile);
            });
        }
    }

    getEntityAt(x: number, y: number): Entity | null {
        return this.grids.getEntityAt(x, y);
    }

    /**
     * Finds a path to a grid position for the specified character.
     * The path will pass through any entity present in the ignore list.
     */
    findPath(character: Character, x: number, y: number, ignoreList?: IgnorableEntity[]): Path {
        const grid = this.grids.pathingGrid!,
            pathfinder = this.pathfinder,
            isPlayer = (character === this.player);
        let path: Path = [];
    
        if(this.map.isColliding(x, y)) {
            return path;
        }
    
        if(pathfinder && character) {
            if(ignoreList) {
                ignoreList.forEach((entity) => {
                    pathfinder.ignoreEntity(entity);
                });
            }
        
            path = pathfinder.findPath(grid, character, x, y, false);
        
            if(ignoreList) {
                pathfinder.clearIgnoreList();
            }
        } else {
            log.error("Error while finding the path to "+x+", "+y+" for "+character.id);
        }
        return path;
    }

    /**
     * Toggles the visibility of the pathing grid for debugging purposes.
     */
    togglePathingGrid(): void {
        if(this.debugPathing) {
            this.debugPathing = false;
        } else {
            this.debugPathing = true;
        }
    }

    /**
     * Toggles the visibility of the FPS counter and other debugging info.
     */
    toggleDebugInfo(): void {
        if(this.renderer && this.renderer.isDebugInfoVisible) {
            this.renderer.isDebugInfoVisible = false;
        } else {
            this.renderer.isDebugInfoVisible = true;
        }
    }

    movecursor(): void {
        this.input.movecursor();
    }

    click(): void {
        this.input.click();
    }

    isMobOnSameTile(mob: Entity, x?: number, y?: number): boolean {
        const X = x || mob.gridX,
            Y = y || mob.gridY,
            list = this.grids.entityGrid![Y][X];
        let result = false;
        
        for(const id of Object.keys(list)) {
            const entity = list[id];
            if(entity instanceof Mob && entity.id !== mob.id) {
                result = true;
            }
        }
        return result;
    }
    
    getFreeAdjacentNonDiagonalPosition(entity: Entity): OrientedPosition | null {
        let result: OrientedPosition | null = null;
        
        entity.forEachAdjacentNonDiagonalPosition((x, y, orientation) => {
            if(!result && !this.map.isColliding(x, y) && !this.grids.isMobAt(x, y)) {
                result = {x: x, y: y, o: orientation};
            }
        });
        return result;
    }
    
    tryMovingToADifferentTile(character: Character): boolean {
        const attacker = character,
            target = character.target;
        
        if(attacker && target && target instanceof Player) {
            if(!target.isMoving() && attacker.getDistanceToEntity(target) === 0) {
                let pos: OrientedPosition | undefined;
                
                switch(target.orientation) {
                    case Types.Orientations.UP:
                        pos = {x: target.gridX, y: target.gridY - 1, o: target.orientation}; break;
                    case Types.Orientations.DOWN:
                        pos = {x: target.gridX, y: target.gridY + 1, o: target.orientation}; break;
                    case Types.Orientations.LEFT:
                        pos = {x: target.gridX - 1, y: target.gridY, o: target.orientation}; break;
                    case Types.Orientations.RIGHT:
                        pos = {x: target.gridX + 1, y: target.gridY, o: target.orientation}; break;
                }
                
                if(pos) {
                    attacker.previousTarget = target;
                    attacker.disengage();
                    attacker.idle();
                    this.makeCharacterGoTo(attacker, pos.x, pos.y);
                    target.adjacentTiles[pos.o] = true;
                    
                    return true;
                }
            }
        
            if(!target.isMoving() && attacker.isAdjacentNonDiagonal(target) && this.isMobOnSameTile(attacker)) {
                const pos = this.getFreeAdjacentNonDiagonalPosition(target);
        
                // avoid stacking mobs on the same tile next to a player
                // by making them go to adjacent tiles if they are available
                if(pos && !target.adjacentTiles[pos.o]) {
                    if(this.player!.target && attacker.id === this.player!.target.id) {
                        return false; // never unstack the player's target
                    }
                    
                    attacker.previousTarget = target;
                    attacker.disengage();
                    attacker.idle();
                    this.makeCharacterGoTo(attacker, pos.x, pos.y);
                    target.adjacentTiles[pos.o] = true;
                    
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * 
     */
    onCharacterUpdate(character: Character): void {
        const time = this.currentTime;
        
        // If mob has finished moving to a different tile in order to avoid stacking, attack again from the new position.
        if(character.previousTarget && !character.isMoving() && character instanceof Mob) {
            const t = character.previousTarget;
            
            if(this.getEntityById(t.id)) { // does it still exist?
                character.previousTarget = null;
                this.createAttackLink(character, t as Character);
                return;
            }
        }
    
        if(character.isAttacking() && !character.previousTarget) {
            const isMoving = this.tryMovingToADifferentTile(character); // Don't let multiple mobs stack on the same tile when attacking a player.
            
            if(character.canAttack(time)) {
                if(!isMoving) { // don't hit target if moving to a different tile.
                    if(character.hasTarget() && character.getOrientationTo(character.target!) !== character.orientation) {
                        character.lookAtTarget();
                    }
                    
                    character.hit();
                    
                    if(character.id === this.playerId) {
                        this.client.sendHit(character.target!);
                    }
                    
                    if(character instanceof Player && this.camera.isVisible(character)) {
                        this.audioManager.playSound("hit"+Math.floor(Math.random()*2+1));
                    }
                    
                    if(character.hasTarget() && character.target!.id === this.playerId && this.player && !this.player.invincible) {
                        this.client.sendHurt(character);
                    }
                }
            } else {
                if(character.hasTarget()
                && character.isDiagonallyAdjacent(character.target)
                && character.target instanceof Player
                && !character.target.isMoving()) {
                    character.follow(character.target);
                }
            }
        }
    }

    endZoning(): void {
        this.zoning.endZoning();
    }

    resetCamera(): void {
        this.camera.focusEntity(this.player!);
        this.zoning.resetZone();
    }

    say(message: string): void {
        this.client.sendChat(message);
    }

    createBubble(id: EntityId, message: string): void {
        this.bubbleManager.create(id, message, this.currentTime);
    }

    destroyBubble(id: EntityId): void {
        this.bubbleManager.destroyBubble(id);
    }

    assignBubbleTo(character: Entity): void {
        const bubble = this.bubbleManager.getBubbleById(character.id);
    
        if(bubble) {
            const s = this.renderer.scale,
                t = 16 * s, // tile size
                x = ((character.x - this.camera.x) * s),
                w = parseInt(bubble.element.css('width')) + 24,
                offset = (w / 2) - (t / 2);
            let offsetY,
                y;
        
            if(character instanceof Npc) {
                offsetY = 0;
            } else {
                if(s === 2) {
                    if(this.renderer.mobile) {
                        offsetY = 0;
                    } else {
                        offsetY = 15;
                    }
                } else {
                    offsetY = 12;
                }
            }
        
            y = ((character.y - this.camera.y) * s) - (t * 2) - offsetY;
        
            bubble.element.css('left', x - offset + 'px');
            bubble.element.css('top', y + 'px');
        }
    }

    restart(): void {
        log.debug("Beginning restart");
    
        this.entities = {};
        this.grids.initEntityGrid();
        this.grids.initPathingGrid();
        this.grids.initRenderingGrid();

        this.player = new Warrior("player", this.username);
        this.initPlayer();
    
        this.started = true;
        this.client.enable();
        this.sendHello();
    
        this.storage.incrementRevives();
        
        if(this.renderer.mobile || this.renderer.tablet) {
            this.renderer.clearScreen(this.renderer.context);
        }
    
        log.debug("Finished restart");
    }

    onGameStart(callback: () => void): void {
        this.gamestart_callback = callback;
    }
    
    onDisconnect(callback: (message: string) => void): void {
        this.disconnect_callback = callback;
    }

    onPlayerDeath(callback: () => void): void {
        this.playerdeath_callback = callback;
    }

    onPlayerHealthChange(callback: (hitPoints: number, maxHitPoints: number) => void): void {
        this.playerhp_callback = callback;
    }

    onPlayerHurt(callback: () => void): void {
        this.playerhurt_callback = callback;
    }

    onPlayerEquipmentChange(callback: () => void): void {
        this.equipment_callback = callback;
    }

    onNbPlayersChange(callback: (worldPlayers: number, totalPlayers: number | undefined) => void): void {
        this.nbplayers_callback = callback;
    }

    onNotification(callback: (message: string) => void): void {
        this.notification_callback = callback;
    }

    onPlayerInvincible(callback: () => void): void {
        this.invincible_callback = callback
    }

    resize(): void {
        const x = this.camera.x,
            y = this.camera.y,
            currentScale = this.renderer.scale,
            newScale = this.renderer.getScaleFactor();

            this.renderer.rescale(newScale);
            this.camera = this.renderer.camera;
            this.camera.setPosition(x, y);

            this.renderer.renderStaticCanvases();
    }

    updateBars(): void {
        if(this.player && this.playerhp_callback) {
            this.playerhp_callback(this.player.hitPoints, this.player.maxHitPoints);
        }
    }

    getDeadMobPosition(mobId: number): Position | undefined {
        let position;

        if(mobId in this.deathpositions) {
            position = this.deathpositions[mobId];
            delete this.deathpositions[mobId];
        }
    
        return position;
    }

    onAchievementUnlock(callback: (id: number, name: string, desc: string) => void): void {
        this.unlock_callback = callback;
    }

    tryUnlockingAchievement(name: string): void {
        let achievement = null;
        if(name in this.achievements) {
            achievement = this.achievements[name];
        
            if(achievement.isCompleted() && this.storage.unlockAchievement(achievement.id)) {
                if(this.unlock_callback) {
                    this.unlock_callback(achievement.id, achievement.name, achievement.desc);
                    this.audioManager.playSound("achievement");
                }
            }
        }
    }

    showNotification(message: string): void {
        if(this.notification_callback) {
            this.notification_callback(message);
        }
    }

    removeObsoleteEntities(): void {
        const obsoleteEntities = this.obsoleteEntities,
            nb = obsoleteEntities ? obsoleteEntities.length : 0;
    
        if(obsoleteEntities && nb > 0) {
            obsoleteEntities.forEach((entity) => {
                if(entity.id != this.player!.id) { // never remove yourself
                    this.removeEntity(entity);
                }
            });
            log.debug("Removed "+nb+" entities: "+obsoleteEntities.map((entity) => entity.id));
            this.obsoleteEntities = null;
        }
    }

    /**
     * Change player plateau mode when necessary
     */
    updatePlateauMode(): void {
        if(this.map.isPlateau(this.player!.gridX, this.player!.gridY)) {
            this.player!.isOnPlateau = true;
        } else {
            this.player!.isOnPlateau = false;
        }
    }

    updatePlayerCheckpoint(): void {
        const checkpoint = this.map.getCurrentCheckpoint(this.player);
    
        if(checkpoint) {
            const lastCheckpoint = this.player!.lastCheckpoint;
            if(!lastCheckpoint || (lastCheckpoint && lastCheckpoint.id !== checkpoint.id)) {
                this.player!.lastCheckpoint = checkpoint;
                this.client.sendCheck(checkpoint.id);
            }
        }
    }
    
    checkUndergroundAchievement(): void {
        const music = this.audioManager.getSurroundingMusic(this.player);

        if(music) {
            if(music.name === 'cave') {
                this.tryUnlockingAchievement("UNDERGROUND");
            }
        }
    }
    
    checkOtherDirtyRects(r1: Rect, source: Entity | AnimatedTile | null, x: number, y: number): void {
        const r = this.renderer;
        
        this.grids.forEachEntityAround(x, y, 2, (e2) => {
            if(source && source.id && e2.id === source.id) {
                return;
            }
            if(!e2.isDirty) {
                const r2 = r.getEntityBoundingRect(e2);
                if(r.isIntersecting(r1, r2)) {
                    e2.setDirty();
                }
            }
        });
        
        if(source && !(source.hasOwnProperty("index"))) {
            this.forEachAnimatedTile((tile) => {
                if(!tile.isDirty) {
                    const r2 = r.getTileBoundingRect(tile);
                    if(r.isIntersecting(r1, r2)) {
                        tile.isDirty = true;
                    }
                }
            });
        }
        
        if(!this.drawTarget && this.selectedCellVisible) {
            const targetRect = r.getTargetBoundingRect();
            if(r.isIntersecting(r1, targetRect)) {
                this.drawTarget = true;
                this.renderer.targetRect = targetRect;
            }
        }
    }
}

export default Game;
