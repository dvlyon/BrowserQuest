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

/** The controls pressed last, the latest first: where the focus goes back to when what they opened closes. */
let pressed: HTMLElement[] = [];
const PRESSED_KEPT = 6;

/** What gets the focus on a screen of the start page, by order of preference: never the button which deletes. */
const FIRST_FOCUS = ['input:not([readonly])', '#cancel [role=button]', '.play [role=button]', '[role=button]'];

function canTakeFocus(element: HTMLElement): boolean {
    return element.isConnected && !element.closest('[inert]') && element.getClientRects().length > 0
        && getComputedStyle(element).visibility !== 'hidden';
}

/** Panels which open over what is there, and close to leave it as it was. */
const POPUPS = '#about, #credits, #instructions, #achievements, #population';

/** The element which had the focus when it could no longer be seen, while nothing can take it yet. */
let orphan: HTMLElement | null = null;

/**
 * Where the focus goes when the element which had it can no longer be seen,
 * or null when it is too early to tell. Left alone, the browser drops it on
 * the page itself, and the next Tab starts again from the top.
 */
function focusAfter(lost: HTMLElement): HTMLElement | null {
    const world = document.getElementById('foreground');
    const canPlay = world !== null && canTakeFocus(world);
    // The screen of the start page which is shown: none while one is replacing another.
    const screen = [...document.querySelectorAll<HTMLElement>('#parchment article')].find((article) => !article.inert);
    const wasPressed = (within?: HTMLElement): HTMLElement | undefined => pressed.find((element) =>
        element !== lost && canTakeFocus(element) && (!within || within.contains(element)));

    if(lost.closest('#parchment') && !screen && !canPlay) {
        return null;
    }

    if(lost.closest(POPUPS)) {
        // Back to what opened the panel which closed.
        const opener = wasPressed();

        if(opener) {
            return opener;
        }
    } else if(screen) {
        // One screen replaced another: to what led away from it, when coming back to it...
        const known = wasPressed(screen);

        if(known) {
            return known;
        }
        // ...and to where it starts, when new to it.
        for(const selector of FIRST_FOCUS) {
            const first = [...screen.querySelectorAll<HTMLElement>(selector)].find(canTakeFocus);

            if(first) {
                return first;
            }
        }
    }
    return canPlay ? world : null;
}

/**
 * Brings what assistive technology is told in line with what the page shows.
 * A panel which cannot be seen is made inert: out of the tab order, and not
 * read out. The focus does not stay behind in it.
 */
export function update(): void {
    // Read before anything is made inert: the browser takes the focus away from what is.
    const focused = document.activeElement;

    for(const element of document.querySelectorAll<HTMLElement>(FADED)) {
        element.inert = isFadedOut(element);
    }

    // The chat box slides behind the bar instead of fading.
    const chatbox = document.getElementById('chatbox');

    if(chatbox) {
        chatbox.inert = !chatbox.classList.contains('active');
    }

    if(focused instanceof HTMLElement && focused !== document.body && focused.closest('[inert]')) {
        orphan = focused;
    } else if(focused !== document.body) {
        // The focus is somewhere it can be: nothing is owed.
        orphan = null;
    }
    if(orphan) {
        const next = focusAfter(orphan);

        if(next) {
            orphan = null;
            next.focus();
        }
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

    // Pressed with the keyboard or the mouse, a control ends up clicked.
    document.addEventListener('click', (event) => {
        const control = event.target instanceof Element
            ? event.target.closest<HTMLElement>('[role=button], a[href], input, button')
            : null;

        if(control) {
            pressed = [control, ...pressed.filter((element) => element !== control)].slice(0, PRESSED_KEPT);
        }
    }, true);

    // A press somewhere else says where the player wants to be: the focus is no longer owed.
    document.addEventListener('pointerdown', () => {
        orphan = null;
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
