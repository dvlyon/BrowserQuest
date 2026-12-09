
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import Character from './character.ts';
import Exceptions from './exceptions.ts';
import type { EntityId } from './entity.ts';
import type Sprite from './sprite.ts';
import type { SpriteVariant } from './sprite.ts';
import type Item from './item.ts';
import type Area from './area.ts';

export default class Player extends Character {
    MAX_LEVEL = 10;

    // Renderer
    nameOffsetY: number;

    // sprites
    spriteName: string;
    weaponName: string | null;
    /** The armor worn under the firefox costume, while invincible. */
    currentArmorSprite?: Sprite | null;

    // modes
    isLootMoving: boolean;
    isSwitchingWeapon: boolean;
    switchingWeapon?: boolean;
    isSwitchingArmor?: boolean;
    invincible?: boolean;
    invincibleTimeout?: ReturnType<typeof setTimeout>;
    /** Set by the game as the player moves around. */
    isOnPlateau?: boolean;
    lastCheckpoint?: Area;

    armorloot_callback?: (armorName: string) => void;
    switch_callback?: () => void;
    invincible_callback?: () => void;

    constructor(id: EntityId, name: string, kind: number) {
        super(id, kind);

        this.name = name;

        // Renderer
        this.nameOffsetY = -10;

        // sprites
        this.spriteName = "clotharmor";
        this.weaponName = "sword1";

        // modes
        this.isLootMoving = false;
        this.isSwitchingWeapon = true;
    }

    loot(item: Item | null | undefined): void {
        if(item) {
            let rank, currentRank, msg, currentArmorName;

            if(this.currentArmorSprite) {
                currentArmorName = this.currentArmorSprite.name;
            } else {
                currentArmorName = this.spriteName;
            }

            if(item.type === "armor") {
                rank = Types.getArmorRank(item.kind);
                currentRank = Types.getArmorRank(Types.getKindFromString(currentArmorName)!);
                msg = "You are wearing a better armor";
            } else if(item.type === "weapon") {
                rank = Types.getWeaponRank(item.kind);
                currentRank = Types.getWeaponRank(Types.getKindFromString(this.weaponName!)!);
                msg = "You are wielding a better weapon";
            }

            if(rank && currentRank) {
                if(rank === currentRank) {
                    throw new Exceptions.LootException("You already have this "+item.type);
                } else if(rank <= currentRank) {
                    throw new Exceptions.LootException(msg!);
                }
            }

            log.info('Player '+this.id+' has looted '+item.id);
            if(Types.isArmor(item.kind) && this.invincible) {
                this.stopInvincibility();
            }
            item.onLoot(this);
        }
    }

    /**
     * Returns true if the character is currently walking towards an item in order to loot it.
     */
    isMovingToLoot(): boolean {
        return this.isLootMoving;
    }

    override getSpriteName(): string {
        return this.spriteName;
    }

    setSpriteName(name: string): void {
        this.spriteName = name;
    }

    getArmorName(): string | undefined {
        const sprite = this.getArmorSprite();
        return sprite!.id;
    }

    getArmorSprite(): Sprite | SpriteVariant | null | undefined {
        if(this.invincible) {
            return this.currentArmorSprite;
        } else {
            return this.sprite;
        }
    }

    getWeaponName(): string | null {
        return this.weaponName;
    }

    setWeaponName(name: string | null): void {
        this.weaponName = name;
    }

    override hasWeapon(): boolean {
        return this.weaponName !== null;
    }

    switchWeapon(newWeaponName: string): void {
        let count = 14,
            value = false,
            blanking: ReturnType<typeof setInterval> | undefined;
        const self = this;

        const toggle = function() {
            value = !value;
            return value;
        };

        if(newWeaponName !== this.getWeaponName()) {
            if(this.isSwitchingWeapon) {
                clearInterval(blanking);
            }

            this.switchingWeapon = true;
            blanking = setInterval(function() {
                if(toggle()) {
                    self.setWeaponName(newWeaponName);
                } else {
                    self.setWeaponName(null);
                }

                count -= 1;
                if(count === 1) {
                    clearInterval(blanking);
                    self.switchingWeapon = false;

                    if(self.switch_callback) {
                        self.switch_callback();
                    }
                }
            }, 90);
        }
    }

    switchArmor(newArmorSprite: Sprite): void {
        let count = 14,
            value = false,
            blanking: ReturnType<typeof setInterval> | undefined;
        const self = this;

        const toggle = function() {
            value = !value;
            return value;
        };

        if(newArmorSprite && newArmorSprite.id !== this.getSpriteName()) {
            if(this.isSwitchingArmor) {
                clearInterval(blanking);
            }

            this.isSwitchingArmor = true;
            self.setSprite(newArmorSprite);
            self.setSpriteName(newArmorSprite.id);
            blanking = setInterval(function() {
                self.setVisible(toggle());

                count -= 1;
                if(count === 1) {
                    clearInterval(blanking);
                    self.isSwitchingArmor = false;

                    if(self.switch_callback) {
                        self.switch_callback();
                    }
                }
            }, 90);
        }
    }

    onArmorLoot(callback: (armorName: string) => void): void {
        this.armorloot_callback = callback;
    }

    onSwitchItem(callback: () => void): void {
        this.switch_callback = callback;
    }

    onInvincible(callback: () => void): void {
        this.invincible_callback = callback;
    }

    startInvincibility(): void {
        const self = this;

        if(!this.invincible) {
            // Assumes the player is showing its plain armor sprite at this point.
            this.currentArmorSprite = this.getSprite() as Sprite | null;
            this.invincible = true;
            this.invincible_callback!();
        } else {
            // If the player already has invincibility, just reset its duration.
            if(this.invincibleTimeout) {
                clearTimeout(this.invincibleTimeout);
            }
        }

        this.invincibleTimeout = setTimeout(function() {
            self.stopInvincibility();
            self.idle();
        }, 15000);
    }

    stopInvincibility(): void {
        this.invincible_callback!();
        this.invincible = false;

        if(this.currentArmorSprite) {
            this.setSprite(this.currentArmorSprite);
            this.setSpriteName(this.currentArmorSprite.id);
            this.currentArmorSprite = null;
        }
        if(this.invincibleTimeout) {
            clearTimeout(this.invincibleTimeout);
        }
    }
}
