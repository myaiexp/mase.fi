// Shared close-on-outside-click + Escape + cleanup lifecycle for overlay components

import { claimEscape, pushOverlay, removeOverlay } from './overlay-stack.js';

// Attaches the document-level listeners that an open overlay needs:
//   - a `click` listener that calls `component.close()` when `onClickOutside(e)` is truthy
//     and the press behind the click was outside too, which a `pointerdown` listener records
//   - a `keydown` listener that calls `component.close()` on Escape, when the
//     component is the overlay opened last (overlay-stack.js)
//   - any `extraListeners` the caller passes (e.g. scroll/blur on window)
//
// `onClickOutside(event) => boolean` is a predicate the caller supplies: return
// true when the event is outside the overlay. It is asked about each pointerdown as
// well as each click. It is supplied (not baked in) because "outside" is measured from a different node: dropdown and select count
// their trigger as inside, the context menu only its menu. All three use
// `clickedOutside` below.
//
// `extraListeners` is an array of { target, type, handler, options } descriptors.
//
// The registered descriptors are stored on `component._overlayListeners` so
// `removeOverlayListeners` can detach exactly what was attached. A batch still
// live from an earlier open()/show() is detached first: the storage slot holds
// one batch, so overwriting it would orphan the old listeners on document/window.
/**
 * @typedef {{ target: EventTarget, type: string, handler: EventListener, options?: AddEventListenerOptions | boolean, deferred?: boolean }} OverlayListener
 */

/**
 * The component's own `_overlayListeners` storage slot.
 * @param {object} component
 * @returns {{ _overlayListeners?: OverlayListener[] | null }}
 */
function slot(component) {
  return component;
}

/**
 * True when the click did not pass through `node`. Reads the composed path, not
 * `node.contains(e.target)`: on document, `e.target` is retargeted to the outermost
 * shadow host, so an overlay used inside another component's shadow root would take
 * its own trigger click for an outside one.
 * @param {Event} e
 * @param {Node} node
 * @returns {boolean}
 */
export function clickedOutside(e, node) {
  return !e.composedPath().includes(node);
}

/**
 * @param {{ close: () => void }} component
 * @param {(e: Event) => boolean} onClickOutside
 * @param {OverlayListener[]} [extraListeners]
 */
export function addOverlayListeners(component, onClickOutside, extraListeners = []) {
  removeOverlayListeners(component);
  // A drag's click goes to the nearest common ancestor of press and release, so one
  // that selects text in the overlay and ends outside looks like an outside click.
  // False until a press is seen: the one that opened the overlay came before this.
  let pressedInside = false;
  /** @type {EventListener} */
  const onDocPointerDown = (e) => { pressedInside = !onClickOutside(e); };
  /** @type {EventListener} */
  const onDocClick = (e) => {
    // `detail` is 0 for a click made by a key or a script, which has no press of its own.
    const dragged = pressedInside && /** @type {MouseEvent} */ (e).detail > 0;
    if (!dragged && onClickOutside(e)) component.close();
  };
  /** @type {EventListener} */
  const onDocKeydown = (e) => {
    if (claimEscape(/** @type {KeyboardEvent} */ (e), component)) component.close();
  };

  // The document 'click' listener is attached in the next TASK, not now. When
  // open()/show() is called from a click handler that itself runs on document in the
  // capture phase, that opening click would reach a listener attached now, and close
  // the overlay the moment it opened. A microtask is too early: for a click the user
  // makes, the browser runs microtasks between listeners. The keydown/extra listeners attach
  // synchronously, since only an opening *click* can self-close.
  //
  // The click is taken in the capture phase, so one that its target stops (a context
  // menu item, a host page's panel) still closes the menu.
  //
  // Escape is taken in the capture phase, so a bubble-phase listener of a dialog
  // around the menu, ours or the host page's, sees the key already cancelled.
  /** @type {OverlayListener[]} */
  const registered = [
    { target: document, type: 'pointerdown', handler: onDocPointerDown, options: { capture: true } },
    { target: document, type: 'click', handler: onDocClick, options: { capture: true }, deferred: true },
    { target: document, type: 'keydown', handler: onDocKeydown, options: { capture: true } },
    ...extraListeners,
  ];

  // Store the batch immediately so removeOverlayListeners can detach it (and so
  // the deferred attach below can tell whether this batch is still the live one).
  slot(component)._overlayListeners = registered;
  pushOverlay(component);

  for (const descriptor of registered) {
    if (descriptor.deferred) {
      setTimeout(() => {
        // If the overlay was closed (or re-opened) before this task ran,
        // _overlayListeners no longer points at THIS batch — skip the attach so
        // a closed overlay never holds a live listener and a re-open never
        // double-binds.
        if (slot(component)._overlayListeners !== registered) return;
        descriptor.target.addEventListener(descriptor.type, descriptor.handler, descriptor.options);
      }, 0);
    } else {
      descriptor.target.addEventListener(descriptor.type, descriptor.handler, descriptor.options);
    }
  }
}

/**
 * @param {object} component
 */
export function removeOverlayListeners(component) {
  const registered = slot(component)._overlayListeners;
  if (!registered) return;
  for (const { target, type, handler, options } of registered) {
    target.removeEventListener(type, handler, options);
  }
  slot(component)._overlayListeners = null;
  removeOverlay(component);
}
