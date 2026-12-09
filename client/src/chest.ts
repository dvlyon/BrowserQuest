
import Types from '../../shared/src/gametypes.ts';
import Entity from './entity.ts';
import type { EntityId } from './entity.ts';

export default class Chest extends Entity {
    open_callback?: () => void;

    constructor(id: EntityId, kind?: number) {
        super(id, Types.Entities.CHEST);
    }

    override getSpriteName(): string {
        return "chest";
    }

    isMoving(): boolean {
        return false;
    }

    open(): void {
        if(this.open_callback) {
            this.open_callback();
        }
    }

    onOpen(callback: () => void): void {
        this.open_callback = callback;
    }
}
