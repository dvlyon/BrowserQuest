
import Types from '../../shared/src/gametypes.ts';
import Npc from './npc.ts';
import type { EntityId } from './entity.ts';

const NPCs = {

    Guard: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.GUARD);
        }
    },

    King: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.KING);
        }
    },

    Agent: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.AGENT);
        }
    },

    Rick: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.RICK);
        }
    },

    VillageGirl: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.VILLAGEGIRL);
        }
    },

    Villager: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.VILLAGER);
        }
    },

    Coder: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.CODER);
        }
    },

    Scientist: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.SCIENTIST);
        }
    },

    Nyan: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.NYAN);
            this.idleSpeed = 50;
        }
    },

    Sorcerer: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.SORCERER);
            this.idleSpeed = 150;
        }
    },

    Priest: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.PRIEST);
        }
    },

    BeachNpc: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.BEACHNPC);
        }
    },

    ForestNpc: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.FORESTNPC);
        }
    },

    DesertNpc: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.DESERTNPC);
        }
    },

    LavaNpc: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.LAVANPC);
        }
    },

    Octocat: class extends Npc {
        constructor(id: EntityId) {
            super(id, Types.Entities.OCTOCAT);
        }
    }
};

export default NPCs;
