
/**
 * What happens when the player of this client moves, fights, loots or dies:
 * the callbacks of the Player, wired to the rest of the game.
 */
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import Npc from './npc.ts';
import Chest from './chest.ts';
import Exceptions from './exceptions.ts';
import type Game from './game.ts';
import type Character from './character.ts';
import type { IgnorableEntity } from './pathfinder.ts';

/**
 * Registers the callbacks of the current player of the game.
 */
export function registerPlayerEvents(game: Game): void {
    game.player!.onStartPathing((path) => {
        const i = path.length - 1,
            x =  path[i][0],
            y =  path[i][1];
    
        if(game.player!.isMovingToLoot()) {
            game.player!.isLootMoving = false;
        }
        else if(!game.player!.isAttacking()) {
            game.client.sendMove(x, y);
        }
    
        // Target cursor position
        game.selectedX = x;
        game.selectedY = y;
        game.selectedCellVisible = true;

        if(game.renderer.mobile || game.renderer.tablet) {
            game.drawTarget = true;
            game.clearTarget = true;
            game.renderer.targetRect = game.renderer.getTargetBoundingRect();
            game.checkOtherDirtyRects(game.renderer.targetRect, null, game.selectedX, game.selectedY);
        }
    });
    
    game.player!.onCheckAggro(() => {
        game.forEachMob((mob) => {
            if(mob.isAggressive && !mob.isAttacking() && game.player!.isNear(mob, mob.aggroRange)) {
                game.player!.aggro(mob);
            }
        });
    });

    game.player!.onAggro((mob) => {
        if(!mob.isWaitingToAttack(game.player!) && !game.player!.isAttackedBy(mob)) {
            game.player!.log_info("Aggroed by " + mob.id + " at ("+game.player!.gridX+", "+game.player!.gridY+")");
            game.client.sendAggro(mob);
            mob.waitToAttack(game.player!);
        }
    });

    game.player!.onBeforeStep(() => {
        const blockingEntity = game.grids.getEntityAt(game.player!.nextGridX, game.player!.nextGridY);
        if(blockingEntity && blockingEntity.id !== game.playerId) {
            log.debug("Blocked by " + blockingEntity.id);
        }
        game.grids.unregisterEntityPosition(game.player);
    });

    game.player!.onStep(() => {
        if(game.player!.hasNextStep()) {
            game.grids.registerEntityDualPosition(game.player);
        }
    
        if(game.zoning.isZoningTile(game.player!.gridX, game.player!.gridY)) {
            game.zoning.enqueueZoningFrom(game.player!.gridX, game.player!.gridY);
        }
    
        game.player!.forEachAttacker((attacker) => {
            if(attacker.isAdjacent(attacker.target)) {
                attacker.lookAtTarget();
            } else {
                attacker.follow(game.player);
            }
        });
    
        if((game.player!.gridX <= 85 && game.player!.gridY <= 179 && game.player!.gridY > 178) || (game.player!.gridX <= 85 && game.player!.gridY <= 266 && game.player!.gridY > 265)) {
            game.tryUnlockingAchievement("INTO_THE_WILD");
        }
        
        if(game.player!.gridX <= 85 && game.player!.gridY <= 293 && game.player!.gridY > 292) {
            game.tryUnlockingAchievement("AT_WORLDS_END");
        }
        
        if(game.player!.gridX <= 85 && game.player!.gridY <= 100 && game.player!.gridY > 99) {
            game.tryUnlockingAchievement("NO_MANS_LAND");
        }
        
        if(game.player!.gridX <= 85 && game.player!.gridY <= 51 && game.player!.gridY > 50) {
            game.tryUnlockingAchievement("HOT_SPOT");
        }
        
        if(game.player!.gridX <= 27 && game.player!.gridY <= 123 && game.player!.gridY > 112) {
            game.tryUnlockingAchievement("TOMB_RAIDER");
        }
    
        game.updatePlayerCheckpoint();
    
        if(!game.player!.isDead) {
            game.audioManager.updateMusic();
        }
    });

    game.player!.onStopPathing((x, y) => {
        if(game.player!.hasTarget()) {
            game.player!.lookAtTarget();
        }
    
        game.selectedCellVisible = false;
    
        if(game.grids.isItemAt(x, y)) {
            const item = game.grids.getItemAt(x, y)!;
        
            try {
                game.player!.loot(item);
                game.client.sendLoot(item); // Notify the server that this item has been looted
                game.removeItem(item);
                game.showNotification(item.getLootMessage()!);
            
                if(item.type === "armor") {
                    game.tryUnlockingAchievement("FAT_LOOT");
                }
                
                if(item.type === "weapon") {
                    game.tryUnlockingAchievement("A_TRUE_WARRIOR");
                }

                if(item.kind === Types.Entities.CAKE) {
                    game.tryUnlockingAchievement("FOR_SCIENCE");
                }
                
                if(item.kind === Types.Entities.FIREPOTION) {
                    game.tryUnlockingAchievement("FOXY");
                    game.audioManager.playSound("firefox");
                }
            
                if(Types.isHealingItem(item.kind)) {
                    game.audioManager.playSound("heal");
                } else {
                    game.audioManager.playSound("loot");
                }
                
                if(item.wasDropped && !item.playersInvolved?.includes(game.playerId)) {
                    game.tryUnlockingAchievement("NINJA_LOOT");
                }
            } catch(e) {
                if(e instanceof Exceptions.LootException) {
                    game.showNotification(e.message);
                    game.audioManager.playSound("noloot");
                } else {
                    throw e;
                }
            }
        }
    
        if(!game.player!.hasTarget() && game.map.isDoor(x, y)) {
            const dest = game.map.getDoorDestination(x, y);
        
            game.player!.setGridPosition(dest.x, dest.y);
            game.player!.nextGridX = dest.x;
            game.player!.nextGridY = dest.y;
            game.player!.turnTo(dest.orientation);
            game.client.sendTeleport(dest.x, dest.y);
            
            if(game.renderer.mobile && dest.cameraX && dest.cameraY) {
                game.camera.setGridPosition(dest.cameraX, dest.cameraY);
                game.zoning.resetZone();
            } else {
                if(dest.portal) {
                    game.assignBubbleTo(game.player!);
                } else {
                    game.camera.focusEntity(game.player!);
                    game.zoning.resetZone();
                }
            }
            
            if(Object.keys(game.player!.attackers).length > 0) {
                setTimeout(() => { game.tryUnlockingAchievement("COWARD"); }, 500);
            }
            game.player!.forEachAttacker((attacker) => {
                attacker.disengage();
                attacker.idle();
            });
        
            game.updatePlateauMode();
            
            game.checkUndergroundAchievement();
            
            if(game.renderer.mobile || game.renderer.tablet) {
                // When rendering with dirty rects, clear the whole screen when entering a door.
                game.renderer.clearScreen(game.renderer.context);
            }
            
            if(dest.portal) {
                game.audioManager.playSound("teleport");
            }
            
            if(!game.player!.isDead) {
                game.audioManager.updateMusic();
            }
        }
    
        const target = game.player!.target;
        if(target instanceof Npc) {
            game.makeNpcTalk(target);
        } else if(target instanceof Chest) {
            game.client.sendOpen(target);
            game.audioManager.playSound("chest");
        }
        
        game.player!.forEachAttacker((attacker) => {
            if(!attacker.isAdjacentNonDiagonal(game.player)) {
                attacker.follow(game.player);
            }
        });
    
        game.grids.unregisterEntityPosition(game.player);
        game.grids.registerEntityPosition(game.player!);
    });

    game.player!.onRequestPath((x, y) => {
        const ignored: IgnorableEntity[] = [game.player!]; // Always ignore self
    
        if(game.player!.hasTarget()) {
            ignored.push(game.player!.target as Character); // or a chest, which never moves
        }
        return game.findPath(game.player!, x, y, ignored);
    });

    game.player!.onDeath(() => {
        log.info(game.playerId + " is dead");
    
        game.player!.stopBlinking();
        game.player!.setSprite(game.spriteLoader.sprites["death"]);
        game.player!.animate("death", 120, 1, () => {
            log.info(game.playerId + " was removed");
        
            game.removeEntity(game.player!);
            game.grids.removeFromRenderingGrid(game.player, game.player!.gridX, game.player!.gridY);
        
            game.player = null;
            game.client.disable();
        
            setTimeout(() => {
                game.playerdeath_callback();
            }, 1000);
        });
    
        game.player!.forEachAttacker((attacker) => {
            attacker.disengage();
            attacker.idle();
        });
    
        game.audioManager.fadeOutCurrentMusic();
        game.audioManager.playSound("death");
    });

    game.player!.onHasMoved((player) => {
        game.assignBubbleTo(player);
    });
    
    game.player!.onArmorLoot((armorName) => {
        game.player!.switchArmor(game.spriteLoader.sprites[armorName]);
    });

    game.player!.onSwitchItem(() => {
        game.storage.savePlayer(game.renderer.getPlayerImage(),
                                game.player!.getArmorName()!,
                                game.player!.getWeaponName()!);
        if(game.equipment_callback) {
            game.equipment_callback();
        }
    });
    
    game.player!.onInvincible(() => {
        game.invincible_callback();
        game.player!.switchArmor(game.spriteLoader.sprites["firefox"]);
    });
}
