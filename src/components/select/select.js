// <base-select> — custom select form control (options in select-option.js)

import { addOverlayListeners, clickedOutside, removeOverlayListeners } from '../shared/overlay-utils.js';
import { applyMenuFlip } from '../shared/menu-flip.js';
import { wrapIndex } from '../shared/menu-nav.js';
import { mountShadow } from '../shared/mount-shadow.js';
import { selectStyles } from './select-styles.js';
import { buildMenu, markSelected, filterMenu, resetFilter } from './select-menu.js';
import { createLetterJump } from './letter-jump.js';
import { upgradeProperties } from '../shared/upgrade-properties.js';
import { createTrigger, fillSizer, makePlaceholderSpan } from './select-trigger.js';
import './select-option.js';

/** @typedef {import('./select-option.js').BaseOption} BaseOption */

const selectTemplate = document.createElement('template');
selectTemplate.innerHTML = `<div part="trigger-wrap"></div>
<div part="menu" hidden></div>`;

class BaseSelect extends HTMLElement {
  static observedAttributes = ['value', 'placeholder', 'searchable', 'disabled', 'size'];

  // Member convention (library-wide — see docs/base-components.md): `#member` is
  // hard-private internal state; `_member` is deliberately reachable by a friend
  // module or test. Here select-menu.js is a friend module that reads `_menu` and
  // calls `_selectOption` — those two stay `_`; everything else is #private.
  #open = false;
  #highlightIdx = -1;
  #typeahead = createLetterJump();
  /** @type {HTMLElement} */
  #triggerWrap;
  /** @type {MutationObserver | null} */
  #observer = null;
  /** @type {HTMLInputElement | HTMLButtonElement | null} */
  #trigger = null;
  /** @type {HTMLSpanElement | null} */
  #sizer = null;

  constructor() {
    super();
    mountShadow(this, selectStyles, selectTemplate, { mode: 'open', delegatesFocus: true });
    const root = /** @type {ShadowRoot} */ (this.shadowRoot);
    /** @type {HTMLElement} */
    this._menu = /** @type {HTMLElement} */ (root.querySelector('[part="menu"]'));
    this.#triggerWrap = /** @type {HTMLElement} */ (root.querySelector('[part="trigger-wrap"]'));
  }

  connectedCallback() {
    upgradeProperties(this);
    this.#buildTrigger();
    buildMenu(this);
    this.#syncSizer();
    // childList misses attribute edits. A text replacement rebuilds the menu
    // without refreshing the closed trigger, which still shows the old label.
    this.#observer = new MutationObserver(() => { this.#rebuildMenu(); this.#syncSizer(); this.#syncTriggerText(); });
    this.#observer.observe(this, {
      childList: true, subtree: true, attributes: true, characterData: true,
      attributeFilter: ['value', 'disabled', 'action', 'label'],
    });
  }

  disconnectedCallback() {
    // Closes, not just unhooks: a moved element would come back open but undismissable.
    this.close();
    this.#observer?.disconnect();
  }

  /** @param {string} name */
  attributeChangedCallback(name) {
    if (name === 'value') this.#syncTriggerText();
    if (name === 'placeholder') { this.#syncTriggerText(); this.#syncSizer(); }
    if (name === 'size') this.#applySize();
    if (name === 'disabled') { this.#syncDisabled(); if (this.#open) this.close(); }
    if (name === 'searchable') { this.#buildTrigger(); this.#rebuildMenu(); this.#syncSizer(); }
  }

  // --- Public API ---

  get value() { return this.getAttribute('value') ?? ''; }
  /** @param {string} v */
  set value(v) { this.setAttribute('value', v); markSelected(this); }

  get selectedOption() {
    // Linear scan — never interpolate value into a CSS attribute selector.
    // Quotes/backslashes in option values would throw SyntaxError from
    // querySelector and break #syncTriggerText mid-_selectOption (menu stuck
    // open, no change event, no trigger label).
    const v = this.value;
    return [.../** @type {NodeListOf<BaseOption>} */ (this.querySelectorAll('base-option'))].find(o => o.value === v) ?? null;
  }

  get isOpen() { return this.#open; }

  get #searchable() { return this.hasAttribute('searchable'); }

  open() {
    if (this.hasAttribute('disabled')) return;
    const opening = !this.#open;
    this.#open = true;
    // Label text is not a search query. close() writes the label back.
    if (opening && this.#searchable && this.#trigger) this.#trigger.value = '';

    applyMenuFlip(this, this._menu);

    this._menu.hidden = false;

    const opts = this.#enabledOptionDivs();
    this.#highlightIdx = opts.length ? 0 : -1;
    this.#applyHighlight();

    addOverlayListeners(this, (e) => clickedOutside(e, this));
  }

  close() {
    this.#open = false;
    this._menu.hidden = true;
    this.#highlightIdx = -1;
    this.#typeahead.reset();
    removeOverlayListeners(this);

    // open() cleared the label so the query starts empty; write it back and
    // reset the filter so the next open is the full list, not a stale subset.
    if (this.#searchable) {
      this.#syncTriggerText();
      resetFilter(this);
    }
  }

  // --- Trigger ---

  #buildTrigger() {
    this.#triggerWrap.textContent = '';
    this.#sizer = document.createElement('span');
    this.#sizer.className = 'sizer';
    this.#sizer.setAttribute('aria-hidden', 'true');
    this.#triggerWrap.appendChild(this.#sizer);
    this.#syncSizer();
    this.#trigger = createTrigger(this, this.#searchable, {
      onFilter: () => this.#onFilter(),
      onKeydown: (e) => this.#onKeydown(e),
    });
    this.#triggerWrap.appendChild(this.#trigger);
    this.#applySize();
    this.#syncDisabled();
    this.#syncTriggerText();
  }

  // open() refuses while disabled, but only the native attribute stops typing.
  #syncDisabled() {
    if (this.#trigger) this.#trigger.disabled = this.hasAttribute('disabled');
  }

  #syncTriggerText() {
    if (!this.#trigger) return;
    const sel = this.selectedOption;

    if (this.#searchable) {
      // While open the input holds the user's query; close() writes the label back.
      if (!this.#open) this.#trigger.value = sel ? sel.label : '';
      this.#trigger.setAttribute('placeholder', this.getAttribute('placeholder') ?? '');
      return;
    }

    if (sel) {
      this.#trigger.textContent = sel.label;
      return;
    }

    const ph = this.getAttribute('placeholder') ?? '';
    this.#trigger.textContent = '';
    if (ph) this.#trigger.appendChild(makePlaceholderSpan(ph));
  }

  #syncSizer() {
    if (this.#sizer) fillSizer(this.#sizer, this);
  }

  #applySize() {
    const sm = this.getAttribute('size') === 'sm';
    if (this.#sizer) this.#sizer.classList.toggle('sm', sm);
    if (!this.#trigger) return;
    this.#trigger.classList.toggle('sm', sm);
  }

  // --- Selection ---

  /** @param {HTMLElement} div */
  _selectOption(div) {
    if (div.classList.contains('disabled')) return;
    const value = div.dataset.value;
    const label = div.dataset.label;
    this.setAttribute('value', /** @type {string} */ (value));
    markSelected(this);
    this.#syncTriggerText();
    this.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { value, label } }));
    this.close();
  }

  // --- Keyboard ---

  /** @param {KeyboardEvent} e */
  #onKeydown(e) {
    if (!this.#open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      this.open();
      return;
    }
    if (!this.#open) return;

    // Dismissal is independent of option count: a searchable select showing
    // "No matches" still has to close on Tab. Escape is the document listener
    // in overlay-utils, not this handler.
    if (e.key === 'Tab') {
      this.close();
      return;
    }

    const opts = this.#enabledOptionDivs();
    if (!opts.length) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.#highlightIdx = wrapIndex(this.#highlightIdx, 1, opts.length);
      this.#applyHighlight();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.#highlightIdx = wrapIndex(this.#highlightIdx, -1, opts.length);
      this.#applyHighlight();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (this.#highlightIdx >= 0 && this.#highlightIdx < opts.length) {
        this._selectOption(opts[this.#highlightIdx]);
      }
    } else if (!this.#searchable && e.key.length === 1 && /[a-z]/i.test(e.key)) {
      const idx = this.#typeahead.jump(e.key, opts.map((o) => /** @type {string} */ (o.dataset.label)));
      if (idx >= 0) {
        this.#highlightIdx = idx;
        this.#applyHighlight();
      }
    }
  }

  /** @returns {HTMLElement[]} */
  #enabledOptionDivs() {
    return [...this._menu.querySelectorAll('.option:not(.disabled)')].filter(
      d => /** @type {HTMLElement} */ (d).style.display !== 'none'
    ).map(d => /** @type {HTMLElement} */ (d));
  }

  #applyHighlight() {
    const allOpts = [...this._menu.querySelectorAll('.option')];
    const enabled = this.#enabledOptionDivs();
    for (const o of allOpts) o.classList.remove('active');
    if (this.#highlightIdx >= 0 && this.#highlightIdx < enabled.length) {
      enabled[this.#highlightIdx].classList.add('active');
    }
  }

  // --- Live edits ---

  // buildMenu makes new, unfiltered, unhighlighted rows. While open, re-apply the
  // query and keep the highlight on the same option (by value: consumers often
  // replace the elements), else on the row now nearest its old position.
  #rebuildMenu() {
    const highlighted = this.#enabledOptionDivs()[this.#highlightIdx]?.dataset.value;
    buildMenu(this);
    if (!this.#open) return;
    if (this.#searchable) this.#filterByQuery();
    const enabled = this.#enabledOptionDivs();
    const kept = enabled.findIndex((o) => o.dataset.value === highlighted);
    this.#highlightIdx = kept >= 0 ? kept : Math.min(Math.max(this.#highlightIdx, 0), enabled.length - 1);
    this.#applyHighlight();
  }

  // --- Filter (searchable) ---

  #filterByQuery() {
    filterMenu(this, /** @type {HTMLInputElement} */ (this.#trigger).value.toLowerCase());
  }

  // Apply the search filter to the menu DOM, then move the highlight to the
  // first still-visible option (or clear it). The DOM filtering itself lives in
  // select-menu.js; the highlight is this component's keyboard concern.
  #onFilter() {
    // Closed here means text written without a `beforeinput` (an extension, a
    // script). open() clears the field, so put the text back as the query.
    if (!this.#open && this.#trigger) {
      const query = this.#trigger.value;
      this.open();
      if (!this.#open) { this.#syncTriggerText(); return; }
      this.#trigger.value = query;
    }
    this.#filterByQuery();
    const enabled = this.#enabledOptionDivs();
    this.#highlightIdx = enabled.length ? 0 : -1;
    this.#applyHighlight();
  }
}

customElements.define('base-select', BaseSelect);
