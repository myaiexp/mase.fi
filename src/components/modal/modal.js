// <base-modal> — centered overlay dialog with slots, focus trap, and Escape/backdrop dismiss

import { composedContains } from '../shared/composed-tree.js';
import { mountShadow } from '../shared/mount-shadow.js';
import { claimEscape, isTopOfItsClass, pushOverlay, removeOverlay } from '../shared/overlay-stack.js';
import { modalStyles, modalTemplate } from './modal-styles.js';
import { inOtherLayer } from './other-layer.js';
import { isNowhere, returnFocus } from './return-focus.js';
import { deepActiveElement, entriesAhead, firstCandidate, focusFirst, holdsStops, isArea, meetsImageMap, tabOrder } from './tab-stops.js';

/** @typedef {import('./tab-stops.js').TabEntry} TabEntry */

class BaseModal extends HTMLElement {
  static observedAttributes = ['label'];

  // Member convention (library-wide — see docs/base-components.md): `#member` is
  // hard-private internal state; `_member` is deliberately reachable by a friend
  // module or test. `_tabStops` is read directly by the modal test suites, so it
  // stays `_`. Everything else is #private.
  #open = false;
  #pressedBackdrop = false;
  /** @type {((e: KeyboardEvent) => void) | null} */
  #onKeyDown = null;
  // Where the user last pressed or focused inside the dialog: the event's path,
  // innermost first, so the parents still give the place once the target is gone.
  /** @type {EventTarget[]} */
  #lastFocusPath = [];
  // What had focus outside the dialog before it opened; gets it back on close().
  /** @type {Element | null} */
  #opener = null;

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
        if (!inside.some((node) => node instanceof BaseModal)) this.#lastFocusPath = inside;
      }, { capture: true });
    }

    // focusin and not focus: it comes after the listener above has recorded the edge as
    // the last place, so the place that gets focus here is recorded over it.
    for (const edge of root.querySelectorAll('[data-focus-edge]')) {
      edge.addEventListener('focusin', (e) => this.#leaveEdge(/** @type {FocusEvent} */ (e)));
    }
  }

  // The dialog's name for a screen reader: `label`, else what is in the header slot.
  // Only one of the two is set, because aria-labelledby wins over aria-label.
  attributeChangedCallback() {
    const dialog = /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.shadowRoot).querySelector('[data-content]'));
    const label = this.getAttribute('label')?.trim();
    if (label) {
      dialog.setAttribute('aria-label', label);
      dialog.removeAttribute('aria-labelledby');
    } else {
      dialog.removeAttribute('aria-label');
      dialog.setAttribute('aria-labelledby', 'title');
    }
  }

  get isOpen() {
    return this.#open;
  }

  open() {
    // Re-opening would overwrite #onKeyDown and orphan the bound listener.
    if (this.#open) return;
    this.#open = true;
    this.#noteOpener();
    this.setAttribute('open', '');
    pushOverlay(this);

    // Bind and register keydown handler
    this.#onKeyDown = (e) => this.#handleKeyDown(e);
    document.addEventListener('keydown', /** @type {EventListener} */ (this.#onKeyDown));

    // Focus the first stop the page put in the dialog, not the close button, which
    // comes before the body in Tab order; the close button only when there is no other.
    requestAnimationFrame(() => {
      if (!this.#open) return;
      // A menu whose item opened the dialog has closed since and focused its trigger.
      this.#noteOpener();
      const stops = this._tabStops();
      const target = stops.find((el) => el.getRootNode() !== this.shadowRoot) ?? stops[0];
      target?.focus();
    });
  }

  close() {
    // Both read before hiding: it drops the focus, and leaves the overlay stack.
    const givesFocusBack = this.#open && this.#ownsFocus();
    const opener = this.#opener;
    this.#hide();
    if (givesFocusBack) returnFocus(opener);
    this.#dispatchClose();
  }

  #noteOpener() {
    const active = deepActiveElement();
    if (!isNowhere(active) && !composedContains(this, active)) this.#opener = active;
  }

  // Whether closing leaves focus on nothing. A press on the backdrop or on plain text
  // has dropped it to <body> already; then it is ours unless a later modal is open.
  #ownsFocus() {
    const active = deepActiveElement();
    return isNowhere(active) ? isTopOfItsClass(this) : composedContains(this, active);
  }

  #hide() {
    this.#open = false;
    this.#lastFocusPath = [];
    this.#opener = null;
    this.removeAttribute('open');
    removeOverlay(this);

    if (this.#onKeyDown) {
      document.removeEventListener('keydown', this.#onKeyDown);
      this.#onKeyDown = null;
    }
  }

  #dispatchClose() {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  /** @param {KeyboardEvent} e */
  #handleKeyDown(e) {
    // Already cancelled means something inside the dialog used the key: an open
    // menu, or a widget of the host page, such as an editor that indents on Tab.
    // This listener is in the bubble phase so that such a widget gets its turn first.
    if (!this.#open || e.defaultPrevented) return;

    if (claimEscape(e, this)) this.close();
    else if (e.key === 'Tab') this.#wrapTab(e);
  }

  // Wrap when nothing the browser could stop on is left in the direction of travel;
  // otherwise the browser moves focus, and the dialog's edges catch it if it finds no
  // stop. Going by the focused element's place, not by whether it is the first or last
  // stop, also holds focus that sits on something Tab skips.
  /** @param {KeyboardEvent} e */
  #wrapTab(e) {
    // A later modal takes focus back itself, unless this one has used the key first.
    if (!isTopOfItsClass(this)) return;
    const active = deepActiveElement();
    const order = tabOrder(this);
    const at = order.findIndex(({ el }) => el === active);
    if (at === -1) {
      this.#resumeTab(e, order, active);
      return;
    }
    const ahead = entriesAhead(order, at, e.shiftKey);
    const browserMoves = firstCandidate(ahead, e.shiftKey) && !isArea(active) && !meetsImageMap(ahead, e.shiftKey);
    if (holdsStops(active) || browserMoves) return;
    this.#moveOn(e, order, at);
  }

  // Move focus to what follows index `from`, or round to the other end after the last.
  // Leaves the key alone when nothing takes focus: a native showModal() dialog over this
  // one makes it inert, and cancelling the key would leave Tab dead in that dialog.
  /**
   * @param {KeyboardEvent} e
   * @param {TabEntry[]} order
   * @param {number} from -1 for no place in the dialog
   */
  #moveOn(e, order, from) {
    const ahead = from === -1 ? [] : entriesAhead(order, from, e.shiftKey);
    if (focusFirst(ahead, e.shiftKey) || focusFirst(order, e.shiftKey)) e.preventDefault();
  }

  // Focus can be on nothing in the dialog: a press on plain text, or hiding the
  // focused element, drops it to <body>. The browser would then go on from a place we
  // cannot read, possibly out of the dialog, so go on from #lastFocusPath ourselves.
  /**
   * @param {KeyboardEvent} e
   * @param {TabEntry[]} order
   * @param {Element | null} active
   */
  #resumeTab(e, order, active) {
    if (inOtherLayer(active, this)) return;
    this.#moveOn(e, order, this.#resumeIndex(order));
  }

  // The browser carried focus to an edge of the dialog: out of an iframe or a player,
  // where no key press reaches #wrapTab, or past an element it turned out to skip. Send
  // it round to the other end, or to the first stop when it came from outside. Firefox
  // names no relatedTarget for focus that leaves an iframe, so a leading one counts as
  // where it came from; sending focus to the first stop would put it back in there.
  /** @param {FocusEvent} e */
  #leaveEdge(e) {
    if (!isTopOfItsClass(this)) return;
    const atStart = /** @type {HTMLElement} */ (e.target).dataset.focusEdge === 'start';
    const order = tabOrder(this);
    const fromInside = composedContains(this, /** @type {Node | null} */ (e.relatedTarget))
      || (isNowhere(/** @type {Element | null} */ (e.relatedTarget)) && holdsStops(firstCandidate(order, false)?.el ?? null));
    focusFirst(order, atStart && fromInside);
  }

  // Index of the innermost element of #lastFocusPath still in the dialog, or -1.
  /** @param {TabEntry[]} order */
  #resumeIndex(order) {
    const indexByElement = new Map(order.map(({ el }, i) => [/** @type {EventTarget} */ (el), i]));
    for (const node of this.#lastFocusPath) {
      const index = indexByElement.get(node);
      if (index !== undefined) return index;
    }
    return -1;
  }

  /** @returns {HTMLElement[]} the dialog's Tab stops, in Tab order */
  _tabStops() {
    return tabOrder(this).filter(({ stop }) => stop).map(({ el }) => el);
  }

  // A move in the DOM disconnects too. Staying open would bring the dialog back
  // visible with no Escape or Tab trap, so close it and let `close` tell the
  // owner. Only when open: a `close` handler that removes the modal lands here.
  // Not close(): the page took the dialog away, so where focus goes is the page's call.
  disconnectedCallback() {
    if (!this.#open) return;
    this.#hide();
    this.#dispatchClose();
  }
}

customElements.define('base-modal', BaseModal);
