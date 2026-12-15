// Shared jsdom mount and query helpers for the <base-dropdown> test files
import { $, $shadow } from '../../dom-test-helpers.js';

/**
 * @typedef {HTMLElement & { open: () => void, close: () => void, readonly isOpen: boolean }} DropdownEl
 */
/**
 * @typedef {object} ItemSpec
 * @property {string} value
 * @property {string} [label]
 * @property {string} [variant]
 * @property {boolean} [disabled]
 */

/**
 * @param {{ items?: Array<ItemSpec | 'divider'>, triggerText?: string }} [opts]
 * @returns {DropdownEl}
 */
export function createDropdown({ items = [], triggerText = 'Open' } = {}) {
  const el = /** @type {DropdownEl} */ (document.createElement('base-dropdown'));

  const trigger = document.createElement('button');
  trigger.setAttribute('slot', 'trigger');
  trigger.textContent = triggerText;
  el.appendChild(trigger);

  for (const item of items) {
    if (item === 'divider') {
      el.appendChild(document.createElement('base-dropdown-divider'));
    } else {
      const i = document.createElement('base-dropdown-item');
      i.setAttribute('value', item.value);
      if (item.variant) i.setAttribute('variant', item.variant);
      if (item.disabled) i.setAttribute('disabled', '');
      i.textContent = item.label ?? item.value;
      el.appendChild(i);
    }
  }

  document.body.appendChild(el);
  return el;
}

/** @param {Element} el */
export function menuOf(el) {
  return $shadow('[part="menu"]', el);
}

/** @param {Element} el */
export function getTrigger(el) {
  return $('[slot="trigger"]', el);
}

/**
 * Record the `detail` of every `select` event the element fires.
 * @param {HTMLElement} el
 * @returns {Array<{ value: string }>}
 */
export function collectSelects(el) {
  /** @type {Array<{ value: string }>} */
  const received = [];
  el.addEventListener('select', (e) => received.push(/** @type {CustomEvent} */ (e).detail));
  return received;
}
