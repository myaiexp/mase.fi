// @vitest-environment jsdom
// <base-tabs> whose tabs are added, removed, moved or marked `active` after the first build.
// These tests never call _updateTabs(), which would hide a missing listener.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createTabs, tabButtons, visiblePanels, collectTabChanges } from './tabs-test-helpers.js';
import { nextTask, press } from '../../dom-test-helpers.js';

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

  it('removing the active last tab counts at once, before slotchange', () => {
    const { tabs, tabEls } = createTabs([{ label: 'One' }, { label: 'Two' }]);
    tabs.selectTab(1);
    tabEls[1].remove();
    expect(tabs.activeIndex).toBe(0);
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

// The host marks a tab after another one was selected, so the selected one carries `active` too.
describe('base-tabs tab marked `active` while another marked tab is on show', () => {
  /** @param {HTMLElement} tabs */
  const marked = (tabs) => [...tabs.children].filter((el) => el.hasAttribute('active'));

  it('shows an added marked tab and unmarks the selected one, without a tab-change', async () => {
    const { tabs } = createTabs([{ label: 'One' }, { label: 'Two' }]);
    tabs.selectTab(0);
    const events = collectTabChanges(tabs);
    const late = newTab('Late');
    late.setAttribute('active', '');
    tabs.append(late);
    await nextTask();
    expectShown(tabs, late);
    expect(marked(tabs)).toEqual([late]);
    expect(events).toEqual([]);
  });

  it.each([0, 2])('shows the tab at index %i when it is marked', (index) => {
    const { tabs, tabEls } = createTabs([{ label: 'One' }, { label: 'Two' }, { label: 'Three' }]);
    tabs.selectTab(1);
    tabEls[index].setAttribute('active', '');
    expectShown(tabs, tabEls[index]);
    expect(marked(tabs)).toEqual([tabEls[index]]);
  });

  it('keeps the first of two tabs marked in the initial markup through a later update', () => {
    const { tabs, tabEls } = createTabs([
      { label: 'One' }, { label: 'Two', active: true }, { label: 'Three', active: true },
    ]);
    expectShown(tabs, tabEls[1]);
    expect(marked(tabs)).toEqual([tabEls[1]]);
    tabEls[0].setAttribute('label', 'Renamed');
    expectShown(tabs, tabEls[1]);
  });

  it('shows a tab marked while disabled only once it is enabled', () => {
    const { tabs, tabEls } = createTabs([{ label: 'One', active: true }, { label: 'Two', disabled: true }]);
    tabEls[1].setAttribute('active', '');
    expectShown(tabs, tabEls[0]);
    tabEls[1].removeAttribute('disabled');
    expectShown(tabs, tabEls[1]);
    expect(marked(tabs)).toEqual([tabEls[1]]);
  });
});

// slotchange arrives after the running script, so nothing here awaits before using the tabs.
describe('base-tabs used in the same task as a change to its children', () => {
  const three = [{ label: 'One' }, { label: 'Two' }, { label: 'Three' }];

  it('selects a tab appended just before', async () => {
    const { tabs } = createTabs([{ label: 'One' }, { label: 'Two' }]);
    const events = collectTabChanges(tabs);
    const late = newTab('Late');
    tabs.append(late);
    tabs.activeIndex = 2;
    expectShown(tabs, late);
    await nextTask();
    expectShown(tabs, late);
    expect(events).toEqual([{ index: 2, label: 'Late' }]);
  });

  it('resolves the index in the new order after a removal', async () => {
    const { tabs, tabEls } = createTabs(three);
    const events = collectTabChanges(tabs);
    tabEls[0].remove();
    tabs.activeIndex = 1;
    expectShown(tabs, tabEls[2]);
    await nextTask();
    expectShown(tabs, tabEls[2]);
    expect(events).toEqual([{ index: 1, label: 'Three' }]);
  });

  it('resolves the index in the new order after a move, which keeps the tab count', () => {
    const { tabs, tabEls } = createTabs(three);
    tabs.append(tabEls[0]);
    tabs.activeIndex = 0;
    expectShown(tabs, tabEls[1]);
  });

  it('reads activeIndex in the new order', () => {
    const { tabs, tabEls } = createTabs(three);
    tabs.selectTab(2);
    tabEls[0].remove();
    expect(tabs.activeIndex).toBe(1);
  });

  it('a click selects the tab of the clicked button', () => {
    const { tabs, tabEls } = createTabs(three);
    const button = tabButtons(tabs)[1];
    tabs.prepend(newTab('New'));
    button.click();
    expectShown(tabs, tabEls[1]);
  });

  it('an arrow key steps from the tab on show', () => {
    const { tabs, tabEls } = createTabs(three);
    const button = tabButtons(tabs)[0];
    tabs.prepend(newTab('New'));
    press(button, 'ArrowRight');
    expectShown(tabs, tabEls[1]);
  });

  it('selects a tab of an element not connected yet', () => {
    const tabs = /** @type {ReturnType<typeof createTabs>['tabs']} */ (document.createElement('base-tabs'));
    const second = newTab('Two');
    tabs.append(newTab('One'), second);
    tabs.activeIndex = 1;
    document.body.append(tabs);
    expectShown(tabs, second);
  });
});
