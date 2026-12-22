// @vitest-environment jsdom
// Edits after <base-select> connects: option attributes and labels, and edits while the menu is open.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createSelect, getTrigger, getOptions } from './select-test-helpers.js';
import { $ } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./select.js');
});

// MutationObserver delivers on a microtask; the child-add suite flushes the same way.
function flushObserver() {
  return new Promise((r) => setTimeout(r, 0));
}

describe('base-select live option edits', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('does not select an option disabled after connect', async () => {
    const el = createSelect({ options: [
      { value: 'a', label: 'Alpha' },
      { value: 'b', label: 'Beta' },
    ] });
    $('base-option', el).setAttribute('disabled', '');
    await flushObserver();

    getTrigger(el).click();
    const row = getOptions(el)[0];
    expect(row.classList.contains('disabled')).toBe(true);
    row.click();
    expect(el.value).toBe('');
    getOptions(el)[1].click();
    expect(el.value).toBe('b');
  });

  it('commits a value attribute changed after connect', async () => {
    const el = createSelect({ options: [{ value: 'a', label: 'Alpha' }] });
    $('base-option', el).setAttribute('value', 'b');
    await flushObserver();

    getTrigger(el).click();
    getOptions(el)[0].click();
    expect(el.value).toBe('b');
  });

  it('shows an action button added after connect', async () => {
    const el = createSelect({ options: [{ value: 'a', label: 'Alpha' }] });
    $('base-option', el).setAttribute('action', '');
    await flushObserver();

    const btn = $('.action-btn', getOptions(el)[0]);
    expect(btn).not.toBeNull();
    /** @type {unknown[]} */
    const received = [];
    el.addEventListener('option-action', (e) => received.push(/** @type {CustomEvent} */ (e).detail));
    btn.click();
    expect(received).toEqual([{ value: 'a', label: 'Alpha', anchor: btn }]);
  });

  it('updates the closed trigger when a selected option\'s text changes', async () => {
    const el = createSelect({ value: 'a', options: [{ value: 'a', label: 'Alpha' }] });
    expect(getTrigger(el).textContent).toBe('Alpha');
    $('base-option', el).textContent = 'Beta';
    await flushObserver();
    expect(getTrigger(el).textContent).toBe('Beta');
  });
});

/**
 * @param {HTMLElement} el
 * @param {string} value
 * @param {string} label
 * @param {Element | null} [before]
 */
function insertOption(el, value, label, before = null) {
  const o = document.createElement('base-option');
  o.setAttribute('value', value);
  o.textContent = label;
  el.insertBefore(o, before);
}

/**
 * @param {HTMLElement} el
 * @param {string} text
 */
function typeQuery(el, text) {
  const input = getTrigger(el);
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * @param {HTMLElement} el
 * @param {string} key
 */
function press(el, key) {
  getTrigger(el).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

/** @param {HTMLElement} el */
const visibleLabels = (el) => getOptions(el).filter((o) => o.style.display !== 'none').map((o) => o.dataset.label);

/** @param {HTMLElement} el */
const activeLabels = (el) => getOptions(el).filter((o) => o.classList.contains('active')).map((o) => o.dataset.label);

const FRUIT = [
  { value: 'a', label: 'Apple' },
  { value: 'b', label: 'Banana' },
  { value: 'c', label: 'Cranberry' },
];

describe('base-select edits while a searchable menu is open', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('keeps the typed query and filters an option appended mid-query', async () => {
    const el = createSelect({ searchable: true, value: 'a', options: FRUIT });
    el.open();
    typeQuery(el, 'ban');
    insertOption(el, 'd', 'Urban');
    insertOption(el, 'e', 'Elder');
    await flushObserver();

    expect(getTrigger(el).value).toBe('ban');
    expect(visibleLabels(el)).toEqual(['Banana', 'Urban']);
    expect(activeLabels(el)).toEqual(['Banana']);
  });

  it('Enter picks the highlighted row after an option lands above it', async () => {
    const el = createSelect({ searchable: true, options: FRUIT });
    el.open();
    typeQuery(el, 'an');
    press(el, 'ArrowDown');
    expect(activeLabels(el)).toEqual(['Cranberry']);
    insertOption(el, 'm', 'Mango', el.firstElementChild);
    await flushObserver();

    expect(activeLabels(el)).toEqual(['Cranberry']);
    press(el, 'Enter');
    expect(el.value).toBe('c');
  });

  it('shows and clears "No matches" as options change under the query', async () => {
    const el = createSelect({ searchable: true, options: FRUIT });
    el.open();
    typeQuery(el, 'zu');
    insertOption(el, 'k', 'Kiwi');
    await flushObserver();
    expect($('.no-matches', el._menu).style.display).toBe('');

    insertOption(el, 'z', 'Zucchini');
    await flushObserver();
    expect($('.no-matches', el._menu).style.display).toBe('none');
    expect(activeLabels(el)).toEqual(['Zucchini']);
  });

  it('keeps the query when value or placeholder is set, and shows the new label on close', async () => {
    const el = createSelect({ searchable: true, value: 'a', options: FRUIT });
    el.open();
    typeQuery(el, 'ban');
    el.value = 'c';
    el.setAttribute('placeholder', 'Pick one');
    expect(getTrigger(el).value).toBe('ban');
    expect(getTrigger(el).getAttribute('placeholder')).toBe('Pick one');
    await flushObserver();
    expect(getTrigger(el).value).toBe('ban');
    expect(visibleLabels(el)).toEqual(['Banana']);

    el.close();
    expect(getTrigger(el).value).toBe('Cranberry');
  });
});

describe('base-select edits while a plain menu is open', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('keeps the highlight on the same option when one lands above it', async () => {
    const el = createSelect({ options: FRUIT });
    el.open();
    press(el, 'ArrowDown');
    insertOption(el, 'z', 'Zucchini', el.firstElementChild);
    await flushObserver();

    expect(activeLabels(el)).toEqual(['Banana']);
    press(el, 'Enter');
    expect(el.value).toBe('b');
  });

  it('moves the highlight to the last row when the highlighted last option is removed', async () => {
    const el = createSelect({ options: FRUIT });
    el.open();
    press(el, 'ArrowUp');
    expect(activeLabels(el)).toEqual(['Cranberry']);
    el.lastElementChild?.remove();
    await flushObserver();
    expect(activeLabels(el)).toEqual(['Banana']);
  });

  it('highlights the first option when options load into an open empty menu', async () => {
    const el = createSelect();
    el.open();
    insertOption(el, 'a', 'Apple');
    insertOption(el, 'b', 'Banana');
    await flushObserver();
    expect(activeLabels(el)).toEqual(['Apple']);
  });
});
