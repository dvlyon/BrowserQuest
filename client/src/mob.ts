
import Character from './character.ts';
import type { EntityId } from './entity.ts';

export default class Mob extends Character {
    aggroRange: number;
    isAggressive: boolean;

    constructor(id: EntityId, kind: number) {
        super(id, kind);

        this.aggroRange = 1;
        this.isAggressive = true;
    }
}
