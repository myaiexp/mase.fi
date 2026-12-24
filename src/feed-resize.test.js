// @vitest-environment jsdom
// Resize relayout tests for renderFeed's ResizeObserver: when the feed row
// width changes, the materialized rows are re-laid out and 'feed:relayout' fires
// so command.js re-applies search marks; when only the pane's height changes, the
// scroll position alone is corrected. jsdom has no layout or ResizeObserver,
// so the observer callback is captured, rAF is queued and flushed by hand, the
// row width comes from a getBoundingClientRect spy, and the scroll tests supply
// the pane and content heights.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFeedDom, removeFeedStubs, makeData } from './feed-test-helpers.js';

/** @type {typeof import('./feed.js').renderFeed} */
let renderFeed;
/** @type {import('vitest').Mock<(feedEl: Element) => void>} */
let layoutAllRows;
/** @type {HTMLElement} */
let feed;
/** @type {number} */
let rowWidth;
/** @type {{ cb: (entries: unknown[]) => void, targets: Element[] }[]} */
let observers;
/** @type {FrameRequestCallback[]} */
let rafQueue;

// Runs the queued animation frames, the way the browser would on the next frame.
function flushFrames() {
  const queued = rafQueue.splice(0);
  for (const cb of queued) cb(0);
}

// Simulates a resize: the observer fires, then the next frame runs.
/** @param {number} width */
function resizeTo(width) {
  rowWidth = width;
  observers.at(-1)?.cb([]);
  flushFrames();
}

beforeEach(async () => {
  vi.resetModules();
  feed = installFeedDom();
  observers = [];
  rafQueue = [];
  rowWidth = 300;

  globalThis.ResizeObserver = /** @type {typeof ResizeObserver} */ (/** @type {unknown} */ (class {
    /** @param {(entries: unknown[]) => void} cb */
    constructor(cb) {
      this.cb = cb;
      /** @type {Element[]} */
      this.targets = [];
      observers.push(this);
    }
    /** @param {Element} el */
    observe(el) { this.targets.push(el); }
    unobserve() {}
    disconnect() {}
  }));
  vi.stubGlobal('requestAnimationFrame', (/** @type {FrameRequestCallback} */ cb) => rafQueue.push(cb));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(() => /** @type {DOMRect} */ ({ width: rowWidth, height: 0, top: 0, left: 0, right: rowWidth, bottom: 0 })); // layout fields the code reads

  layoutAllRows = vi.fn();
  vi.doMock('./feed-layout.js', () => ({
    layoutAllRows,
    layoutMeasurableRows: () => {},
  }));
  ({ renderFeed } = await import('./feed.js'));
});

afterEach(() => {
  vi.doUnmock('./feed-layout.js');
  removeFeedStubs();
});

// Renders at the current rowWidth and returns a counter of later relayout events;
// the render's own layoutAllRows + event are cleared so only resize effects count.
function renderAndWatch() {
  renderFeed('activity', makeData(20), { immediate: true, navigate: () => {} });
  layoutAllRows.mockClear();
  const events = vi.fn();
  feed.addEventListener('feed:relayout', events);
  return events;
}

describe('renderFeed resize relayout', () => {
  it('observes the feed element once, across re-renders', () => {
    renderFeed('activity', makeData(20), { immediate: true, navigate: () => {} });
    renderFeed('activity', makeData(20), { immediate: true, navigate: () => {} });
    expect(observers).toHaveLength(1);
    expect(observers[0]?.targets).toEqual([feed]);
  });

  it('relays out and fires feed:relayout once when the row width changes', () => {
    const events = renderAndWatch();
    resizeTo(500);
    expect(layoutAllRows).toHaveBeenCalledOnce();
    expect(layoutAllRows).toHaveBeenCalledWith(feed);
    expect(events).toHaveBeenCalledOnce();
  });

  it('does nothing when the width matches the width seeded at render', () => {
    const events = renderAndWatch();
    resizeTo(300);
    expect(layoutAllRows).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
  });

  it('tracks the last width, so a repeat of the new width is a no-op', () => {
    const events = renderAndWatch();
    resizeTo(500);
    resizeTo(500);
    expect(layoutAllRows).toHaveBeenCalledOnce();
    expect(events).toHaveBeenCalledOnce();
  });

  it('skips a zero width (feed hidden or detached)', () => {
    const events = renderAndWatch();
    resizeTo(0);
    expect(layoutAllRows).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
  });

  it('coalesces observer callbacks within one frame into a single relayout', () => {
    const events = renderAndWatch();
    rowWidth = 400;
    observers[0]?.cb([]);
    observers[0]?.cb([]);
    observers[0]?.cb([]);
    expect(rafQueue).toHaveLength(1);
    flushFrames();
    expect(layoutAllRows).toHaveBeenCalledOnce();
    expect(events).toHaveBeenCalledOnce();
    // The frame cleared the debounce, so the next resize schedules again.
    resizeTo(600);
    expect(layoutAllRows).toHaveBeenCalledTimes(2);
  });
});

// Rows gain lines when the feed narrows and lose them when it widens. The reader
// keeps the bottom row they had in view, also when the pane's height changes in the
// same resize, as on a rotated phone. `pane` and `content` are heights as
// [before, after]. `from` is scrollTop when the frame runs: a browser leaves it
// alone when the pane gets shorter, and lowers it to the new end when it gets taller.
describe('renderFeed resize scroll position', () => {
  it.each([
    { name: 'narrower, at the bottom', pane: [100, 100], content: [1000, 1400], from: 900, to: 1300 },
    { name: 'narrower, above the bottom', pane: [100, 100], content: [1000, 1400], from: 500, to: 900 },
    { name: 'wider, at the bottom', pane: [100, 100], content: [1400, 1000], from: 1300, to: 900 },
    { name: 'wider and shorter, at the bottom', pane: [700, 300], content: [5000, 3000], from: 4300, to: 2700 },
    { name: 'wider and shorter, above the bottom', pane: [700, 300], content: [5000, 3000], from: 3300, to: 1700 },
    { name: 'narrower and taller, at the bottom', pane: [300, 700], content: [3000, 5000], from: 2300, to: 4300 },
    { name: 'narrower and taller, above the bottom', pane: [300, 700], content: [3000, 5000], from: 1700, to: 3300 },
    { name: 'narrower and taller, a fraction above the bottom', pane: [300, 700], content: [3000, 5000], from: 2299.5, to: 4299.5 },
  ])('$name: scrollTop goes from $from to $to', ({ pane, content, from, to }) => {
    let clientHeight = pane[0];
    let scrollHeight = content[0];
    Object.defineProperty(feed, 'clientHeight', { get: () => clientHeight });
    Object.defineProperty(feed, 'scrollHeight', { get: () => scrollHeight });
    renderAndWatch();
    layoutAllRows.mockImplementation(() => { scrollHeight = content[1]; });
    clientHeight = pane[1];
    feed.scrollTop = from;
    resizeTo(500);
    expect(feed.scrollTop).toBe(to);
  });

  // The same row width, so nothing is wrapped again: only the scroll position moves.
  it.each([
    { name: 'shorter, at the bottom', pane: [700, 300], from: 4300, to: 4700 },
    { name: 'shorter, above the bottom', pane: [700, 300], from: 3300, to: 3700 },
    { name: 'taller, at the bottom', pane: [300, 700], from: 4300, to: 4300 },
    { name: 'taller, above the bottom', pane: [300, 700], from: 3700, to: 3300 },
    { name: 'the same height', pane: [700, 700], from: 3300, to: 3300 },
  ])('height only, $name: scrollTop goes from $from to $to', ({ pane, from, to }) => {
    let clientHeight = pane[0];
    Object.defineProperty(feed, 'clientHeight', { get: () => clientHeight });
    Object.defineProperty(feed, 'scrollHeight', { value: 5000 });
    const events = renderAndWatch();
    clientHeight = pane[1];
    feed.scrollTop = from;
    resizeTo(300);
    expect(feed.scrollTop).toBe(to);
    expect(layoutAllRows).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
  });

  it('keeps the end in view when a feed without rows gets shorter', () => {
    let clientHeight = 700;
    Object.defineProperty(feed, 'clientHeight', { get: () => clientHeight });
    Object.defineProperty(feed, 'scrollHeight', { value: 5000 });
    renderFeed('activity', makeData(0), { immediate: true, navigate: () => {} });
    clientHeight = 300;
    feed.scrollTop = 4300;
    resizeTo(300);
    expect(feed.scrollTop).toBe(4700);
  });

  it('measures the height change from the last resize, not from the first render', () => {
    let clientHeight = 700;
    Object.defineProperty(feed, 'clientHeight', { get: () => clientHeight });
    Object.defineProperty(feed, 'scrollHeight', { value: 5000 });
    renderAndWatch();
    feed.scrollTop = 3600;
    clientHeight = 300;
    resizeTo(300); // height only
    expect(feed.scrollTop).toBe(4000);
    resizeTo(500); // width only: the height lost above is not corrected for again
    expect(feed.scrollTop).toBe(4000);
  });
});
