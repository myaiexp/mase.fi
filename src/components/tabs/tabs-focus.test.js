// @vitest-environment jsdom
// Keyboard focus on a <base-tabs> tab button survives every update of the tablist, and an
// update never takes focus from elsewhere.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createTabs, tabButtons } from './tabs-test-helpers.js';
import { nextTask, press, shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./tabs.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

/** Three tabs with focus on the button of the selected one, `index`. */
function focusedTabs(index = 0) {
  const created = createTabs([{ label: 'A' }, { label: 'B' }, { label: 'C' }]);
  created.tabs.selectTab(index);
  tabButtons(created.tabs)[index].focus();
  return created;
}

/** @param {HTMLElement} tabs */
const focusedLabel = (tabs) => shadow(tabs).activeElement?.textContent;

/** @param {string} label */
function newTab(label) {
  const tab = document.createElement('base-tab');
  tab.setAttribute('label', label);
  return tab;
}

describe('base-tabs focus on a tab button', () => {
  it.each([
    ['another tab', 2, 'B'],
    ['the focused tab', 1, 'B (3)'],
  ])('stays through a label edit on %s, with no blur', (_which, edited, label) => {
    const { tabs, tabEls } = focusedTabs(1);
    let blurs = 0;
    shadow(tabs).addEventListener('focusout', () => { blurs += 1; });

    tabEls[edited].setAttribute('label', edited === 1 ? 'B (3)' : 'C (3)');

    expect(focusedLabel(tabs)).toBe(label);
    expect(blurs).toBe(0);
    press(/** @type {Element} */ (shadow(tabs).activeElement), 'ArrowRight');
    expect(tabs.activeIndex).toBe(2);
  });

  it('stays when a tab-change listener edits a label after a click', () => {
    const { tabs, tabEls } = focusedTabs();
    tabs.addEventListener('tab-change', () => tabEls[0].setAttribute('label', 'A (seen)'));
    const second = tabButtons(tabs)[1];
    second.focus();
    second.click();
    expect(focusedLabel(tabs)).toBe('B');
  });

  it('stays on its button when the selection has moved elsewhere', () => {
    const { tabs, tabEls } = focusedTabs();
    tabs.selectTab(2);
    tabEls[1].setAttribute('label', 'B!');
    expect(focusedLabel(tabs)).toBe('A');
  });

  it('stays when a tab is added before it, and the button still selects its own tab', async () => {
    const { tabs, tabEls } = focusedTabs(1);
    tabs.prepend(newTab('New'));
    await nextTask();
    expect(focusedLabel(tabs)).toBe('B');

    tabEls[2].setAttribute('label', 'C!');
    tabButtons(tabs)[3].click();
    expect(tabs.activeIndex).toBe(3);
  });

  it.each([['first', 2], ['last', 0]])('follows its tab moved to be the %s', async (where, index) => {
    const { tabs, tabEls } = focusedTabs(index);
    if (where === 'first') tabs.prepend(tabEls[index]);
    else tabs.append(tabEls[index]);
    await nextTask();
    expect(focusedLabel(tabs)).toBe(tabEls[index].getAttribute('label'));
  });

  it('moves to the selected tab when its own tab is removed', async () => {
    const { tabs, tabEls } = focusedTabs(2);
    tabEls[2].remove();
    await nextTask();
    expect(tabs.activeIndex).toBe(1);
    expect(focusedLabel(tabs)).toBe('B');
  });

  it('does not scroll the page when an update moves it', async () => {
    const { tabs, tabEls } = focusedTabs(2);
    const focus = vi.spyOn(tabButtons(tabs)[1], 'focus');
    tabEls[2].remove();
    await nextTask();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('moves to the selected tab when its own tab is disabled', () => {
    const { tabs, tabEls } = focusedTabs();
    tabEls[0].setAttribute('disabled', '');
    expect(tabs.activeIndex).toBe(1);
    expect(focusedLabel(tabs)).toBe('B');
  });
});

describe('base-tabs updates with focus outside the tablist', () => {
  it.each(['page', 'panel'])('leave focus in the %s', async (where) => {
    const { tabs, tabEls } = createTabs([{ label: 'A' }, { label: 'B' }, { label: 'C' }]);
    const input = document.createElement('input');
    (where === 'page' ? document.body : tabEls[0]).append(input);
    input.focus();

    tabEls[1].setAttribute('label', 'B!');
    tabEls[1].setAttribute('disabled', '');
    tabEls[2].remove();
    await nextTask();

    expect(document.activeElement).toBe(input);
    expect(shadow(tabs).activeElement).toBeNull();
  });
});

describe('base-tabs buttons updated in place', () => {
  it('an enabled tab loses every trace of having been disabled', () => {
    const { tabs, tabEls } = createTabs([{ label: 'A' }, { label: 'B', disabled: true }]);
    const button = tabButtons(tabs)[1];
    expect(button.getAttribute('aria-disabled')).toBe('true');
    tabEls[1].removeAttribute('disabled');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    button.click();
    expect(tabs.activeIndex).toBe(1);
  });
});
