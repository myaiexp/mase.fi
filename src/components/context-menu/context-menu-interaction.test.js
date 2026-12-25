// @vitest-environment jsdom
// base-context-menu click, keyboard, close triggers and listener cleanup
import { describe, it, expect, vi } from 'vitest';
import { installMenuHooks, createMenu, menuOf, makeZone, makeSampleItems, fireContextMenu } from './context-menu-test-helpers.js';
import { $shadow, shadow, nextTask, press, trackDocumentListeners } from '../../dom-test-helpers.js';
/** @import { MenuItem } from './context-menu.js' */

describe('base-context-menu interaction', () => {
  installMenuHooks();

  // 14. Clicking an item calls its action and closes menu
  it('clicking an item calls its action and closes menu', () => {
    const cm = createMenu();
    const action = vi.fn();
    cm.show(100, 100, [{ label: 'Do it', action }]);

    const menu = menuOf(cm);
    const item = /** @type {HTMLElement} */ (menu.querySelector('.item'));
    item.click();

    expect(action).toHaveBeenCalled();
    expect(cm.isOpen).toBe(false);
  });

  // 15. Clicking a disabled item does nothing
  it('clicking a disabled item does nothing', () => {
    const cm = createMenu();
    const action = vi.fn();
    cm.show(100, 100, [{ label: 'Nope', action, disabled: true }]);

    const menu = menuOf(cm);
    const item = /** @type {HTMLElement} */ (menu.querySelector('.item'));
    item.click();

    expect(action).not.toHaveBeenCalled();
    expect(cm.isOpen).toBe(true);
  });

  // 16. Clicking a separator does nothing
  it('clicking a separator does nothing', async () => {
    const cm = createMenu();
    cm.show(100, 100, makeSampleItems());
    await nextTask(); // the outside-click listener, which must not take this for one

    const menu = menuOf(cm);
    const hr = /** @type {HTMLElement} */ (menu.querySelector('hr'));
    hr.click();

    expect(cm.isOpen).toBe(true);
  });

  // 17. ArrowDown moves highlight to next non-separator non-disabled item
  it('ArrowDown moves highlight to next non-separator non-disabled item', () => {
    const cm = createMenu();
    cm.show(100, 100, [
      { label: 'A', action: () => {} },
      { separator: true },
      { label: 'B', action: () => {}, disabled: true },
      { label: 'C', action: () => {} },
    ]);

    // First ArrowDown: highlight A (index 0)
    press(document, 'ArrowDown');
    let highlighted = $shadow('.item.highlighted', cm);
    expect(highlighted.textContent).toBe('A');

    // Second ArrowDown: skip separator and disabled, highlight C (index 3)
    press(document, 'ArrowDown');
    highlighted = $shadow('.item.highlighted', cm);
    expect(highlighted.textContent).toBe('C');
  });

  // 18. ArrowUp moves highlight to previous non-separator non-disabled item
  it('ArrowUp moves highlight to previous non-separator non-disabled item', () => {
    const cm = createMenu();
    cm.show(100, 100, [
      { label: 'A', action: () => {} },
      { separator: true },
      { label: 'B', action: () => {}, disabled: true },
      { label: 'C', action: () => {} },
    ]);

    // ArrowUp from -1 wraps to end: highlight C (index 3)
    press(document, 'ArrowUp');
    let highlighted = $shadow('.item.highlighted', cm);
    expect(highlighted.textContent).toBe('C');

    // Another ArrowUp: skip disabled and separator, highlight A (index 0)
    press(document, 'ArrowUp');
    highlighted = $shadow('.item.highlighted', cm);
    expect(highlighted.textContent).toBe('A');
  });

  // The menu closes on any scroll, so an arrow left to the browser would scroll the
  // page and close it on the first press. Enter is the menu's even with no highlight.
  it.each(['ArrowDown', 'ArrowUp', 'Enter'])('%s is cancelled while the menu is open', (key) => {
    const cm = createMenu();
    cm.show(100, 100, makeSampleItems());
    expect(press(document.body, key).defaultPrevented).toBe(true);
  });

  it('a key the menu does not use is left to the browser', () => {
    const cm = createMenu();
    cm.show(100, 100, makeSampleItems());
    expect(press(document.body, 'a').defaultPrevented).toBe(false);
  });

  // nextEnabledIndex stops after one lap; a loop without that bound never
  // returns here and the key press hangs the page.
  it.each(['ArrowDown', 'ArrowUp'])('%s highlights nothing when every item is disabled or a separator', (key) => {
    const cm = createMenu();
    const action = vi.fn();
    cm.show(100, 100, [
      { label: 'A', action, disabled: true },
      { separator: true },
      { label: 'B', action, disabled: true },
    ]);

    press(document, key);
    expect(shadow(cm).querySelector('.item.highlighted')).toBeNull();

    // With no highlight, Enter has nothing to run and the menu stays up.
    press(document, 'Enter');
    expect(action).not.toHaveBeenCalled();
    expect(cm.isOpen).toBe(true);
  });

  // 19. Enter on highlighted item calls action and closes
  it('Enter on highlighted item calls action and closes', () => {
    const cm = createMenu();
    const action = vi.fn();
    cm.show(100, 100, [{ label: 'Go', action }]);

    // Highlight first item
    press(document, 'ArrowDown');
    // Enter
    press(document, 'Enter');

    expect(action).toHaveBeenCalled();
    expect(cm.isOpen).toBe(false);
  });

  // The actions are the host app's code: one that throws must not leave the menu over the page.
  it('closes the menu when the action throws, and still reports the error', () => {
    const cm = createMenu();
    const boom = new Error('host action failed');
    cm.show(100, 100, [{ label: 'Boom', action: () => { throw boom; } }]);
    /** @type {unknown[]} */
    const reported = [];
    const onError = (/** @type {ErrorEvent} */ e) => { e.preventDefault(); reported.push(e.error); };
    window.addEventListener('error', onError);
    $shadow('.item', cm).click();
    window.removeEventListener('error', onError);

    expect(reported).toEqual([boom]);
    expect(cm.isOpen).toBe(false);
  });

  it('an enabled item with no action closes the menu without an error', () => {
    const cm = createMenu();
    cm.show(100, 100, [{ label: 'Just a label' }]);
    const onError = vi.fn((/** @type {ErrorEvent} */ e) => e.preventDefault());
    window.addEventListener('error', onError);
    $shadow('.item', cm).click();
    window.removeEventListener('error', onError);

    expect(onError).not.toHaveBeenCalled();
    expect(cm.isOpen).toBe(false);
  });

  it('a menu the action opens with show() stays open', () => {
    const cm = createMenu();
    cm.show(100, 100, [{ label: 'More', action: () => cm.show(100, 100, [{ label: 'Second' }]) }]);
    $shadow('.item', cm).click();
    expect(cm.isOpen).toBe(true);
    expect($shadow('.item', cm).textContent).toBe('Second');
  });

  // 20. Escape closes the menu
  it('Escape closes the menu', () => {
    const cm = createMenu();
    cm.show(100, 100, [{ label: 'A', action: () => {} }]);
    expect(cm.isOpen).toBe(true);

    press(document, 'Escape');
    expect(cm.isOpen).toBe(false);
  });

  // 21. Click outside closes the menu
  it('click outside closes the menu', async () => {
    const cm = createMenu();
    cm.show(100, 100, [{ label: 'A', action: () => {} }]);
    expect(cm.isOpen).toBe(true);

    await nextTask(); // outside-click listener attaches in the next task
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(cm.isOpen).toBe(false);
  });

  // 22. Scroll closes the menu
  it('scroll closes the menu', () => {
    const cm = createMenu();
    cm.show(100, 100, [{ label: 'A', action: () => {} }]);
    expect(cm.isOpen).toBe(true);

    window.dispatchEvent(new Event('scroll'));
    expect(cm.isOpen).toBe(false);
  });

  // 23. Window blur closes the menu
  it('window blur closes the menu', () => {
    const cm = createMenu();
    cm.show(100, 100, [{ label: 'A', action: () => {} }]);
    expect(cm.isOpen).toBe(true);

    window.dispatchEvent(new Event('blur'));
    expect(cm.isOpen).toBe(false);
  });

  // 24. A right-click no zone answers closes the current menu. The native menu is
  // about to open, and a right-click sends no `click` for the outside-click listener.
  it('a contextmenu event outside every zone closes the current menu', () => {
    const cm = createMenu();
    cm.register('zone', {
      selector: '.zone',
      items: () => [{ label: 'A', action: () => {} }],
    });

    fireContextMenu(makeZone());
    expect(cm.isOpen).toBe(true);

    const second = fireContextMenu(document.body);
    expect(cm.isOpen).toBe(false);
    expect(menuOf(cm).hidden).toBe(true);
    expect(second.defaultPrevented).toBe(false);
  });

  it.each([['null', null], ['an empty list', []]])('a contextmenu event whose zone returns %s closes the current menu', (_name, declined) => {
    const cm = createMenu();
    /** @type {import('vitest').Mock<() => MenuItem[] | null>} */
    const items = vi.fn(() => declined);
    items.mockReturnValueOnce([{ label: 'A', action: () => {} }]);
    cm.register('zone', { selector: '.zone', items });
    const zone = makeZone();

    fireContextMenu(zone);
    expect(cm.isOpen).toBe(true);

    const second = fireContextMenu(zone);
    expect(items).toHaveBeenCalledTimes(2);
    expect(cm.isOpen).toBe(false);
    expect(menuOf(cm).hidden).toBe(true);
    expect(second.defaultPrevented).toBe(false);
  });

  // 25. disconnectedCallback removes document contextmenu listener
  it('disconnectedCallback removes document contextmenu listener', () => {
    const cm = createMenu();
    const items = vi.fn(() => [{ label: 'A', action: () => {} }]);
    cm.register('test', { selector: '.zone', items });

    const zone = makeZone();

    cm.remove();

    items.mockClear();
    fireContextMenu(zone);
    expect(items).not.toHaveBeenCalled();
  });

  // 26. close() removes what show() added; disconnecting removes the rest
  it('close() leaves only the connection listeners on document, and disconnect removes those', async () => {
    const listeners = trackDocumentListeners();
    const cm = createMenu();
    const connected = ['contextmenu', 'keydown', 'pointerdown'];
    expect(listeners.live().sort()).toEqual(connected);

    cm.show(100, 100, [{ label: 'A', action: () => {} }]);
    await nextTask(); // outside-click listener attaches in the next task
    expect(listeners.live().sort()).toEqual(['click', 'contextmenu', 'keydown', 'keydown', 'keydown', 'pointerdown', 'pointerdown']);

    cm.close();
    expect(listeners.live().sort()).toEqual(connected);

    cm.remove();
    expect(listeners.live()).toEqual([]);
  });

  // A leaked window listener would only close a closed menu again, which isOpen
  // cannot show, so this counts the calls.
  it.each(['scroll', 'blur'])('window %s after close() no longer reaches the menu', (type) => {
    const cm = createMenu();
    const close = vi.spyOn(cm, 'close');
    cm.show(100, 100, [{ label: 'A', action: () => {} }]);
    cm.close();
    close.mockClear();

    window.dispatchEvent(new Event(type));
    expect(close).not.toHaveBeenCalled();
  });
});
