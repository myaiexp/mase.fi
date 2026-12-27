// <base-tabs> + <base-tab> — accessible tab panel component with keyboard navigation
import { nextEnabledIndex } from '../shared/menu-nav.js';
import { mountShadow } from '../shared/mount-shadow.js';
import { tabsStyles, tabsTemplate } from './tabs-styles.js';
import { upgradeProperties } from '../shared/upgrade-properties.js';

// Panels need a stable id for aria-controls. An author-set id wins; otherwise
// one is assigned once and kept, so a tablist update does not retarget AT.
let tabPanelSeq = 0;
/** @param {HTMLElement} tabEl */
function ensurePanelId(tabEl) {
  if (!tabEl.id) {
    tabPanelSeq += 1;
    tabEl.id = `base-tab-panel-${tabPanelSeq}`;
  }
  return tabEl.id;
}

class BaseTabs extends HTMLElement {
  // Member convention (library-wide — see docs/base-components.md): `#member` is
  // hard-private internal state; `_member` is deliberately reachable by a friend
  // module or test. Here `_updateTabs` is reached by the sibling BaseTab class
  // (on attribute changes) and by tabs.test.js — it stays `_`; everything else
  // is #private.
  /** @type {HTMLElement} */
  #tablist;
  #activeIndex = 0;
  // The tab at #activeIndex, so an update finds it again after tabs around it were added,
  // removed or moved. `active` cannot tell: a tab shown by default does not carry it.
  /** @type {HTMLElement | undefined} */
  #activeTab;
  /** @type {HTMLElement[]} */
  #tabs = [];
  // Each tab keeps one button for as long as it exists. Replacing the button on an
  // update would drop the keyboard focus it may hold.
  /** @type {WeakMap<HTMLElement, HTMLButtonElement>} */
  #buttons = new WeakMap();
  // Set while selectTab is moving the `active` attribute between tabs, so the
  // resulting BaseTab.attributeChangedCallback → _updateTabs re-entry is skipped:
  // halfway through the move no tab or two tabs are marked, and _updateTabs would
  // pick the active index from that.
  #syncingActiveAttr = false;

  constructor() {
    super();
    mountShadow(this, tabsStyles, tabsTemplate);
    const root = /** @type {ShadowRoot} */ (this.shadowRoot);
    this.#tablist = /** @type {HTMLElement} */ (root.querySelector('[role="tablist"]'));

    this.#tablist.addEventListener('keydown', (e) => this.#onKeydown(/** @type {KeyboardEvent} */ (e)));

    const slot = /** @type {HTMLSlotElement} */ (root.querySelector('slot'));
    slot.addEventListener('slotchange', () => this._updateTabs());
  }

  connectedCallback() {
    this._updateTabs();
    // After _updateTabs: the activeIndex setter selects among the built tabs.
    upgradeProperties(this);
  }

  get activeIndex() {
    return this.#activeIndex;
  }

  /** @param {number} i */
  set activeIndex(i) {
    this.selectTab(i);
  }

  _updateTabs() {
    // Ignore the re-entrant call selectTab provokes when it moves `active`.
    if (this.#syncingActiveAttr) return;

    const children = /** @type {HTMLElement[]} */ (Array.from(this.children)).filter(
      (el) => el.tagName.toLowerCase() === 'base-tab'
    );
    this.#tabs = children;

    // Only a tab button can hold focus here; panel content is outside the shadow root.
    const focused = /** @type {HTMLButtonElement | null} */ (/** @type {ShadowRoot} */ (this.shadowRoot).activeElement);
    this.#placeButtons(children.map((tabEl) => this.#syncButton(tabEl)));

    // Not through selectTab: an update of the tabs is not a tab-change.
    this.#show(this.#pickActiveIndex());
    if (focused) this.#keepFocus(focused);
  }

  // The button of `tabEl`, created on first use, with its label and state copied from it.
  /**
   * @param {HTMLElement} tabEl
   * @returns {HTMLButtonElement}
   */
  #syncButton(tabEl) {
    let btn = this.#buttons.get(tabEl);
    if (!btn) {
      btn = document.createElement('button');
      btn.setAttribute('role', 'tab');
      // Looked up on click, because the tab's index changes as others come and go.
      btn.addEventListener('click', () => this.selectTab(this.#tabs.indexOf(tabEl)));
      this.#buttons.set(tabEl, btn);
    }
    const panelId = ensurePanelId(tabEl);
    btn.id = `${panelId}-tab`;
    btn.setAttribute('aria-controls', panelId);
    tabEl.setAttribute('role', 'tabpanel');
    tabEl.setAttribute('aria-labelledby', btn.id);

    const label = tabEl.getAttribute('label') || '';
    if (btn.textContent !== label) btn.textContent = label;
    btn.disabled = tabEl.hasAttribute('disabled');
    if (btn.disabled) btn.setAttribute('aria-disabled', 'true');
    else btn.removeAttribute('aria-disabled');
    return btn;
  }

  // Make `buttons` the tablist's children, touching only those out of place: moving a
  // button in the DOM blurs it.
  /** @param {HTMLButtonElement[]} buttons */
  #placeButtons(buttons) {
    for (const btn of [...this.#tablist.children]) {
      if (!buttons.includes(/** @type {HTMLButtonElement} */ (btn))) btn.remove();
    }
    buttons.forEach((btn, i) => {
      const current = this.#tablist.children[i] ?? null;
      if (current !== btn) this.#tablist.insertBefore(btn, current);
    });
  }

  // After an update, put focus back on the button that had it, or on the selected one
  // if that button is gone or disabled. The user did not ask for it, so do not scroll.
  /** @param {HTMLButtonElement} focused */
  #keepFocus(focused) {
    const usable = focused.isConnected && !focused.disabled;
    const target = usable ? focused : this.#buttons.get(this.#tabs[this.#activeIndex]);
    const { activeElement } = /** @type {ShadowRoot} */ (this.shadowRoot);
    if (target !== activeElement) target?.focus({ preventScroll: true });
  }

  // The tab an update selects: the one marked `active`, else the one on show (or, if
  // it is gone, the tab now at its index), else the first enabled tab. A disabled tab
  // is passed over because its button cannot take focus, and as the only Tab stop it
  // would make the tablist unreachable by keyboard. It is picked only when every tab is
  // disabled. `active` stays on a disabled tab, so enabling it selects it again.
  /** @returns {number} */
  #pickActiveIndex() {
    const tabs = this.#tabs;
    /** @type {(el: HTMLElement) => boolean} */
    const isEnabled = (el) => !el.hasAttribute('disabled');
    const shown = this.#activeTab ? tabs.indexOf(this.#activeTab) : -1;
    const current = shown !== -1 ? shown : Math.max(0, Math.min(this.#activeIndex, tabs.length - 1));

    const marked = tabs.findIndex((el) => el.hasAttribute('active') && isEnabled(el));
    if (marked !== -1) return marked;
    if (tabs[current] && isEnabled(tabs[current])) return current;
    const firstEnabled = tabs.findIndex(isEnabled);
    if (firstEnabled !== -1) return firstEnabled;
    const markedDisabled = tabs.findIndex((el) => el.hasAttribute('active'));
    return markedDisabled !== -1 ? markedDisabled : current;
  }

  /** @param {number} index */
  selectTab(index) {
    // The public activeIndex setter passes on whatever a host assigns. '1' would find
    // a tab here and then equal no index below, so only an integer is looked up.
    if (!Number.isInteger(index)) return;
    const tabEls = this.#tabs;
    const tabEl = tabEls[index];
    if (!tabEl || tabEl.hasAttribute('disabled')) return;

    // Persist the selection onto the light DOM by moving the `active` attribute
    // to the chosen tab. _updateTabs reruns on every slotchange and on any
    // observed attribute change of any tab, and it reconstructs the active index
    // from this attribute — so without moving it, a later update (e.g. a host
    // app editing another tab's label) would snap the selection back to whichever
    // tab carried the original `active`. Guarded to only mutate attributes that
    // actually change. Each mutation synchronously re-enters _updateTabs via
    // BaseTab.attributeChangedCallback; #syncingActiveAttr makes that a no-op.
    this.#syncingActiveAttr = true;
    tabEls.forEach((el, i) => {
      if (i === index) {
        if (!el.hasAttribute('active')) el.setAttribute('active', '');
      } else if (el.hasAttribute('active')) {
        el.removeAttribute('active');
      }
    });
    this.#syncingActiveAttr = false;

    this.#show(index);

    this.dispatchEvent(new CustomEvent('tab-change', {
      detail: { index, label: tabEl.getAttribute('label') || '' },
      bubbles: true,
      composed: true,
    }));
  }

  // Make the tab at `index` the selected one: its button, and its panel on show.
  /** @param {number} index */
  #show(index) {
    this.#activeIndex = index;
    this.#activeTab = this.#tabs[index];

    const buttons = /** @type {NodeListOf<HTMLButtonElement>} */ (this.#tablist.querySelectorAll('button'));
    buttons.forEach((btn, idx) => {
      const isActive = idx === this.#activeIndex;
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.setAttribute('tabindex', isActive ? '0' : '-1');
    });

    // Show/hide panels
    this.#tabs.forEach((tabEl, idx) => {
      tabEl.style.display = idx === this.#activeIndex ? '' : 'none';
    });
  }

  /** @param {KeyboardEvent} e */
  #onKeydown(e) {
    if (this.#tabs.length === 0) return;
    // Alt+Left and Cmd+Left are the browser's Back.
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      this.#moveActive(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      this.#moveActive(-1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.selectTab(this.#activeIndex);
    }
  }

  // Step the active tab by `direction`, wrapping and skipping disabled tabs via
  // the shared bounded-lap helper (all-disabled terminates instead of spinning).
  /** @param {number} direction */
  #moveActive(direction) {
    const idx = nextEnabledIndex(
      this.#activeIndex,
      direction,
      this.#tabs.length,
      (i) => this.#tabs[i].hasAttribute('disabled'),
    );
    if (idx === -1) return;
    this.selectTab(idx);
    // Roving tabindex: focus follows the selection on arrow keys only, so setting
    // activeIndex never steals it. Read after selectTab, because a tab-change
    // listener can change the selection or the tabs.
    this.#buttons.get(this.#tabs[this.#activeIndex])?.focus();
  }
}

customElements.define('base-tabs', BaseTabs);

// <base-tab> is a simple container; the parent <base-tabs> owns all display
// logic (show/hide via #show), so no connection-time work is needed here.
class BaseTab extends HTMLElement {
  static observedAttributes = ['label', 'active', 'disabled'];

  attributeChangedCallback() {
    // Notify parent to re-evaluate if needed
    const parent = /** @type {BaseTabs | null} */ (this.closest('base-tabs'));
    if (parent && typeof parent._updateTabs === 'function') {
      parent._updateTabs();
    }
  }
}

customElements.define('base-tab', BaseTab);
