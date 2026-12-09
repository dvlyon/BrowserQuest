
import $ from 'jquery';
import Timer from './timer.ts';

/** Bubbles are identified by the id of the entity which is talking. */
export type BubbleId = string | number;

export class Bubble {
    id: BubbleId;
    element: JQuery;
    timer: Timer;

    constructor(id: BubbleId, element: JQuery, time: number) {
        this.id = id;
        this.element = element;
        this.timer = new Timer(5000, time);
    }

    isOver(time: number): boolean {
        if(this.timer.isOver(time)) {
            return true;
        }
        return false;
    }

    destroy(): void {
        $(this.element).remove();
    }

    reset(time: number): void {
        this.timer.lastTime = time;
    }
}

export default class BubbleManager {
    /** Selector or element the bubbles are appended to. */
    container: string | HTMLElement | JQuery;
    bubbles: Record<BubbleId, Bubble>;

    constructor(container: string | HTMLElement | JQuery) {
        this.container = container;
        this.bubbles = {};
    }

    getBubbleById(id: BubbleId): Bubble | null {
        if(id in this.bubbles) {
            return this.bubbles[id];
        }
        return null;
    }

    create(id: BubbleId, message: string, time: number): void {
        if(this.bubbles[id]) {
            this.bubbles[id].reset(time);
            $("#"+id+" p").html(message);
        }
        else {
            const el = $("<div id=\""+id+"\" class=\"bubble\"><p>"+message+"</p><div class=\"thingy\"></div></div>"); //.attr('id', id);
            $(el).appendTo(this.container);

            this.bubbles[id] = new Bubble(id, el, time);
        }
    }

    update(time: number): void {
        const bubblesToDelete: BubbleId[] = [];

        Object.values(this.bubbles).forEach((bubble) => {
            if(bubble.isOver(time)) {
                bubble.destroy();
                bubblesToDelete.push(bubble.id);
            }
        });

        bubblesToDelete.forEach((id) => {
            delete this.bubbles[id];
        });
    }

    clean(): void {
        const bubblesToDelete: BubbleId[] = [];

        Object.values(this.bubbles).forEach((bubble) => {
            bubble.destroy();
            bubblesToDelete.push(bubble.id);
        });

        bubblesToDelete.forEach((id) => {
            delete this.bubbles[id];
        });

        this.bubbles = {};
    }

    destroyBubble(id: BubbleId): void {
        const bubble = this.getBubbleById(id);

        if(bubble) {
            bubble.destroy();
            delete this.bubbles[id];
        }
    }

    forEachBubble(callback: (bubble: Bubble) => void): void {
        Object.values(this.bubbles).forEach((bubble) => {
            callback(bubble);
        });
    }
}
