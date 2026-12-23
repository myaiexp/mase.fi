// @vitest-environment jsdom
// <base-select searchable>: typing into the closed control, and the disabled trigger
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createSelect, getTrigger, getOptions, insertText, visibleLabels } from './select-test-helpers.js';

beforeAll(async () => {
  await import('./select.js');
});

afterEach(() => { document.body.innerHTML = ''; });

const FRUIT = [{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }];

/** @param {{ disabled?: boolean, searchable?: boolean }} [spec] */
function fruitSelect({ disabled = false, searchable = true } = {}) {
  return createSelect({ searchable, disabled, value: 'a', options: FRUIT });
}

/**
 * @param {HTMLElement} target
 * @param {string} key
 */
function press(target, key) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }));
}

describe('base-select searchable: typing while closed', () => {
  it.each(['Enter', 'Escape'])('after %s, a typed character reopens the menu as a fresh query', (key) => {
    const el = fruitSelect();
    const input = getTrigger(el);
    el.open();
    press(input, key);
    expect(el.isOpen).toBe(false);
    expect(input.value).toBe('Apple');

    insertText(input, 'b');

    expect(el.isOpen).toBe(true);
    expect(input.value).toBe('b');
    expect(visibleLabels(el)).toEqual(['Banana']);
    expect(getOptions(el)[1].classList.contains('active')).toBe(true);
  });

  it('Tab after retyping puts the selected label back', () => {
    const el = fruitSelect();
    const input = getTrigger(el);
    el.open();
    press(input, 'Escape');
    insertText(input, 'b');

    press(input, 'Tab');

    expect(el.isOpen).toBe(false);
    expect(input.value).toBe('Apple');
    el.open();
    expect(visibleLabels(el)).toEqual(['Apple', 'Banana']);
  });

  it('an input event with no beforeinput (an extension writing the field) opens on that text', () => {
    const el = fruitSelect();
    const input = getTrigger(el);

    input.value = 'ban';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    expect(el.isOpen).toBe(true);
    expect(input.value).toBe('ban');
    expect(visibleLabels(el)).toEqual(['Banana']);
  });
});

describe('base-select disabled trigger', () => {
  it.each([true, false])('the trigger is natively disabled (searchable: %s)', (searchable) => {
    expect(getTrigger(fruitSelect({ searchable, disabled: true })).disabled).toBe(true);
  });

  it.each([true, false])('toggling disabled on the host follows through (searchable: %s)', (searchable) => {
    const el = fruitSelect({ searchable });
    expect(getTrigger(el).disabled).toBe(false);
    el.setAttribute('disabled', '');
    expect(getTrigger(el).disabled).toBe(true);
    el.removeAttribute('disabled');
    expect(getTrigger(el).disabled).toBe(false);
  });

  it('text written into a disabled control does not replace the label or filter the rows', () => {
    const el = fruitSelect({ disabled: true });
    const input = getTrigger(el);

    insertText(input, 'b');

    expect(el.isOpen).toBe(false);
    expect(input.value).toBe('Apple');
    expect(visibleLabels(el)).toEqual(['Apple', 'Banana']);
  });

  it('disabling an open select closes it', () => {
    const el = fruitSelect();
    el.open();
    el.setAttribute('disabled', '');
    expect(el.isOpen).toBe(false);
    expect(getTrigger(el).value).toBe('Apple');
  });
});
