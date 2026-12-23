// @vitest-environment jsdom
// <base-select> highlight: where it starts on open, and the menu scrolling to keep it in view
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createSelect, getMenu, getOptions, getTrigger, insertText, visibleLabels } from './select-test-helpers.js';

beforeAll(async () => {
  await import('./select.js');
});

afterEach(() => { document.body.innerHTML = ''; });

const ABC = [{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }, { value: 'c', label: 'Cherry' }];

/** @param {HTMLElement} el @param {string} key */
function press(el, key) {
  getTrigger(el).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** @param {HTMLElement} el */
function activeLabels(el) {
  return getOptions(el).filter((o) => o.classList.contains('active')).map((o) => o.dataset.label);
}

describe('base-select highlight on open', () => {
  it('Enter right after a keyboard open keeps the current value', () => {
    const el = createSelect({ value: 'c', options: ABC });
    press(el, 'ArrowDown');
    expect(activeLabels(el)).toEqual(['Cherry']);
    press(el, 'Enter');
    expect(el.value).toBe('c');
    expect(el.isOpen).toBe(false);
  });

  it('Enter right after focusing a searchable select keeps the current value', () => {
    const el = createSelect({ searchable: true, value: 'c', options: ABC });
    getTrigger(el).dispatchEvent(new Event('focus'));
    expect(el.isOpen).toBe(true);
    press(el, 'Enter');
    expect(el.value).toBe('c');
    expect(getTrigger(el).value).toBe('Cherry');
  });

  it('arrows step from the current option, counting enabled options only', () => {
    const el = createSelect({ value: 'b', options: [{ value: 'x', label: 'X', disabled: true }, ...ABC] });
    el.open();
    press(el, 'ArrowDown');
    expect(activeLabels(el)).toEqual(['Cherry']);
  });

  it.each([
    { why: 'matches no option', value: 'gone', options: ABC },
    { why: 'is a disabled option', value: 'c', options: [ABC[0], ABC[1], { ...ABC[2], disabled: true }] },
  ])('starts on the first enabled option when the value $why', ({ value, options }) => {
    const el = createSelect({ value, options });
    el.open();
    expect(activeLabels(el)).toEqual(['Apple']);
  });

  it('typing a query moves the highlight to the first match, not the current option', () => {
    const el = createSelect({ searchable: true, value: 'c', options: ABC });
    el.open();
    insertText(getTrigger(el), 'e'); // Apple, Cherry
    expect(visibleLabels(el)).toEqual(['Apple', 'Cherry']);
    expect(activeLabels(el)).toEqual(['Apple']);
  });

  it('a second open() leaves the highlight where the user moved it', () => {
    const el = createSelect({ value: 'c', options: ABC });
    el.open();
    press(el, 'ArrowUp');
    el.open();
    expect(activeLabels(el)).toEqual(['Banana']);
  });
});

describe('base-select keeps the highlight in view', () => {
  const ROW = 25;
  const VIEW = 200; // the menu's max-height: eight rows

  /**
   * jsdom has no layout, so give the menu and its rows the geometry a browser would.
   * @param {{ value?: string, searchable?: boolean }} [spec]
   */
  function tallSelect(spec = {}) {
    const options = Array.from({ length: 20 }, (_, i) => ({ value: `v${i}`, label: i === 15 ? 'Zulu' : `Row ${i}` }));
    const el = createSelect({ ...spec, options });
    Object.defineProperty(getMenu(el), 'clientHeight', { value: VIEW });
    getOptions(el).forEach((row, i) => {
      Object.defineProperty(row, 'offsetTop', { value: i * ROW });
      Object.defineProperty(row, 'offsetHeight', { value: ROW });
    });
    return el;
  }

  it('ArrowDown scrolls only once the highlight passes the last visible row', () => {
    const el = tallSelect();
    el.open();
    for (let i = 0; i < 7; i++) press(el, 'ArrowDown');
    expect(getMenu(el).scrollTop).toBe(0);
    press(el, 'ArrowDown'); // row 8 ends at 225
    expect(getMenu(el).scrollTop).toBe(25);
  });

  it('ArrowUp from the first row scrolls to the last, and ArrowDown back to the top', () => {
    const el = tallSelect();
    el.open();
    press(el, 'ArrowUp');
    expect(getMenu(el).scrollTop).toBe(20 * ROW - VIEW);
    press(el, 'ArrowDown');
    expect(getMenu(el).scrollTop).toBe(0);
  });

  it('a letter jump scrolls to its match', () => {
    const el = tallSelect();
    el.open();
    press(el, 'z');
    expect(activeLabels(el)).toEqual(['Zulu']);
    expect(getMenu(el).scrollTop).toBe(16 * ROW - VIEW);
  });

  it('opening scrolls to the current option', () => {
    const el = tallSelect({ value: 'v19' });
    el.open();
    expect(getMenu(el).scrollTop).toBe(20 * ROW - VIEW);
  });

  it('typing a query scrolls back up to the first match', () => {
    const el = tallSelect({ searchable: true, value: 'v19' });
    el.open();
    insertText(getTrigger(el), 'r');
    expect(activeLabels(el)).toEqual(['Row 0']);
    expect(getMenu(el).scrollTop).toBe(0);
  });

  it('a live option edit does not move a menu the user scrolled', async () => {
    const el = tallSelect();
    el.open();
    getMenu(el).scrollTop = 100;
    el.querySelectorAll('base-option')[19].setAttribute('label', 'Edited');
    await Promise.resolve();
    expect(getMenu(el).scrollTop).toBe(100);
  });
});
