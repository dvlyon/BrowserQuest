
/**
 * What happens when a message of the game server arrives: the callbacks of the GameClient,
 * which keep the entities of the game in step with the server.
 */
import log from './lib/log.ts';
import Types from '../../shared/src/gametypes.ts';
import type { Orientation } from '../../shared/src/gametypes.ts';
import Item from './item.ts';
import Mob from './mob.ts';
import Player from './player.ts';
import Character from './character.ts';
import Chest from './chest.ts';
import Mobs from './mobs.ts';
import { registerPlayerEvents } from './playerevents.ts';
import type Game from './game.ts';
import type { EntityId } from './entity.ts';
import type { IgnorableEntity } from './pathfinder.ts';

/**
 * Registers the callbacks of the client of the game, which has just started to connect.
 *
 * @param started_callback Called once the game loop has started, the first time the server welcomes the player.
 */
export function registerServerEvents(game: Game, started_callback: () => void): void {
    game.client.onDispatched((host: string, port: number) => {
        log.debug("Dispatched to game server "+host+ ":"+port);
        
        game.client.host = host;
        game.client.port = port;
        game.client.connect(); // connect to actual game server
    });
    
    game.client.onConnected(() => {
        log.info("Starting client/server handshake");
        
        game.player!.name = game.username;
        game.started = true;
    
        game.sendHello();
    });

    game.client.onEntityList((list: number[]) => {
        const ids: readonly EntityId[] = list;
        const entityIds = Object.values(game.entities).map((entity) => entity.id),
            knownIds = entityIds.filter((id, index) => {
                return entityIds.indexOf(id) === index && ids.includes(id);
            }),
            newIds = list.filter((id) => !knownIds.includes(id));
    
        game.obsoleteEntities = Object.values(game.entities).filter((entity) => {
            return !(knownIds.includes(entity.id) || entity.id === game.player!.id);
        });
    
        // Destroy entities outside of the player's zone group
        game.removeObsoleteEntities();
        
        // Ask the server for spawn information about unknown entities
        if(newIds.length > 0) {
            game.client.sendWho(newIds);
        }
    });

    game.client.onWelcome((id: number, name: string, x: number, y: number, hp: number,
                          armor: number, weapon: number, token: string) => {
        log.info("Received player ID from server : "+ id);
        game.player!.id = id;
        game.playerId = id;
        // Always accept name received from the server which will
        // sanitize and shorten names exceeding the allowed length.
        game.player!.name = name;
        // The server keeps the character, and tells what it wears and holds.
        game.player!.setSpriteName(Types.getKindAsString(armor) ?? "clotharmor");
        game.player!.setWeaponName(Types.getKindAsString(weapon) ?? "sword1");
        game.player!.setSprite(game.spriteLoader.sprites[game.player!.getSpriteName()]);
        game.player!.idle();
        game.player!.setGridPosition(x, y);
        game.player!.setMaxHitPoints(hp);
    
        game.updateBars();
        game.resetCamera();
        game.updatePlateauMode();
        game.audioManager.updateMusic();
    
        game.addEntity(game.player!);
        game.player!.dirtyRect = game.renderer.getEntityBoundingRect(game.player!);

        setTimeout(() => {
            game.tryUnlockingAchievement("STILL_ALIVE");
        }, 1500);
    
        if(!game.storage.hasAlreadyPlayed()) {
            game.storage.initPlayer(game.player!.name);
            game.showNotification("Welcome to BrowserQuest!");
        } else {
            game.showNotification("Welcome back to BrowserQuest!");
            game.storage.setPlayerName(name);
        }
        if(token !== "") {
            game.storage.setPlayerToken(token);
        }
        game.storage.savePlayer(game.renderer.getPlayerImage(),
                                game.player!.getSpriteName(),
                                game.player!.getWeaponName()!);

        registerPlayerEvents(game);

        game.client.onSpawnItem((item: Item, x: number, y: number) => {
            log.info("Spawned " + Types.getKindAsString(item.kind) + " (" + item.id + ") at "+x+", "+y);
            game.addItem(item, x, y);
        });
    
        game.client.onSpawnChest((chest: Chest, x: number, y: number) => {
            log.info("Spawned chest (" + chest.id + ") at "+x+", "+y);
            chest.setSprite(game.spriteLoader.sprites[chest.getSpriteName()]);
            chest.setGridPosition(x, y);
            chest.setAnimation("idle_down", 150);
            game.addEntity(chest);
        
            chest.onOpen(() => {
                chest.stopBlinking();
                chest.setSprite(game.spriteLoader.sprites["death"]);
                chest.setAnimation("death", 120, 1, () => {
                    log.info(chest.id + " was removed");
                    game.removeEntity(chest);
                    game.grids.removeFromRenderingGrid(chest, chest.gridX, chest.gridY);
                    game.input.previousClickPosition = {};
                });
            });
        });
    
        game.client.onSpawnCharacter((entity: Character, x: number, y: number, orientation: Orientation | undefined, targetId: number | undefined) => {
            if(!game.entityIdExists(entity.id)) {
                try {
                    if(entity.id !== game.playerId) {
                        entity.setSprite(game.spriteLoader.sprites[entity.getSpriteName()]);
                        entity.setGridPosition(x, y);
                        entity.setOrientation(orientation);
                        entity.idle();

                        game.addEntity(entity);
                
                        log.debug("Spawned " + Types.getKindAsString(entity.kind) + " (" + entity.id + ") at "+entity.gridX+", "+entity.gridY);
                
                        if(entity instanceof Character) {
                            entity.onBeforeStep(() => {
                                game.grids.unregisterEntityPosition(entity);
                            });

                            entity.onStep(() => {
                                if(!entity.isDying) {
                                    game.grids.registerEntityDualPosition(entity);

                                    entity.forEachAttacker((attacker) => {
                                        if(attacker.isAdjacent(attacker.target)) {
                                            attacker.lookAtTarget();
                                        } else {
                                            attacker.follow(entity);
                                        }
                                    });
                                }
                            });

                            entity.onStopPathing((x, y) => {
                                if(!entity.isDying) {
                                    if(entity.hasTarget() && entity.isAdjacent(entity.target)) {
                                        entity.lookAtTarget();
                                    }
                        
                                    if(entity instanceof Player) {
                                        const gridX = entity.destination!.gridX,
                                            gridY = entity.destination!.gridY;

                                        if(game.map.isDoor(gridX, gridY)) {
                                            const dest = game.map.getDoorDestination(gridX, gridY);
                                            entity.setGridPosition(dest.x, dest.y);
                                        }
                                    }
                                
                                    entity.forEachAttacker((attacker) => {
                                        if(!attacker.isAdjacentNonDiagonal(entity) && attacker.id !== game.playerId) {
                                            attacker.follow(entity);
                                        }
                                    });
                        
                                    game.grids.unregisterEntityPosition(entity);
                                    game.grids.registerEntityPosition(entity);
                                }
                            });

                            entity.onRequestPath((x, y) => {
                                const ignored: IgnorableEntity[] = [entity], // Always ignore self
                                    ignoreTarget = (target: Character) => {
                                        ignored.push(target);

                                        // also ignore other attackers of the target entity
                                        target.forEachAttacker((attacker) => {
                                            ignored.push(attacker);
                                        });
                                    };
                                
                                if(entity.hasTarget()) {
                                    ignoreTarget(entity.target as Character);
                                } else if(entity.previousTarget) {
                                    // If repositioning before attacking again, ignore previous target
                                    // See: tryMovingToADifferentTile()
                                    ignoreTarget(entity.previousTarget as Character);
                                }
                                
                                return game.findPath(entity, x, y, ignored);
                            });

                            entity.onDeath(() => {
                                log.info(entity.id + " is dead");
                        
                                if(entity instanceof Mob) {
                                    // Keep track of where mobs die in order to spawn their dropped items
                                    // at the right position later.
                                    game.deathpositions[entity.id] = {x: entity.gridX, y: entity.gridY};
                                }

                                entity.isDying = true;
                                entity.setSprite(game.spriteLoader.sprites[entity instanceof Mobs.Rat ? "rat" : "death"]);
                                entity.animate("death", 120, 1, () => {
                                    log.info(entity.id + " was removed");

                                    game.removeEntity(entity);
                                    game.grids.removeFromRenderingGrid(entity, entity.gridX, entity.gridY);
                                });

                                entity.forEachAttacker((attacker) => {
                                    attacker.disengage();
                                });
                                
                                if(game.player!.target && game.player!.target.id === entity.id) {
                                    game.player!.disengage();
                                }
                            
                                // Upon death, this entity is removed from both grids, allowing the player
                                // to click very fast in order to loot the dropped item and not be blocked.
                                // The entity is completely removed only after the death animation has ended.
                                game.grids.removeFromEntityGrid(entity, entity.gridX, entity.gridY);
                                game.grids.removeFromPathingGrid(entity.gridX, entity.gridY);
                            
                                if(game.camera.isVisible(entity)) {
                                    game.audioManager.playSound("kill"+Math.floor(Math.random()*2+1));
                                }
                            
                                game.input.updateCursor();
                            });

                            entity.onHasMoved((entity) => {
                                game.assignBubbleTo(entity); // Make chat bubbles follow moving entities
                            });

                            if(entity instanceof Mob) {
                                if(targetId) {
                                    const player = game.getEntityById(targetId) as Character | undefined;
                                    if(player) {
                                        game.createAttackLink(entity, player);
                                    }
                                }
                            }
                        }
                    }
                }
                catch(e) {
                    log.error(e);
                }
            } else {
                log.debug("Character "+entity.id+" already exists. Don't respawn.");
            }
        });

        game.client.onDespawnEntity((entityId: number) => {
            const entity = game.getEntityById(entityId);
    
            if(entity) {
                log.info("Despawning " + Types.getKindAsString(entity.kind) + " (" + entity.id+ ")");
                
                if(entity.gridX === game.input.previousClickPosition.x
                && entity.gridY === game.input.previousClickPosition.y) {
                    game.input.previousClickPosition = {};
                }
                
                if(entity instanceof Item) {
                    game.removeItem(entity);
                } else if(entity instanceof Character) {
                    entity.forEachAttacker((attacker) => {
                        if(attacker.canReachTarget()) {
                            attacker.hit();
                        }
                    });
                    entity.die();
                } else if(entity instanceof Chest) {
                    entity.open();
                }
                
                entity.clean();
            }
        });
    
        game.client.onItemBlink((id: number) => {
            const item = game.getEntityById(id);

            if(item) {
                item.blink(150);
            }
        });

        game.client.onEntityMove((id: number, x: number, y: number) => {
            let entity = null;

            if(id !== game.playerId) {
                entity = game.getEntityById(id) as Character | undefined;
        
                if(entity) {
                    if(game.player!.isAttackedBy(entity)) {
                        game.tryUnlockingAchievement("COWARD");
                    }
                    entity.disengage();
                    entity.idle();
                    game.makeCharacterGoTo(entity, x, y);
                }
            }
        });
    
        game.client.onEntityDestroy((id: number) => {
            const entity = game.getEntityById(id);
            if(entity) {
                if(entity instanceof Item) {
                    game.removeItem(entity);
                } else {
                    game.removeEntity(entity);
                }
                log.debug("Entity was destroyed: "+entity.id);
            }
        });
    
        game.client.onPlayerMoveToItem((playerId: number, itemId: number) => {
            let player, item;

            if(playerId !== game.playerId) {
                player = game.getEntityById(playerId) as Character | undefined;
                item = game.getEntityById(itemId);
        
                if(player && item) {
                    game.makeCharacterGoTo(player, item.gridX, item.gridY);
                }
            }
        });
    
        game.client.onEntityAttack((attackerId: number, targetId: number | null) => {
            if(targetId === null) {
                return;
            }
            const attacker = game.getEntityById(attackerId) as Character | undefined,
                target = game.getEntityById(targetId) as Character | undefined;
        
            if(attacker && target && attacker.id !== game.playerId) {
                log.debug(attacker.id + " attacks " + target.id);
                
                if(attacker && target instanceof Player && target.id !== game.playerId && target.target && target.target.id === attacker.id && attacker.getDistanceToEntity(target) < 3) {
                    setTimeout(() => {
                        game.createAttackLink(attacker, target);
                    }, 200); // delay to prevent other players attacking mobs from ending up on the same tile as they walk towards each other.
                } else {
                    game.createAttackLink(attacker, target);
                }
            }
        });
    
        game.client.onPlayerDamageMob((mobId: number, points: number) => {
            const mob = game.getEntityById(mobId);
            if(mob && points) {
                game.infoManager.addDamageInfo(points, mob.x, mob.y - 15, "inflicted");
            }
        });
    
        game.client.onPlayerKillMob((kind: number) => {
            let mobName = Types.getKindAsString(kind);
            
            if(mobName === 'skeleton2') {
                mobName = 'greater skeleton';
            }
            
            if(mobName === 'eye') {
                mobName = 'evil eye';
            }
            
            if(mobName === 'deathknight') {
                mobName = 'death knight';
            }
            
            if(mobName === 'boss') {
                game.showNotification("You killed the skeleton king");
            } else {
                if(['a', 'e', 'i', 'o', 'u'].includes(mobName![0])) {
                    game.showNotification("You killed an " + mobName);
                } else {
                    game.showNotification("You killed a " + mobName);
                }
            }
            
            game.storage.incrementTotalKills();
            game.tryUnlockingAchievement("HUNTER");

            if(kind === Types.Entities.RAT) {
                game.storage.incrementRatCount();
                game.tryUnlockingAchievement("ANGRY_RATS");
            }
            
            if(kind === Types.Entities.SKELETON || kind === Types.Entities.SKELETON2) {
                game.storage.incrementSkeletonCount();
                game.tryUnlockingAchievement("SKULL_COLLECTOR");
            }

            if(kind === Types.Entities.BOSS) {
                game.tryUnlockingAchievement("HERO");
            }
        });
    
        game.client.onPlayerChangeHealth((points: number, isRegen: boolean) => {
            const player = game.player;
            let diff,
                isHurt;
        
            if(player && !player.isDead && !player.invincible) {
                isHurt = points <= player.hitPoints;
                diff = points - player.hitPoints;
                player.hitPoints = points;

                if(player.hitPoints <= 0) {
                    player.die();
                }
                if(isHurt) {
                    player.hurt();
                    game.infoManager.addDamageInfo(diff, player.x, player.y - 15, "received");
                    game.audioManager.playSound("hurt");
                    game.storage.addDamage(-diff);
                    game.tryUnlockingAchievement("MEATSHIELD");
                    if(game.playerhurt_callback) {
                        game.playerhurt_callback();
                    }
                } else if(!isRegen){
                    game.infoManager.addDamageInfo("+"+diff, player.x, player.y - 15, "healed");
                }
                game.updateBars();
            }
        });
    
        game.client.onPlayerChangeMaxHitPoints((hp: number) => {
            game.player!.maxHitPoints = hp;
            game.player!.hitPoints = hp;
            game.updateBars();
        });
    
        game.client.onPlayerEquipItem((playerId: number, itemKind: number) => {
            const player = game.getEntityById(playerId) as Player | undefined,
                itemName = Types.getKindAsString(itemKind)!;
        
            if(player) {
                if(Types.isArmor(itemKind)) {
                    player.setSprite(game.spriteLoader.sprites[itemName]);
                } else if(Types.isWeapon(itemKind)) {
                    player.setWeaponName(itemName);
                }
            }
        });
    
        game.client.onPlayerTeleport((id: number, x: number, y: number) => {
            let entity = null,
                currentOrientation;

            if(id !== game.playerId) {
                entity = game.getEntityById(id) as Character | undefined;
        
                if(entity) {
                    currentOrientation = entity.orientation;
                
                    game.makeCharacterTeleportTo(entity, x, y);
                    entity.setOrientation(currentOrientation);
                
                    entity.forEachAttacker((attacker) => {
                        attacker.disengage();
                        attacker.idle();
                        attacker.stop();
                    });
                }
            }
        });
    
        game.client.onDropItem((item: Item, mobId: number) => {
            const pos = game.getDeadMobPosition(mobId);
        
            if(pos) {
                game.addItem(item, pos.x, pos.y);
                game.input.updateCursor();
            }
        });
    
        game.client.onChatMessage((entityId: number, message: string) => {
            const entity = game.getEntityById(entityId);

            // The speaker may have left the player's surroundings already.
            if(entity) {
                game.createBubble(entityId, message);
                game.assignBubbleTo(entity);
                game.audioManager.playSound("chat");
            }
        });
    
        game.client.onPopulationChange((worldPlayers: number, totalPlayers: number | undefined) => {
            if(game.nbplayers_callback) {
                game.nbplayers_callback(worldPlayers, totalPlayers);
            }
        });
        
        game.client.onDisconnected((message: string) => {
            if(game.player) {
                game.player.die();
            }
            if(game.disconnect_callback) {
                game.disconnect_callback(message);
            }
        });
    
        game.gamestart_callback();
    
        if(game.hasNeverStarted) {
            game.start();
            started_callback();
        }
    });
}
