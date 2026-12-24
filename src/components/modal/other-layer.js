// Whether focus sits in a dialog or popover of the host page that is not around a given modal

const LAYER_SELECTORS = 'dialog, [role="dialog"], [role="alertdialog"], [popover]';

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
    if (node instanceof Element && node.matches(LAYER_SELECTORS)) return true;
  }
  return false;
}

/** @param {Node} node */
function parentOrHost(node) {
  return node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
}
