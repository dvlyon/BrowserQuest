
import type Game from './game.ts';

export type DamageInfoType = "received" | "inflicted" | "healed";

export default class InfoManager {
    game: Game;
    infos: Record<string, DamageInfo>;
    /** Ids of the infos to remove at the end of the current update. */
    destroyQueue: string[];

    constructor(game: Game) {
        this.game = game;
        this.infos = {};
        this.destroyQueue = [];
    }

    /**
     * @param value What to display: a number of points, or a string such as "+10".
     */
    addDamageInfo(value: number | string, x: number, y: number, type: DamageInfoType): void {
        const time = this.game.currentTime,
            id = time+""+Math.abs(Number(value))+""+x+""+y,
            info = new DamageInfo(id, value, x, y, DamageInfo.DURATION, type);

        info.onDestroy((id) => {
            this.destroyQueue.push(id);
        });
        this.infos[id] = info;
    }

    forEachInfo(callback: (info: DamageInfo) => void): void {
        Object.values(this.infos).forEach((info) => {
            callback(info);
        });
    }

    update(time: number): void {
        this.forEachInfo((info) => {
            info.update(time);
        });

        this.destroyQueue.forEach((id) => {
            delete this.infos[id];
        });
        this.destroyQueue = [];
    }
}


const damageInfoColors: Record<DamageInfoType, { fill: string; stroke: string }> = {
    "received": {
        fill: "rgb(255, 50, 50)",
        stroke: "rgb(255, 180, 180)"
    },
    "inflicted": {
        fill: "white",
        stroke: "#373737"
    },
    "healed": {
        fill: "rgb(80, 255, 80)",
        stroke: "rgb(50, 120, 50)"
    }
};


export class DamageInfo {
    static DURATION = 1000;

    id: string;
    value: number | string;
    duration: number;
    x: number;
    y: number;
    opacity: number;
    lastTime: number;
    speed: number;
    fillColor: string;
    strokeColor: string;
    destroy_callback?: (id: string) => void;

    constructor(id: string, value: number | string, x: number, y: number, duration: number, type: DamageInfoType) {
        this.id = id;
        this.value = value;
        this.duration = duration;
        this.x = x;
        this.y = y;
        this.opacity = 1.0;
        this.lastTime = 0;
        this.speed = 100;
        this.fillColor = damageInfoColors[type].fill;
        this.strokeColor = damageInfoColors[type].stroke;
    }

    isTimeToAnimate(time: number): boolean {
    	return (time - this.lastTime) > this.speed;
    }

    update(time: number): void {
        if(this.isTimeToAnimate(time)) {
            this.lastTime = time;
            this.tick();
        }
    }

    tick(): void {
        this.y -= 1;
        this.opacity -= 0.07;
        if(this.opacity < 0) {
            this.destroy();
        }
    }

    onDestroy(callback: (id: string) => void): void {
        this.destroy_callback = callback;
    }

    destroy(): void {
        if(this.destroy_callback) {
            this.destroy_callback(this.id);
        }
    }
}
