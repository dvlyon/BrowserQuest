
import $ from 'jquery';
import log from './lib/log.ts';
import Detect from './detect.ts';
import { TRANSITIONEND } from './util.ts';
import App from './app.ts';
import * as A11y from './a11y.ts';
import Keyboard from './keyboard.ts';
import type Game from './game.ts';
import type Character from './character.ts';

var app: App, game: Game;

var initApp = function() {
    $(document).ready(function() {
    	app = new App();
        app.center();
        A11y.init();
    
        if(Detect.isWindows()) {
            // Workaround for graphical glitches on text
            $('body').addClass('windows');
        }
        
        $('body').click(function(event) {
            if($('#parchment').hasClass('credits')) {
                app.toggleCredits();
            }
            
            if($('#parchment').hasClass('about')) {
                app.toggleAbout();
            }
        });
	
    	$('.barbutton').click(function() {
    	    $(this).toggleClass('active');
    	});
	
    	$('#chatbutton').click(function() {
    	    if($('#chatbutton').hasClass('active')) {
    	        app.showChat();
    	    } else {
                app.hideChat();
    	    }
    	});
	
    	$('#helpbutton').click(function() {
            app.toggleAbout();
    	});
	
    	$('#achievementsbutton').click(function() {
            app.toggleAchievements();
            if(app.blinkInterval) {
                clearInterval(app.blinkInterval);
            }
            $(this).removeClass('blink');
    	});
	
    	$('#instructions').click(function() {
            app.hideWindows();
    	});
    	
    	$('#playercount').click(function() {
    	    app.togglePopulationInfo();
    	});
    	
    	$('#population').click(function() {
    	    app.togglePopulationInfo();
    	});
	
    	$('.clickable').click(function(event) {
            event.stopPropagation();
    	});
	
    	$('#toggle-credits').click(function() {
    	    app.toggleCredits();
    	});
	
    	$('#create-new span').click(function() {
    	    app.animateParchment('loadcharacter', 'confirmation');
    	});
	
    	$('.delete').click(function() {
            app.storage.clear();
    	    app.animateParchment('confirmation', 'createcharacter');
    	});
	
    	$('#cancel span').click(function() {
    	    app.animateParchment('confirmation', 'loadcharacter');
    	});
    	
    	$('#show-code span').click(function() {
    	    app.showRecovery('show');
    	});

    	$('#recover > span').click(function() {
    	    app.showRecovery('enter');
    	});

    	$('#recovery-action span').click(function() {
    	    app.submitRecovery();
    	});

    	$('#recovery form').on('submit', function() {
    	    app.submitRecovery();
    	    return false;
    	});

    	$('#recovery-back span').click(function() {
    	    app.animateParchment('recovery', $('#recovery').hasClass('show') ? 'loadcharacter' : 'createcharacter');
    	});

    	$('.ribbon').click(function() {
    	    app.toggleAbout();
    	});

        $('#nameinput').bind("keyup", function() {
            app.toggleButton();
        });

        $('#previous').click(function() {
            var $achievements = $('#achievements');
    
            if(app.currentPage === 1) {
                return false;
            } else {
                app.currentPage -= 1;
                $achievements.removeClass().addClass('active page' + app.currentPage);
            }
        });

        $('#next').click(function() {
            var $achievements = $('#achievements'),
                $lists = $('#lists'),
                nbPages = $lists.children('ul').length;
    
            if(app.currentPage === nbPages) {
                return false;
            } else {
                app.currentPage += 1;
                $achievements.removeClass().addClass('active page' + app.currentPage);
            }
        });

        $('#notifications div').bind(TRANSITIONEND, app.resetMessagesPosition.bind(app));

        $('.close').click(function() {
            app.hideWindows();
        });
    
        $('.twitter').click(function() {
            var url = $(this).attr('href');

           app.openPopup('twitter', url);
           return false;
        });

        $('.facebook').click(function() {
            var url = $(this).attr('href');

           app.openPopup('facebook', url);
           return false;
        });
    
		app.showStoredPlayer();
		
		$('.play div').click(function(event) {
            var nameFromInput = $('#nameinput').val() as string,
                nameFromStorage = $('#playername').html(),
                name = nameFromInput || nameFromStorage;
            
            app.tryStartingGame(name);
        });
    
        document.addEventListener("touchstart", function() {},false);
        
        $('#resize-check').bind(TRANSITIONEND, app.resizeUi.bind(app));
    
        log.info("App initialized.");
    
        initGame();
    });
};

var initGame = function() {
    import('./game.ts').then(function(module) {
        var Game = module.default;
        
        var canvas = document.getElementById("entities") as HTMLCanvasElement,
    	    background = document.getElementById("background") as HTMLCanvasElement,
    	    foreground = document.getElementById("foreground") as HTMLCanvasElement,
    	    input = document.getElementById("chatinput") as HTMLInputElement;

		game = new Game(app);
		game.setup('#bubbles', canvas, background, foreground, input);
		game.setStorage(app.storage);
		app.setGame(game);
		
		if(app.isDesktop && app.supportsWorkers) {
		    game.loadMap();
		}
	
		game.onGameStart(function() {
            app.initEquipmentIcons();
		});
		
		game.onDisconnect(function(message: string) {
		    $('#death').find('p').html(message+"<em>Please reload the page.</em>");
		    $('#respawn').hide();
		});
	
		game.onPlayerDeath(function() {
		    if($('body').hasClass('credits')) {
		        $('body').removeClass('credits');
		    }
            $('body').addClass('death');
		});
	
		game.onPlayerEquipmentChange(function() {
		    app.initEquipmentIcons();
		});
	
		game.onPlayerInvincible(function() {
		    $('#hitpoints').toggleClass('invincible');
		});

		game.onNbPlayersChange(function(worldPlayers: number, totalPlayers: number | undefined) {
		    var setWorldPlayersString = function(string: string) {
    		        $("#instance-population").find("span:nth-child(2)").text(string);
    		        $("#playercount").find("span:nth-child(2)").text(string);
    		    },
    		    setTotalPlayersString = function(string: string) {
    		        $("#world-population").find("span:nth-child(2)").text(string);
    		    };
		    
		    $("#playercount").find("span.count").text(worldPlayers);
		    
		    $("#instance-population").find("span").text(worldPlayers);
		    if(worldPlayers == 1) {
		        setWorldPlayersString("player");
		    } else {
		        setWorldPlayersString("players");
		    }
		    
		    $("#world-population").find("span").text(totalPlayers!);
		    if(totalPlayers == 1) {
		        setTotalPlayersString("player");
		    } else {
		        setTotalPlayersString("players");
		    }
		});
	
		game.onAchievementUnlock(function(id: number, name: string, description: string) {
		    app.unlockAchievement(id, name);
		});
	
		game.onNotification(function(message: string) {
		    app.showMessage(message);
		});
	
        app.initHealthBar();
	
        $('#nameinput').val('');
		$('#chatinput').val('');
		
        // One handler for the mouse, the finger and the pen, whatever the size of
        // the window: a narrow window is not always a phone, nor a wide one a desktop.
        document.getElementById('foreground')!.addEventListener('pointerdown', function(event) {
            if(!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) {
                return;
            }
            app.center();
            app.setMouseCoordinates(event);
            game.click();
            app.hideWindows();
        });

        $('body').unbind('click');
        $('body').click(function(event) {
            var hasClosedParchment = false;
            
            if($('#parchment').hasClass('credits')) {
                if(game.started) {
                    app.closeInGameCredits();
                    hasClosedParchment = true;
                } else {
                    app.toggleCredits();
                }
            }
            
            if($('#parchment').hasClass('about')) {
                if(game.started) {
                    app.closeInGameAbout();
                    hasClosedParchment = true;
                } else {
                    app.toggleAbout();
                }
            }
            
            if(game.started && !game.renderer.mobile && game.player && !hasClosedParchment) {
                game.click();
            }
        });
        
        $('#respawn').click(function(event) {
            game.audioManager.playSound("revive");
            game.restart();
            $('body').removeClass('death');
        });
        
        $(document).mousemove(function(event) {
        	app.setMouseCoordinates(event);
        	if(game.started) {
        	    game.movecursor();
        	}
        });

        $(document).keydown(function(e) {
        	var key = e.which;

            if(key === 13) {
                if($('#chatbox').hasClass('active')) {
                    app.hideChat();
                } else {
                    app.showChat();
                }
            }
        });
        
        $('#chatinput').keydown(function(e) {
            var key = e.which,
                $chat = $('#chatinput');

            if(key === 13) {
                if($chat.val() !== '') {
                    if(game.player) {
                        game.say($chat.val() as string);
                    }
                    $chat.val('');
                    app.hideChat();
                    $('#foreground').focus();
                    return false;
                } else {
                    app.hideChat();
                    return false;
                }
            }
            
            if(key === 27) {
                app.hideChat();
                return false;
            }
        });

        $('#nameinput').keypress(function(event) {
            var $name = $('#nameinput'),
                name = $name.val() as string;

            if(event.keyCode === 13) {
                if(name !== '') {
                    app.tryStartingGame(name, function() {
                        $name.blur(); // exit keyboard on mobile
                    });
                    return false; // prevent form submit
                } else {
                    return false; // prevent form submit
                }
            }
        });
        
        $('#mutebutton').click(function() {
            game.audioManager.toggle();
        });
        
        $(document).bind("keydown", function(e) {
        	var key = e.which,
        	    $chat = $('#chatinput');

            if($('#chatinput:focus').length == 0 && $('#nameinput:focus').length == 0 && $('#recoverycode:focus').length == 0) {
                if(key === 13) { // Enter
                    if(game.ready) {
                        $chat.focus();
                        return false;
                    }
                }
                if(key === 27) { // ESC
                    app.hideWindows();
                    if(game.started) {
                        // Out of the bar and back to the world, where the keys walk and fight.
                        document.getElementById('foreground')!.focus();
                    }
                    if(game.player) {
                        Object.values(game.player.attackers).forEach(function(attacker: Character) {
                            attacker.stop();
                        });
                    }
                    return false;
                }
            } else {
                if(key === 13 && game.ready) {
                    $chat.focus();
                    return false;
                }
            }
        });
        
        new Keyboard(game).listen();

        if(game.renderer.tablet) {
            $('body').addClass('tablet');
        }
    });
};

initApp();
