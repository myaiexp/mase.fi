// <base-modal> — centered overlay dialog with slots, focus trap, and Escape/backdrop dismiss

import { mountShadow } from '../shared/mount-shadow.js';
import { claimEscape, pushOverlay, removeOverlay } from '../shared/overlay-stack.js';
import { modalStyles, modalTemplate } from './modal-styles.js';

const FOCUSABLE_SELECTORS = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// True when `el` is a Tab stop: not disabled, not hidden, and not taken out of
// the Tab order by a negative tabindex. The FOCUSABLE_SELECTORS query is a
// coarse first pass; this is the precise gate.
// Visibility is checked on the element itself (hidden attribute, display:none,
// visibility:hidden/collapse) — the reliable signals in a layout-less DOM. The
// browser-only "ancestor display:none / zero-size" case isn't caught here.
/**
 * @param {Element} element
 * @returns {boolean}
 */
function isFocusable(element) {
  const el = /** @type {HTMLElement & { disabled?: boolean }} */ (element);
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
  // The native-control clauses match a control whatever its tabindex, and the
  // [tabindex] clause only rejects the literal "-1". The browser skips every
  // negative value on Tab, so one of those as the trap's first/last entry never
  // equals the focused element and Tab walks out of the dialog.
  if (parseInt(/** @type {string} */ (el.getAttribute('tabindex')), 10) < 0) return false;
  if (el.hidden) return false;
  const style = getComputedStyle(el);
  if (style.display === 'none') return false;
  if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  return true;
}

class BaseModal extends HTMLElement {
  // Member convention (library-wide — see docs/base-components.md): `#member` is
  // hard-private internal state; `_member` is deliberately reachable by a friend
  // module or test. `_handleKeyDown` and `_getFocusableElements` are exercised
  // directly by modal.test.js and modal-focus.test.js, so they stay `_`;
  // `_getLightFocusables` is called only from this class. Everything else is #private.
  #open = false;
  /** @type {((e: KeyboardEvent) => void) | null} */
  #onKeyDown = null;

  constructor() {
    super();
    mountShadow(this, modalStyles, modalTemplate);

    // Close button inside shadow root
    const root = /** @type {ShadowRoot} */ (this.shadowRoot);
    /** @type {HTMLElement} */ (root.querySelector('[data-close]')).addEventListener('click', () => this.close());

    // Only a click on the backdrop itself dismisses. Content clicks must keep
    // bubbling: open menus and consumer handlers listen for them on document.
    const backdrop = /** @type {HTMLElement} */ (root.querySelector('[data-backdrop]'));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        this.close();
      }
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
    this.#onKeyDown = (e) => this._handleKeyDown(e);
    document.addEventListener('keydown', /** @type {EventListener} */ (this.#onKeyDown));

    // Focus the first user-meaningful field (a slotted light-DOM control) if one
    // exists; otherwise fall back to the shadow-root close button. The trap's
    // focusable list keeps the close button first to match the flattened Tab
    // order, so focusable[0] can't be used here — a slotted form field would
    // never receive the initial focus.
    requestAnimationFrame(() => {
      const lightDom = this._getLightFocusables();
      const target = lightDom[0] ?? /** @type {HTMLElement | null} */ ((/** @type {ShadowRoot} */ (this.shadowRoot)).querySelector('[data-close]'));
      if (target) target.focus();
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
  _handleKeyDown(e) {
    if (!this.#open) return;

    // Already cancelled means something inside the dialog used the key: an open
    // menu, or a widget of the host page. This listener is in the bubble phase so
    // that such a widget gets its turn first.
    if (!e.defaultPrevented && claimEscape(e, this)) {
      this.close();
      return;
    }

    if (e.key === 'Tab') {
      const focusable = this._getFocusableElements();
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      // When focus is inside the shadow root (the close button), document.active-
      // Element reports the <base-modal> host rather than the button — so a raw
      // activeElement check never matches the close button and Shift+Tab escapes
      // the modal. shadowRoot.activeElement resolves focus *within* the shadow
      // tree; it is null for slotted light-DOM focus (those nodes live in the
      // document), so fall back to document.activeElement in that case.
      const active = /** @type {ShadowRoot} */ (this.shadowRoot).activeElement ?? document.activeElement;

      if (e.shiftKey) {
        // Shift+Tab: if on first, wrap to last
        if (active === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        // Tab: if on last, wrap to first
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
  }

  // Focusable controls from the slotted light DOM, already gated by isFocusable.
  // The selectors only filter [disabled] on the native-control clauses, so a
  // hidden control (hidden attr / display:none / visibility:hidden), a disabled
  // element matched solely by the [tabindex] clause, or a native control with a
  // negative tabindex still slips through; drop those — the trap must never park
  // focus on something the user can't see, use, or Tab to.
  /** @returns {HTMLElement[]} */
  _getLightFocusables() {
    return /** @type {HTMLElement[]} */ (Array.from(this.querySelectorAll(FOCUSABLE_SELECTORS)).filter((el) => isFocusable(el)));
  }

  /** @returns {HTMLElement[]} */
  _getFocusableElements() {
    // Shadow-DOM focusables (the close button) come first: in the flattened Tab
    // order the close button is rendered ahead of the slotted content (it sits in
    // the header, after the non-interactive title slot). Keeping it first makes
    // the Tab/Shift+Tab wrap boundaries in _handleKeyDown match what the browser
    // actually does.
    const shadowDom = /** @type {HTMLElement[]} */ (Array.from(/** @type {ShadowRoot} */ (this.shadowRoot).querySelectorAll(FOCUSABLE_SELECTORS)).filter((el) => isFocusable(el)));
    return [...shadowDom, ...this._getLightFocusables()];
  }

  // A move in the DOM disconnects too. Staying open would bring the dialog back
  // visible with no Escape or Tab trap, so close it and let `close` tell the
  // owner. Only when open: a `close` handler that removes the modal lands here.
  disconnectedCallback() {
    if (this.#open) this.close();
  }
}

customElements.define('base-modal', BaseModal);
