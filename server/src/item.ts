import Entity from './entity.ts';

export interface DespawnParams {
    /** Delay before the item starts blinking, in ms. */
    beforeBlinkDelay: number;
    blinkCallback: () => void;
    /** How long the item blinks before it disappears, in ms. */
    blinkingDuration: number;
    despawnCallback: () => void;
}

export default class Item extends Entity {
    /** Static items are part of the map: they come back some time after being taken. */
    isStatic = false;
    isFromChest = false;
    /** For an item a dying mob dropped: the ids of the players who fought that mob. */
    fighters: number[] | null = null;
    private blinkTimeout: NodeJS.Timeout | null = null;
    private despawnTimeout: NodeJS.Timeout | null = null;
    private respawn_callback: (() => void) | null = null;

    constructor(id: string | number, kind: number, x: number, y: number) {
        super(id, "item", kind, x, y);
    }

    /** Makes the item blink after a while, then disappear. */
    handleDespawn(params: DespawnParams): void {
        this.blinkTimeout = setTimeout(() => {
            params.blinkCallback();
            this.despawnTimeout = setTimeout(params.despawnCallback, params.blinkingDuration);
        }, params.beforeBlinkDelay);
    }

    override destroy(): void {
        if(this.blinkTimeout) {
            clearTimeout(this.blinkTimeout);
        }
        if(this.despawnTimeout) {
            clearTimeout(this.despawnTimeout);
        }

        if(this.isStatic) {
            this.scheduleRespawn(30000);
        }
    }

    scheduleRespawn(delay: number): void {
        setTimeout(() => {
            this.respawn_callback?.();
        }, delay);
    }

    onRespawn(callback: () => void): void {
        this.respawn_callback = callback;
    }
}
