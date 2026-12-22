// @vitest-environment jsdom
// <base-select> shows markup in caller-supplied labels as text, everywhere it paints one
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createSelect, getMenu, getOptions, getTrigger } from './select-test-helpers.js';
import { $, $shadow, HOSTILE_MARKUP, expectLiteralMarkup } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./select.js');
});

describe('base-select markup in labels', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('stays text in an option', () => {
    const el = createSelect({ options: [{ value: 'a', label: HOSTILE_MARKUP }] });
    expectLiteralMarkup(getOptions(el)[0]);
  });

  it('stays text in an option with an action button', () => {
    const el = createSelect({ options: [{ value: 'a', label: HOSTILE_MARKUP, action: true }] });
    expectLiteralMarkup($('span', getOptions(el)[0]));
  });

  it('stays text in a group header', () => {
    const el = createSelect({ groups: [{ label: HOSTILE_MARKUP, options: [{ value: 'a' }] }] });
    expectLiteralMarkup($('.group-header', getMenu(el)));
  });

  it('stays text in the trigger once selected', () => {
    const el = createSelect({ options: [{ value: 'a', label: HOSTILE_MARKUP }], value: 'a' });
    expectLiteralMarkup(getTrigger(el));
  });

  it('stays text in the trigger placeholder', () => {
    const el = createSelect({ placeholder: HOSTILE_MARKUP, options: [{ value: 'a' }] });
    expectLiteralMarkup(getTrigger(el));
  });

  // Hidden from view, but an element parsed there would still load and run its handler.
  it('stays text in the hidden width sizer', () => {
    const el = createSelect({ placeholder: HOSTILE_MARKUP, options: [{ value: 'a', label: HOSTILE_MARKUP }] });
    const spans = [...$shadow('.sizer', el).children];
    expect(spans).toHaveLength(2);
    for (const span of spans) expectLiteralMarkup(span);
  });
});
