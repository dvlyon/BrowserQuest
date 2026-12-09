
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import Mob from './mob.ts';
import type { EntityId } from './entity.ts';

const Mobs = {
    Rat: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.RAT);
            this.idleSpeed = 700;
            this.shadowOffsetY = -2;
            this.isAggressive = false;
        }
    },

    Skeleton: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.SKELETON);
            this.atkSpeed = 100;
            this.idleSpeed = 800;
            this.shadowOffsetY = 1;
        }
    },

    Skeleton2: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.SKELETON2);
            this.atkSpeed = 100;
            this.idleSpeed = 800;
            this.walkSpeed = 200;
            this.shadowOffsetY = 1;
        }
    },

    Spectre: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.SPECTRE);
            this.atkSpeed = 50;
            this.idleSpeed = 200;
            this.walkSpeed = 200;
            this.shadowOffsetY = 1;
        }
    },

    Deathknight: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.DEATHKNIGHT);
            this.atkSpeed = 50;
            this.walkSpeed = 100;
            this.idleSpeed = 450;
            this.aggroRange = 3;
        }

        override idle(orientation?: Orientation): void {
            if(!this.hasTarget()) {
                super.idle(Types.Orientations.DOWN);
            } else {
                super.idle(orientation);
            }
        }
    },

    Goblin: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.GOBLIN);
            this.atkSpeed = 60;
            this.idleSpeed = 600;
        }
    },

    Ogre: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.OGRE);
            this.atkSpeed = 100;
            this.idleSpeed = 600;
        }
    },

    Crab: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.CRAB);
            this.atkSpeed = 40;
            this.idleSpeed = 500;
        }
    },

    Snake: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.SNAKE);
            this.atkSpeed = 40;
            this.idleSpeed = 250;
            this.walkSpeed = 100;
            this.shadowOffsetY = -4;
        }
    },

    Eye: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.EYE);
            this.atkSpeed = 40;
            this.idleSpeed = 50;
        }
    },

    Bat: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.BAT);
            this.atkSpeed = 90;
            this.idleSpeed = 90;
            this.walkSpeed = 85;
            this.isAggressive = false;
        }
    },

    Wizard: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.WIZARD);
            this.atkSpeed = 100;
            this.idleSpeed = 150;
        }
    },

    Boss: class extends Mob {
        constructor(id: EntityId) {
            super(id, Types.Entities.BOSS);
            this.atkSpeed = 50;
            this.idleSpeed = 400;
            this.aggroRange = 3;
        }

        override idle(orientation?: Orientation): void {
            if(!this.hasTarget()) {
                super.idle(Types.Orientations.DOWN);
            } else {
                super.idle(orientation);
            }
        }
    }
};

export default Mobs;
