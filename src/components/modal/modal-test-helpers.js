// Shared jsdom mount, focus-lookup and Tab-press helpers for the <base-modal> test suites
import { press } from '../../dom-test-helpers.js';

/**
 * @typedef {HTMLElement & {
 *   readonly isOpen: boolean,
 *   open: () => void,
 *   close: () => void,
 *   _getFocusableElements: () => HTMLElement[],
 * }} ModalEl
 */

/**
 * @param {string} [slottedHtml]
 * @returns {ModalEl}
 */
export function createModal(slottedHtml = '') {
  const el = /** @type {ModalEl} */ (document.createElement('base-modal'));
  if (slottedHtml) el.innerHTML = slottedHtml;
  document.body.appendChild(el);
  return el;
}

// Build a focusable button in light DOM via createElement (security hook blocks innerHTML=)
/**
 * @param {HTMLElement} modal
 * @param {string} label
 * @param {{ disabled?: boolean, hidden?: boolean, slot?: string | null }} [opts]
 */
export function appendButton(modal, label, { disabled = false, hidden = false, slot = null } = {}) {
  const btn = document.createElement('button');
  btn.textContent = label;
  if (disabled) btn.disabled = true;
  if (hidden) btn.hidden = true;
  if (slot) btn.setAttribute('slot', slot);
  modal.appendChild(btn);
  return btn;
}

/** The focused element, looked up through every nested shadow root. */
export function focused() {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/**
 * Press Tab on the focused element. jsdom has no default Tab action, so focus moves
 * only when the trap moves it; returns whether it cancelled the key.
 * @param {{ shiftKey?: boolean }} [opts]
 */
export function pressTab({ shiftKey = false } = {}) {
  return press(/** @type {Element} */ (focused()), 'Tab', { shiftKey }).defaultPrevented;
}
