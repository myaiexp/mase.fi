// <base-modal> — centered overlay dialog with slots, focus trap, and Escape/backdrop dismiss

import { mountShadow } from '../shared/mount-shadow.js';
import { claimEscape, isTopOfItsClass, pushOverlay, removeOverlay } from '../shared/overlay-stack.js';
import { modalStyles, modalTemplate } from './modal-styles.js';
import { inOtherLayer } from './other-layer.js';
import { deepActiveElement, tabOrder } from './tab-stops.js';

class BaseModal extends HTMLElement {
  // Member convention (library-wide — see docs/base-components.md): `#member` is
  // hard-private internal state; `_member` is deliberately reachable by a friend
  // module or test. `_getFocusableElements` is read directly by the modal test
  // suites, so it stays `_`. Everything else is #private.
  #open = false;
  #pressedBackdrop = false;
  /** @type {((e: KeyboardEvent) => void) | null} */
  #onKeyDown = null;
  // Where the user last pressed or focused inside the dialog: the event's path,
  // innermost first, so the parents still give the place once the target is gone.
  /** @type {EventTarget[]} */
  #lastPlace = [];

  constructor() {
    super();
    mountShadow(this, modalStyles, modalTemplate);

    // Close button inside shadow root
    const root = /** @type {ShadowRoot} */ (this.shadowRoot);
    /** @type {HTMLElement} */ (root.querySelector('[data-close]')).addEventListener('click', () => this.close());

    // Only a press and a click that both land on the backdrop itself dismiss. The
    // click alone is not enough: a text selection dragged out of the dialog sends
    // its click to the nearest common ancestor of both ends, which is the backdrop.
    // The press is read in the capture phase so content that stops it is still seen.
    // Content clicks must keep bubbling: open menus and consumer handlers listen for
    // them on document.
    const backdrop = /** @type {HTMLElement} */ (root.querySelector('[data-backdrop]'));
    backdrop.addEventListener('pointerdown', (e) => {
      this.#pressedBackdrop = e.target === backdrop;
    }, { capture: true });
    backdrop.addEventListener('click', (e) => {
      const pressed = this.#pressedBackdrop;
      this.#pressedBackdrop = false;
      if (pressed && e.target === backdrop) this.close();
    });

    for (const type of ['pointerdown', 'focusin']) {
      backdrop.addEventListener(type, (e) => {
        const path = e.composedPath();
        const inside = path.slice(0, path.indexOf(backdrop) + 1);
        // A nested modal's content is not a place here; the control that opened it is.
        if (!inside.some((node) => node instanceof BaseModal)) this.#lastPlace = inside;
      }, { capture: true });
    }
  }

  get isOpen() {
    return this.#open;
  }

  open() {
    // Re-opening would overwrite #onKeyDown and orphan the bound listener.
    if (this.#open) return;
    this.#open = true;
    this.setAttribute('open', '');
    pushOverlay(this);

    // Bind and register keydown handler
    this.#onKeyDown = (e) => this.#handleKeyDown(e);
    document.addEventListener('keydown', /** @type {EventListener} */ (this.#onKeyDown));

    // Focus the first stop the page put in the dialog, not the close button, which
    // comes before the body in Tab order; the close button only when there is no other.
    requestAnimationFrame(() => {
      const stops = this._getFocusableElements();
      const target = stops.find((el) => el.getRootNode() !== this.shadowRoot) ?? stops[0];
      target?.focus();
    });
  }

  close() {
    this.#open = false;
    this.#lastPlace = [];
    this.removeAttribute('open');
    removeOverlay(this);

    if (this.#onKeyDown) {
      document.removeEventListener('keydown', this.#onKeyDown);
      this.#onKeyDown = null;
    }

    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  /** @param {KeyboardEvent} e */
  #handleKeyDown(e) {
    if (!this.#open) return;

    // Already cancelled means something inside the dialog used the key: an open
    // menu, or a widget of the host page. This listener is in the bubble phase so
    // that such a widget gets its turn first.
    if (!e.defaultPrevented && claimEscape(e, this)) {
      this.close();
      return;
    }

    if (e.key === 'Tab') this.#wrapTab(e);
  }

  // Wrap when no stop is left in the direction of travel; otherwise the browser
  // moves focus. Going by the focused element's place, not by whether it is the
  // first or last stop, also holds focus that sits on something Tab skips.
  //
  // Focus can also be on nothing in the dialog: a press on plain text, or hiding the
  // focused element, drops it to <body>. The browser would then go on from a place we
  // cannot read, possibly out of the dialog, so go on from #lastPlace ourselves.
  /** @param {KeyboardEvent} e */
  #wrapTab(e) {
    const active = deepActiveElement();
    const order = tabOrder(this);
    let at = order.findIndex(({ el }) => el === active);
    const lost = at === -1;
    if (lost) {
      if (e.defaultPrevented || !isTopOfItsClass(this) || inOtherLayer(active, this)) return;
      const places = new Map(order.map(({ el }, i) => [/** @type {EventTarget} */ (el), i]));
      const place = this.#lastPlace.find((node) => places.has(node));
      at = (place && places.get(place)) ?? (e.shiftKey ? order.length : -1);
    }

    const stops = order.filter(({ stop }) => stop);
    const ahead = (e.shiftKey ? order.slice(0, at) : order.slice(at + 1)).filter(({ stop }) => stop);
    if (ahead.length && !lost) return;

    const inTravelOrder = ahead.length ? ahead : stops;
    const target = e.shiftKey ? inTravelOrder.at(-1) : inTravelOrder[0];
    if (!target) return;
    target.el.focus();
    // A native showModal() dialog over this one makes it inert, and focus() does
    // nothing. Cancelling the key then would leave Tab dead in that dialog.
    if (lost && deepActiveElement() === active) return;
    e.preventDefault();
  }

  /** @returns {HTMLElement[]} the dialog's Tab stops, in Tab order */
  _getFocusableElements() {
    return tabOrder(this).filter(({ stop }) => stop).map(({ el }) => el);
  }

  // A move in the DOM disconnects too. Staying open would bring the dialog back
  // visible with no Escape or Tab trap, so close it and let `close` tell the
  // owner. Only when open: a `close` handler that removes the modal lands here.
  disconnectedCallback() {
    if (this.#open) this.close();
  }
}

customElements.define('base-modal', BaseModal);
