// @vitest-environment jsdom
// <base-select searchable>: typed filtering, no-matches state, close/reset of the query
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createSelect, getMenu, getTrigger, getOptions, insertText, typeQuery, visibleLabels } from './select-test-helpers.js';
import { $, $$, press } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./select.js');
});

describe('base-select searchable', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  // --- Searchable ---

  it('renders input instead of button when searchable', () => {
    const el = createSelect({ searchable: true, options: [{ value: 'a', label: 'A' }] });
    const trigger = getTrigger(el);
    expect(trigger.tagName).toBe('INPUT');
  });

  it('letter key does NOT jump in searchable mode (input handles typing)', () => {
    // Non-searchable, 'b' would letter-jump the highlight to Banana (index 1).
    // Searchable mode guards that off (the input field owns typed characters), so
    // the highlight must stay where open() put it — the first option, Apple.
    const el = createSelect({ searchable: true, options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    el.open();

    const opts = getOptions(el);
    expect(opts[0].classList.contains('active')).toBe(true);

    press(getTrigger(el), 'b');
    expect(opts[0].classList.contains('active')).toBe(true);  // unmoved — no jump
    expect(opts[1].classList.contains('active')).toBe(false); // Banana NOT jumped to
  });

  it('first typed character replaces the selected label instead of joining it', () => {
    const el = createSelect({ searchable: true, value: 'a', options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    const input = getTrigger(el);
    expect(input.value).toBe('Apple');

    input.dispatchEvent(new Event('focus'));
    expect(el.isOpen).toBe(true);
    insertText(input, 'b');

    expect(input.value).toBe('b');
    expect(visibleLabels(el)).toEqual(['Banana']);
  });

  it('clicking into the selected label still filters on the one character typed', () => {
    const el = createSelect({ searchable: true, value: 'a', options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    const input = getTrigger(el);

    // Focus opens, then the click's default action drops the caret into the label.
    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    input.dispatchEvent(new Event('focus'));
    const mid = Math.floor(input.value.length / 2);
    input.setSelectionRange(mid, mid);
    input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    insertText(input, 'b');

    expect(input.value).toBe('b');
    expect(visibleLabels(el)).toEqual(['Banana']);
  });

  it('a second open() does not wipe an in-progress query', () => {
    const el = createSelect({ searchable: true, value: 'a', options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    el.open();
    const input = getTrigger(el);
    expect(input.value).toBe('');

    typeQuery(el, 'ban');
    el.open();

    expect(input.value).toBe('ban');
    expect(visibleLabels(el)).toEqual(['Banana']);
  });

  it('typing filters options', () => {
    const el = createSelect({ searchable: true, options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    el.open();

    typeQuery(el, 'app');

    expect(visibleLabels(el)).toEqual(['Apple']);
  });

  it('filters case-insensitively', () => {
    const el = createSelect({ searchable: true, options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    el.open();

    typeQuery(el, 'BANANA');

    expect(visibleLabels(el)).toEqual(['Banana']);
  });

  it('group headers hide when all options hidden', () => {
    const el = createSelect({ searchable: true, groups: [
      { label: 'Fruits', options: [{ value: 'a', label: 'Apple' }] },
      { label: 'Vegs', options: [{ value: 'c', label: 'Carrot' }] },
    ] });
    el.open();

    typeQuery(el, 'carrot');

    const headers = $$('.group-header', getMenu(el));
    expect(headers[0].style.display).toBe('none');
    expect(headers[1].style.display).not.toBe('none');
  });

  it('shows no-matches when all filtered out', () => {
    const el = createSelect({ searchable: true, options: [{ value: 'a', label: 'Apple' }] });
    el.open();

    typeQuery(el, 'zzz');

    const noMatch = $('.no-matches', getMenu(el));
    expect(noMatch.style.display).not.toBe('none');
    expect(noMatch.textContent).toBe('No matches');
  });

  it('Tab closes a searchable select showing no matches', () => {
    const el = createSelect({ searchable: true, options: [{ value: 'a', label: 'Apple' }] });
    el.open();

    const input = getTrigger(el);
    typeQuery(el, 'zzz');
    expect(el.isOpen).toBe(true);
    expect($('.no-matches', getMenu(el)).style.display).not.toBe('none');

    press(input, 'Tab');
    expect(el.isOpen).toBe(false);
  });

  it('clearing input shows all options', () => {
    const el = createSelect({ searchable: true, options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    el.open();

    typeQuery(el, 'apple');
    expect(visibleLabels(el)).toEqual(['Apple']);

    typeQuery(el, '');
    expect(visibleLabels(el)).toEqual(['Apple', 'Banana']);
  });

  it('focus opens menu in searchable mode', () => {
    const el = createSelect({ searchable: true, options: [{ value: 'a', label: 'A' }] });
    const input = getTrigger(el);
    input.dispatchEvent(new Event('focus'));
    expect(el.isOpen).toBe(true);
  });

  it('selection shows label in input', () => {
    const el = createSelect({ searchable: true, options: [{ value: 'a', label: 'Apple' }] });
    el.open();
    getOptions(el)[0].click();
    const input = getTrigger(el);
    expect(input.value).toBe('Apple');
  });

  it('close restores input to selected label after an abandoned search', () => {
    const el = createSelect({ searchable: true, value: 'a', options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    el.open();

    const input = getTrigger(el);
    typeQuery(el, 'ban');
    expect(input.value).toBe('ban');

    el.close();
    expect(input.value).toBe('Apple');
  });

  it('close clears input when nothing is selected', () => {
    const el = createSelect({ searchable: true, options: [{ value: 'a', label: 'Apple' }] });
    el.open();

    const input = getTrigger(el);
    typeQuery(el, 'app');

    el.close();
    expect(input.value).toBe('');
  });

  it('close resets the filter so a fresh open shows all options', () => {
    const el = createSelect({ searchable: true, value: 'a', options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
    ] });
    el.open();

    typeQuery(el, 'ban');
    expect(visibleLabels(el)).toEqual(['Banana']);

    el.close();
    el.open();
    expect(visibleLabels(el)).toEqual(['Apple', 'Banana']);
  });

  it('close takes back the no-matches row of an abandoned search', () => {
    const el = createSelect({ searchable: true, options: [{ value: 'a', label: 'Apple' }] });
    el.open();
    typeQuery(el, 'zzz');
    expect($('.no-matches', getMenu(el)).style.display).toBe('');

    el.close();
    el.open();
    expect($('.no-matches', getMenu(el)).style.display).toBe('none');
  });

  // They attach observers to any text field they might fill, which slowed pages with
  // many selects. Each manager reads an attribute of its own.
  it('opts its filter input out of password managers and autofill', () => {
    const input = getTrigger(createSelect({ searchable: true }));
    const attrs = ['autocomplete', 'data-bwignore', 'data-lpignore', 'data-1p-ignore', 'data-form-type'];
    expect(attrs.map((name) => input.getAttribute(name))).toEqual(['off', 'true', 'true', '', 'other']);
  });

  it('close resets hidden group headers after a filtered search', () => {
    const el = createSelect({ searchable: true, groups: [
      { label: 'Fruits', options: [{ value: 'a', label: 'Apple' }] },
      { label: 'Vegs', options: [{ value: 'c', label: 'Carrot' }] },
    ] });
    el.open();

    typeQuery(el, 'carrot');
    const headers = $$('.group-header', getMenu(el));
    expect(headers[0].style.display).toBe('none');

    el.close();
    el.open();
    expect(headers[0].style.display).toBe('');
    expect(headers[1].style.display).toBe('');
  });
});
