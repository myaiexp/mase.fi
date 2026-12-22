// @vitest-environment jsdom
// <base-text-fit> shows markup in its text as text, in every render path
import { describe, it } from 'vitest';
import { installTextFitHooks, mountText } from './text-fit-test-helpers.js';
import { $shadow, HOSTILE_MARKUP, expectLiteralMarkup } from '../../dom-test-helpers.js';

installTextFitHooks();

describe('base-text-fit markup in the text', () => {
  /** @type {{ attrs: Record<string, string> }[]} */
  const modes = [
    { attrs: { mode: 'fit' } },
    { attrs: { mode: 'wrap', lines: '2' } },
    { attrs: { mode: 'wrap', lines: '0' } },
    { attrs: { mode: 'justify' } },
  ];
  it.each(modes)('stays text with $attrs', async ({ attrs }) => {
    const { textEl } = await mountText(HOSTILE_MARKUP, attrs);
    expectLiteralMarkup(textEl);
  });

  it('stays text in the full-text paint before the width is known', () => {
    const el = document.createElement('base-text-fit');
    el.textContent = HOSTILE_MARKUP;
    document.body.appendChild(el);
    // No await: the ResizeObserver callback would replace this paint.
    expectLiteralMarkup($shadow('#text', el));
  });
});
