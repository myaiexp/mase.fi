// <base-modal> — centered overlay dialog with slots, focus trap, and Escape/backdrop dismiss

import { mountShadow } from '../shared/mount-shadow.js';
import { claimEscape, pushOverlay, removeOverlay } from '../shared/overlay-stack.js';
import { modalStyles, modalTemplate } from './modal-styles.js';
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
  /** @param {KeyboardEvent} e */
  #wrapTab(e) {
    const active = deepActiveElement();
    const order = tabOrder(this);
    const at = order.findIndex(({ el }) => el === active);
    if (at === -1) return; // focus is outside this dialog
    const ahead = e.shiftKey ? order.slice(0, at) : order.slice(at + 1);
    if (ahead.some(({ stop }) => stop)) return;

    const stops = order.filter(({ stop }) => stop);
    const target = e.shiftKey ? stops.at(-1) : stops[0];
    if (!target) return;
    e.preventDefault();
    target.el.focus();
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
