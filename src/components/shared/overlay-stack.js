// The open overlays in the order they opened, and which one an Escape press closes
//
// Every open overlay has its own keydown listener on document, so one press reaches
// all of them. Listener order is opening order, which would hand the key to the
// outermost one; the stack hands it to the one opened last.

/** @type {object[]} */
const stack = [];

// Closing the top overlay puts the next one on top while the same event is still
// being dispatched. An event recorded here has closed its one overlay already.
// `defaultPrevented` cannot stand in: a page may cancel the key for its own reasons.
/** @type {WeakSet<Event>} */
const claimed = new WeakSet();

/**
 * Put `overlay` on top; one that is already open moves there.
 * @param {object} overlay
 */
export function pushOverlay(overlay) {
  removeOverlay(overlay);
  stack.push(overlay);
}

/** @param {object} overlay */
export function removeOverlay(overlay) {
  const i = stack.indexOf(overlay);
  if (i !== -1) stack.splice(i, 1);
}

/**
 * True when no overlay of the same class opened after `overlay`. A menu open on top
 * of a modal does not count: it has no Tab trap of its own.
 * @param {object} overlay
 * @returns {boolean}
 */
export function isTopOfItsClass(overlay) {
  return stack.filter((o) => o.constructor === overlay.constructor).at(-1) === overlay;
}

/**
 * True when `e` is an Escape press that `overlay` must close on. Cancels the event,
 * so a dialog of the host page can tell that the key was used.
 * @param {KeyboardEvent} e
 * @param {object} overlay
 * @returns {boolean}
 */
export function claimEscape(e, overlay) {
  if (e.key !== 'Escape' || claimed.has(e) || stack.at(-1) !== overlay) return false;
  claimed.add(e);
  e.preventDefault();
  return true;
}
