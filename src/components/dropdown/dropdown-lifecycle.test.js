// @vitest-environment jsdom
// <base-dropdown> lifecycle: children rendered after upgrade (the MutationObserver
// re-bind), a swapped trigger, and disconnect teardown of the overlay listeners.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { collectSelects, menuOf } from './dropdown-test-helpers.js';
import { trackDocumentListeners, nextTask, press } from '../../dom-test-helpers.js';
/** @import { DropdownEl } from './dropdown-test-helpers.js' */

beforeAll(async () => {
  await import('./dropdown.js');
});

/** @param {string} text */
function button(text) {
  const b = document.createElement('button');
  b.setAttribute('slot', 'trigger');
  b.textContent = text;
  return b;
}

/** @param {string} value */
function item(value) {
  const i = document.createElement('base-dropdown-item');
  i.setAttribute('value', value);
  i.setAttribute('slot', 'items');
  i.textContent = value;
  return i;
}

describe('base-dropdown lifecycle', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('an item added after connect is bound and fires select', async () => {
    const el = /** @type {DropdownEl} */ (document.createElement('base-dropdown'));
    el.appendChild(button('Open'));
    document.body.appendChild(el);

    const late = item('late');
    el.appendChild(late);
    await nextTask();

    /** @type {string[]} */
    const received = [];
    el.addEventListener('select', (e) => received.push(/** @type {CustomEvent} */ (e).detail.value));
    el.open();
    late.click();
    expect(received).toEqual(['late']);
    expect(el.isOpen).toBe(false);
  });

  it('an item that was there before a later one is added still fires select once', async () => {
    const el = /** @type {DropdownEl} */ (document.createElement('base-dropdown'));
    const first = item('first');
    el.append(button('Open'), first);
    document.body.appendChild(el);
    el.appendChild(item('late'));
    await nextTask();

    const received = collectSelects(el);
    el.open();
    first.click();
    expect(received).toEqual([{ value: 'first' }]);
  });

  it('a trigger added after connect opens the menu', async () => {
    const el = /** @type {DropdownEl} */ (document.createElement('base-dropdown'));
    el.appendChild(item('a'));
    document.body.appendChild(el);

    const trigger = button('Open');
    el.appendChild(trigger);
    await nextTask();

    trigger.click();
    expect(el.isOpen).toBe(true);
  });

  it('swapping the trigger unbinds the old one and binds the new one', async () => {
    const el = /** @type {DropdownEl} */ (document.createElement('base-dropdown'));
    const oldTrigger = button('Old');
    el.append(oldTrigger, item('a'));
    document.body.appendChild(el);

    const newTrigger = button('New');
    oldTrigger.replaceWith(newTrigger);
    await nextTask();

    // Detached, the old trigger still receives its own click — a leftover listener
    // would toggle the menu open.
    oldTrigger.click();
    expect(el.isOpen).toBe(false);

    newTrigger.click();
    expect(el.isOpen).toBe(true);
    newTrigger.click();
    expect(el.isOpen).toBe(false);
  });

  it('disconnect removes document listeners — no leak on a detached element', async () => {
    const listeners = trackDocumentListeners();
    const el = /** @type {DropdownEl} */ (document.createElement('base-dropdown'));
    el.append(button('Open'), item('a'));
    document.body.appendChild(el);
    el.open();
    await nextTask(); // let the deferred outside-click listener attach
    expect(listeners.live().sort()).toEqual(['click', 'keydown', 'pointerdown']);

    el.remove();
    const live = listeners.live();
    listeners.restore();
    expect(live).toEqual([]);
  });

  it('removed while open, it comes back closed and can be opened and dismissed again', async () => {
    const el = /** @type {DropdownEl} */ (document.createElement('base-dropdown'));
    const trigger = button('Open');
    el.append(trigger, item('a'));
    document.body.appendChild(el);
    el.open();
    el.remove();
    expect(el.isOpen).toBe(false);

    document.body.appendChild(el);
    expect(el.isOpen).toBe(false);
    expect(menuOf(el).hidden).toBe(true);

    trigger.click();
    expect(el.isOpen).toBe(true);
    press(document, 'Escape');
    expect(el.isOpen).toBe(false);

    trigger.click();
    await nextTask();
    document.body.click();
    expect(el.isOpen).toBe(false);
  });

  it('disconnect stops the observer: children added while detached are not bound', async () => {
    const el = /** @type {DropdownEl} */ (document.createElement('base-dropdown'));
    el.appendChild(button('Open'));
    document.body.appendChild(el);
    el.remove();

    const late = item('late');
    el.appendChild(late);
    await nextTask();

    /** @type {string[]} */
    const received = [];
    el.addEventListener('select', (e) => received.push(/** @type {CustomEvent} */ (e).detail.value));
    late.click();
    expect(received).toEqual([]);
  });
});
