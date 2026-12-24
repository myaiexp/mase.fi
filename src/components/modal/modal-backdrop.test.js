// @vitest-environment jsdom
// <base-modal> backdrop dismissal: only a press and a click that both land on the
// backdrop close the dialog, so a drag that starts inside it and ends outside does not.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createModal } from './modal-test-helpers.js';
import { $, $shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./modal.js');
});

afterEach(() => {
  document.body.textContent = '';
});

/** @param {EventTarget} target */
function pointerDown(target) {
  target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, cancelable: true }));
}

/** @param {EventTarget} target */
function click(target) {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
}

function openModal() {
  const modal = createModal('<input value="typed text">');
  modal.open();
  return {
    modal,
    input: $('input', modal),
    content: $shadow('[data-content]', modal),
    backdrop: $shadow('[data-backdrop]', modal),
  };
}

describe('base-modal backdrop', () => {
  it('a press and a click on the backdrop close the modal', () => {
    const { modal, backdrop } = openModal();
    pointerDown(backdrop);
    click(backdrop);
    expect(modal.isOpen).toBe(false);
    expect(modal.hasAttribute('open')).toBe(false);
  });

  it('a press and a click inside the dialog leave it open', () => {
    const { modal, content } = openModal();
    pointerDown(content);
    click(content);
    expect(modal.isOpen).toBe(true);
  });

  // The browser sends the click of a drag to the nearest common ancestor of where
  // it was pressed and released: here the backdrop, which holds the dialog.
  it('a drag from a slotted input out to the backdrop leaves the modal open', () => {
    const { modal, input, backdrop } = openModal();
    pointerDown(input);
    click(backdrop);
    expect(modal.isOpen).toBe(true);
  });

  it('sees the press even when the slotted content stops its propagation', () => {
    const { modal, input, backdrop } = openModal();
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    pointerDown(backdrop); // released outside the window: no click follows
    pointerDown(input);
    click(backdrop);
    expect(modal.isOpen).toBe(true);
  });

  it('a backdrop press counts for one click only', () => {
    const { modal, content, backdrop } = openModal();
    pointerDown(backdrop);
    click(content);
    click(backdrop);
    expect(modal.isOpen).toBe(true);
  });

  it('still closes on a backdrop click after a drag was ignored', () => {
    const { modal, input, backdrop } = openModal();
    pointerDown(input);
    click(backdrop);
    pointerDown(backdrop);
    click(backdrop);
    expect(modal.isOpen).toBe(false);
  });
});
