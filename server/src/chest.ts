import Item from './item.ts';
import { random } from './utils.ts';
import { Entities } from "../../shared/src/gametypes.ts";

export default class Chest extends Item {
    /** Kinds of the items the chest can contain. */
    private items: number[] = [];

    constructor(id: string | number, x: number, y: number) {
        super(id, Entities.CHEST, x, y);
    }

    setItems(items: number[]): void {
        this.items = items;
    }

    /** Kind of one of the items of the chest, or null when it is empty. */
    getRandomItem(): number | null {
        if(this.items.length > 0) {
            return this.items[random(this.items.length)]!;
        }
        return null;
    }
}
