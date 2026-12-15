/**
 * Keyboard and screen-reader access to the menus.
 *
 * The page is drawn with sprites: its buttons are plain elements with a
 * background, and its panels are faded in and out rather than removed. This
 * module makes the first ones behave as buttons for the keyboard, keeps the
 * second ones out of reach while they cannot be seen, and tells assistive
 * technology about the state of both. The game world itself, drawn on a
 * canvas, has its own keys: see keyboard.ts.
 */

/** Elements which are faded out, not removed, when they are not shown. */
const FADED = '#container, #parchment, #parchment article, #instructions, #achievements, #population';
/** Buttons which stay pressed while what they show is open, or on. */
const TOGGLES = '.barbutton';
/** What a class change on one of these can show or hide. */
const WATCHED = 'body, #parchment, #instructions, #achievements, #population, #chatbox, .barbutton, .play';

/**
 * Whether the element cannot be seen, or is on its way to that. An element
 * which is fading is taken for what it will be at the end: a panel can be used
 * as soon as it starts to appear, and no longer once it starts to go.
 */
function isFadedOut(element: Element): boolean {
    const style = getComputedStyle(element);

    if(style.display === 'none' || style.visibility === 'hidden') {
        return true;
    }

    const fade = element.getAnimations().find((animation) =>
        animation instanceof CSSTransition && animation.transitionProperty === 'opacity');
    const keyframes = fade && fade.effect instanceof KeyframeEffect ? fade.effect.getKeyframes() : [];
    const last = keyframes[keyframes.length - 1];

    return Number(last ? last.opacity : style.opacity) === 0;
}

/**
 * Brings what assistive technology is told in line with what the page shows.
 * A panel which cannot be seen is made inert: out of the tab order, and not
 * read out.
 */
export function update(): void {
    for(const element of document.querySelectorAll<HTMLElement>(FADED)) {
        element.inert = isFadedOut(element);
    }

    // The chat box slides behind the bar instead of fading.
    const chatbox = document.getElementById('chatbox');

    if(chatbox) {
        chatbox.inert = !chatbox.classList.contains('active');
    }

    for(const button of document.querySelectorAll(TOGGLES)) {
        button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    }
    for(const play of document.querySelectorAll('.play')) {
        play.querySelector('[role=button]')?.setAttribute('aria-disabled', String(play.classList.contains('disabled')));
    }
}

/** Tells assistive technology how much health is left. */
export function setHealth(hitPoints: number, maxHitPoints: number): void {
    const bar = document.getElementById('healthbar');

    if(bar) {
        bar.setAttribute('aria-valuemax', String(maxHitPoints));
        bar.setAttribute('aria-valuenow', String(Math.max(0, hitPoints)));
    }
}

export function init(): void {
    // Enter and Space press the buttons which are not <button> elements, as they would press those.
    // This comes before the handlers of the game, for which Enter opens the chat.
    document.addEventListener('keydown', (event) => {
        const target = event.target;

        if(!(target instanceof HTMLElement) || (event.key !== 'Enter' && event.key !== ' ')) {
            return;
        }
        if(target.matches('[role=button]')) {
            event.preventDefault();
            event.stopPropagation();
            if(target.getAttribute('aria-disabled') !== 'true' && !event.repeat) {
                target.click();
            }
        } else if(target.matches('a[href]') && event.key === 'Enter') {
            // Enter follows a link: this is not for the game.
            event.stopPropagation();
        }
    }, true);

    // The panels are shown and hidden by classes, in many places: watching the
    // classes covers them all. A fade which ends changes what can be seen too.
    const observer = new MutationObserver(update);

    for(const element of document.querySelectorAll(WATCHED)) {
        observer.observe(element, { attributes: true, attributeFilter: ['class'] });
    }
    document.addEventListener('transitionend', update);
    document.addEventListener('transitioncancel', update);

    update();
}
