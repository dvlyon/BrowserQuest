import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { Achievements } from '../shared/src/achievements.ts';
import Types from '../shared/src/gametypes.ts';
import { E, useServer } from './protocol-harness.js';

// On its own: the fight is long, and the files run side by side.
describe('game server protocol', () => {
    const { join, whereIs, walkTo, attack, seed, teleport, findItem, pickUp, achievement, kill } = useServer();

    describe('achievement for the boss', () => {
        test('killing it gives one', async () => {
            // The nearest place to come back to: the boss waits behind two doors, north of the lava.
            const player = await join('veteran', seed({ checkpoint: 17, armor: E.GOLDENARMOR, weapon: E.GOLDENSWORD }));
            // Mobs placed on the map are numbered in its order: '7' + kind + index.
            const map = JSON.parse(readFileSync(new URL('../server/maps/world_server.json', import.meta.url), 'utf8'));
            const placedMobs = Object.values(map.staticEntities).filter((name) => Types.isMob(Types.getKindFromString(name)));
            const bossId = Number('7' + E.BOSS + placedMobs.indexOf('boss'));

            await walkTo(player, [69, 50], [69, 43], [69, 36], [70, 30], [70, 23], [71, 21]);
            await teleport(player, [155, 96]);
            await walkTo(player, [155, 89], [155, 86]);
            await teleport(player, [71, 11]);
            await walkTo(player, [71, 4], [71, 3]);
            await teleport(player, [155, 71]);

            // Nothing can hurt a player who drank this, for a while: the boss hits hard.
            const potion = [149, 51];

            await walkTo(player, [155, 64], [155, 57], [154, 51], [150, 51]);
            await pickUp(player, await findItem(player, E.FIREPOTION, potion), potion);
            await walkTo(player, [154, 51], [154, 54], [155, 54]);

            assert.equal((await whereIs(player, bossId)).kind, E.BOSS);
            await attack(player, bossId);
            await kill(player, bossId);
            assert.ok(await achievement(player, Achievements.HERO));
        });
    });
});
