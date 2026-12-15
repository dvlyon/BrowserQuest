
import $ from 'jquery';
import log from './lib/log.ts';
import { TRANSITIONEND } from './util.ts';
import Storage from './storage.ts';
import * as A11y from './a11y.ts';
import { askCharacter, cleanCode } from './recovery.ts';
import type { Config } from './config.ts';
import type Game from './game.ts';

/** What the achievements window shows of an achievement. */
export interface AchievementInfo {
    name: string;
    desc: string;
    /** A hidden achievement only reveals its name and description once unlocked. */
    hidden?: boolean;
}

type IntervalId = ReturnType<typeof setInterval>;
type TimeoutId = ReturnType<typeof setTimeout>;

class App {
    currentPage: number;
    blinkInterval: IntervalId | null;
    previousState: string | null;
    isParchmentReady: boolean;
    ready: boolean;
    storage: Storage;
    watchNameInputInterval: IntervalId;
    $playButton: JQuery;
    $playDiv: JQuery;
    messageTimer?: TimeoutId;
    /** True while the server is being asked about a recovery code. */
    isRecovering = false;

    /** Set by setGame(). */
    game!: Game;
    /** Set by the Game constructor. */
    config!: Config;
    // The device flags are undefined until setGame() is called.
    isMobile?: boolean;
    isTablet?: boolean;
    isDesktop?: boolean;
    supportsWorkers?: boolean;

    constructor() {
        this.currentPage = 1;
        this.blinkInterval = null;
        this.previousState = null;
        this.isParchmentReady = true;
        this.ready = false;
        this.storage = new Storage();
        this.watchNameInputInterval = setInterval(this.toggleButton.bind(this), 100);
        this.$playButton = $('.play');
        this.$playDiv = $('.play div');
    }
    
    setGame(game: Game): void {
        this.game = game;
        this.isMobile = this.game.renderer.mobile;
        this.isTablet = this.game.renderer.tablet;
        this.isDesktop = !(this.isMobile || this.isTablet);
        this.supportsWorkers = !!window.Worker;
        this.ready = true;
        // Recovery asks the game server itself, which a dispatcher is not.
        $('#recover, #show-code').toggle(!this.config.dispatcher);
    }

    center(): void {
        window.scrollTo(0, 1);
    }
    
    canStartGame() {
        if(this.isDesktop) {
            return (this.game && this.game.map && this.game.map.isLoaded);
        } else {
            return this.game;
        }
    }
    
    tryStartingGame(username: string, starting_callback?: () => void): void {
        var self = this,
            $play = this.$playButton;
        
        if(username !== '') {
            if(!this.ready || !this.canStartGame()) {
                if(!this.isMobile) {
                    // on desktop and tablets, add a spinner to the play button
                    $play.addClass('loading');
                }
                this.$playDiv.unbind('click');
                var watchCanStart = setInterval(function() {
                    log.debug("waiting...");
                    if(self.canStartGame()) {
                        setTimeout(function() {
                            if(!self.isMobile) {
                                $play.removeClass('loading');
                            }
                        }, 1500);
                        clearInterval(watchCanStart);
                        self.startGame(username, starting_callback);
                    }
                }, 100);
            } else {
                this.$playDiv.unbind('click');
                this.startGame(username, starting_callback);
            }      
        }
    }
    
    startGame(username: string, starting_callback?: () => void): void {
        var self = this;
        
        if(starting_callback) {
            starting_callback();
        }
        this.hideIntro(function() {
            if(!self.isDesktop) {
                // On mobile and tablet we load the map after the player has clicked
                // on the PLAY button instead of loading it in a web worker.
                self.game.loadMap();
            }
            self.start(username);
        });
    }

    start(username: string): void {
        var self = this,
            firstTimePlaying = !self.storage.hasAlreadyPlayed();
        
        if(username && !this.game.started) {
            var config = this.config;

            log.debug("Starting game with server " + config.host + ":" + config.port);
            this.game.setServerOptions(config.host, config.port, username);

            this.center();
            this.game.run(function() {
                $('body').addClass('started');
            	if(firstTimePlaying) {
            	    self.toggleInstructions();
            	}
        	});
        }
    }

    setMouseCoordinates(event: { pageX: number; pageY: number }): void {
        var gamePos = $('#container').offset()!,
            scale = this.game.renderer.getScaleFactor(),
            width = this.game.renderer.getWidth(),
            height = this.game.renderer.getHeight(),
            mouse = this.game.input.mouse;

        mouse.x = event.pageX - gamePos.left - (this.isMobile ? 0 : 5 * scale);
    	mouse.y = event.pageY - gamePos.top - (this.isMobile ? 0 : 7 * scale);

    	if(mouse.x <= 0) {
    	    mouse.x = 0;
    	} else if(mouse.x >= width) {
    	    mouse.x = width - 1;
    	}

    	if(mouse.y <= 0) {
    	    mouse.y = 0;
    	} else if(mouse.y >= height) {
    	    mouse.y = height - 1;
    	}
    }

    initHealthBar(): void {
        var scale = this.game.renderer.getScaleFactor(),
            healthMaxWidth = $("#healthbar").width()! - (12 * scale);

    	this.game.onPlayerHealthChange(function(hp: number, maxHp: number) {
    	    A11y.setHealth(hp, maxHp);
    	    var barWidth = Math.round((healthMaxWidth / maxHp) * (hp > 0 ? hp : 0));
    	    $("#hitpoints").css('width', barWidth + "px");
    	});

    	this.game.onPlayerHurt(this.blinkHealthBar.bind(this));
    }

    blinkHealthBar(): void {
        var $hitpoints = $('#hitpoints');

        $hitpoints.addClass('white');
        setTimeout(function() {
            $hitpoints.removeClass('white');
        }, 500)
    }

    toggleButton(): void {
        var name = $('#nameinput').val() as string | undefined,
            $play = $('#createcharacter .play');

        if(name && name.length > 0) {
            $play.removeClass('disabled');
            $('#character').removeClass('disabled');
        } else {
            $play.addClass('disabled');
            $('#character').addClass('disabled');
        }
    }

    hideIntro(hidden_callback: () => void): void {
        clearInterval(this.watchNameInputInterval);
        $('body').removeClass('intro');
        setTimeout(function() {
            $('body').addClass('game');
            hidden_callback();
        }, 1000);
    }

    showChat(): void {
        if(this.game.started) {
            $('#chatbox').addClass('active');
            // The box cannot take the focus until it is known to be shown.
            A11y.update();
            $('#chatinput').focus();
            $('#chatbutton').addClass('active');
        }
    }

    hideChat(): void {
        if(this.game.started) {
            var wasTyping = document.activeElement === document.getElementById('chatinput');

            $('#chatbox').removeClass('active');
            $('#chatinput').blur();
            $('#chatbutton').removeClass('active');
            if(wasTyping) {
                // Out of the chat and back to the world, where the keys walk and fight.
                $('#foreground').focus();
            }
        }
    }

    toggleInstructions(): void {
        if($('#achievements').hasClass('active')) {
    	    this.toggleAchievements();
    	    $('#achievementsbutton').removeClass('active');
    	}
        $('#instructions').toggleClass('active');
    }

    toggleAchievements(): void {
    	if($('#instructions').hasClass('active')) {
    	    this.toggleInstructions();
    	    $('#helpbutton').removeClass('active');
    	}
        this.resetPage();
        $('#achievements').toggleClass('active');
    }

    resetPage(): void {
        var self = this,
            $achievements = $('#achievements');

        if($achievements.hasClass('active')) {
            $achievements.bind(TRANSITIONEND, function() {
                $achievements.removeClass('page' + self.currentPage).addClass('page1');
                self.currentPage = 1;
                $achievements.unbind(TRANSITIONEND);
            });
        }
    }

    initEquipmentIcons(): void {
        var scale = this.game.renderer.getScaleFactor();
        var getIconPath = function(spriteName: string | null) {
                return 'img/'+ scale +'/item-' + spriteName + '.png';
            },
            weapon = this.game.player!.getWeaponName(),
            armor = this.game.player!.getSpriteName(),
            weaponPath = getIconPath(weapon),
            armorPath = getIconPath(armor);

        $('#weapon').css('background-image', 'url("' + weaponPath + '")');
        if(armor !== 'firefox') {
            $('#armor').css('background-image', 'url("' + armorPath + '")');
        }
    }

    hideWindows(): void {
        if($('#achievements').hasClass('active')) {
    	    this.toggleAchievements();
    	    $('#achievementsbutton').removeClass('active');
    	}
    	if($('#instructions').hasClass('active')) {
    	    this.toggleInstructions();
    	    $('#helpbutton').removeClass('active');
    	}
    	if($('body').hasClass('credits')) {
    	    this.closeInGameCredits();
    	}
    	if($('body').hasClass('about')) {
    	    this.closeInGameAbout();
    	}
    	// Before the game starts, these two are pages of the parchment itself.
    	if(!this.game.started) {
    	    if($('#parchment').hasClass('credits')) {
    	        this.toggleCredits();
    	    }
    	    if($('#parchment').hasClass('about')) {
    	        this.toggleAbout();
    	    }
    	}
    }

    showAchievementNotification(id: number, name: string): void {
        var $notif = $('#achievement-notification'),
            $name = $notif.find('.name'),
            $button = $('#achievementsbutton');

        $notif.removeClass().addClass('active achievement' + id);
        $name.text(name);
        if(this.game.unlockedAchievements.size === 1) {
            this.blinkInterval = setInterval(function() {
                $button.toggleClass('blink');
            }, 500);
        }
        setTimeout(function() {
            $notif.removeClass('active');
            $button.removeClass('blink');
        }, 5000);
    }

    displayUnlockedAchievement(id: number): void {
        var $achievement = $('#achievements li.achievement' + id);

        var achievement = this.game.getAchievementById(id);
        if(achievement && achievement.hidden) {
            this.setAchievementData($achievement, achievement.name, achievement.desc);
        }
        $achievement.addClass('unlocked');
    }

    unlockAchievement(id: number, name: string): void {
        this.showAchievementNotification(id, name);
        this.displayUnlockedAchievement(id);

        var nb = parseInt($('#unlocked-achievements').text());
        $('#unlocked-achievements').text(nb + 1);
    }

    initAchievementList(achievements: Record<string, AchievementInfo>): void {
        var self = this,
            $lists = $('#lists'),
            $page = $('#page-tmpl'),
            $achievement = $('#achievement-tmpl'),
            page = 0,
            count = 0,
            $p: JQuery | null = null;

        Object.values(achievements).forEach(function(achievement) {
            count++;

            var $a = $achievement.clone();
            $a.removeAttr('id');
            $a.addClass('achievement'+count);
            if(!achievement.hidden) {
                self.setAchievementData($a, achievement.name, achievement.desc);
            }
            $a.find('.twitter').attr('href', 'http://twitter.com/share?url=http%3A%2F%2Fbrowserquest.mozilla.org&text=I%20unlocked%20the%20%27'+ achievement.name +'%27%20achievement%20on%20Mozilla%27s%20%23BrowserQuest%21&related=glecollinet:Creators%20of%20BrowserQuest%2Cwhatthefranck');
            $a.show();
            $a.find('a').click(function() {
                 var url = $(this).attr('href');

                self.openPopup('twitter', url);
                return false;
            });

            if((count - 1) % 4 === 0) {
                page++;
                $p = $page.clone();
                $p.attr('id', 'page'+page);
                $p.show();
                $lists.append($p);
            }
            $p!.append($a);
        });

        $('#total-achievements').text($('#achievements').find('li').length);
    }

    initUnlockedAchievements(ids: number[]): void {
        var self = this;
        
        // The list may show those of the character played before this one.
        $('#achievements li.unlocked').removeClass('unlocked');
        ids.forEach(function(id) {
            self.displayUnlockedAchievement(id);
        });
        $('#unlocked-achievements').text(ids.length);
    }

    setAchievementData($el: JQuery, name: string, desc: string): void {
        $el.find('.achievement-name').html(name);
        $el.find('.achievement-description').html(desc);
    }

    toggleCredits(): void {
        var currentState = $('#parchment').attr('class');

        if(this.game.started) {
            $('#parchment').removeClass().addClass('credits');
            
            $('body').toggleClass('credits');
                
            if(!this.game.player) {
                $('body').toggleClass('death');
            }
            if($('body').hasClass('about')) {
                this.closeInGameAbout();
                $('#helpbutton').removeClass('active');
            }
        } else {
            if(currentState !== 'animate') {
                if(currentState === 'credits') {
                    this.animateParchment(currentState!, this.previousState!);
                } else {
        	        this.animateParchment(currentState!, 'credits');
        	        this.previousState = currentState!;
        	    }
            }
        }
    }
    
    toggleAbout(): void {
        var currentState = $('#parchment').attr('class');

        if(this.game.started) {
            $('#parchment').removeClass().addClass('about');
            $('body').toggleClass('about');
            if(!this.game.player) {
                $('body').toggleClass('death');
            }
            if($('body').hasClass('credits')) {
                this.closeInGameCredits();
            }
        } else {
            if(currentState !== 'animate') {
                if(currentState === 'about') {
                    if(localStorage && localStorage.data) {
                        this.animateParchment(currentState!, 'loadcharacter');
                    } else {
                        this.animateParchment(currentState!, 'createcharacter');
                    }
                } else {
        	        this.animateParchment(currentState!, 'about');
        	        this.previousState = currentState!;
        	    }
            }
        }
    }

    closeInGameCredits(): void {
        $('body').removeClass('credits');
        $('#parchment').removeClass('credits');
        if(!this.game.player) {
            $('body').addClass('death');
        }
    }
    
    closeInGameAbout(): void {
        $('body').removeClass('about');
        $('#parchment').removeClass('about');
        if(!this.game.player) {
            $('body').addClass('death');
        }
        $('#helpbutton').removeClass('active');
    }
    
    togglePopulationInfo(): void {
        $('#population').toggleClass('visible');
    }

    openPopup(type: 'twitter' | 'facebook', url: string | undefined): void {
        var h = $(window).height()!,
            w = $(window).width()!,
            popupHeight: number,
            popupWidth: number,
            top: number,
            left: number;

        switch(type) {
            case 'twitter':
                popupHeight = 450;
                popupWidth = 550;
                break;
            case 'facebook':
                popupHeight = 400;
                popupWidth = 580;
                break;
        }

        top = (h / 2) - (popupHeight / 2);
        left = (w / 2) - (popupWidth / 2);

    	var newwindow = window.open(url,'name','height=' + popupHeight + ',width=' + popupWidth + ',top=' + top + ',left=' + left);
    	if (newwindow && newwindow.focus) {newwindow.focus()}
    }

    /** Shows on the start screen the character this browser keeps, if it keeps one. */
    showStoredPlayer(): void {
        var player = this.storage.data.player;

        if(this.storage.data.hasAlreadyPlayed && player.name !== "") {
            $('#playername').text(player.name);
            // A character recovered from another browser has no picture until it is played here.
            if(player.image !== "") {
                $('#playerimage').attr('src', player.image).css('visibility', '');
            } else {
                $('#playerimage').removeAttr('src').css('visibility', 'hidden');
            }
        }
    }

    /**
     * Opens the recovery code screen: to show the code of the character this
     * browser keeps, or to enter the code of a character kept by another one.
     */
    showRecovery(mode: 'show' | 'enter'): void {
        var player = this.storage.data.player,
            $code = $('#recoverycode');

        $('#recovery').removeClass('show enter').addClass(mode);
        this.showRecoveryMessage('');
        if(mode === 'show') {
            $('#recovery-title').text('Your recovery code');
            $('#recovery-text').text('Enter this code in another browser to play ' + player.name
                                     + ' there. Keep it secret: whoever has it can play your character.');
            $code.val(player.token).prop('readOnly', true);
            $('#recovery-action span').text('copy the code');
            this.animateParchment('loadcharacter', 'recovery');
        } else {
            $('#recovery-title').text('Recover a character');
            $('#recovery-text').text('Enter the recovery code which the browser you played in shows for your character.');
            $code.val('').prop('readOnly', false);
            $('#recovery-action span').text('find my character');
            this.animateParchment('createcharacter', 'recovery');
        }
    }

    /** Says how it went under the recovery code. */
    private showRecoveryMessage(text: string, isError = false): void {
        $('#recovery-message').text(text).toggleClass('error', isError);
    }

    /** The button of the recovery code screen: copies the code shown, or looks for the character of the code entered. */
    submitRecovery(): void {
        var self = this,
            code = cleanCode($('#recoverycode').val() as string);

        if($('#recovery').hasClass('show')) {
            // Selected, the code can be copied by hand where the page is not allowed to
            // write to the clipboard: there is no clipboard at all on a page served without https.
            ($('#recoverycode')[0] as HTMLInputElement).select();
            (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(function() {
                self.showRecoveryMessage('Copied.');
            }, function() {
                self.showRecoveryMessage('The code is selected: copy it from here.');
            });
            return;
        }
        if(code === '' || this.isRecovering) {
            return;
        }

        this.isRecovering = true;
        this.showRecoveryMessage('Looking for your character...');
        askCharacter(this.config, code).then(function(character) {
            self.isRecovering = false;
            if(character) {
                self.storage.adoptPlayer(character.name, code, character.armor, character.weapon);
                self.showStoredPlayer();
                self.showRecoveryMessage('');
                self.animateParchment('recovery', 'loadcharacter');
            } else {
                self.showRecoveryMessage('No character has this code.', true);
            }
        }, function() {
            self.isRecovering = false;
            self.showRecoveryMessage('The server could not be reached. Try again later.', true);
        });
    }

    animateParchment(origin: string, destination: string): void {
        var self = this,
            $parchment = $('#parchment'),
            duration = 1;

        if(this.isMobile) {
            $parchment.removeClass(origin).addClass(destination);
        } else {
            if(this.isParchmentReady) {
                if(this.isTablet) {
                    duration = 0;
                }
                this.isParchmentReady = !this.isParchmentReady;
    
                $parchment.toggleClass('animate');
                $parchment.removeClass(origin);

                setTimeout(function() {
                    $('#parchment').toggleClass('animate');
                    $parchment.addClass(destination);
                }, duration * 1000);
    
                setTimeout(function() {
                    self.isParchmentReady = !self.isParchmentReady;
                }, duration * 1000);
    	    }
        }
    }

    animateMessages(): void {
        var $messages = $('#notifications div');

        $messages.addClass('top');
    }

    resetMessagesPosition(): void {
        var message = $('#message2').text();

        $('#notifications div').removeClass('top');
        $('#message2').text('');
        $('#message1').text(message);
    }

    showMessage(message: string): void {
        var $wrapper = $('#notifications div'),
            $message = $('#notifications #message2');

        this.animateMessages();
        $message.text(message);
        if(this.messageTimer) {
            this.resetMessageTimer();
        }

        this.messageTimer = setTimeout(function() {
                $wrapper.addClass('top');
        }, 5000);
    }

    resetMessageTimer(): void {
        clearTimeout(this.messageTimer);
    }
    
    resizeUi(): void {
        if(this.game) {
            if(this.game.started) {
                this.game.resize();
                this.initHealthBar();
                this.game.updateBars();
            } else {
                var newScale = this.game.renderer.getScaleFactor();
                this.game.renderer.rescale(newScale);
            }
        } 
    }
}

export default App;
