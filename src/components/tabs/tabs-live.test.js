// @vitest-environment jsdom
// Tabs added to or removed from a connected <base-tabs>: the slotchange listener rebuilds the tablist.
// These tests never call _updateTabs(), which would hide a missing listener.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createTabs, tabButtons, visiblePanels } from './tabs-test-helpers.js';
import { nextTask } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./tabs.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

/** @param {HTMLElement} tabs */
const labels = (tabs) => tabButtons(tabs).map((btn) => btn.textContent);
/** @param {HTMLElement} tabs */
const selected = (tabs) => tabButtons(tabs).map((btn) => btn.getAttribute('aria-selected'));

describe('base-tabs children changed after connect', () => {
  it('a tab added after connect gets a working button and a hidden panel', async () => {
    const { tabs, tabEls } = createTabs([{ label: 'One' }, { label: 'Two' }]);
    const late = document.createElement('base-tab');
    late.setAttribute('label', 'Late');
    tabs.appendChild(late);
    await nextTask();

    expect(labels(tabs)).toEqual(['One', 'Two', 'Late']);
    expect(tabs.activeIndex).toBe(0);
    expect(visiblePanels([...tabEls, late])).toEqual([0]);

    tabButtons(tabs)[2].click();
    expect(tabs.activeIndex).toBe(2);
    expect(visiblePanels([...tabEls, late])).toEqual([2]);
  });

  it('removing the active last tab selects the new last tab', async () => {
    const { tabs, tabEls } = createTabs([{ label: 'One' }, { label: 'Two' }, { label: 'Three' }]);
    tabs.selectTab(2);
    tabEls[2].remove();
    await nextTask();

    expect(labels(tabs)).toEqual(['One', 'Two']);
    expect(tabs.activeIndex).toBe(1);
    expect(selected(tabs)).toEqual(['false', 'true']);
    expect(visiblePanels(tabEls.slice(0, 2))).toEqual([1]);
  });
});
