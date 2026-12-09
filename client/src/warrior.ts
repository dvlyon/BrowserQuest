
import Types from '../../shared/src/gametypes.ts';
import Player from './player.ts';
import type { EntityId } from './entity.ts';

export default class Warrior extends Player {
    constructor(id: EntityId, name: string) {
        super(id, name, Types.Entities.WARRIOR);
    }
}
