// <base-dropdown> — accessible dropdown menu (item and divider in dropdown-item.js)

import { addOverlayListeners, clickedOutside, removeOverlayListeners } from '../shared/overlay-utils.js';
import { applyMenuFlip } from '../shared/menu-flip.js';
import { wrapIndex } from '../shared/menu-nav.js';
import { MENU_SURFACE_CSS } from '../shared/menu-styles.js';
import { mountShadow } from '../shared/mount-shadow.js';
import { shadowStyles } from '../shared/shadow-styles.js';
import { token } from '../shared/token-fallbacks.js';
import './dropdown-item.js';

/** @typedef {import('./dropdown-item.js').BaseDropdownItem} BaseDropdownItem */

// ─── base-dropdown ───────────────────────────────────────────────────────────

const dropdownStyles = shadowStyles(`
  :host {
    display: inline-block;
    position: relative;
    font-family: ${token.fontMono};
  }
  [part="menu"] {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 100;
    min-width: 160px;${MENU_SURFACE_CSS}
  }
  [part="menu"].flip {
    top: auto;
    bottom: 100%;
  }
  [part="menu"][hidden] {
    display: none;
  }
`);

const dropdownTemplate = document.createElement('template');
dropdownTemplate.innerHTML = `<slot name="trigger"></slot>
<div part="menu" hidden>
  <slot name="items"></slot>
</div>`;

class BaseDropdown extends HTMLElement {
  // Member convention (library-wide — see docs/base-components.md): `#member` is
  // hard-private internal state; `_member` is deliberately reachable by a friend
  // module or test. This component has no friend module, so every member is #.
  #open = false;
  // Items already wired with click/keydown listeners. A WeakSet keyed on the
  // element avoids stamping a bookkeeping flag onto the public DOM node (which
  // would survive detach/reattach and leak into the element's namespace) and
  // lets GC reclaim removed items.
  /** @type {WeakSet<BaseDropdownItem>} */
  #boundItems = new WeakSet();
  /** @type {HTMLElement} */
  #menu;
  /** @type {MutationObserver | null} */
  #observer = null;
  /** @type {Element | null} */
  #trigger = null;
  /** @type {(() => void) | null} */
  #onTriggerClick = null;

  constructor() {
    super();
    mountShadow(this, dropdownStyles, dropdownTemplate);
    this.#menu = /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.shadowRoot).querySelector('[part="menu"]'));
  }

  connectedCallback() {
    // Bind a trigger that is already a child; the observer below sees later changes only
    this.#bindTrigger();

    // Also bind items — forward keydown events for arrow/enter navigation
    this.#bindItems();

    // Watch for dynamically added children (items added after connectedCallback)
    this.#observer = new MutationObserver(() => {
      this.#bindTrigger();
      this.#bindItems();
    });
    this.#observer.observe(this, { childList: true });
  }

  disconnectedCallback() {
    // Closes, not just unhooks: a moved element would come back open but undismissable.
    this.#hideMenu();
    this.#observer?.disconnect();
  }

  #bindTrigger() {
    const trigger = this.querySelector('[slot="trigger"]');
    if (trigger && trigger !== this.#trigger) {
      this.#trigger?.removeEventListener('click', /** @type {EventListener} */ (this.#onTriggerClick));
      this.#trigger = trigger;
      this.#onTriggerClick = () => {
        this.isOpen ? this.close() : this.open();
      };
      trigger.addEventListener('click', this.#onTriggerClick);
    }
  }

  #bindItems() {
    const items = this.#items();
    for (const item of items) {
      if (!this.#boundItems.has(item)) {
        this.#boundItems.add(item);
        item.addEventListener('click', () => this.#selectItem(item));
        item.addEventListener('keydown', (e) => this.#onItemKeydown(/** @type {KeyboardEvent} */ (e), item));
      }
    }
  }

  /** @returns {BaseDropdownItem[]} */
  #items() {
    return [.../** @type {NodeListOf<BaseDropdownItem>} */ (this.querySelectorAll('base-dropdown-item'))];
  }

  // Closes before `select`, so a handler finds focus on the trigger. One that opens a
  // native dialog would otherwise have it give focus back to the hidden item.
  /** @param {BaseDropdownItem} item */
  #selectItem(item) {
    if (item.disabled) return;
    const { value } = item;
    this.close();
    this.dispatchEvent(new CustomEvent('select', { bubbles: true, detail: { value } }));
  }

  /**
   * @param {KeyboardEvent} e
   * @param {BaseDropdownItem} item
   */
  #onItemKeydown(e, item) {
    // Tab moves focus to the next real tab stop. Close without preventDefault so
    // that move still happens; leaving the menu open paints it over the page.
    // Shift+Tab is the same key. <base-select> closes on Tab for the same reason.
    // Not close(): with focus on the trigger, Shift+Tab would skip past it.
    if (e.key === 'Tab') {
      this.#hideMenu();
      return;
    }

    // Pre-filtered to enabled items, so wrapIndex alone lands on a valid target
    // (no skip loop). A disabled item is not in the list, so its idx of -1 wraps
    // to the first/last enabled item — the same convention menu-nav documents.
    const items = this.#items().filter(i => !i.disabled);
    const idx = items.indexOf(item);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length) items[wrapIndex(idx, 1, items.length)].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) items[wrapIndex(idx, -1, items.length)].focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Choosing puts focus on the trigger, so a held Enter presses that and reopens
      // the menu. Its repeats must not choose the first item, over and over.
      if (!e.repeat) this.#selectItem(item);
    }
  }

  open() {
    this.#open = true;

    applyMenuFlip(this, this.#menu);

    this.#menu.hidden = false;

    // Focus first enabled item
    const first = this.#items().find(i => !i.disabled);
    first?.focus();

    addOverlayListeners(this, (e) => clickedOutside(e, this));
  }

  // Hiding the focused item would drop focus to <body>, so the trigger takes it. Focus
  // that is already elsewhere (as after an outside click) stays there.
  close() {
    const hadFocus = this.#menuHasFocus();
    this.#hideMenu();
    if (hadFocus) /** @type {HTMLElement | null} */ (this.#trigger)?.focus();
  }

  // Whether focus is on anything in the menu. A child that is neither the trigger nor in
  // the menu's slot is not rendered, so it cannot have focus.
  #menuHasFocus() {
    if (!this.#open) return false;
    const { activeElement } = /** @type {Document | ShadowRoot} */ (this.getRootNode());
    return !!activeElement && activeElement !== this
      && this.contains(activeElement) && !this.#trigger?.contains(activeElement);
  }

  #hideMenu() {
    this.#open = false;
    this.#menu.hidden = true;
    removeOverlayListeners(this);
  }

  get isOpen() {
    return this.#open;
  }
}

customElements.define('base-dropdown', BaseDropdown);
