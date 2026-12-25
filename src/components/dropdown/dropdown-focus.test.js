// @vitest-environment jsdom
// Where focus goes when <base-dropdown> closes: back to the trigger if it was in the menu,
// otherwise nowhere.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createDropdown, getTrigger, collectSelects } from './dropdown-test-helpers.js';
import { $, nextTask, press } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./dropdown.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

function openDropdown() {
  const el = createDropdown({ items: [{ value: 'a' }, { value: 'b' }] });
  getTrigger(el).click();
  const item = $('base-dropdown-item', el);
  expect(document.activeElement).toBe(item);
  return { el, item, trigger: getTrigger(el) };
}

function pageInput() {
  const input = document.createElement('input');
  document.body.append(input);
  return input;
}

describe('base-dropdown closing with focus in the menu', () => {
  /** @typedef {ReturnType<typeof openDropdown>} Opened */
  /** @type {Array<[string, (opened: Opened) => void]>} */
  const WAYS = [
    ['Escape', ({ item }) => { press(item, 'Escape'); }],
    ['Enter', ({ item }) => { press(item, 'Enter'); }],
    ['an item click', ({ item }) => { item.click(); }],
    ['close()', ({ el }) => { el.close(); }],
  ];

  it.each(WAYS)('%s puts focus on the trigger', (_way, close) => {
    const opened = openDropdown();
    close(opened);
    expect(opened.el.isOpen).toBe(false);
    expect(document.activeElement).toBe(opened.trigger);
  });

  it('puts focus on the trigger inside another component\'s shadow root', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const el = createDropdown({ items: [{ value: 'a' }] });
    root.append(el);
    el.open();
    press($('base-dropdown-item', el), 'Escape');
    expect(root.activeElement).toBe(getTrigger(el));
  });

  // Focusing the trigger first would make Shift+Tab skip it.
  it.each([false, true])('Tab leaves focus for the browser to move (shiftKey=%s)', (shiftKey) => {
    const { el, item, trigger } = openDropdown();
    press(item, 'Tab', { shiftKey });
    expect(el.isOpen).toBe(false);
    expect(document.activeElement).not.toBe(trigger);
  });

  // The trigger has focus after a choice, so a held Enter presses it and reopens the menu.
  it('a held Enter does not choose again', () => {
    const { el, item } = openDropdown();
    const selects = collectSelects(el);
    expect(press(item, 'Enter', { repeat: true }).defaultPrevented).toBe(true);
    expect(selects).toEqual([]);
    expect(el.isOpen).toBe(true);
  });
});

describe('base-dropdown closing with focus elsewhere', () => {
  it('an outside click keeps the focus it moved', async () => {
    const { el } = openDropdown();
    const input = pageInput();
    await nextTask(); // the outside-click listener attaches in the next task
    input.focus();
    input.click();
    expect(el.isOpen).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  it('a select handler that moves focus keeps it', () => {
    const { el, item } = openDropdown();
    const input = pageInput();
    el.addEventListener('select', () => input.focus());
    press(item, 'Enter');
    expect(el.isOpen).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  // A native showModal() records the focused element to refocus when its dialog closes:
  // that has to be the trigger, not an item about to be hidden.
  it.each(['click', 'Enter'])('a select handler finds the menu closed and focus on the trigger (%s)', (way) => {
    const { el, item, trigger } = openDropdown();
    /** @type {unknown[]} */
    const seen = [];
    el.addEventListener('select', () => seen.push(el.isOpen, document.activeElement));
    if (way === 'click') item.click();
    else press(item, 'Enter');
    expect(seen).toEqual([false, trigger]);
  });

  it('a select handler can open the menu again', () => {
    const { el, item } = openDropdown();
    el.addEventListener('select', () => el.open(), { once: true });
    press(item, 'Enter');
    expect(el.isOpen).toBe(true);
    expect(document.activeElement).toBe(item);
  });

  it('close() on a menu that is not open leaves focus alone', () => {
    const el = createDropdown({ items: [{ value: 'a' }] });
    const input = pageInput();
    input.focus();
    el.close();
    expect(document.activeElement).toBe(input);
  });
});
