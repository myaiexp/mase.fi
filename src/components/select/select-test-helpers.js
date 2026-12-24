// Shared jsdom fixtures for the <base-select> suites: build a select, reach its shadow parts
import { $shadow } from '../../dom-test-helpers.js';

/**
 * @typedef {HTMLElement & {
 *   value: string, selectedOption: HTMLElement | null, isOpen: boolean,
 *   open(): void, close(): void, disabled?: boolean, _menu: HTMLElement,
 *   _selectOption(div: HTMLElement): void,
 * }} SelectEl
 */
/** @typedef {{ value: string, label?: string, disabled?: boolean, action?: boolean }} OptionSpec */
/** @typedef {{ label: string, options: OptionSpec[] }} GroupSpec */

/**
 * @param {{ options?: OptionSpec[], groups?: GroupSpec[], placeholder?: string, searchable?: boolean, disabled?: boolean, size?: string, value?: string }} [spec]
 * @returns {SelectEl}
 */
export function createSelect({ options = [], groups = [], placeholder = '', searchable = false, disabled = false, size = '', value = '' } = {}) {
  const el = /** @type {SelectEl} */ (document.createElement('base-select'));
  if (placeholder) el.setAttribute('placeholder', placeholder);
  if (searchable) el.setAttribute('searchable', '');
  if (disabled) el.setAttribute('disabled', '');
  if (size) el.setAttribute('size', size);
  if (value) el.setAttribute('value', value);

  for (const opt of options) {
    const o = document.createElement('base-option');
    o.setAttribute('value', opt.value);
    if (opt.disabled) o.setAttribute('disabled', '');
    if (opt.action) o.setAttribute('action', '');
    o.textContent = opt.label ?? opt.value;
    el.appendChild(o);
  }

  for (const group of groups) {
    const g = document.createElement('base-option-group');
    g.setAttribute('label', group.label);
    for (const opt of group.options) {
      const o = document.createElement('base-option');
      o.setAttribute('value', opt.value);
      if (opt.disabled) o.setAttribute('disabled', '');
      o.textContent = opt.label ?? opt.value;
      g.appendChild(o);
    }
    el.appendChild(g);
  }

  document.body.appendChild(el);
  return el;
}

/** @param {HTMLElement} el */
export function getMenu(el) {
  return $shadow('[part="menu"]', el);
}

/**
 * The trigger is an input when searchable and a button otherwise; typed as the
 * input since the tests only read value/selection on the searchable form.
 * @param {HTMLElement} el
 * @returns {HTMLInputElement}
 */
export function getTrigger(el) {
  return /** @type {HTMLInputElement} */ ($shadow('[part="trigger"]', el));
}

/** @param {HTMLElement} el */
export function getOptions(el) {
  return [.../** @type {NodeListOf<HTMLElement>} */ (getMenu(el).querySelectorAll('.option'))];
}

/**
 * Labels of the options a search query leaves showing.
 * @param {HTMLElement} el
 */
export function visibleLabels(el) {
  return getOptions(el).filter((o) => o.style.display !== 'none').map((o) => o.dataset.label);
}

/**
 * Replace the whole search query and fire the `input` event the filter listens for.
 * insertText is the keystroke version, with its `beforeinput` and selection handling.
 * @param {HTMLElement} el
 * @param {string} text
 */
export function typeQuery(el, text) {
  const input = getTrigger(el);
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Insert `ch` the way a keystroke does: `beforeinput`, then the selection is replaced
 * (or `ch` goes in at the caret when it is collapsed), then `input`.
 * @param {HTMLInputElement} input
 * @param {string} ch
 */
export function insertText(input, ch) {
  input.dispatchEvent(new InputEvent('beforeinput', { data: ch, inputType: 'insertText', bubbles: true, cancelable: true }));
  // jsdom reports a caret on text inputs, so neither end is null here.
  input.setRangeText(ch, /** @type {number} */ (input.selectionStart), /** @type {number} */ (input.selectionEnd), 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
