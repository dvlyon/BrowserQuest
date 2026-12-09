
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import Entity from './entity.ts';
import type { EntityId } from './entity.ts';
import Transition from './transition.ts';
import Timer from './timer.ts';

/** A list of [gridX, gridY] steps, starting with the current position. */
export type Path = number[][];

export default class Character extends Entity {
    // Position and orientation
    nextGridX: number;
    nextGridY: number;
    orientation: Orientation;

    // Speeds
    atkSpeed: number;
    moveSpeed: number;
    walkSpeed: number;
    idleSpeed: number;
    attackCooldown!: Timer;

    // Pathing
    movement: Transition;
    path: Path | null;
    /** Index of the current step in the path. */
    step!: number;
    newDestination: { x: number; y: number } | null;
    destination?: { gridX: number; gridY: number };
    /** Tiles around this character which an attacker is already heading for, by orientation. */
    adjacentTiles: Partial<Record<Orientation, boolean>>;
    /** Set when stop() is called while moving. */
    interrupted?: boolean;

    // Combat
    target: Entity | null;
    unconfirmedTarget: Entity | null;
    /** The target a mob left to reposition itself before attacking again (set by the game). */
    previousTarget?: Entity | null;
    attackers: Record<string, Character>;
    hurting?: ReturnType<typeof setTimeout>;

    // Health
    hitPoints: number;
    maxHitPoints: number;

    // Modes
    isDead: boolean;
    /** Set by the game once the death animation has started. */
    isDying?: boolean;
    attackingMode: boolean;
    followingMode: boolean;

    request_path_callback?: (x: number, y: number) => Path;
    start_pathing_callback?: (path: Path) => void;
    stop_pathing_callback?: (x: number, y: number) => void;
    before_step_callback?: () => void;
    step_callback?: () => void;
    aggro_callback?: (character: Character) => void;
    checkaggro_callback?: () => void;
    death_callback?: () => void;
    hasmoved_callback?: (character: Character) => void;

    constructor(id: EntityId, kind: number) {
        super(id, kind);

        // Position and orientation
        this.nextGridX = -1;
        this.nextGridY = -1;
        this.orientation = Types.Orientations.DOWN;

        // Speeds
        this.atkSpeed = 50;
        this.moveSpeed = 120;
        this.walkSpeed = 100;
        this.idleSpeed = 450;
        this.setAttackRate(800);

        // Pathing
        this.movement = new Transition();
        this.path = null;
        this.newDestination = null;
        this.adjacentTiles = {};

        // Combat
        this.target = null;
        this.unconfirmedTarget = null;
        this.attackers = {};

        // Health
        this.hitPoints = 0;
        this.maxHitPoints = 0;

        // Modes
        this.isDead = false;
        this.attackingMode = false;
        this.followingMode = false;
    }

    override clean(): void {
        super.clean();
        this.forEachAttacker(function(attacker) {
            attacker.disengage();
            attacker.idle();
        });
    }

    setMaxHitPoints(hp: number): void {
        this.maxHitPoints = hp;
        this.hitPoints = hp;
    }

    hasWeapon(): boolean {
        return false;
    }

    override hasShadow(): boolean {
        return true;
    }

    animate(animation: string, speed: number, count?: number, onEndCount?: () => void): void {
        const oriented = ['atk', 'walk', 'idle'],
            o = this.orientation;

        if(!(this.currentAnimation && this.currentAnimation.name === "death")) { // don't change animation if the character is dying
            this.flipSpriteX = false;
            this.flipSpriteY = false;

            if(oriented.includes(animation)) {
                animation += "_" + (o === Types.Orientations.LEFT ? "right" : Types.getOrientationAsString(o));
                this.flipSpriteX = (this.orientation === Types.Orientations.LEFT) ? true : false;
            }

            this.setAnimation(animation, speed, count, onEndCount);
        }
    }

    turnTo(orientation: Orientation): void {
        this.orientation = orientation;
        this.idle();
    }

    setOrientation(orientation?: Orientation): void {
        if(orientation) {
            this.orientation = orientation;
        }
    }

    override idle(orientation?: Orientation): void {
        this.setOrientation(orientation);
        this.animate("idle", this.idleSpeed);
    }

    hit(orientation?: Orientation): void {
        this.setOrientation(orientation);
        this.animate("atk", this.atkSpeed, 1);
    }

    walk(orientation?: Orientation): void {
        this.setOrientation(orientation);
        this.animate("walk", this.walkSpeed);
    }

    moveTo_(x: number, y: number, callback?: () => void): void {
        this.destination = { gridX: x, gridY: y };
        this.adjacentTiles = {};

        if(this.isMoving()) {
            this.continueTo(x, y);
        }
        else {
            const path = this.requestPathfindingTo(x, y);

            this.followPath(path);
        }
    }

    requestPathfindingTo(x: number, y: number): Path {
        if(this.request_path_callback) {
            return this.request_path_callback(x, y);
        } else {
            log.error(this.id + " couldn't request pathfinding to "+x+", "+y);
            return [];
        }
    }

    onRequestPath(callback: (x: number, y: number) => Path): void {
        this.request_path_callback = callback;
    }

    onStartPathing(callback: (path: Path) => void): void {
        this.start_pathing_callback = callback;
    }

    onStopPathing(callback: (x: number, y: number) => void): void {
        this.stop_pathing_callback = callback;
    }

    followPath(path: Path): void {
        if(path.length > 1) { // Length of 1 means the player has clicked on himself
            this.path = path;
            this.step = 0;

            if(this.followingMode) { // following a character
                path.pop();
            }

            if(this.start_pathing_callback) {
                this.start_pathing_callback(path);
            }
            this.nextStep();
        }
    }

    continueTo(x: number, y: number): void {
        this.newDestination = { x: x, y: y };
    }

    updateMovement(): void {
        const p = this.path!,
            i = this.step;

        if(p[i][0] < p[i-1][0]) {
            this.walk(Types.Orientations.LEFT);
        }
        if(p[i][0] > p[i-1][0]) {
            this.walk(Types.Orientations.RIGHT);
        }
        if(p[i][1] < p[i-1][1]) {
            this.walk(Types.Orientations.UP);
        }
        if(p[i][1] > p[i-1][1]) {
            this.walk(Types.Orientations.DOWN);
        }
    }

    updatePositionOnGrid(): void {
        this.setGridPosition(this.path![this.step][0], this.path![this.step][1]);
    }

    nextStep(): void {
        let stop = false,
            x, y, path;

        if(this.isMoving()) {
            if(this.before_step_callback) {
                this.before_step_callback();
            }

            this.updatePositionOnGrid();
            this.checkAggro();

            if(this.interrupted) { // if Character.stop() has been called
                stop = true;
                this.interrupted = false;
            }
            else {
                if(this.hasNextStep()) {
                    this.nextGridX = this.path![this.step+1][0];
                    this.nextGridY = this.path![this.step+1][1];
                }

                if(this.step_callback) {
                    this.step_callback();
                }

                if(this.hasChangedItsPath()) {
                    x = this.newDestination!.x;
                    y = this.newDestination!.y;
                    path = this.requestPathfindingTo(x, y);

                    this.newDestination = null;
                    if(path.length < 2) {
                        stop = true;
                    }
                    else {
                        this.followPath(path);
                    }
                }
                else if(this.hasNextStep()) {
                    this.step += 1;
                    this.updateMovement();
                }
                else {
                    stop = true;
                }
            }

            if(stop) { // Path is complete or has been interrupted
                this.path = null;
                this.idle();

                if(this.stop_pathing_callback) {
                    this.stop_pathing_callback(this.gridX, this.gridY);
                }
            }
        }
    }

    onBeforeStep(callback: () => void): void {
        this.before_step_callback = callback;
    }

    onStep(callback: () => void): void {
        this.step_callback = callback;
    }

    isMoving(): boolean {
        return !(this.path === null);
    }

    hasNextStep(): boolean {
        return (this.path!.length - 1 > this.step);
    }

    hasChangedItsPath(): boolean {
        return !(this.newDestination === null);
    }

    isNear(character: Entity, distance: number): boolean {
        let dx, dy, near = false;

        dx = Math.abs(this.gridX - character.gridX);
        dy = Math.abs(this.gridY - character.gridY);

        if(dx <= distance && dy <= distance) {
            near = true;
        }
        return near;
    }

    onAggro(callback: (character: Character) => void): void {
        this.aggro_callback = callback;
    }

    onCheckAggro(callback: () => void): void {
        this.checkaggro_callback = callback;
    }

    checkAggro(): void {
        if(this.checkaggro_callback) {
            this.checkaggro_callback();
        }
    }

    aggro(character: Character): void {
        if(this.aggro_callback) {
            this.aggro_callback(character);
        }
    }

    onDeath(callback: () => void): void {
        this.death_callback = callback;
    }

    /**
     * Changes the character's orientation so that it is facing its target.
     */
    lookAtTarget(): void {
        if(this.target) {
            this.turnTo(this.getOrientationTo(this.target));
        }
    }

    /**
     *
     */
    go(x: number, y: number): void {
        if(this.isAttacking()) {
            this.disengage();
        }
        else if(this.followingMode) {
            this.followingMode = false;
            this.target = null;
        }
        this.moveTo_(x, y);
    }

    /**
     * Makes the character follow another one.
     */
    follow(entity: Entity | null | undefined): void {
        if(entity) {
            this.followingMode = true;
            this.moveTo_(entity.gridX, entity.gridY);
        }
    }

    /**
     * Stops a moving character.
     */
    stop(): void {
        if(this.isMoving()) {
            this.interrupted = true;
        }
    }

    /**
     * Makes the character attack another character. Same as Character.follow but with an auto-attacking behavior.
     * @see Character.follow
     */
    engage(character: Entity): void {
        this.attackingMode = true;
        this.setTarget(character);
        this.follow(character);
    }

    disengage(): void {
        this.attackingMode = false;
        this.followingMode = false;
        this.removeTarget();
    }

    /**
     * Returns true if the character is currently attacking.
     */
    isAttacking(): boolean {
        return this.attackingMode;
    }

    /**
     * Gets the right orientation to face a target character from the current position.
     * Note:
     * In order to work properly, this method should be used in the following
     * situation :
     *    S
     *  S T S
     *    S
     * (where S is self, T is target character)
     *
     * @param {Character} character The character to face.
     * @returns {String} The orientation.
     */
    getOrientationTo(character: Entity): Orientation {
        if(this.gridX < character.gridX) {
            return Types.Orientations.RIGHT;
        } else if(this.gridX > character.gridX) {
            return Types.Orientations.LEFT;
        } else if(this.gridY > character.gridY) {
            return Types.Orientations.UP;
        } else {
            return Types.Orientations.DOWN;
        }
    }

    /**
     * Returns true if this character is currently attacked by a given character.
     * @param {Character} character The attacking character.
     * @returns {Boolean} Whether this is an attacker of this character.
     */
    isAttackedBy(character: Entity): boolean {
        return (character.id in this.attackers);
    }

    /**
    * Registers a character as a current attacker of this one.
    * @param {Character} character The attacking character.
    */
    addAttacker(character: Character): void {
        if(!this.isAttackedBy(character)) {
            this.attackers[character.id] = character;
        } else {
            log.error(this.id + " is already attacked by " + character.id);
        }
    }

    /**
    * Unregisters a character as a current attacker of this one.
    * @param {Character} character The attacking character.
    */
    removeAttacker(character: Character): void {
        if(this.isAttackedBy(character)) {
            delete this.attackers[character.id];
        } else {
            log.error(this.id + " is not attacked by " + character.id);
        }
    }

    /**
     * Loops through all the characters currently attacking this one.
     * @param {Function} callback Function which must accept one character argument.
     */
    forEachAttacker(callback: (attacker: Character) => void): void {
        // Callbacks may remove attackers along the way: skip those.
        for(const id of Object.keys(this.attackers)) {
            const attacker = this.attackers[id];

            if(attacker) {
                callback(attacker);
            }
        }
    }

    /**
     * Sets this character's attack target. It can only have one target at any time.
     * @param {Character} character The target character.
     */
    setTarget(character: Entity): void {
        if(this.target !== character) { // If it's not already set as the target
            if(this.hasTarget()) {
                this.removeTarget(); // Cleanly remove the previous one
            }
            this.unconfirmedTarget = null;
            this.target = character;
        } else {
            log.debug(character.id + " is already the target of " + this.id);
        }
    }

    /**
     * Removes the current attack target.
     */
    removeTarget(): void {
        if(this.target) {
            // The local player is never registered as an attacker of its target.
            if(this.target instanceof Character && this.target.isAttackedBy(this)) {
                this.target.removeAttacker(this);
            }
            this.target = null;
        }
    }

    /**
     * Returns true if this character has a current attack target.
     * @returns {Boolean} Whether this character has a target.
     */
    hasTarget(): boolean {
        return !(this.target === null);
    }

    /**
     * Marks this character as waiting to attack a target.
     * By sending an "attack" message, the server will later confirm (or not)
     * that this character is allowed to acquire this target.
     *
     * @param {Character} character The target character
     */
    waitToAttack(character: Entity): void {
        this.unconfirmedTarget = character;
    }

    /**
     * Returns true if this character is currently waiting to attack the target character.
     * @param {Character} character The target character.
     * @returns {Boolean} Whether this character is waiting to attack.
     */
    isWaitingToAttack(character: Entity): boolean {
        return (this.unconfirmedTarget === character);
    }

    /**
     *
     */
    canAttack(time: number): boolean {
        if(this.canReachTarget() && this.attackCooldown.isOver(time)) {
            return true;
        }
        return false;
    }

    canReachTarget(): boolean {
        if(this.hasTarget() && this.isAdjacentNonDiagonal(this.target)) {
            return true;
        }
        return false;
    }

    /**
     *
     */
    die(): void {
        this.removeTarget();
        this.isDead = true;

        if(this.death_callback) {
            this.death_callback();
        }
    }

    onHasMoved(callback: (character: Character) => void): void {
        this.hasmoved_callback = callback;
    }

    hasMoved(): void {
        this.setDirty();
        if(this.hasmoved_callback) {
            this.hasmoved_callback(this);
        }
    }

    hurt(): void {
        this.stopHurting();
        this.sprite = this.hurtSprite!;
        this.hurting = setTimeout(this.stopHurting.bind(this), 75);
    }

    stopHurting(): void {
        this.sprite = this.normalSprite;
        clearTimeout(this.hurting);
    }

    setAttackRate(rate: number): void {
        this.attackCooldown = new Timer(rate);
    }
}
