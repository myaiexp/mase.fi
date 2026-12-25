// Whether focus sits in a dialog or popover of the host page that is not around a given modal

import { parentOrHost } from '../shared/composed-tree.js';

const LAYER_SELECTORS = 'dialog, [role="dialog"], [role="alertdialog"], [popover]';

// The dialog box in a <base-modal>'s own shadow root has the role too, but is not a layer
// of the page: the modals agree among themselves which of them holds focus.
/** @param {Element} el */
function isModalBox(el) {
  const root = el.getRootNode();
  return root instanceof ShadowRoot && root.host.localName === 'base-modal';
}

/**
 * True when `el` is inside a layer that `modal` is not in. Such a layer handles its own
 * keys, so an open <base-modal> must not pull focus out of it. Climbs from a shadow
 * root to its host, because the layer may be a component's host element.
 * @param {Element | null} el
 * @param {Element} modal
 * @returns {boolean}
 */
export function inOtherLayer(el, modal) {
  /** @type {Set<Node>} */
  const around = new Set();
  for (let node = /** @type {Node | null} */ (modal); node; node = parentOrHost(node)) around.add(node);
  for (let node = /** @type {Node | null} */ (el); node && !around.has(node); node = parentOrHost(node)) {
    if (node instanceof Element && node.matches(LAYER_SELECTORS) && !isModalBox(node)) return true;
  }
  return false;
}
