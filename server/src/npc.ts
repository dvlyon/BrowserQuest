import Entity from './entity.ts';

export default class Npc extends Entity {
    constructor(id: string | number, kind: number, x: number, y: number) {
        super(id, "npc", kind, x, y);
    }
}
