
import log from './lib/log.ts';
import Area from './area.ts';
import type Game from './game.ts';
import type { GridPositioned } from './camera.ts';

/** An audio element, with the state the audio manager keeps on it. */
export interface Sound extends HTMLAudioElement {
    /** Obsolete, non standard attribute. */
    autobuffer?: boolean;
    /** Interval of the fade out or fade in in progress, if any. */
    fadingOut?: ReturnType<typeof setInterval> | null;
    fadingIn?: ReturnType<typeof setInterval> | null;
}

export interface Music {
    /** null when the music file is not loaded. */
    sound: Sound | null;
    name: string;
}

export type MusicArea = Area & { musicName: string };

export default class AudioManager {
    enabled: boolean;
    extension: string;
    /** The channels of each sound and music by name; null when the file could not be loaded. */
    sounds: Record<string, Sound[] | null>;
    game: Game;
    currentMusic: Music | null;
    areas: MusicArea[];
    musicNames: string[];
    soundNames: string[];

    constructor(game: Game) {
        const self = this;

        this.enabled = true;
        this.extension = "mp3";
        this.sounds = {};
        this.game = game;
        this.currentMusic = null;
        this.areas = [];
        this.musicNames = ["village", "beach", "forest", "cave", "desert", "lavaland", "boss"];
        this.soundNames = ["loot", "hit1", "hit2", "hurt", "heal", "chat", "revive", "death", "firefox", "achievement", "kill1", "kill2", "noloot", "teleport", "chest", "npc", "npc-end"];

        const loadSoundFiles = function() {
            let counter = self.soundNames.length;
            log.info("Loading sound files...");
            self.soundNames.forEach(function(name) { self.loadSound(name, function() {
                    counter -= 1;
                    if(counter === 0) {
                        loadMusicFiles();
                    }
                });
            });
        };

        const loadMusicFiles = function() {
            if(!self.game.renderer.mobile) { // disable music on mobile devices
                log.info("Loading music files...");
                // Load the village music first, as players always start here
                self.loadMusic(self.musicNames.shift()!, function() {
                    // Then, load all the other music files
                    self.musicNames.forEach(function(name) {
                        self.loadMusic(name);
                    });
                });
            }
        };

        loadSoundFiles();
    }

    toggle(): void {
        if(this.enabled) {
            this.enabled = false;

            if(this.currentMusic) {
                this.resetMusic(this.currentMusic);
            }
        } else {
            this.enabled = true;

            if(this.currentMusic) {
                this.currentMusic = null;
            }
            this.updateMusic();
        }
    }

    load(basePath: string, name: string, loaded_callback: (() => void) | undefined, channels: number): void {
        const path = basePath + name + "." + this.extension,
            sound: Sound = document.createElement('audio'),
            self = this;

        sound.addEventListener('canplaythrough', function onCanPlayThrough(e) {
            this.removeEventListener('canplaythrough', onCanPlayThrough, false);
            log.debug(path + " is ready to play.");
            if(loaded_callback) {
                loaded_callback();
            }
        }, false);
        sound.addEventListener('error', function (e) {
            // Missing audio files (e.g. the music, which is not part of the repository)
            // must never be fatal: the sound is simply disabled.
            log.info(path +" could not be loaded.");
            self.sounds[name] = null;
        }, false);

        sound.preload = "auto";
        sound.autobuffer = true;
        sound.src = path;
        sound.load();

        this.sounds[name] = [sound];
        for(let i = 0; i < channels - 1; i++) {
            self.sounds[name]!.push(sound.cloneNode(true) as Sound);
        }
    }

    loadSound(name: string, handleLoaded?: () => void): void {
        this.load("audio/sounds/", name, handleLoaded, 4);
    }

    loadMusic(name: string, handleLoaded?: () => void): void {
        const self = this;

        this.load("audio/music/", name, handleLoaded, 1);
        const music = this.sounds[name]![0];
        music.loop = true;
        music.addEventListener('ended', function() { self.play(music) }, false);
    }

    /**
     * Starts playback of an audio element. Browsers may refuse to play (autoplay policy)
     * or abort playback (e.g. pause() called while loading): this is never an error for the game.
     */
    play(sound: HTMLAudioElement): void {
        const promise = sound.play();

        if(promise && promise.catch) {
            promise.catch(function(e: unknown) {
                log.debug("Audio playback prevented: " + e);
            });
        }
    }

    getSound(name: string): Sound | null {
        const sounds = this.sounds[name];
        if(!sounds) {
            return null;
        }
        let sound = sounds.find(function(sound) {
            return sound.ended || sound.paused;
        });
        if(sound && sound.ended) {
            sound.currentTime = 0;
        } else {
            sound = sounds[0];
        }
        return sound;
    }

    playSound(name: string): void {
        const sound = this.enabled && this.getSound(name);
        if(sound) {
            this.play(sound);
        }
    }

    addArea(x: number, y: number, width: number, height: number, musicName: string): void {
        const area = new Area(x, y, width, height) as MusicArea;
        area.musicName = musicName;
        this.areas.push(area);
    }

    getSurroundingMusic(entity: GridPositioned | null | undefined): Music | null {
        let music: Music | null = null;
        const area = this.areas.find(function(area) {
                return area.contains(entity);
            });

        if(area) {
            music = { sound: this.getSound(area.musicName), name: area.musicName };
        }
        return music;
    }

    updateMusic(): void {
        if(this.enabled) {
            const music = this.getSurroundingMusic(this.game.player);

            if(music) {
                if(!this.isCurrentMusic(music)) {
                    if(this.currentMusic) {
                        this.fadeOutCurrentMusic();
                    }
                    this.playMusic(music);
                }
            } else {
                this.fadeOutCurrentMusic();
            }
        }
    }

    isCurrentMusic(music: Music): boolean | null {
        return this.currentMusic && (music.name === this.currentMusic.name);
    }

    playMusic(music: Music | null): void {
        if(this.enabled && music && music.sound) {
            if(music.sound.fadingOut) {
                this.fadeInMusic(music);
            } else {
                music.sound.volume = 1;
                this.play(music.sound);
            }
            this.currentMusic = music;
        }
    }

    resetMusic(music: Music | null): void {
        if(music && music.sound && music.sound.readyState > 0) {
            music.sound.pause();
            music.sound.currentTime = 0;
        }
    }

    // The fading methods below are only given music which is or was playing: its sound is loaded.

    fadeOutMusic(music: Music | null, ended_callback: (music: Music) => void): void {
        const self = this;
        if(music && !music.sound!.fadingOut) {
            this.clearFadeIn(music);
            music.sound!.fadingOut = setInterval(function() {
                const step = 0.02,
                    volume = music.sound!.volume - step;

                if(self.enabled && volume >= step) {
                    music.sound!.volume = volume;
                } else {
                    music.sound!.volume = 0;
                    self.clearFadeOut(music);
                    ended_callback(music);
                }
            }, 50);
        }
    }

    fadeInMusic(music: Music | null): void {
        const self = this;
        if(music && !music.sound!.fadingIn) {
            this.clearFadeOut(music);
            music.sound!.fadingIn = setInterval(function() {
                const step = 0.01,
                    volume = music.sound!.volume + step;

                if(self.enabled && volume < 1 - step) {
                    music.sound!.volume = volume;
                } else {
                    music.sound!.volume = 1;
                    self.clearFadeIn(music);
                }
            }, 30);
        }
    }

    clearFadeOut(music: Music): void {
        if(music.sound!.fadingOut) {
            clearInterval(music.sound!.fadingOut);
            music.sound!.fadingOut = null;
        }
    }

    clearFadeIn(music: Music): void {
        if(music.sound!.fadingIn) {
            clearInterval(music.sound!.fadingIn);
            music.sound!.fadingIn = null;
        }
    }

    fadeOutCurrentMusic(): void {
        const self = this;
        if(this.currentMusic) {
            this.fadeOutMusic(this.currentMusic, function(music) {
                self.resetMusic(music);
            });
            this.currentMusic = null;
        }
    }
}
