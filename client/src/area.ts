
export default class Area {
    x: number;
    y: number;
    width: number;
    height: number;
    /** Checkpoint id, for the areas which are checkpoints (set by the map). */
    id?: number;
    /** Name of the music played in this area (set by the audio manager). */
    musicName?: string;

    constructor(x: number, y: number, width: number, height: number) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
    }

    contains(entity: { gridX: number; gridY: number } | null | undefined): boolean {
        if(entity) {
            return entity.gridX >= this.x
                && entity.gridY >= this.y
                && entity.gridX < this.x + this.width
                && entity.gridY < this.y + this.height;
        } else {
            return false;
        }
    }
}
