// @vitest-environment jsdom
// Tabs added to or removed from a connected <base-tabs>: the slotchange listener updates the tablist.
// These tests never call _updateTabs(), which would hide a missing listener.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createTabs, tabButtons, visiblePanels, collectTabChanges } from './tabs-test-helpers.js';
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

// Before anything is chosen no tab carries `active`, so the tab on show is known only to
// the component. It has to follow the element, not the position it had.
describe('base-tabs tab shown by default, when the tabs around it change', () => {
  /**
   * @param {ReturnType<typeof createTabs>['tabs']} tabs
   * @param {HTMLElement} tabEl
   */
  function expectShown(tabs, tabEl) {
    const all = /** @type {HTMLElement[]} */ ([...tabs.children]);
    const index = all.indexOf(tabEl);
    expect(tabs.activeIndex).toBe(index);
    expect(visiblePanels(all)).toEqual([index]);
    expect(selected(tabs)).toEqual(all.map((el) => String(el === tabEl)));
  }

  /** @param {string} label */
  function newTab(label) {
    const tab = document.createElement('base-tab');
    tab.setAttribute('label', label);
    return tab;
  }

  it('stays on show when a tab is added before it, without a tab-change', async () => {
    const { tabs, tabEls } = createTabs([{ label: 'One' }, { label: 'Two' }]);
    const events = collectTabChanges(tabs);
    tabs.prepend(newTab('New'));
    await nextTask();
    expectShown(tabs, tabEls[0]);
    tabs.prepend(newTab('Newer'));
    await nextTask();
    expectShown(tabs, tabEls[0]);
    expect(events).toEqual([]);
  });

  it('stays on show when a tab before it is removed', async () => {
    const { tabs, tabEls } = createTabs([{ label: 'One', disabled: true }, { label: 'Two' }, { label: 'Three' }]);
    tabEls[0].remove();
    await nextTask();
    expectShown(tabs, tabEls[1]);
  });

  it('stays on show when it is moved', async () => {
    const { tabs, tabEls } = createTabs([{ label: 'One' }, { label: 'Two' }, { label: 'Three' }]);
    tabs.append(tabEls[0]);
    await nextTask();
    expectShown(tabs, tabEls[0]);
  });

  it('gives way to the tab at its position when it is removed, which then stays', async () => {
    const { tabs, tabEls } = createTabs([{ label: 'One' }, { label: 'Two' }, { label: 'Three' }]);
    tabEls[0].remove();
    await nextTask();
    expectShown(tabs, tabEls[1]);
    tabs.prepend(newTab('New'));
    await nextTask();
    expectShown(tabs, tabEls[1]);
  });

  it('gives way to a tab added with the active attribute', async () => {
    const { tabs } = createTabs([{ label: 'One' }, { label: 'Two' }]);
    const marked = newTab('Marked');
    marked.setAttribute('active', '');
    tabs.append(marked);
    await nextTask();
    expectShown(tabs, marked);
  });
});
