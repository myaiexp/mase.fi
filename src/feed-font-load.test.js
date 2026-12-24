// @vitest-environment jsdom
// renderFeed after a web font replaces the fallback the rows were laid out in, with the
// real pretext: rows wrap at the new widths, search is told, and the scroll stays put.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clearCache } from '@chenglou/pretext';
import { appData, entry } from './data-test-helpers.js';
import { $$, stubFonts, stubTextMeasure } from './dom-test-helpers.js';
import { installFeedDom, removeFeedStubs } from './feed-test-helpers.js';

const TEXT = 'word word word word word';
const data = appData({ entries: [entry('log', 'activity', { date: '2026-06-01T10:00', text: TEXT })] });

// resetModules leaves pretext alone, so one stub and an emptied cache serve every test.
const measure = stubTextMeasure();
/** @type {ReturnType<typeof stubFonts>} */
let fonts;
/** @type {HTMLElement} */
let feed;

const lines = () => $$('.msg .line', feed).map((l) => l.textContent);

// The web font arrives, and its characters are `charWidth` px wide.
/** @param {number} charWidth */
function swapFont(charWidth) {
  measure.charWidth = charWidth;
  fonts.loadingDone();
}

beforeEach(async () => {
  vi.resetModules();
  measure.charWidth = 8;
  clearCache();
  fonts = stubFonts();
  feed = installFeedDom();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(() => /** @type {DOMRect} */ ({ width: 200 })); // the only field the code reads
  const { renderFeed } = await import('./feed.js');
  renderFeed('activity', data, { immediate: true, navigate: () => {} });
});

afterEach(() => {
  fonts.restore();
  removeFeedStubs();
});

describe('feed after a font swap', () => {
  it('wraps the rows again at the new widths and announces it once', () => {
    expect(lines()).toEqual([TEXT]);
    const relayout = vi.fn();
    feed.addEventListener('feed:relayout', relayout);
    swapFont(10);
    expect(lines()).toEqual(['word word word word ', 'word']);
    expect(relayout).toHaveBeenCalledOnce();
  });

  // Rows grow when they wrap to more lines, so an untouched scrollTop would push the
  // newest one down, out of view. The feed is anchored at its bottom, not its top.
  it.each([
    { where: 'at the bottom', from: 900, to: 1000 },
    { where: 'just above the bottom', from: 800, to: 900 },
  ])('a reader $where goes from $from to $to', ({ from, to }) => {
    Object.defineProperty(feed, 'clientHeight', { value: 100 });
    Object.defineProperty(feed, 'scrollHeight', { get: () => (lines().length > 1 ? 1100 : 1000) });
    feed.scrollTop = from;
    swapFont(10);
    expect(feed.scrollTop).toBe(to);
  });
});
