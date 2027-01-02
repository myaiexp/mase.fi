// @vitest-environment jsdom
// Command input key sequences: leftover slash→help, Tab-complete, global
// shortcuts, Escape, and autocomplete choose (Enter/click channel navigation).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setupDom, setChannels, ch, type, items, cc, feedRow } from './command-test-helpers.js';
import { appData } from './data-test-helpers.js';
import { $, byId, press, trackWindowListeners } from './dom-test-helpers.js';

vi.mock('./registry.js', () => ({
  getChannels: vi.fn(() => []),
  chAccent: vi.fn(() => 'oklch(0.620 0.140 78.0)'),
}));
vi.mock('./channels.js', () => ({
  navigate: vi.fn(),
}));
vi.mock('./data.js', () => ({
  entriesFor: vi.fn(() => []),
}));

/** @type {typeof import('./command.js')} */
let command;
/** @type {typeof import('./registry.js')} */
let registry;
/** @type {typeof import('./channels.js')} */
let channels;
/** @type {() => void} */
let detach;

const input = () => /** @type {HTMLInputElement} */ (byId('cmd-input'));

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  setupDom();
  detach = trackWindowListeners();
  registry = await import('./registry.js');
  channels = await import('./channels.js');
  command = await import('./command.js');
  setChannels(registry, [ch('home'), ch('explorer', 'file explorer'), ch('activity')]);
  command.initCommand(appData());
});

afterEach(() => {
  detach();
  vi.useRealTimers();
});

// ---- autocomplete choose (channel navigation) ----------------------------

describe('autocomplete choose', () => {
  it('Enter navigates to the top-ranked match and clears the input', () => {
    const el = type('/exp');
    press(el, 'Enter');
    expect(channels.navigate).toHaveBeenCalledWith('explorer');
    expect(el.value).toBe('');
  });

  it('a new query drops the ArrowDown highlight: Enter takes the new top match', () => {
    const el = type('/'); // home, explorer, activity in registry order
    press(el, 'ArrowDown'); // highlight → explorer (row 1)
    type('/e'); // explorer (prefix) ranks above home; a stale row 1 would be home
    expect(items()[0].dataset.ch).toBe('explorer');
    expect(items()[0].classList.contains('selected')).toBe(true);
    press(el, 'Enter');
    expect(channels.navigate).toHaveBeenCalledWith('explorer');
  });

  it('clicking a hovered item navigates to that channel', () => {
    type('/o'); // matches home + explorer (both contain "o"), in registry order
    const list = items();
    expect(list.map((el) => el.dataset.ch)).toEqual(['home', 'explorer']);
    list[1].dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); // selection.idx → 1
    list[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(channels.navigate).toHaveBeenCalledWith('explorer');
  });
});

describe('slash then help (leftover matches must not hijack Enter/Tab)', () => {
  it('type /exp then ? : Enter does not navigate and the popup stays help/note', () => {
    type('/exp');
    expect(cc().hidden).toBe(false);
    expect(cc().querySelector('[data-ch="explorer"]')).toBeTruthy();

    const el = type('?');
    expect(cc().getAttribute('role')).toBe('note');
    expect(cc().hidden).toBe(false);

    press(el, 'Enter');
    expect(channels.navigate).not.toHaveBeenCalled();
    expect(cc().getAttribute('role')).toBe('note');
    expect(el.value).toBe('?');
  });

  it('type /exp then ? : Tab does not rewrite the value back to a slash match', () => {
    type('/exp');
    const el = type('?');
    press(el, 'Tab');
    expect(el.value).toBe('?');
    expect(cc().getAttribute('role')).toBe('note');
    expect(channels.navigate).not.toHaveBeenCalled();
  });

  it('type /exp then empty then ? : Enter still does not navigate', () => {
    type('/exp');
    type('');
    const el = type('?');
    press(el, 'Enter');
    expect(channels.navigate).not.toHaveBeenCalled();
    expect(cc().getAttribute('role')).toBe('note');
  });
});

describe('Tab-complete', () => {
  it('Tab rewrites the input to "/" plus the highlighted row token', () => {
    const el = type('/exp');
    press(el, 'Tab');
    expect(el.value).toBe('/explorer');
    expect(cc().hidden).toBe(false);
    expect(cc().querySelector('[data-ch="explorer"]')).toBeTruthy();
  });

  it('Tab completes the ArrowDown-highlighted row, not always the first', () => {
    const el = type('/o'); // home + explorer (both contain "o")
    press(el, 'ArrowDown');
    press(el, 'Tab');
    expect(el.value).toBe('/explorer');
    expect(cc().querySelector('[data-ch="home"]')).toBeNull(); // the list follows the new query
  });
});

// Unprevented, the browser would also move the caret (arrows) or focus (Tab).
describe('popup keys and the browser default', () => {
  it.each(['ArrowDown', 'ArrowUp', 'Tab', 'Enter'])('%s is cancelled while the popup is open', (key) => {
    const el = type('/');
    expect(press(el, key).defaultPrevented).toBe(true);
  });

  it('a character typed while the popup is open is not cancelled', () => {
    expect(press(type('/'), 'e').defaultPrevented).toBe(false);
  });

  it.each(['ArrowDown', 'ArrowUp', 'Tab', 'Enter'])('%s is left to the browser while the popup is closed', (key) => {
    const el = type('wander');
    expect(cc().hidden).toBe(true);
    expect(press(el, key).defaultPrevented).toBe(false);
  });
});

describe('arrow highlight', () => {
  it('ArrowUp from the first row wraps to the last row', () => {
    const el = type('/'); // home, explorer, activity
    expect(el.getAttribute('aria-activedescendant')).toBe('cc-opt-0');
    press(el, 'ArrowUp');
    expect(el.getAttribute('aria-activedescendant')).toBe('cc-opt-2');
    expect(items()[2].classList.contains('selected')).toBe(true);
    press(el, 'Enter');
    expect(channels.navigate).toHaveBeenCalledWith('activity');
  });
});

describe('global shortcuts (window keydown, non-input target)', () => {
  // The handler writes the character itself; an uncancelled key would type it a second
  // time into the input it just focused.
  it('"/" focuses the command input in slash mode', () => {
    expect(press(document.body, '/').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe('/');
    expect(byId('cmd').classList.contains('mode-slash')).toBe(true);
    expect(cc().hidden).toBe(false);
  });

  it('"?" focuses the command input in help mode', () => {
    expect(press(document.body, '?').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe('?');
    expect(byId('cmd').classList.contains('mode-help')).toBe(true);
    expect(cc().getAttribute('role')).toBe('note');
  });

  it('g then h navigates home', () => {
    press(document.body, 'g');
    press(document.body, 'h');
    expect(channels.navigate).toHaveBeenCalledWith('home');
  });

  it('g then a navigates activity', () => {
    press(document.body, 'g');
    press(document.body, 'a');
    expect(channels.navigate).toHaveBeenCalledWith('activity');
  });

  it('the g leader expires after 900ms: a late h does not navigate', () => {
    vi.useFakeTimers();
    press(document.body, 'g');
    vi.advanceTimersByTime(901);
    press(document.body, 'h');
    expect(channels.navigate).not.toHaveBeenCalled();
  });

  // The first g's timer must not cancel a window the second g restarted.
  it('a second g restarts the 900ms window: h 200ms later still navigates home', () => {
    vi.useFakeTimers();
    press(document.body, 'g');
    vi.advanceTimersByTime(800);
    press(document.body, 'g');
    vi.advanceTimersByTime(200);
    press(document.body, 'h');
    expect(channels.navigate).toHaveBeenCalledWith('home');
  });

  // Ctrl+A, Ctrl+G and Cmd+/ belong to the browser.
  it.each(['ctrlKey', 'metaKey', 'altKey'])('a key held with %s is not a shortcut', (mod) => {
    for (const key of ['/', '?']) {
      expect(press(document.body, key, { [mod]: true }).defaultPrevented).toBe(false);
      expect(input().value).toBe('');
    }
    press(document.body, 'g', { [mod]: true });
    press(document.body, 'a'); // the modified g armed nothing
    press(document.body, 'g');
    press(document.body, 'a', { [mod]: true });
    expect(channels.navigate).not.toHaveBeenCalled();
  });

  it('g then h typed into a textarea neither navigates nor steals focus', () => {
    const area = document.createElement('textarea');
    document.body.appendChild(area);
    area.focus();
    press(area, 'g');
    press(area, 'h');
    press(area, '/');
    expect(channels.navigate).not.toHaveBeenCalled();
    expect(input().value).toBe('');
    expect(document.activeElement).toBe(area);
  });

  it('h without a preceding g does not navigate', () => {
    press(document.body, 'h');
    expect(channels.navigate).not.toHaveBeenCalled();
  });

  it('does not steal "/" when another input is focused', () => {
    const other = document.createElement('input');
    document.body.appendChild(other);
    expect(press(other, '/').defaultPrevented).toBe(false); // it still types there
    expect(input().value).toBe('');
    expect(document.activeElement).not.toBe(input());
  });
});

/** @param {string} text */
function addRow(text) {
  const row = feedRow(text, text);
  byId('feed').appendChild(row);
  return row;
}

describe('Escape', () => {
  it('clears an active search: empty value, no marks or dimming, input blurred', () => {
    const hit = addRow('shipped the wander rename');
    const miss = addRow('fixed a typo');
    input().focus();
    const el = type('wander');
    // Precondition: the search really marked and dimmed, so the clear is observable.
    expect(hit.querySelector('mark')?.textContent).toBe('wander');
    expect(miss.classList.contains('search-dim')).toBe(true);
    expect(document.activeElement).toBe(el);

    press(el, 'Escape');
    expect(el.value).toBe('');
    expect(document.querySelector('#feed mark')).toBeNull();
    expect(document.querySelector('#feed .search-dim')).toBeNull();
    expect($('.msg', hit).textContent).toBe('shipped the wander rename');
    expect(byId('cmd').classList.contains('mode-search')).toBe(false);
    expect(byId('cmd-hint').textContent).toBe('');
    expect(document.activeElement).not.toBe(el);
  });

  it('cancels an open "/" popup: listbox collapsed, nothing navigated, input blurred', () => {
    input().focus();
    const el = type('/exp');
    expect(cc().hidden).toBe(false);
    expect(el.getAttribute('aria-expanded')).toBe('true');

    press(el, 'Escape');
    expect(el.value).toBe('');
    expect(cc().hidden).toBe(true);
    expect(cc().children.length).toBe(0);
    expect(cc().getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-expanded')).toBe('false');
    expect(el.hasAttribute('aria-activedescendant')).toBe(false);
    expect(byId('cmd').classList.contains('mode-slash')).toBe(false);
    expect(channels.navigate).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(el);

    // The stale "/exp" matches are gone: Enter after Escape must not jump.
    press(el, 'Enter');
    expect(channels.navigate).not.toHaveBeenCalled();
  });
});
