// @vitest-environment jsdom
// Escape with several overlays open: one press closes only the most recently opened one.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createDropdown } from '../dropdown/dropdown-test-helpers.js';
import { createSelect } from '../select/select-test-helpers.js';
import { createModal } from '../modal/modal-test-helpers.js';
import { $ } from '../../dom-test-helpers.js';
/** @import { ContextMenuEl } from '../context-menu/context-menu-test-helpers.js' */

beforeAll(async () => {
  await import('../modal/modal.js');
  await import('../dropdown/dropdown.js');
  await import('../select/select.js');
  await import('../context-menu/context-menu.js');
});

afterEach(() => { document.body.innerHTML = ''; });

const OPTIONS = [{ value: 'a', label: 'Apple' }];

/** @typedef {HTMLElement & { isOpen: boolean, open(): void }} MenuEl */
/** @typedef {{ el: HTMLElement & { isOpen: boolean }, open: () => void }} Menu */

/** @param {MenuEl} el @returns {Menu} */
const menu = (el) => ({ el, open: () => el.open() });

/** @returns {Menu} */
function contextMenu() {
  const el = /** @type {ContextMenuEl} */ (document.createElement('base-context-menu'));
  document.body.appendChild(el);
  return { el, open: () => el.show(0, 0, [{ label: 'Copy', action: () => {} }]) };
}

/** @type {Array<[string, () => Menu]>} */
const MENUS = [
  ['dropdown', () => menu(createDropdown({ items: OPTIONS }))],
  ['select', () => menu(createSelect({ options: OPTIONS }))],
  ['searchable select', () => menu(createSelect({ options: OPTIONS, searchable: true }))],
  ['context menu', contextMenu],
];

/**
 * A press as the browser delivers it: from the focused node up, and cancelable.
 * @param {EventTarget} [target]
 */
function pressEscape(target = document.body) {
  const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
}

describe('a menu open over an open modal', () => {
  it.each(MENUS)('the first Escape closes only the %s, the second closes the modal', (_name, create) => {
    const modal = createModal('<p>body</p>');
    const { el, open } = create();
    modal.appendChild(el);
    modal.open();
    open();

    pressEscape(el);
    expect(el.isOpen).toBe(false);
    expect(modal.isOpen).toBe(true);

    pressEscape(el);
    expect(modal.isOpen).toBe(false);
  });

  it('a modal opened over an open menu closes first', () => {
    const select = createSelect({ options: OPTIONS });
    const modal = createModal('<p>body</p>');
    select.open();
    modal.open();

    pressEscape();
    expect(modal.isOpen).toBe(false);
    expect(select.isOpen).toBe(true);

    pressEscape();
    expect(select.isOpen).toBe(false);
  });
});

describe('two overlays of the same kind', () => {
  it('Escape closes the inner modal and leaves the outer one open', () => {
    const outer = createModal('<p>outer</p>');
    const inner = createModal('<p>inner</p>');
    outer.open();
    inner.open();

    pressEscape();
    expect(inner.isOpen).toBe(false);
    expect(outer.isOpen).toBe(true);

    pressEscape();
    expect(outer.isOpen).toBe(false);
  });

  it('a modal reopened on top of another closes first', () => {
    const a = createModal();
    const b = createModal();
    a.open();
    b.open();
    a.close();
    a.open();

    pressEscape();
    expect([a.isOpen, b.isOpen]).toEqual([false, true]);
  });

  it('Escape closes the menu opened last', () => {
    const first = createSelect({ options: OPTIONS });
    const second = createSelect({ options: OPTIONS });
    first.open();
    second.open();

    pressEscape();
    expect([first.isOpen, second.isOpen]).toEqual([true, false]);
  });

  it('an open overlay removed from the page no longer holds the key', () => {
    const modal = createModal();
    const select = createSelect({ options: OPTIONS });
    modal.open();
    select.open();
    select.remove();

    pressEscape();
    expect(modal.isOpen).toBe(false);
  });
});

describe('Escape shared with the host page', () => {
  it('a menu marks the key handled before the page\'s own listeners see it', () => {
    const select = createSelect({ options: OPTIONS });
    const seen = vi.fn();
    select.addEventListener('keydown', (e) => seen(e.defaultPrevented), { once: true });
    select.open();

    pressEscape(select);
    expect(seen).toHaveBeenCalledWith(true);
  });

  it('a menu closes even when the page has cancelled the key already', () => {
    const select = createSelect({ options: OPTIONS });
    const cancel = (/** @type {Event} */ e) => e.preventDefault();
    window.addEventListener('keydown', cancel, { capture: true, once: true });
    select.open();

    pressEscape(select);
    expect(select.isOpen).toBe(false);
  });

  it('a modal stays open when a widget inside it handled the key', () => {
    const modal = createModal('<input>');
    const input = $('input', modal);
    input.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    modal.open();

    pressEscape(input);
    expect(modal.isOpen).toBe(true);

    pressEscape(input);
    expect(modal.isOpen).toBe(false);
  });
});
