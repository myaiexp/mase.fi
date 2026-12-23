// @vitest-environment jsdom
// <base-dropdown> keyboard navigation: Tab close, arrow focus movement and wrapping
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createDropdown, getTrigger, menuOf } from './dropdown-test-helpers.js';
import { $, $$, press } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./dropdown.js');
});

describe('base-dropdown keyboard', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  // Tab leaves the focused item for the next real tab stop. The menu must close
  // with it, and the key must not be swallowed or focus never moves. Shift+Tab
  // is the same key in the other direction.
  it.each([false, true])('Tab on the focused item closes the menu (shiftKey=%s)', (shiftKey) => {
    const el = createDropdown({
      items: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
    });
    getTrigger(el).click();
    expect(el.isOpen).toBe(true);

    const item = $('base-dropdown-item', el);
    expect(document.activeElement).toBe(item);
    const tab = press(item, 'Tab', { shiftKey });

    expect(el.isOpen).toBe(false);
    expect(menuOf(el).hidden).toBe(true);
    expect(tab.defaultPrevented).toBe(false);
  });

  it.each(['ArrowDown', 'ArrowUp', 'Enter'])('%s on an item is cancelled, so the page does not scroll', (key) => {
    const el = createDropdown({ items: [{ value: 'a' }, { value: 'b' }] });
    getTrigger(el).click();
    expect(press($('base-dropdown-item', el), key).defaultPrevented).toBe(true);
  });

  it('a key the menu does not use is left to the browser', () => {
    const el = createDropdown({ items: [{ value: 'a' }, { value: 'b' }] });
    getTrigger(el).click();
    expect(press($('base-dropdown-item', el), 'a').defaultPrevented).toBe(false);
  });

  it('ArrowDown moves focus to next item', () => {
    const el = createDropdown({
      items: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    });
    getTrigger(el).click();

    const items = $$('base-dropdown-item', el);
    expect(document.activeElement).toBe(items[0]);

    press(items[0], 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);
  });

  it('ArrowUp moves focus to previous item', () => {
    const el = createDropdown({
      items: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    });
    getTrigger(el).click();

    const items = $$('base-dropdown-item', el);
    items[1].focus();
    press(items[1], 'ArrowUp');
    expect(document.activeElement).toBe(items[0]);
  });

  it('ArrowDown wraps from the last item to the first', () => {
    const el = createDropdown({
      items: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    });
    getTrigger(el).click();

    const items = $$('base-dropdown-item', el);
    items[1].focus();
    press(items[1], 'ArrowDown');
    expect(document.activeElement).toBe(items[0]);
  });

  it('ArrowUp wraps from the first item to the last', () => {
    const el = createDropdown({
      items: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    });
    getTrigger(el).click();

    const items = $$('base-dropdown-item', el);
    expect(document.activeElement).toBe(items[0]);
    press(items[0], 'ArrowUp');
    expect(document.activeElement).toBe(items[1]);
  });

  it('arrow nav skips disabled items when wrapping', () => {
    const el = createDropdown({
      items: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B', disabled: true },
        { value: 'c', label: 'C' },
      ],
    });
    getTrigger(el).click();

    const items = $$('base-dropdown-item', el);
    // Enabled set is [A, C] — ArrowDown from A skips the disabled B.
    press(items[0], 'ArrowDown');
    expect(document.activeElement).toBe(items[2]);
    // ...and wraps from C back to A rather than stopping at the end.
    press(items[2], 'ArrowDown');
    expect(document.activeElement).toBe(items[0]);
  });
});
