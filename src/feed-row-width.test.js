// @vitest-environment jsdom
// Each feed row wraps to its own .msg width. Every .feed-row is a separate grid, so
// a longer nick leaves that row a narrower .msg column. Runs renderFeed against the
// real pretext, with 8px characters and a .msg width derived from the row's nick.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFeedDom, removeFeedStubs, lastIo, rows } from './feed-test-helpers.js';
import { appData, entry } from './data-test-helpers.js';
import { $, stubReducedMotion, stubTextMeasure } from './dom-test-helpers.js';

/** @import { AppData } from './types.js' */

const CHAR = 8;
const SHORT = 'helm';
const LONG = 'tulkkaussovellus';
const TEXT = 'aa bb cc dd ee ff gg hh ii jj kk ll mm nn oo pp qq rr ss tt';

/** @type {typeof import('./feed.js').renderFeed} */
let renderFeed;
/** @type {number} */
let feedWidth;
/** @type {(() => void) | undefined} */
let fireResize;

// The .msg column left beside `nick` in a row as wide as the feed.
/** @param {string | null | undefined} nick */
const msgWidthFor = (nick) => feedWidth - CHAR * (nick ?? '').length;

// Trimmed: pretext leaves the space it broke at on the end of the line.
/** @param {HTMLElement} row */
const lines = (row) => [...row.querySelectorAll('.msg .line')].map((l) => (l.textContent ?? '').trimEnd());

// TEXT wrapped greedily at spaces: what a row whose column is `width` px wide shows.
/** @param {number} width */
function wrapped(width) {
  /** @type {string[]} */
  const out = [];
  for (const word of TEXT.split(' ')) {
    const joined = out.length ? `${out[out.length - 1]} ${word}` : word;
    if (out.length && joined.length * CHAR <= width) out[out.length - 1] = joined;
    else out.push(word);
  }
  return out;
}

/** @param {string[]} nicks one #home row per nick, oldest first @returns {AppData} */
const homeData = (nicks) => appData({
  entries: nicks.map((nick, i) => entry('daily', 'home', { nick, text: TEXT, date: '2026-06-01T10:00', seq: i })),
});

/** @param {HTMLElement[]} list @param {string[]} nicks */
function expectOwnWidths(list, nicks) {
  expect(list.map(lines)).toEqual(nicks.map((nick) => wrapped(msgWidthFor(nick))));
}

beforeEach(async () => {
  vi.resetModules();
  installFeedDom();
  stubTextMeasure(CHAR);
  feedWidth = 240;
  fireResize = undefined;
  globalThis.ResizeObserver = /** @type {typeof ResizeObserver} */ (/** @type {unknown} */ (class {
    /** @param {() => void} cb */
    constructor(cb) { fireResize = cb; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }));
  vi.stubGlobal('requestAnimationFrame', (/** @type {FrameRequestCallback} */ cb) => { cb(0); return 0; });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(/** @this {HTMLElement} */ function () {
    const width = this.classList.contains('msg')
      ? msgWidthFor(this.closest('.feed-row')?.querySelector('.nick')?.textContent)
      : feedWidth;
    return /** @type {DOMRect} */ ({ width }); // the one field the feed reads
  });
  ({ renderFeed } = await import('./feed.js'));
});

afterEach(removeFeedStubs);

describe('feed rows wrap to their own .msg width', () => {
  it.each([
    ['a longer nick after a shorter one', [SHORT, LONG]],
    ['a shorter nick after a longer one', [LONG, SHORT]],
  ])('on render: %s', (_label, nicks) => {
    renderFeed('home', homeData(nicks), { immediate: true });
    expect(wrapped(msgWidthFor(SHORT))).not.toEqual(wrapped(msgWidthFor(LONG)));
    expectOwnWidths(rows(), nicks);
  });

  it('in an older batch revealed on scroll-up', () => {
    const nicks = Array.from({ length: 210 }, (_, i) => (i % 2 ? SHORT : LONG));
    renderFeed('home', homeData(nicks), { immediate: true });
    lastIo().fire();
    expect(rows()).toHaveLength(210);
    expectOwnWidths(rows(), nicks);
  });

  it('once the arrival jitter settles, measured beside the real nick', () => {
    vi.useFakeTimers();
    try {
      stubReducedMotion(false);
      vi.spyOn(Math, 'random').mockReturnValue(0); // every frame scrambles every character
      const nicks = [SHORT, LONG];
      renderFeed('home', homeData(nicks));
      /** @type {(string | null)[]} */
      let shown = [];
      $('#feed').addEventListener('feed:relayout', () => { shown = rows().map((r) => $('.nick', r).textContent); });
      vi.advanceTimersByTime(2000);
      expect(shown).toEqual(nicks); // as of the last settle's layout
      expectOwnWidths(rows(), nicks);
    } finally {
      vi.useRealTimers();
    }
  });

  it('after a resize', () => {
    const nicks = [SHORT, LONG];
    renderFeed('home', homeData(nicks), { immediate: true });
    feedWidth = 320;
    fireResize?.();
    expectOwnWidths(rows(), nicks);
  });

  // The feed grew by exactly what the new first row's longer nick takes, so that
  // row's .msg is as wide as the previous channel's first .msg was.
  it('after a resize that leaves the first .msg as wide as the last channel\'s', () => {
    renderFeed('home', homeData([SHORT]), { immediate: true });
    const nicks = [LONG, SHORT];
    renderFeed('home', homeData(nicks), { immediate: true });
    feedWidth += CHAR * (LONG.length - SHORT.length);
    fireResize?.();
    expectOwnWidths(rows(), nicks);
  });
});
