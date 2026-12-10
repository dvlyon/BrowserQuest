
import { getMobTiming } from '../../shared/src/mobtimings.ts';
import Character from './character.ts';
import type { EntityId } from './entity.ts';

export default class Mob extends Character {
    constructor(id: EntityId, kind: number) {
        super(id, kind);

        const timing = getMobTiming(kind);

        this.moveSpeed = timing.moveSpeed;
        this.setAttackRate(timing.attackRate);
    }
}
