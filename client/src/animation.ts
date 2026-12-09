
export interface AnimationFrame {
    index: number;
    x: number;
    y: number;
}

export default class Animation {
    name: string;
    /** Number of frames. */
    length: number;
    /** Row of the animation in the sprite sheet. */
    row: number;
    width: number;
    height: number;
    currentFrame!: AnimationFrame;
    lastTime!: number;
    speed!: number;
    /** Number of times left to play the animation; 0 loops forever. */
    count!: number;
    endcount_callback!: () => void;

    constructor(name: string, length: number, row: number, width: number, height: number) {
        this.name = name;
        this.length = length;
        this.row = row;
        this.width = width;
        this.height = height;
        this.reset();
    }

    tick(): void {
        let i = this.currentFrame.index;

        i = (i < this.length - 1) ? i + 1 : 0;

        if(this.count > 0) {
            if(i === 0) {
                this.count -= 1;
                if(this.count === 0) {
                    this.currentFrame.index = 0;
                    this.endcount_callback();
                    return;
                }
            }
        }

        this.currentFrame.x = this.width * i;
        this.currentFrame.y = this.height * this.row;
        this.currentFrame.index = i;
    }

    setSpeed(speed: number): void {
        this.speed = speed;
    }

    setCount(count: number, onEndCount: () => void): void {
        this.count = count;
        this.endcount_callback = onEndCount;
    }

    isTimeToAnimate(time: number): boolean {
        return (time - this.lastTime) > this.speed;
    }

    update(time: number): boolean {
        if(this.lastTime === 0 && this.name.substr(0, 3) === "atk") {
            this.lastTime = time;
        }

        if(this.isTimeToAnimate(time)) {
            this.lastTime = time;
            this.tick();
            return true;
        } else {
            return false;
        }
    }

    reset(): void {
        this.lastTime = 0;
        this.currentFrame = { index: 0, x: 0, y: this.row * this.height };
    }
}
