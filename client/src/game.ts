
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import InfoManager from './infomanager.ts';
import BubbleManager from './bubble.ts';
import Renderer from './renderer.ts';
import Map from './map.ts';
import Animation from './animation.ts';
import Sprite from './sprite.ts';
import AnimatedTile from './tile.ts';
import Warrior from './warrior.ts';
import GameClient from './gameclient.ts';
import AudioManager from './audio.ts';
import Updater from './updater.ts';
import Transition from './transition.ts';
import Pathfinder from './pathfinder.ts';
import Item from './item.ts';
import Mob from './mob.ts';
import Npc from './npc.ts';
import Player from './player.ts';
import Character from './character.ts';
import Chest from './chest.ts';
import Mobs from './mobs.ts';
import Exceptions from './exceptions.ts';
import config from './config.ts';
import type App from './app.ts';
import type Camera from './camera.ts';
import type Entity from './entity.ts';
import type { EntityId, Rect } from './entity.ts';
import type { Path } from './character.ts';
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

export interface Achievement {
    id: number;
    name: string;
    desc: string;
    /** Hidden achievements only reveal their name and description once unlocked. */
    hidden: boolean;
    isCompleted: () => boolean;
}

/** An achievement as it is declared, before the defaults are filled in. */
type AchievementDefinition = Pick<Achievement, "id" | "name" | "desc"> & Partial<Achievement>;

/** For each cell of the map (indexed [y][x]), the entities of that cell by id. */
export type EntityGrid<T extends Entity = Entity> = Record<string, T>[][];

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
    entityGrid: EntityGrid | null = null;
    /** For each cell of the map (indexed [y][x]), 1 when it cannot be walked through. */
    pathingGrid: number[][] | null = null;
    renderingGrid: EntityGrid | null = null;
    itemGrid: EntityGrid<Item> | null = null;
    /** Entities which left the surroundings of the player, about to be removed. */
    obsoleteEntities?: Entity[] | null;
    currentCursor: Sprite | null = null;
    currentCursorOrientation?: Orientation;
    /** Mouse position on the canvas, in pixels. */
    mouse: Position = { x: 0, y: 0 };
    zoningQueue: Position[] = [];
    previousClickPosition: Partial<Position> = {};
    /** Time of the current frame, in ms. */
    currentTime!: number;

    selectedX = 0;
    selectedY = 0;
    selectedCellVisible = false;
    targetColor = "rgba(255, 255, 255, 0.5)";
    targetCellVisible = true;
    hoveringTarget = false;
    hoveringMob = false;
    hoveringItem = false;
    hoveringCollidingTile = false;
    hoveringNpc?: boolean;
    hoveringChest?: boolean;
    hoveringPlateauTile?: boolean;
    lastHovered?: Entity | null;
    /** Dirty rects rendering only: the target cell has to be drawn (or cleared). */
    drawTarget?: boolean;
    clearTarget?: boolean;

    // combat
    infoManager: InfoManager;

    // zoning
    currentZoning: Transition | null = null;
    zoningOrientation?: Orientation | "";

    cursors: Record<string, Sprite> = {};

    /** The sprites of the current scale, by name. */
    sprites: Record<string, Sprite> = {};
    /** The sprites of each scale: spritesets[scale - 1]. */
    spritesets!: Record<string, Sprite>[];
    shadows!: Record<string, Sprite>;
    targetAnimation!: Animation;
    sparksAnimation!: Animation;

    // tile animation
    animatedTiles: AnimatedTile[] | null = null;

    // debug
    debugPathing = false;

    // sprites
    spriteNames = ["hand", "sword", "loot", "target", "talk", "sparks", "shadow16", "rat", "skeleton", "skeleton2", "spectre", "boss", "deathknight",
                   "ogre", "crab", "snake", "eye", "bat", "goblin", "wizard", "guard", "king", "villagegirl", "villager", "coder", "agent", "rick", "scientist", "nyan", "priest",
                   "sorcerer", "octocat", "beachnpc", "forestnpc", "desertnpc", "lavanpc", "clotharmor", "leatherarmor", "mailarmor",
                   "platearmor", "redarmor", "goldenarmor", "firefox", "death", "sword1", "axe", "chest",
                   "sword2", "redsword", "bluesword", "goldensword", "item-sword2", "item-axe", "item-redsword", "item-bluesword", "item-goldensword", "item-leatherarmor", "item-mailarmor",
                   "item-platearmor", "item-redarmor", "item-goldenarmor", "item-flask", "item-cake", "item-burger", "morningstar", "item-morningstar", "item-firepotion"];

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

    	this.player!.setSprite(this.sprites[this.player!.getSpriteName()]);
    	this.player!.idle();

	    log.debug("Finished initPlayer");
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
        this.cursors["arrow"] = this.sprites["arrow"];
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

    initAchievements(): void {
        const definitions: Record<string, AchievementDefinition> = {
            A_TRUE_WARRIOR: {
                id: 1,
                name: "A True Warrior",
                desc: "Find a new weapon"
            },
            INTO_THE_WILD: {
                id: 2,
                name: "Into the Wild",
                desc: "Venture outside the village"
            },
            ANGRY_RATS: {
                id: 3,
                name: "Angry Rats",
                desc: "Kill 10 rats",
                isCompleted: () => {
                    return this.storage.getRatCount() >= 10;
                }
            },
            SMALL_TALK: {
                id: 4,
                name: "Small Talk",
                desc: "Talk to a non-player character"
            },
            FAT_LOOT: {
                id: 5,
                name: "Fat Loot",
                desc: "Get a new armor set"
            },
            UNDERGROUND: {
                id: 6,
                name: "Underground",
                desc: "Explore at least one cave"
            },
            AT_WORLDS_END: {
                id: 7,
                name: "At World's End",
                desc: "Reach the south shore"
            },
            COWARD: {
                id: 8,
                name: "Coward",
                desc: "Successfully escape an enemy"
            },
            TOMB_RAIDER: {
                id: 9,
                name: "Tomb Raider",
                desc: "Find the graveyard"
            },
            SKULL_COLLECTOR: {
                id: 10,
                name: "Skull Collector",
                desc: "Kill 10 skeletons",
                isCompleted: () => {
                    return this.storage.getSkeletonCount() >= 10;
                }
            },
            NINJA_LOOT: {
                id: 11,
                name: "Ninja Loot",
                desc: "Get hold of an item you didn't fight for"
            },
            NO_MANS_LAND: {
                id: 12,
                name: "No Man's Land",
                desc: "Travel through the desert"
            },
            HUNTER: {
                id: 13,
                name: "Hunter",
                desc: "Kill 50 enemies",
                isCompleted: () => {
                    return this.storage.getTotalKills() >= 50;
                }
            },
            STILL_ALIVE: {
                id: 14,
                name: "Still Alive",
                desc: "Revive your character five times",
                isCompleted: () => {
                    return this.storage.getTotalRevives() >= 5;
                }
            },
            MEATSHIELD: {
                id: 15,
                name: "Meatshield",
                desc: "Take 5,000 points of damage",
                isCompleted: () => {
                    return this.storage.getTotalDamageTaken() >= 5000;
                }
            },
            HOT_SPOT: {
                id: 16,
                name: "Hot Spot",
                desc: "Enter the volcanic mountains"
            },
            HERO: {
                id: 17,
                name: "Hero",
                desc: "Defeat the final boss"
            },
            FOXY: {
                id: 18,
                name: "Foxy",
                desc: "Find the Firefox costume",
                hidden: true
            },
            FOR_SCIENCE: {
                id: 19,
                name: "For Science",
                desc: "Enter into a portal",
                hidden: true
            },
            RICKROLLD: {
                id: 20,
                name: "Rickroll'd",
                desc: "Take some singing lessons",
                hidden: true
            }
        };

        for(const obj of Object.values(definitions)) {
            if(!obj.isCompleted) {
                obj.isCompleted = () => { return true; }
            }
            if(!obj.hidden) {
                obj.hidden = false;
            }
        }

        // Every definition now has all the properties of an achievement.
        this.achievements = definitions as Record<string, Achievement>;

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

    loadSprite(name: string): void {
        if(this.renderer.upscaledRendering) {
            this.spritesets[0][name] = new Sprite(name, 1);
        } else {
            this.spritesets[1][name] = new Sprite(name, 2);
            if(!this.renderer.mobile && !this.renderer.tablet) {
                this.spritesets[2][name] = new Sprite(name, 3);
            }
        }
    }

    setSpriteScale(scale: number): void {
        if(this.renderer.upscaledRendering) {
            this.sprites = this.spritesets[0];
        } else {
            this.sprites = this.spritesets[scale - 1];

            for(const id of Object.keys(this.entities)) {
                const entity = this.entities[id];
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

    setCursor(name: string, orientation?: Orientation): void {
        if(name in this.cursors) {
            this.currentCursor = this.cursors[name];
            this.currentCursorOrientation = orientation;
        } else {
            log.error("Unknown cursor name :"+name);
        }
    }

    updateCursorLogic(): void {
        if(this.hoveringCollidingTile && this.started) {
            this.targetColor = "rgba(255, 50, 50, 0.5)";
        }
        else {
            this.targetColor = "rgba(255, 255, 255, 0.5)";
        }
    
        if(this.hoveringMob && this.started) {
            this.setCursor("sword");
            this.hoveringTarget = false;
            this.targetCellVisible = false;
        }
        else if(this.hoveringNpc && this.started) {
            this.setCursor("talk");
            this.hoveringTarget = false;
            this.targetCellVisible = false;
        }
        else if((this.hoveringItem || this.hoveringChest) && this.started) {
            this.setCursor("loot");
            this.hoveringTarget = false;
            this.targetCellVisible = true;
        }
        else {
            this.setCursor("hand");
            this.hoveringTarget = false;
            this.targetCellVisible = true;
        }
    }

    focusPlayer(): void {
        this.renderer.camera.lookAt(this.player!);
    }

    addEntity(entity: Entity): void {
        if(this.entities[entity.id] === undefined) {
            this.entities[entity.id] = entity;
            this.registerEntityPosition(entity);
            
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
            this.unregisterEntityPosition(entity);
            delete this.entities[entity.id];
        }
        else {
            log.error("Cannot remove entity. Unknown ID : " + entity.id);
        }
    }

    addItem(item: Item, x: number, y: number): void {
        item.setSprite(this.sprites[item.getSpriteName()]);
        item.setGridPosition(x, y);
        item.setAnimation("idle", 150);
        this.addEntity(item);
    }

    removeItem(item: Item | null): void {
        if(item) {
            this.removeFromItemGrid(item, item.gridX, item.gridY);
            this.removeFromRenderingGrid(item, item.gridX, item.gridY);
            delete this.entities[item.id];
        } else {
            log.error("Cannot remove item. Unknown ID : " + item);
        }
    }

    initPathingGrid(): void {
        this.pathingGrid = [];
        for(let i=0; i < this.map.height; i += 1) {
            this.pathingGrid[i] = [];
            for(let j=0; j < this.map.width; j += 1) {
                this.pathingGrid[i][j] = this.map.grid![i][j];
            }
        }
        log.info("Initialized the pathing grid with static colliding cells.");
    }

    initEntityGrid(): void {
        this.entityGrid = [];
        for(let i=0; i < this.map.height; i += 1) {
            this.entityGrid[i] = [];
            for(let j=0; j < this.map.width; j += 1) {
                this.entityGrid[i][j] = {};
            }
        }
        log.info("Initialized the entity grid.");
    }

    initRenderingGrid(): void {
        this.renderingGrid = [];
        for(let i=0; i < this.map.height; i += 1) {
            this.renderingGrid[i] = [];
            for(let j=0; j < this.map.width; j += 1) {
                this.renderingGrid[i][j] = {};
            }
        }
        log.info("Initialized the rendering grid.");
    }

    initItemGrid(): void {
        this.itemGrid = [];
        for(let i=0; i < this.map.height; i += 1) {
            this.itemGrid[i] = [];
            for(let j=0; j < this.map.width; j += 1) {
                this.itemGrid[i][j] = {};
            }
        }
        log.info("Initialized the item grid.");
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

    addToRenderingGrid(entity: Entity, x: number, y: number): void {
        if(!this.map.isOutOfBounds(x, y)) {
            this.renderingGrid![y][x][entity.id] = entity;
        }
    }

    removeFromRenderingGrid(entity: Entity | null, x: number, y: number): void {
        if(entity && this.renderingGrid![y][x] && entity.id in this.renderingGrid![y][x]) {
            delete this.renderingGrid![y][x][entity.id];
        }
    }

    removeFromEntityGrid(entity: Entity, x: number, y: number): void {
        if(this.entityGrid![y][x][entity.id]) {
            delete this.entityGrid![y][x][entity.id];
        }
    }
    
    removeFromItemGrid(item: Item | null, x: number, y: number): void {
        if(item && this.itemGrid![y][x][item.id]) {
            delete this.itemGrid![y][x][item.id];
        }
    }

    removeFromPathingGrid(x: number, y: number): void {
        this.pathingGrid![y][x] = 0;
    }

    /**
     * Registers the entity at two adjacent positions on the grid at the same time.
     * This situation is temporary and should only occur when the entity is moving.
     * This is useful for the hit testing algorithm used when hovering entities with the mouse cursor.
     *
     * @param {Entity} entity The moving entity
     */
    registerEntityDualPosition(entity: Character | null): void {
        if(entity) {
            this.entityGrid![entity.gridY][entity.gridX][entity.id] = entity;
        
            this.addToRenderingGrid(entity, entity.gridX, entity.gridY);
        
            if(entity.nextGridX >= 0 && entity.nextGridY >= 0) {
                this.entityGrid![entity.nextGridY][entity.nextGridX][entity.id] = entity;
                if(!(entity instanceof Player)) {
                    this.pathingGrid![entity.nextGridY][entity.nextGridX] = 1;
                }
            }
        }
    }

    /**
     * Clears the position(s) of this entity in the entity grid.
     *
     * @param {Entity} entity The moving entity
     */
    unregisterEntityPosition(entity: Entity | null): void {
        if(entity) {
            this.removeFromEntityGrid(entity, entity.gridX, entity.gridY);
            this.removeFromPathingGrid(entity.gridX, entity.gridY);
        
            this.removeFromRenderingGrid(entity, entity.gridX, entity.gridY);
        
            // Only characters have a next position: for other entities it is undefined, and the test is false.
            const { nextGridX, nextGridY } = entity as Character;
            if(nextGridX >= 0 && nextGridY >= 0) {
                this.removeFromEntityGrid(entity, nextGridX, nextGridY);
                this.removeFromPathingGrid(nextGridX, nextGridY);
            }
        }
    }

    registerEntityPosition(entity: Entity): void {
        const x = entity.gridX,
            y = entity.gridY;
    
        if(entity) {
            if(entity instanceof Character || entity instanceof Chest) {
                this.entityGrid![y][x][entity.id] = entity;
                if(!(entity instanceof Player)) {
                    this.pathingGrid![y][x] = 1;
                }
            }
            if(entity instanceof Item) {
                this.itemGrid![y][x][entity.id] = entity;
            }
        
            this.addToRenderingGrid(entity, x, y);
        }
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
        this.loadSprites();
        this.setUpdater(new Updater(this));
        this.camera = this.renderer.camera;
    
        this.setSpriteScale(this.renderer.scale);
    
    	const wait = setInterval(() => {
            if(this.map.isLoaded && this.spritesLoaded()) {
                this.ready = true;
                log.debug('All sprites loaded.');
                        
                this.loadAudio();
                
                this.initMusicAreas();
                this.initAchievements();
                this.initCursors();
                this.initAnimations();
                this.initShadows();
                this.initHurtSprites();
            
                if(!this.renderer.mobile
                && !this.renderer.tablet 
                && this.renderer.upscaledRendering) {
                    this.initSilhouettes();
                }
        
                this.initEntityGrid();
                this.initItemGrid();
                this.initPathingGrid();
                this.initRenderingGrid();
            
                this.setPathfinder(new Pathfinder(this.map.width, this.map.height));
        
                this.initPlayer();
                this.setCursor("hand");
                
                this.connect(started_callback);
            
                clearInterval(wait);
            }
    	}, 100);
    }

    tick(): void {
        this.currentTime = new Date().getTime();

        if(this.started) {
            this.updateCursorLogic();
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
        
        this.client.onDispatched((host: string, port: number) => {
            log.debug("Dispatched to game server "+host+ ":"+port);
            
            this.client.host = host;
            this.client.port = port;
            this.client.connect(); // connect to actual game server
        });
        
        this.client.onConnected(() => {
            log.info("Starting client/server handshake");
            
            this.player!.name = this.username;
            this.started = true;
        
            this.sendHello();
        });
    
        this.client.onEntityList((list: number[]) => {
            const ids: readonly EntityId[] = list;
            const entityIds = Object.values(this.entities).map((entity) => entity.id),
                knownIds = entityIds.filter((id, index) => {
                    return entityIds.indexOf(id) === index && ids.includes(id);
                }),
                newIds = list.filter((id) => !knownIds.includes(id));
        
            this.obsoleteEntities = Object.values(this.entities).filter((entity) => {
                return !(knownIds.includes(entity.id) || entity.id === this.player!.id);
            });
        
            // Destroy entities outside of the player's zone group
            this.removeObsoleteEntities();
            
            // Ask the server for spawn information about unknown entities
            if(newIds.length > 0) {
                this.client.sendWho(newIds);
            }
        });
    
        this.client.onWelcome((id: number, name: string, x: number, y: number, hp: number) => {
            log.info("Received player ID from server : "+ id);
            this.player!.id = id;
            this.playerId = id;
            // Always accept name received from the server which will
            // sanitize and shorten names exceeding the allowed length.
            this.player!.name = name;
            this.player!.setGridPosition(x, y);
            this.player!.setMaxHitPoints(hp);
        
            this.updateBars();
            this.resetCamera();
            this.updatePlateauMode();
            this.audioManager.updateMusic();
        
            this.addEntity(this.player!);
            this.player!.dirtyRect = this.renderer.getEntityBoundingRect(this.player!);

            setTimeout(() => {
                this.tryUnlockingAchievement("STILL_ALIVE");
            }, 1500);
        
            if(!this.storage.hasAlreadyPlayed()) {
                this.storage.initPlayer(this.player!.name);
                this.storage.savePlayer(this.renderer.getPlayerImage(),
                                        this.player!.getSpriteName(),
                                        this.player!.getWeaponName()!);
                this.showNotification("Welcome to BrowserQuest!");
            } else {
                this.showNotification("Welcome back to BrowserQuest!");
                this.storage.setPlayerName(name);
            }
    
            this.player!.onStartPathing((path) => {
                const i = path.length - 1,
                    x =  path[i][0],
                    y =  path[i][1];
            
                if(this.player!.isMovingToLoot()) {
                    this.player!.isLootMoving = false;
                }
                else if(!this.player!.isAttacking()) {
                    this.client.sendMove(x, y);
                }
            
                // Target cursor position
                this.selectedX = x;
                this.selectedY = y;
                this.selectedCellVisible = true;

                if(this.renderer.mobile || this.renderer.tablet) {
    	            this.drawTarget = true;
    	            this.clearTarget = true;
    	            this.renderer.targetRect = this.renderer.getTargetBoundingRect();
    	            this.checkOtherDirtyRects(this.renderer.targetRect, null, this.selectedX, this.selectedY);
    	        }
            });
            
            this.player!.onCheckAggro(() => {
                this.forEachMob((mob) => {
                    if(mob.isAggressive && !mob.isAttacking() && this.player!.isNear(mob, mob.aggroRange)) {
                        this.player!.aggro(mob);
                    }
                });
            });
        
            this.player!.onAggro((mob) => {
                if(!mob.isWaitingToAttack(this.player!) && !this.player!.isAttackedBy(mob)) {
                    this.player!.log_info("Aggroed by " + mob.id + " at ("+this.player!.gridX+", "+this.player!.gridY+")");
                    this.client.sendAggro(mob);
                    mob.waitToAttack(this.player!);
                }
            });

            this.player!.onBeforeStep(() => {
                const blockingEntity = this.getEntityAt(this.player!.nextGridX, this.player!.nextGridY);
                if(blockingEntity && blockingEntity.id !== this.playerId) {
                    log.debug("Blocked by " + blockingEntity.id);
                }
                this.unregisterEntityPosition(this.player);
            });
        
            this.player!.onStep(() => {
                if(this.player!.hasNextStep()) {
                    this.registerEntityDualPosition(this.player);
                }
            
                if(this.isZoningTile(this.player!.gridX, this.player!.gridY)) {
                    this.enqueueZoningFrom(this.player!.gridX, this.player!.gridY);
                }
            
                this.player!.forEachAttacker((attacker) => {
                    if(attacker.isAdjacent(attacker.target)) {
                        attacker.lookAtTarget();
                    } else {
                        attacker.follow(this.player);
                    }
                });
            
                if((this.player!.gridX <= 85 && this.player!.gridY <= 179 && this.player!.gridY > 178) || (this.player!.gridX <= 85 && this.player!.gridY <= 266 && this.player!.gridY > 265)) {
                    this.tryUnlockingAchievement("INTO_THE_WILD");
                }
                
                if(this.player!.gridX <= 85 && this.player!.gridY <= 293 && this.player!.gridY > 292) {
                    this.tryUnlockingAchievement("AT_WORLDS_END");
                }
                
                if(this.player!.gridX <= 85 && this.player!.gridY <= 100 && this.player!.gridY > 99) {
                    this.tryUnlockingAchievement("NO_MANS_LAND");
                }
                
                if(this.player!.gridX <= 85 && this.player!.gridY <= 51 && this.player!.gridY > 50) {
                    this.tryUnlockingAchievement("HOT_SPOT");
                }
                
                if(this.player!.gridX <= 27 && this.player!.gridY <= 123 && this.player!.gridY > 112) {
                    this.tryUnlockingAchievement("TOMB_RAIDER");
                }
            
                this.updatePlayerCheckpoint();
            
                if(!this.player!.isDead) {
                    this.audioManager.updateMusic();
                }
            });
        
            this.player!.onStopPathing((x, y) => {
                if(this.player!.hasTarget()) {
                    this.player!.lookAtTarget();
                }
            
                this.selectedCellVisible = false;
            
                if(this.isItemAt(x, y)) {
                    const item = this.getItemAt(x, y)!;
                
                    try {
                        this.player!.loot(item);
                        this.client.sendLoot(item); // Notify the server that this item has been looted
                        this.removeItem(item);
                        this.showNotification(item.getLootMessage()!);
                    
                        if(item.type === "armor") {
                            this.tryUnlockingAchievement("FAT_LOOT");
                        }
                        
                        if(item.type === "weapon") {
                            this.tryUnlockingAchievement("A_TRUE_WARRIOR");
                        }

                        if(item.kind === Types.Entities.CAKE) {
                            this.tryUnlockingAchievement("FOR_SCIENCE");
                        }
                        
                        if(item.kind === Types.Entities.FIREPOTION) {
                            this.tryUnlockingAchievement("FOXY");
                            this.audioManager.playSound("firefox");
                        }
                    
                        if(Types.isHealingItem(item.kind)) {
                            this.audioManager.playSound("heal");
                        } else {
                            this.audioManager.playSound("loot");
                        }
                        
                        if(item.wasDropped && !item.playersInvolved?.includes(this.playerId)) {
                            this.tryUnlockingAchievement("NINJA_LOOT");
                        }
                    } catch(e) {
                        if(e instanceof Exceptions.LootException) {
                            this.showNotification(e.message);
                            this.audioManager.playSound("noloot");
                        } else {
                            throw e;
                        }
                    }
                }
            
                if(!this.player!.hasTarget() && this.map.isDoor(x, y)) {
                    const dest = this.map.getDoorDestination(x, y);
                
                    this.player!.setGridPosition(dest.x, dest.y);
                    this.player!.nextGridX = dest.x;
                    this.player!.nextGridY = dest.y;
                    this.player!.turnTo(dest.orientation);
                    this.client.sendTeleport(dest.x, dest.y);
                    
                    if(this.renderer.mobile && dest.cameraX && dest.cameraY) {
                        this.camera.setGridPosition(dest.cameraX, dest.cameraY);
                        this.resetZone();
                    } else {
                        if(dest.portal) {
                            this.assignBubbleTo(this.player!);
                        } else {
                            this.camera.focusEntity(this.player!);
                            this.resetZone();
                        }
                    }
                    
                    if(Object.keys(this.player!.attackers).length > 0) {
                        setTimeout(() => { this.tryUnlockingAchievement("COWARD"); }, 500);
                    }
                    this.player!.forEachAttacker((attacker) => {
                        attacker.disengage();
                        attacker.idle();
                    });
                
                    this.updatePlateauMode();
                    
                    this.checkUndergroundAchievement();
                    
                    if(this.renderer.mobile || this.renderer.tablet) {
                        // When rendering with dirty rects, clear the whole screen when entering a door.
                        this.renderer.clearScreen(this.renderer.context);
                    }
                    
                    if(dest.portal) {
                        this.audioManager.playSound("teleport");
                    }
                    
                    if(!this.player!.isDead) {
                        this.audioManager.updateMusic();
                    }
                }
            
                const target = this.player!.target;
                if(target instanceof Npc) {
                    this.makeNpcTalk(target);
                } else if(target instanceof Chest) {
                    this.client.sendOpen(target);
                    this.audioManager.playSound("chest");
                }
                
                this.player!.forEachAttacker((attacker) => {
                    if(!attacker.isAdjacentNonDiagonal(this.player)) {
                        attacker.follow(this.player);
                    }
                });
            
                this.unregisterEntityPosition(this.player);
                this.registerEntityPosition(this.player!);
            });
        
            this.player!.onRequestPath((x, y) => {
                const ignored: IgnorableEntity[] = [this.player!]; // Always ignore self
            
                if(this.player!.hasTarget()) {
                    ignored.push(this.player!.target as Character); // or a chest, which never moves
                }
                return this.findPath(this.player!, x, y, ignored);
            });
        
            this.player!.onDeath(() => {
                log.info(this.playerId + " is dead");
            
                this.player!.stopBlinking();
                this.player!.setSprite(this.sprites["death"]);
                this.player!.animate("death", 120, 1, () => {
                    log.info(this.playerId + " was removed");
                
                    this.removeEntity(this.player!);
                    this.removeFromRenderingGrid(this.player, this.player!.gridX, this.player!.gridY);
                
                    this.player = null;
                    this.client.disable();
                
                    setTimeout(() => {
                        this.playerdeath_callback();
                    }, 1000);
                });
            
                this.player!.forEachAttacker((attacker) => {
                    attacker.disengage();
                    attacker.idle();
                });
            
                this.audioManager.fadeOutCurrentMusic();
                this.audioManager.playSound("death");
            });
        
            this.player!.onHasMoved((player) => {
                this.assignBubbleTo(player);
            });
            
            this.player!.onArmorLoot((armorName) => {
                this.player!.switchArmor(this.sprites[armorName]);
            });
        
            this.player!.onSwitchItem(() => {
                this.storage.savePlayer(this.renderer.getPlayerImage(),
                                        this.player!.getArmorName()!,
                                        this.player!.getWeaponName()!);
                if(this.equipment_callback) {
                    this.equipment_callback();
                }
            });
            
            this.player!.onInvincible(() => {
                this.invincible_callback();
                this.player!.switchArmor(this.sprites["firefox"]);
            });
        
            this.client.onSpawnItem((item: Item, x: number, y: number) => {
                log.info("Spawned " + Types.getKindAsString(item.kind) + " (" + item.id + ") at "+x+", "+y);
                this.addItem(item, x, y);
            });
        
            this.client.onSpawnChest((chest: Chest, x: number, y: number) => {
                log.info("Spawned chest (" + chest.id + ") at "+x+", "+y);
                chest.setSprite(this.sprites[chest.getSpriteName()]);
                chest.setGridPosition(x, y);
                chest.setAnimation("idle_down", 150);
                this.addEntity(chest);
            
                chest.onOpen(() => {
                    chest.stopBlinking();
                    chest.setSprite(this.sprites["death"]);
                    chest.setAnimation("death", 120, 1, () => {
                        log.info(chest.id + " was removed");
                        this.removeEntity(chest);
                        this.removeFromRenderingGrid(chest, chest.gridX, chest.gridY);
                        this.previousClickPosition = {};
                    });
                });
            });
        
            this.client.onSpawnCharacter((entity: Character, x: number, y: number, orientation: Orientation | undefined, targetId: number | undefined) => {
                if(!this.entityIdExists(entity.id)) {
                    try {
                        if(entity.id !== this.playerId) {
                            entity.setSprite(this.sprites[entity.getSpriteName()]);
                            entity.setGridPosition(x, y);
                            entity.setOrientation(orientation);
                            entity.idle();

                            this.addEntity(entity);
                    
                            log.debug("Spawned " + Types.getKindAsString(entity.kind) + " (" + entity.id + ") at "+entity.gridX+", "+entity.gridY);
                    
                            if(entity instanceof Character) {
                                entity.onBeforeStep(() => {
                                    this.unregisterEntityPosition(entity);
                                });

                                entity.onStep(() => {
                                    if(!entity.isDying) {
                                        this.registerEntityDualPosition(entity);

                                        entity.forEachAttacker((attacker) => {
                                            if(attacker.isAdjacent(attacker.target)) {
                                                attacker.lookAtTarget();
                                            } else {
                                                attacker.follow(entity);
                                            }
                                        });
                                    }
                                });

                                entity.onStopPathing((x, y) => {
                                    if(!entity.isDying) {
                                        if(entity.hasTarget() && entity.isAdjacent(entity.target)) {
                                            entity.lookAtTarget();
                                        }
                            
                                        if(entity instanceof Player) {
                                            const gridX = entity.destination!.gridX,
                                                gridY = entity.destination!.gridY;

                                            if(this.map.isDoor(gridX, gridY)) {
                                                const dest = this.map.getDoorDestination(gridX, gridY);
                                                entity.setGridPosition(dest.x, dest.y);
                                            }
                                        }
                                    
                                        entity.forEachAttacker((attacker) => {
                                            if(!attacker.isAdjacentNonDiagonal(entity) && attacker.id !== this.playerId) {
                                                attacker.follow(entity);
                                            }
                                        });
                            
                                        this.unregisterEntityPosition(entity);
                                        this.registerEntityPosition(entity);
                                    }
                                });

                                entity.onRequestPath((x, y) => {
                                    const ignored: IgnorableEntity[] = [entity], // Always ignore self
                                        ignoreTarget = (target: Character) => {
                                            ignored.push(target);

                                            // also ignore other attackers of the target entity
                                            target.forEachAttacker((attacker) => {
                                                ignored.push(attacker);
                                            });
                                        };
                                    
                                    if(entity.hasTarget()) {
                                        ignoreTarget(entity.target as Character);
                                    } else if(entity.previousTarget) {
                                        // If repositioning before attacking again, ignore previous target
                                        // See: tryMovingToADifferentTile()
                                        ignoreTarget(entity.previousTarget as Character);
                                    }
                                    
                                    return this.findPath(entity, x, y, ignored);
                                });

                                entity.onDeath(() => {
                                    log.info(entity.id + " is dead");
                            
                                    if(entity instanceof Mob) {
                                        // Keep track of where mobs die in order to spawn their dropped items
                                        // at the right position later.
                                        this.deathpositions[entity.id] = {x: entity.gridX, y: entity.gridY};
                                    }

                                    entity.isDying = true;
                                    entity.setSprite(this.sprites[entity instanceof Mobs.Rat ? "rat" : "death"]);
                                    entity.animate("death", 120, 1, () => {
                                        log.info(entity.id + " was removed");

                                        this.removeEntity(entity);
                                        this.removeFromRenderingGrid(entity, entity.gridX, entity.gridY);
                                    });

                                    entity.forEachAttacker((attacker) => {
                                        attacker.disengage();
                                    });
                                    
                                    if(this.player!.target && this.player!.target.id === entity.id) {
                                        this.player!.disengage();
                                    }
                                
                                    // Upon death, this entity is removed from both grids, allowing the player
                                    // to click very fast in order to loot the dropped item and not be blocked.
                                    // The entity is completely removed only after the death animation has ended.
                                    this.removeFromEntityGrid(entity, entity.gridX, entity.gridY);
                                    this.removeFromPathingGrid(entity.gridX, entity.gridY);
                                
                                    if(this.camera.isVisible(entity)) {
                                        this.audioManager.playSound("kill"+Math.floor(Math.random()*2+1));
                                    }
                                
                                    this.updateCursor();
                                });

                                entity.onHasMoved((entity) => {
                                    this.assignBubbleTo(entity); // Make chat bubbles follow moving entities
                                });

                                if(entity instanceof Mob) {
                                    if(targetId) {
                                        const player = this.getEntityById(targetId) as Character | undefined;
                                        if(player) {
                                            this.createAttackLink(entity, player);
                                        }
                                    }
                                }
                            }
                        }
                    }
                    catch(e) {
                        log.error(e);
                    }
                } else {
                    log.debug("Character "+entity.id+" already exists. Don't respawn.");
                }
            });

            this.client.onDespawnEntity((entityId: number) => {
                const entity = this.getEntityById(entityId);
        
                if(entity) {
                    log.info("Despawning " + Types.getKindAsString(entity.kind) + " (" + entity.id+ ")");
                    
                    if(entity.gridX === this.previousClickPosition.x
                    && entity.gridY === this.previousClickPosition.y) {
                        this.previousClickPosition = {};
                    }
                    
                    if(entity instanceof Item) {
                        this.removeItem(entity);
                    } else if(entity instanceof Character) {
                        entity.forEachAttacker((attacker) => {
                            if(attacker.canReachTarget()) {
                                attacker.hit();
                	        }
                        });
                        entity.die();
                    } else if(entity instanceof Chest) {
                        entity.open();
                    }
                    
                    entity.clean();
                }
            });
        
            this.client.onItemBlink((id: number) => {
                const item = this.getEntityById(id);

                if(item) {
                    item.blink(150);
                }
            });

            this.client.onEntityMove((id: number, x: number, y: number) => {
                let entity = null;

                if(id !== this.playerId) {
                    entity = this.getEntityById(id) as Character | undefined;
            
                    if(entity) {
                        if(this.player!.isAttackedBy(entity)) {
                            this.tryUnlockingAchievement("COWARD");
                        }
                        entity.disengage();
                        entity.idle();
                        this.makeCharacterGoTo(entity, x, y);
                    }
                }
            });
        
            this.client.onEntityDestroy((id: number) => {
                const entity = this.getEntityById(id);
                if(entity) {
                    if(entity instanceof Item) {
                        this.removeItem(entity);
                    } else {
                        this.removeEntity(entity);
                    }
                    log.debug("Entity was destroyed: "+entity.id);
                }
            });
        
            this.client.onPlayerMoveToItem((playerId: number, itemId: number) => {
                let player, item;

                if(playerId !== this.playerId) {
                    player = this.getEntityById(playerId) as Character | undefined;
                    item = this.getEntityById(itemId);
            
                    if(player && item) {
                        this.makeCharacterGoTo(player, item.gridX, item.gridY);
                    }
                }
            });
        
            this.client.onEntityAttack((attackerId: number, targetId: number | null) => {
                // A null target is looked up like any other unknown id.
                const attacker = this.getEntityById(attackerId) as Character | undefined,
                    target = this.getEntityById(targetId!) as Character | undefined;
            
                if(attacker && target && attacker.id !== this.playerId) {
                    log.debug(attacker.id + " attacks " + target.id);
                    
                    if(attacker && target instanceof Player && target.id !== this.playerId && target.target && target.target.id === attacker.id && attacker.getDistanceToEntity(target) < 3) {
                        setTimeout(() => {
                            this.createAttackLink(attacker, target);
                        }, 200); // delay to prevent other players attacking mobs from ending up on the same tile as they walk towards each other.
                    } else {
                        this.createAttackLink(attacker, target);
                    }
                }
            });
        
            this.client.onPlayerDamageMob((mobId: number, points: number) => {
                const mob = this.getEntityById(mobId);
                if(mob && points) {
                    this.infoManager.addDamageInfo(points, mob.x, mob.y - 15, "inflicted");
                }
            });
        
            this.client.onPlayerKillMob((kind: number) => {
                let mobName = Types.getKindAsString(kind);
                
                if(mobName === 'skeleton2') {
                    mobName = 'greater skeleton';
                }
                
                if(mobName === 'eye') {
                    mobName = 'evil eye';
                }
                
                if(mobName === 'deathknight') {
                    mobName = 'death knight';
                }
                
                if(mobName === 'boss') {
                    this.showNotification("You killed the skeleton king");
                } else {
                    if(['a', 'e', 'i', 'o', 'u'].includes(mobName![0])) {
                        this.showNotification("You killed an " + mobName);
                    } else {
                        this.showNotification("You killed a " + mobName);
                    }
                }
                
                this.storage.incrementTotalKills();
                this.tryUnlockingAchievement("HUNTER");

                if(kind === Types.Entities.RAT) {
                    this.storage.incrementRatCount();
                    this.tryUnlockingAchievement("ANGRY_RATS");
                }
                
                if(kind === Types.Entities.SKELETON || kind === Types.Entities.SKELETON2) {
                    this.storage.incrementSkeletonCount();
                    this.tryUnlockingAchievement("SKULL_COLLECTOR");
                }

                if(kind === Types.Entities.BOSS) {
                    this.tryUnlockingAchievement("HERO");
                }
            });
        
            this.client.onPlayerChangeHealth((points: number, isRegen: boolean) => {
                const player = this.player;
                let diff,
                    isHurt;
            
                if(player && !player.isDead && !player.invincible) {
                    isHurt = points <= player.hitPoints;
                    diff = points - player.hitPoints;
                    player.hitPoints = points;

                    if(player.hitPoints <= 0) {
                        player.die();
                    }
                    if(isHurt) {
                        player.hurt();
                        this.infoManager.addDamageInfo(diff, player.x, player.y - 15, "received");
                        this.audioManager.playSound("hurt");
                        this.storage.addDamage(-diff);
                        this.tryUnlockingAchievement("MEATSHIELD");
                        if(this.playerhurt_callback) {
                            this.playerhurt_callback();
                        }
                    } else if(!isRegen){
                        this.infoManager.addDamageInfo("+"+diff, player.x, player.y - 15, "healed");
                    }
                    this.updateBars();
                }
            });
        
            this.client.onPlayerChangeMaxHitPoints((hp: number) => {
                this.player!.maxHitPoints = hp;
                this.player!.hitPoints = hp;
                this.updateBars();
            });
        
            this.client.onPlayerEquipItem((playerId: number, itemKind: number) => {
                const player = this.getEntityById(playerId) as Player | undefined,
                    itemName = Types.getKindAsString(itemKind)!;
            
                if(player) {
                    if(Types.isArmor(itemKind)) {
                        player.setSprite(this.sprites[itemName]);
                    } else if(Types.isWeapon(itemKind)) {
                        player.setWeaponName(itemName);
                    }
                }
            });
        
            this.client.onPlayerTeleport((id: number, x: number, y: number) => {
                let entity = null,
                    currentOrientation;

                if(id !== this.playerId) {
                    entity = this.getEntityById(id) as Character | undefined;
            
                    if(entity) {
                        currentOrientation = entity.orientation;
                    
                        this.makeCharacterTeleportTo(entity, x, y);
                        entity.setOrientation(currentOrientation);
                    
                        entity.forEachAttacker((attacker) => {
                            attacker.disengage();
                            attacker.idle();
                            attacker.stop();
                        });
                    }
                }
            });
        
            this.client.onDropItem((item: Item, mobId: number) => {
                const pos = this.getDeadMobPosition(mobId);
            
                if(pos) {
                    this.addItem(item, pos.x, pos.y);
                    this.updateCursor();
                }
            });
        
            this.client.onChatMessage((entityId: number, message: string) => {
                const entity = this.getEntityById(entityId);
                this.createBubble(entityId, message);
                this.assignBubbleTo(entity!);
                this.audioManager.playSound("chat");
            });
        
            this.client.onPopulationChange((worldPlayers: number, totalPlayers: number | undefined) => {
                if(this.nbplayers_callback) {
                    this.nbplayers_callback(worldPlayers, totalPlayers);
                }
            });
            
            this.client.onDisconnected((message: string) => {
                if(this.player) {
                    this.player.die();
                }
                if(this.disconnect_callback) {
                    this.disconnect_callback(message);
                }
            });
        
            this.gamestart_callback();
        
            if(this.hasNeverStarted) {
                this.start();
                started_callback();
            }
        });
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

    /**
     * Converts the current mouse position on the screen to world grid coordinates.
     * @returns {Object} An object containing x and y properties.
     */
    getMouseGridPosition(): Position {
        const mx = this.mouse.x,
            my = this.mouse.y,
            c = this.renderer.camera,
            s = this.renderer.scale,
            ts = this.renderer.tilesize,
            offsetX = mx % (ts * s),
            offsetY = my % (ts * s),
            x = ((mx - offsetX) / (ts * s)) + c.gridX,
            y = ((my - offsetY) / (ts * s)) + c.gridY;
    
            return { x: x, y: y };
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
            this.unregisterEntityPosition(character);

            character.setGridPosition(x, y);
            
            this.registerEntityPosition(character);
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
            this.previousClickPosition = {};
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
                if(this.renderingGrid![y][x]) {
                    const entities = this.renderingGrid![y][x];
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

    /**
     * Returns the entity located at the given position on the world grid.
     * @returns {Entity} the entity located at (x, y) or null if there is none.
     */
    getEntityAt(x: number, y: number): Entity | null {
        if(this.map.isOutOfBounds(x, y) || !this.entityGrid) {
            return null;
        }
        
        const entities = this.entityGrid[y][x];
        let entity: Entity | null = null;
        if(Object.keys(entities).length > 0) {
            entity = entities[Object.keys(entities)[0]];
        } else {
            entity = this.getItemAt(x, y);
        }
        return entity;
    }

    getMobAt(x: number, y: number): Mob | null {
        const entity = this.getEntityAt(x, y);
        if(entity && (entity instanceof Mob)) {
            return entity;
        }
        return null;
    }

    getNpcAt(x: number, y: number): Npc | null {
        const entity = this.getEntityAt(x, y);
        if(entity && (entity instanceof Npc)) {
            return entity;
        }
        return null;
    }

    getChestAt(x: number, y: number): Chest | null {
        const entity = this.getEntityAt(x, y);
        if(entity && (entity instanceof Chest)) {
            return entity;
        }
        return null;
    }

    getItemAt(x: number, y: number): Item | null {
        if(this.map.isOutOfBounds(x, y) || !this.itemGrid) {
            return null;
        }
        const items = this.itemGrid[y][x];
        let item: Item | null = null;

        if(Object.keys(items).length > 0) {
            // If there are potions/burgers stacked with equipment items on the same tile, always get expendable items first.
            for(const id of Object.keys(items)) {
                const i = items[id];
                if(Types.isExpendableItem(i.kind)) {
                    item = i;
                };
            }

            // Else, get the first item of the stack
            if(!item) {
                item = items[Object.keys(items)[0]];
            }
        }
        return item;
    }

    /**
     * Returns true if an entity is located at the given position on the world grid.
     * @returns {Boolean} Whether an entity is at (x, y).
     */
    isEntityAt(x: number, y: number): boolean {
        return this.getEntityAt(x, y) !== null;
    }

    isMobAt(x: number, y: number): boolean {
        return this.getMobAt(x, y) !== null;
    }

    isItemAt(x: number, y: number): boolean {
        return this.getItemAt(x, y) !== null;
    }

    isNpcAt(x: number, y: number): boolean {
        return this.getNpcAt(x, y) !== null;
    }

    isChestAt(x: number, y: number): boolean {
        return this.getChestAt(x, y) !== null;
    }

    /**
     * Finds a path to a grid position for the specified character.
     * The path will pass through any entity present in the ignore list.
     */
    findPath(character: Character, x: number, y: number, ignoreList?: IgnorableEntity[]): Path {
        const grid = this.pathingGrid!,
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

    /**
     * 
     */
    movecursor(): void {
        const mouse = this.getMouseGridPosition(),
            x = mouse.x,
            y = mouse.y;

        if(this.player && !this.renderer.mobile && !this.renderer.tablet) {
            this.hoveringCollidingTile = this.map.isColliding(x, y);
            this.hoveringPlateauTile = this.player.isOnPlateau ? !this.map.isPlateau(x, y) : this.map.isPlateau(x, y);
            this.hoveringMob = this.isMobAt(x, y);
            this.hoveringItem = this.isItemAt(x, y);
            this.hoveringNpc = this.isNpcAt(x, y);
            this.hoveringChest = this.isChestAt(x, y);
    
            if(this.hoveringMob || this.hoveringNpc || this.hoveringChest) {
                const entity = this.getEntityAt(x, y)!;
        
                if(!entity.isHighlighted && this.renderer.supportsSilhouettes) {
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
	        
	    if(this.started
	    && this.player
	    && !this.isZoning()
	    && !this.isZoningTile(this.player.nextGridX, this.player.nextGridY)
	    && !this.player.isDead
	    && !this.hoveringCollidingTile
	    && !this.hoveringPlateauTile) {
    	    entity = this.getEntityAt(pos.x, pos.y);
	    
    	    if(entity instanceof Mob) {
    	        this.makePlayerAttack(entity);
    	    }
    	    else if(entity instanceof Item) {
    	        this.makePlayerGoToItem(entity);
    	    }
    	    else if(entity instanceof Npc) {
    	        if(this.player.isAdjacentNonDiagonal(entity) === false) {
                    this.makePlayerTalkTo(entity);
    	        } else {
                    this.makeNpcTalk(entity);
    	        }
    	    }
    	    else if(entity instanceof Chest) {
    	        this.makePlayerOpenChest(entity);
    	    }
    	    else {
    	        this.makePlayerGoTo(pos.x, pos.y);
    	    }
    	}
    }
    
    isMobOnSameTile(mob: Entity, x?: number, y?: number): boolean {
        const X = x || mob.gridX,
            Y = y || mob.gridY,
            list = this.entityGrid![Y][X];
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
            if(!result && !this.map.isColliding(x, y) && !this.isMobAt(x, y)) {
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

    /**
     * 
     */
    isZoningTile(x: number, y: number): boolean {
        const c = this.camera;
    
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
        const c = this.camera;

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
    
        if(this.renderer.mobile || this.renderer.tablet) {
            const z = this.zoningOrientation,
                c = this.camera,
                ts = this.renderer.tilesize,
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
        
            this.renderer.clearScreen(this.renderer.context);
            this.endZoning();
            
            // Force immediate drawing of all visible entities in the new zone
            this.forEachVisibleEntityByDepth((entity) => {
                entity.setDirty();
            });
        }
        else {
            this.currentZoning = new Transition();
        }
        this.bubbleManager.clean();
        this.client.sendZone();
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
        this.bubbleManager.clean();
        this.initAnimatedTiles();
        this.renderer.renderStaticCanvases();
    }

    resetCamera(): void {
        this.camera.focusEntity(this.player!);
        this.resetZone();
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
        this.initEntityGrid();
        this.initPathingGrid();
        this.initRenderingGrid();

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
     * Fake a mouse move event in order to update the cursor.
     *
     * For instance, to get rid of the sword cursor in case the mouse is still hovering over a dying mob.
     * Also useful when the mouse is hovering a tile where an item is appearing.
     */
    updateCursor(): void {
        this.movecursor();
        this.updateCursorLogic();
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
    
    forEachEntityAround(x: number, y: number, r: number, callback: (entity: Entity) => void): void {
        for(let i = x-r, max_i = x+r; i <= max_i; i += 1) {
            for(let j = y-r, max_j = y+r; j <= max_j; j += 1) {
                if(!this.map.isOutOfBounds(i, j)) {
                    const entities = this.renderingGrid![j][i];
                    for(const id of Object.keys(entities)) {
                        const entity = entities[id];

                        if(entity) { // not removed by a previous callback
                            callback(entity);
                        }
                    }
                }
            }
        }
    }
    
    checkOtherDirtyRects(r1: Rect, source: Entity | AnimatedTile | null, x: number, y: number): void {
        const r = this.renderer;
        
        this.forEachEntityAround(x, y, 2, (e2) => {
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
