// Shared jsdom mount and query helpers for the <base-tabs> test files
import { $$shadow } from '../../dom-test-helpers.js';

/**
 * @typedef {HTMLElement & {
 *   readonly activeIndex: number,
 *   selectTab: (index: number) => void,
 *   _updateTabs: () => void,
 * }} TabsEl
 */
/** @typedef {{ label: string, active?: boolean, disabled?: boolean, content?: string }} TabDef */

// Helper: create a <base-tabs> with N <base-tab> children and append to body.
// Connecting builds the tablist synchronously. A child added or removed later is
// picked up through slotchange, which jsdom fires in a microtask: await nextTask().
// Returns { tabs, tabEls } where tabEls are the <base-tab> elements.
/** @param {TabDef[]} [defs] */
export function createTabs(defs = []) {
  const tabs = /** @type {TabsEl} */ (document.createElement('base-tabs'));
  for (const def of defs) {
    const tab = document.createElement('base-tab');
    tab.setAttribute('label', def.label);
    if (def.active) tab.setAttribute('active', '');
    if (def.disabled) tab.setAttribute('disabled', '');
    tab.textContent = def.content ?? def.label + ' content';
    tabs.appendChild(tab);
  }
  document.body.appendChild(tabs);
  return { tabs, tabEls: /** @type {HTMLElement[]} */ (Array.from(tabs.querySelectorAll('base-tab'))) };
}

/** @param {HTMLElement} tabs */
export function tabButtons(tabs) {
  return $$shadow('[role="tablist"] button', tabs);
}

/**
 * Indices of the panels on show: exactly the active one, when #applyActive works.
 * @param {HTMLElement[]} tabEls
 * @returns {number[]}
 */
export function visiblePanels(tabEls) {
  return tabEls.flatMap((el, i) => (el.style.display === 'none' ? [] : [i]));
}

/**
 * Record the `detail` of every `tab-change` event.
 * @param {HTMLElement} tabs
 * @returns {Array<{ index: number, label: string }>}
 */
export function collectTabChanges(tabs) {
  /** @type {Array<{ index: number, label: string }>} */
  const events = [];
  tabs.addEventListener('tab-change', (e) => events.push(/** @type {CustomEvent} */ (e).detail));
  return events;
}
