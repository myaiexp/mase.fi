// @vitest-environment jsdom
// <base-text-fit> measures its text again when a web font replaces the fallback it was laid out in
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { installTextFitHooks, mountText } from './text-fit-test-helpers.js';
import { stubFonts, stubRect } from '../../dom-test-helpers.js';

const measure = installTextFitHooks();
/** @type {ReturnType<typeof stubFonts>} */
let fonts;
beforeAll(() => { fonts = stubFonts(); });
afterEach(() => {
  document.body.replaceChildren();
  swapFont(8); // drops the widths this test cached
});

// The web font arrives, and its characters are `charWidth` px wide.
/** @param {number} charWidth */
function swapFont(charWidth) {
  measure.charWidth = charWidth;
  fonts.loadingDone();
}

const TEXT = 'word '.repeat(9).trim();

describe('base-text-fit after a font swap', () => {
  it('moves the truncation point, in every element on the page', async () => {
    const mounted = [await mountText(TEXT), await mountText(TEXT)];
    for (const { el, textEl } of mounted) {
      stubRect(el, { width: 200 });
      expect(textEl.textContent).toBe('word word word word word…'); // 25 characters fit
    }
    swapFont(10);
    for (const { textEl } of mounted) expect(textEl.textContent).toBe('word word word word…'); // 20 fit
  });

  it('moves the wrap point', async () => {
    const { el, textEl } = await mountText('word word word word word', { mode: 'wrap', lines: '0' });
    stubRect(el, { width: 200 });
    expect(textEl.textContent).toBe('word word word word word');
    swapFont(10);
    expect(textEl.textContent).toBe('word word word word \nword');
  });

  it('reaches an element mounted later, when none was connected at the swap', async () => {
    const { el } = await mountText(TEXT);
    el.remove();
    swapFont(10);
    const { textEl } = await mountText(TEXT);
    expect(textEl.textContent).toBe('word word word word…');
  });
});
