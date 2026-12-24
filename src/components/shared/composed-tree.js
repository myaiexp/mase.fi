// Upward walks through the composed tree, where a shadow root's parent is its host

/**
 * @param {Node} node
 * @returns {Node | null}
 */
export function parentOrHost(node) {
  return node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
}

/**
 * True when `node` is `ancestor` or anywhere inside it, shadow trees included.
 * @param {Node} ancestor
 * @param {Node | null} node
 * @returns {boolean}
 */
export function composedContains(ancestor, node) {
  for (let at = node; at; at = parentOrHost(at)) if (at === ancestor) return true;
  return false;
}
