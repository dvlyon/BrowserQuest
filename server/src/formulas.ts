import { randomInt } from "./utils.ts";

/** Damage of one hit. Never negative; can be 0 when the armor absorbs everything. */
export function dmg(weaponLevel: number, armorLevel: number): number {
    const dealt = weaponLevel * randomInt(5, 10);
    const absorbed = armorLevel * randomInt(1, 3);
    const damage = dealt - absorbed;

    if(damage <= 0) {
        return randomInt(0, 3);
    }
    return damage;
}

/** Maximum hit points of a player wearing an armor of this level. */
export function hp(armorLevel: number): number {
    return 80 + ((armorLevel - 1) * 30);
}
