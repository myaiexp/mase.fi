// @vitest-environment jsdom
// Which tab <base-tabs> selects when the one it would show is disabled. A disabled button
// cannot take focus, so selecting it would leave the tablist unreachable by keyboard.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createTabs, tabButtons, visiblePanels, collectTabChanges } from './tabs-test-helpers.js';

beforeAll(async () => {
  await import('./tabs.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

/**
 * The selection, the one Tab stop and the visible panel are all tab `index`.
 * @param {ReturnType<typeof createTabs>} created
 * @param {number} index
 */
function expectSelected({ tabs, tabEls }, index) {
  const buttons = tabButtons(tabs);
  /** @type {(attr: string, value: string) => number[]} */
  const having = (attr, value) => buttons.flatMap((b, i) => (b.getAttribute(attr) === value ? [i] : []));
  expect(tabs.activeIndex).toBe(index);
  expect(having('aria-selected', 'true')).toEqual([index]);
  expect(having('tabindex', '0')).toEqual([index]);
  expect(visiblePanels(tabEls)).toEqual([index]);
}

describe('base-tabs with a disabled tab where the selection would be', () => {
  it('starts on the first enabled tab when the first is disabled', () => {
    expectSelected(createTabs([
      { label: 'A', disabled: true },
      { label: 'B', disabled: true },
      { label: 'C' },
      { label: 'D' },
    ]), 2);
  });

  it('starts on the first enabled tab when the one marked active is disabled', () => {
    expectSelected(createTabs([{ label: 'A' }, { label: 'B' }, { label: 'C', active: true, disabled: true }]), 0);
  });

  it('passes over a disabled active tab for an enabled one also marked active', () => {
    expectSelected(createTabs([
      { label: 'A', active: true, disabled: true },
      { label: 'B' },
      { label: 'C', active: true },
    ]), 2);
  });

  it.each([
    ['by default', false],
    ['by its active attribute', true],
  ])('moves off a tab selected %s when it is disabled, without a tab-change', (_how, active) => {
    const created = createTabs([{ label: 'A', active }, { label: 'B' }]);
    const events = collectTabChanges(created.tabs);
    created.tabEls[0].setAttribute('disabled', '');
    expectSelected(created, 1);
    expect(events).toEqual([]);
  });

  it('returns to the chosen tab when it is enabled again', () => {
    const created = createTabs([{ label: 'A' }, { label: 'B' }, { label: 'C' }]);
    created.tabs.selectTab(2);
    created.tabEls[2].setAttribute('disabled', '');
    expectSelected(created, 0);
    created.tabEls[2].removeAttribute('disabled');
    expectSelected(created, 2);
  });

  it.each([
    ['the first tab', false, 0],
    ['the tab marked active', true, 1],
  ])('keeps %s when every tab is disabled', (_which, active, index) => {
    expectSelected(createTabs([{ label: 'A', disabled: true }, { label: 'B', disabled: true, active }]), index);
  });

  it('stays on the fallback tab when an unrelated tab changes', () => {
    const created = createTabs([{ label: 'A', disabled: true }, { label: 'B' }, { label: 'C' }]);
    created.tabEls[2].setAttribute('label', 'C!');
    expectSelected(created, 1);
  });
});
