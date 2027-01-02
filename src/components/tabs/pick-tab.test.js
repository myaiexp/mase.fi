// pickTabIndex on an empty tablist. Its choices among tabs are tested through <base-tabs>,
// which cannot show this case: jsdom only logs what a custom-element callback throws.
import { it, expect } from 'vitest';
import { pickTabIndex } from './pick-tab.js';

it.each([0, 2])('is 0 with no tabs, when the last selected index was %i', (shownIndex) => {
  expect(pickTabIndex([], undefined, shownIndex)).toBe(0);
});
