// @vitest-environment jsdom
// Clicks between components: an open menu closes on a click in a modal body or on another
// menu's trigger, and a menu nested in a foreign shadow root survives its own trigger click.
// A drag from inside an open menu to the page leaves it open.
// A click stopped before it reaches document still closes an open menu.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createDropdown, getTrigger as dropdownTrigger } from '../dropdown/dropdown-test-helpers.js';
import { createSelect, getTrigger as selectTrigger } from '../select/select-test-helpers.js';
import { createModal } from '../modal/modal-test-helpers.js';
import { $shadow, nextTask } from '../../dom-test-helpers.js';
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
/** @type {Array<[string, () => MenuEl, (el: MenuEl) => HTMLElement]>} */
const MENUS = [
  ['dropdown', () => createDropdown({ items: OPTIONS }), dropdownTrigger],
  ['select', () => createSelect({ options: OPTIONS }), selectTrigger],
  ['searchable select', () => createSelect({ options: OPTIONS, searchable: true }), selectTrigger],
];

describe('clicks inside an open modal', () => {
  it.each(MENUS)('a click on the modal body closes an open %s and leaves the modal open', async (_name, create) => {
    const modal = createModal('<p>body</p>');
    const menu = create();
    modal.appendChild(menu);
    modal.open();
    menu.open();
    await nextTask();

    /** @type {HTMLElement} */ (modal.querySelector('p')).click();

    expect(menu.isOpen).toBe(false);
    expect(modal.isOpen).toBe(true);
  });

  it('a click on slotted content reaches a handler delegated on document', () => {
    const modal = createModal('<p>body</p>');
    modal.open();
    const onClick = vi.fn();
    document.addEventListener('click', onClick, { once: true });

    /** @type {HTMLElement} */ (modal.querySelector('p')).click();

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('one open menu at a time', () => {
  const pairs = MENUS.flatMap(([openName, createOpen]) => MENUS.map(
    ([clickedName, createClicked, trigger]) => /** @type {const} */ ([openName, clickedName, createOpen, createClicked, trigger]),
  ));

  it.each(pairs)('an open %s closes when a %s trigger is clicked', async (_a, _b, createOpen, createClicked, trigger) => {
    const first = createOpen();
    const second = createClicked();
    first.open();
    await nextTask();

    trigger(second).click();

    expect(first.isOpen).toBe(false);
    expect(second.isOpen).toBe(true);
  });
});

describe('a click that never bubbles to document', () => {
  it.each(MENUS)('closes an open %s when its target stops it', async (_name, create) => {
    const menu = create();
    const panel = document.createElement('div');
    panel.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(panel);
    menu.open();
    await nextTask();

    panel.click();

    expect(menu.isOpen).toBe(false);
  });

  it.each(MENUS)('on a context menu item closes an open %s, and stays hidden from the page', async (_name, create) => {
    const menu = create();
    const contextMenu = /** @type {ContextMenuEl} */ (document.createElement('base-context-menu'));
    document.body.appendChild(contextMenu);
    const action = vi.fn();
    const onPageClick = vi.fn();
    document.addEventListener('click', onPageClick);
    menu.open();
    contextMenu.show(0, 0, [{ label: 'Copy', action }]);
    await nextTask();

    $shadow('.item', contextMenu).click();
    document.removeEventListener('click', onPageClick);

    expect(action).toHaveBeenCalledTimes(1);
    expect(menu.isOpen).toBe(false);
    expect(onPageClick).not.toHaveBeenCalled();
  });
});

describe('a drag that starts in an open menu', () => {
  it.each(MENUS)('and ends outside leaves the %s open', async (_name, create) => {
    const menu = create();
    menu.open();
    await nextTask();

    const part = $shadow('[part="menu"]', menu);
    part.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    expect(menu.isOpen).toBe(true);
  });
});

describe('a menu inside another component\'s shadow root', () => {
  // On document, e.target is the outer host there, which no menu contains.
  it.each(MENUS)('a click inside an open %s is not an outside click', async (_name, create, trigger) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const menu = create();
    host.attachShadow({ mode: 'open' }).appendChild(menu);
    menu.open();
    await nextTask();
    const close = vi.spyOn(/** @type {any} */ (menu), 'close');

    // An inert child: the trigger itself would toggle the menu shut.
    const inert = document.createElement('i');
    trigger(menu).parentNode?.appendChild(inert);
    inert.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));

    expect(close).not.toHaveBeenCalled();
    expect(menu.isOpen).toBe(true);
  });
});
