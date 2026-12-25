// @vitest-environment jsdom
// An index that names no tab leaves <base-tabs> exactly as it was. `activeIndex` is a
// public setter, so a host binding an unset property hands it undefined.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createTabs, tabButtons, visiblePanels, collectTabChanges } from './tabs-test-helpers.js';

beforeAll(async () => {
  await import('./tabs.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

/** @type {[string, *][]} any: these are values the number type rules out */
const INVALID = [
  ['undefined', undefined],
  ['null', null],
  ['NaN', NaN],
  ['a fraction', 0.5],
  ['a negative index', -1],
  ['an index past the end', 3],
  ['a numeric string', '2'],
  ['the name of an array property', 'length'],
];

describe('base-tabs given an index that names no tab', () => {
  it.each(INVALID)('activeIndex = %s changes nothing', (_name, value) => {
    const { tabs, tabEls } = createTabs([{ label: 'A' }, { label: 'B', active: true }, { label: 'C' }]);
    const events = collectTabChanges(tabs);

    expect(() => { tabs.activeIndex = value; }).not.toThrow();

    expect(tabs.activeIndex).toBe(1);
    expect(visiblePanels(tabEls)).toEqual([1]);
    expect(tabEls.map((el) => el.hasAttribute('active'))).toEqual([false, true, false]);
    expect(tabButtons(tabs).map((b) => b.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(events).toEqual([]);
  });
});
