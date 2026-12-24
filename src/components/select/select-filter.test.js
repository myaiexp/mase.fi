// @vitest-environment jsdom
// <base-select> search filter and letter-jump match on the option label only —
// an action option's '...' button text must never match.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createSelect, getTrigger, getOptions, typeQuery, visibleLabels } from './select-test-helpers.js';

beforeAll(async () => {
  await import('./select.js');
});

afterEach(() => { document.body.innerHTML = ''; });

describe('base-select label matching', () => {
  it('does not match an action option through its "..." button text', () => {
    const el = createSelect({ options: [
      { value: 'a', label: 'Apple', action: true },
      { value: 'b', label: 'Banana' },
    ], searchable: true });
    el.open();
    typeQuery(el, '.');
    expect(visibleLabels(el)).toEqual([]);
  });

  it('still matches an action option by its label', () => {
    const el = createSelect({ options: [
      { value: 'a', label: 'Apple', action: true },
      { value: 'b', label: 'Banana' },
    ], searchable: true });
    el.open();
    typeQuery(el, 'ppl');
    expect(visibleLabels(el)).toEqual(['Apple']);
  });

  it('letter-jumps to an action option by its label', () => {
    const el = createSelect({ options: [
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana', action: true },
    ] });
    el.open();
    getTrigger(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
    const highlighted = getOptions(el).find((o) => o.classList.contains('active'));
    expect(highlighted?.dataset.label).toBe('Banana');
  });
});
