// Which element gets focus back when a <base-modal> closes, and giving it back

import { parentOrHost } from '../shared/composed-tree.js';
import { firstStop, tabOrder } from './tab-stops.js';

/** @typedef {HTMLElement & { readonly isOpen: boolean }} MenuHost */

/** True when focus is on no element at all. @param {Element | null} active */
export function isNowhere(active) {
  return !active || active === document.body || active === document.documentElement;
}

// The dropdown or select around `el`, whose menu hides its items when it closes.
/** @param {Element} el */
function menuHostOf(el) {
  for (let node = /** @type {Node | null} */ (el); node; node = parentOrHost(node)) {
    if (node instanceof Element && node.matches('base-dropdown, base-select')) return /** @type {MenuHost} */ (node);
  }
  return null;
}

// A dialog opened from a menu item outlives the menu, and focus() on the hidden item
// does nothing. A closed menu's only stops are in its trigger.
/** @param {HTMLElement} opener */
function shownOpener(opener) {
  const host = menuHostOf(opener);
  if (!host || host.isOpen) return opener;
  const order = tabOrder(host);
  if (order.some(({ el, stop }) => stop && el === opener)) return opener;
  return firstStop(order, false) ?? opener;
}

/**
 * Focus `opener`, or the trigger of its menu when that has closed. Does not scroll the
 * page, as closing a native <dialog> does not.
 * @param {Element | null} opener
 */
export function returnFocus(opener) {
  if (!opener?.isConnected) return;
  shownOpener(/** @type {HTMLElement} */ (opener)).focus({ preventScroll: true });
}
