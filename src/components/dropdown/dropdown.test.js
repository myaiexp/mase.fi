// @vitest-environment jsdom
// <base-dropdown> open/close, select events, disabled items, flip and divider
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createDropdown, getTrigger, menuOf, collectSelects } from './dropdown-test-helpers.js';
import { $, $shadow, stubRect, unstubRect, nextTask, press } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./dropdown.js');
});

describe('base-dropdown', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('menu is hidden by default', () => {
    const el = createDropdown({ items: [{ value: 'a', label: 'A' }] });
    expect(el.isOpen).toBe(false);
    const menu = menuOf(el);
    expect(menu.hidden).toBe(true);
  });

  it('trigger click opens the menu', () => {
    const el = createDropdown({ items: [{ value: 'a', label: 'A' }] });
    getTrigger(el).click();
    expect(el.isOpen).toBe(true);
    const menu = menuOf(el);
    expect(menu.hidden).toBe(false);
  });

  it('clicking an item fires select event with correct value', () => {
    const el = createDropdown({ items: [{ value: 'foo', label: 'Foo' }] });
    getTrigger(el).click();

    const received = collectSelects(el);

    const item = $('base-dropdown-item', el);
    item.click();

    expect(received).toHaveLength(1);
    expect(received[0].value).toBe('foo');
  });

  it('select bubbles to a listener on a parent', () => {
    const el = createDropdown({ items: [{ value: 'edit' }] });
    const received = collectSelects(document.body);
    el.open();
    $('base-dropdown-item', el).click();
    expect(received).toEqual([{ value: 'edit' }]);
  });

  it('an item with no value attribute fires select with an empty value', () => {
    const el = createDropdown({ items: [{ value: 'foo', label: 'Foo' }] });
    const item = $('base-dropdown-item', el);
    item.removeAttribute('value');
    el.open();
    const received = collectSelects(el);
    item.click();
    expect(received).toEqual([{ value: '' }]);
  });

  it('clicking an item closes the menu', () => {
    const el = createDropdown({ items: [{ value: 'bar', label: 'Bar' }] });
    getTrigger(el).click();
    expect(el.isOpen).toBe(true);

    $('base-dropdown-item', el).click();
    expect(el.isOpen).toBe(false);
  });

  it('click outside closes menu', async () => {
    const el = createDropdown({ items: [{ value: 'x', label: 'X' }] });
    getTrigger(el).click();
    expect(el.isOpen).toBe(true);

    await nextTask(); // outside-click listener attaches in the next task
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(el.isOpen).toBe(false);
  });

  it('Escape key closes the menu', () => {
    const el = createDropdown({ items: [{ value: 'x', label: 'X' }] });
    getTrigger(el).click();
    expect(el.isOpen).toBe(true);

    expect(press(document, 'Escape').defaultPrevented).toBe(true);
    expect(el.isOpen).toBe(false);
  });

  it('Enter on focused item fires select and closes menu', () => {
    const el = createDropdown({ items: [{ value: 'enter-val', label: 'Enter' }] });
    getTrigger(el).click();

    const received = collectSelects(el);

    const item = $('base-dropdown-item', el);
    press(item, 'Enter');

    expect(received).toHaveLength(1);
    expect(received[0].value).toBe('enter-val');
    expect(el.isOpen).toBe(false);
  });

  it('disabled item does not fire select event', () => {
    const el = createDropdown({ items: [{ value: 'nope', label: 'Nope', disabled: true }] });
    getTrigger(el).click();

    const received = collectSelects(el);

    $('base-dropdown-item', el).click();
    expect(received).toHaveLength(0);
  });

  it('greys a disabled item out, and follows the attribute', () => {
    const el = createDropdown({ items: [{ value: 'nope', label: 'Nope', disabled: true }] });
    const item = $('base-dropdown-item', el);
    const label = $shadow('span', item);
    expect(label.classList.contains('disabled')).toBe(true);
    item.removeAttribute('disabled');
    expect(label.classList.contains('disabled')).toBe(false);
  });

  it('disabled item stays open on click', () => {
    const el = createDropdown({ items: [{ value: 'nope', label: 'Nope', disabled: true }] });
    getTrigger(el).click();
    $('base-dropdown-item', el).click();
    expect(el.isOpen).toBe(true);
  });

  it('variant="danger" item has danger class on inner span', () => {
    const el = createDropdown({ items: [{ value: 'del', label: 'Delete', variant: 'danger' }] });
    const item = $('base-dropdown-item', el);
    expect(item.getAttribute('variant')).toBe('danger');
    const span = $shadow('span', item);
    expect(span.classList.contains('danger')).toBe(true);
  });

  it('adds flip class when menu would overflow viewport bottom', () => {
    const el = createDropdown({ items: [{ value: 'x', label: 'X' }] });

    stubRect(el, {
      top: 900, bottom: 940, left: 0, right: 100, width: 100, height: 40,
    });

    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });

    getTrigger(el).click();
    const menu = menuOf(el);
    expect(menu.classList.contains('flip')).toBe(true);

    unstubRect(el);
  });

  it('no flip class when menu fits below trigger', () => {
    const el = createDropdown({ items: [{ value: 'x', label: 'X' }] });

    // spaceBelow = 768 - 518 = 250, just clears the 200px estimate. Boundary-
    // sensitive: bumping MENU_HEIGHT_ESTIMATE to 300 would flip this RED.
    stubRect(el, {
      top: 478, bottom: 518, left: 0, right: 100, width: 100, height: 40,
    });

    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });

    getTrigger(el).click();
    const menu = menuOf(el);
    expect(menu.classList.contains('flip')).toBe(false);

    unstubRect(el);
  });

  it('divider renders a separator element', () => {
    const el = createDropdown({
      items: [{ value: 'a', label: 'A' }, 'divider', { value: 'b', label: 'B' }],
    });

    const divider = $('base-dropdown-divider', el);
    expect(divider).toBeTruthy();
    const hr = $shadow('hr', divider);
    expect(hr).toBeTruthy();
  });

  it('open() and close() methods work programmatically', () => {
    const el = createDropdown({ items: [{ value: 'a', label: 'A' }] });
    el.open();
    expect(el.isOpen).toBe(true);
    el.close();
    expect(el.isOpen).toBe(false);
  });
});
