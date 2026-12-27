// @vitest-environment jsdom
// renderFeed tests: newest-WINDOW_SIZE windowing and scroll-up lazy reveal (with
// day-separator seam dedup), proj-pill chip navigation, opening scrolled to the
// newest row, layout before every scroll write. Arrival jitter lives in
// feed-jitter.test.js. jsdom has no IntersectionObserver/ResizeObserver and no
// layout, so the observers are stubbed (feed-test-helpers.js; the IO stub is
// hand-fired to simulate scroll-up). Archive lazy-load lives in feed-archive*.test.js.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appData } from './data-test-helpers.js';
import { byId } from './dom-test-helpers.js';
import {
  installFeedDom, removeFeedStubs, makeData, lastIo, distinctDays, rows, dayHeaders, sentinel,
} from './feed-test-helpers.js';

/** @import { Entry } from './types.js' */

/** @type {typeof import('./feed.js').renderFeed} */
let renderFeed;

beforeEach(async () => {
  vi.resetModules();
  installFeedDom();
  ({ renderFeed } = await import('./feed.js'));
});

afterEach(removeFeedStubs);

describe('renderFeed windowing', () => {
  it('materializes only the newest WINDOW_SIZE rows, newest last', () => {
    const data = makeData(450);
    renderFeed('activity', data, { navigate: () => {} });
    expect(rows().length).toBe(200);
    // Window is entries.slice(len-200) in ascending order: last row is the newest
    // entry overall, first row is entry 250 — proving we kept the tail, not the head.
    expect(rows().at(-1)?.dataset.raw).toBe('commit 449');
    expect(rows()[0].dataset.raw).toBe('commit 250');
  });

  it('renders a top sentinel and observes it while older entries remain', () => {
    renderFeed('activity', makeData(450), { navigate: () => {} });
    expect(sentinel()).toBeTruthy();
    expect(lastIo().targets).toContain(sentinel());
  });

  it('omits the sentinel (and never observes) when everything fits in one window', () => {
    renderFeed('activity', makeData(120), { navigate: () => {} });
    expect(rows().length).toBe(120);
    expect(sentinel()).toBeNull();
  });

  it('prepends the next older batch on intersection, growing the window', () => {
    renderFeed('activity', makeData(450), { navigate: () => {} });
    lastIo().fire();
    expect(rows().length).toBe(400);
    // The batch prepended above the previous window: first row is now entry 50.
    expect(rows()[0].dataset.raw).toBe('commit 50');
    expect(rows().at(-1)?.dataset.raw).toBe('commit 449'); // newest still anchored at the bottom
  });

  it('keeps watching the sentinel while a reveal leaves older rows in memory', () => {
    renderFeed('home', appData({ entries: makeData(450).entries.map((e) => ({ ...e, category: 'daily' })) }));
    lastIo().fire(); // 200 → 400
    expect(rows().length).toBe(400);
    expect(sentinel()).toBeTruthy();
    expect(lastIo().disconnected).toBe(false);
  });

  // command.js marks an active search's matches again on this event.
  it('announces a relayout once the revealed rows are in the feed', () => {
    renderFeed('activity', makeData(450), { navigate: () => {} });
    /** @type {number[]} */
    const seen = [];
    byId('feed').addEventListener('feed:relayout', () => seen.push(rows().length));
    lastIo().fire();
    expect(seen).toEqual([400]);
  });

  it('reveals nothing when the observer reports the sentinel out of range', () => {
    renderFeed('activity', makeData(450), { navigate: () => {} });
    lastIo().fire(false); // the browser's first callback: the feed opens at the bottom
    expect(rows().length).toBe(200);
    expect(sentinel()).toBeTruthy();
    expect(lastIo().targets).toContain(sentinel());
  });

  it('never duplicates a day header at the batch seam', () => {
    const data = makeData(450); // 15 days, 30/day; the 200-boundary splits day 9
    renderFeed('activity', data, { navigate: () => {} });
    // Newest 200 = entries 250..449.
    expect(dayHeaders().length).toBe(distinctDays(data.entries.slice(250)));
    lastIo().fire(); // reveal → materialized 50..449
    expect(dayHeaders().length).toBe(distinctDays(data.entries.slice(50)));
    // If the seam duplicated the shared boundary day, header count would exceed
    // the distinct-day count; asserting exact equality catches that.
  });

  it('reveals to exhaustion, then removes the sentinel and disconnects', () => {
    renderFeed('activity', makeData(450), { navigate: () => {} });
    const io = lastIo();
    io.fire(); // 200 → 400
    io.fire(); // 400 → 450 (min(600,450)) — exhausted
    expect(rows().length).toBe(450);
    expect(dayHeaders().length).toBe(distinctDays(makeData(450).entries)); // full 15 days, no dup
    expect(sentinel()).toBeNull();
    expect(io.disconnected).toBe(true);
    // A late intersection after exhaustion is a harmless no-op (sentinel gone).
    expect(() => io.fire()).not.toThrow();
    expect(rows().length).toBe(450);
  });

  it('disconnects the prior channel observer when the feed is re-rendered', () => {
    renderFeed('activity', makeData(450), { navigate: () => {} });
    const first = lastIo();
    renderFeed('activity', makeData(450), { navigate: () => {} });
    expect(first.disconnected).toBe(true);
  });
});

// ---- project-chip click navigation (ensureChipNav) ------------------------

describe('renderFeed chip navigation', () => {
  /** @type {typeof import('./feed-layout.js').layoutRowAtWidth} */
  let layoutRowAtWidth;

  /** @param {{ projectRef?: string, projectChannel?: string, text?: string }} fields @returns {Entry} */
  function chipEntry({ projectRef, projectChannel, text = 'commit' }) {
    return {
      channel: 'activity',
      category: 'log',
      date: '2026-06-01T10:00',
      nick: 'git',
      text,
      projectRef,
      projectChannel,
      seq: 0,
    };
  }

  // jsdom reports 0 width, so layoutAllRows no-ops and pills never materialize.
  // layoutRowAtWidth(0) takes the fallback path and copies row.dataset.targetChannel onto
  // the .proj-pill — the same DOM the click delegate consumes.
  function materializePills() {
    for (const row of rows()) {
      layoutRowAtWidth(row, 0, '13px monospace');
    }
  }

  beforeEach(async () => {
    ({ layoutRowAtWidth } = await import('./feed-layout.js'));
  });

  it('navigates to the mapped channel when a data-target-channel chip is clicked', () => {
    const navigate = vi.fn();
    renderFeed('activity', makeData(0, 30, [chipEntry({ projectRef: 'explorer', projectChannel: 'explorer' })]), { navigate });
    materializePills();

    const pill = document.querySelector('.proj-pill[data-target-channel]');
    expect(pill).toBeTruthy();
    expect(/** @type {HTMLElement} */ (pill).dataset.targetChannel).toBe('explorer');
    /** @type {HTMLElement} */ (pill).click();
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('explorer');
  });

  it('does not navigate when an unmapped pill (no data-target-channel) is clicked', () => {
    const navigate = vi.fn();
    renderFeed('activity', makeData(0, 30, [chipEntry({ projectRef: 'secret-tool' })]), { navigate });
    materializePills();

    const pill = document.querySelector('.proj-pill');
    expect(pill).toBeTruthy();
    expect(/** @type {HTMLElement} */ (pill).dataset.targetChannel).toBeUndefined();
    /** @type {HTMLElement} */ (pill).click();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not stack click listeners across re-renders of the same feed', () => {
    const navigate = vi.fn();
    const data = makeData(0, 30, [chipEntry({ projectRef: 'explorer', projectChannel: 'explorer' })]);
    renderFeed('activity', data, { navigate });
    materializePills();
    renderFeed('activity', data, { navigate });
    materializePills();

    /** @type {HTMLElement} */ (document.querySelector('.proj-pill[data-target-channel]')).click();
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('explorer');
  });
});

// Opening a channel and revealing older rows both set scrollTop from a
// scrollHeight that is only right once the rows are laid out.
// jsdom has no layout. scrollHeight stays at BASE until layoutMeasurableRows runs, then
// grows by ROW_GROWTH per prepended row — the growth revealOlder must add to
// scrollTop, and only after that call. A frozen scrollHeight makes the delta
// 0, so dropping the addition, doubling it, or reading the pre-layout height
// still passes an order-only check.
describe('scroll position follows layout', () => {
  /** @type {string[]} */
  let order;
  /** @type {typeof import('./feed.js').renderFeed} */
  let localRender;
  /** @type {number} */
  let scrollTop;
  /** @type {number} */
  let laidOut;
  const BASE_HEIGHT = 1000;
  const ROW_GROWTH = 17;

  beforeEach(async () => {
    vi.resetModules();
    order = [];
    scrollTop = 0;
    laidOut = 0;
    let height = BASE_HEIGHT;
    const feed = installFeedDom();

    vi.doMock('./feed-layout.js', () => ({
      layoutAllRows: () => { order.push('layoutAllRows'); },
      layoutMeasurableRows: (/** @type {HTMLElement[]} */ batch) => {
        order.push('layout');
        laidOut = batch.length;
        height += ROW_GROWTH * laidOut;
      },
    }));

    ({ renderFeed: localRender } = await import('./feed.js'));

    Object.defineProperty(feed, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (/** @type {number} */ v) => { order.push('scroll'); scrollTop = v; },
    });
    Object.defineProperty(feed, 'scrollHeight', {
      configurable: true,
      get: () => height,
    });
  });

  afterEach(() => {
    vi.doUnmock('./feed-layout.js');
  });

  it('opens at the newest row, scrolling only after the rows are laid out', () => {
    localRender('activity', makeData(450), { navigate: () => {} });
    expect(scrollTop).toBe(BASE_HEIGHT);
    expect(order).toEqual(['layoutAllRows', 'scroll']);
  });

  it('adds exactly the post-layout scrollHeight growth, after layoutMeasurableRows', () => {
    localRender('activity', makeData(450), { navigate: () => {} });
    const before = scrollTop;
    const start = order.length;
    lastIo().fire();
    expect(order.slice(start)).toEqual(['layout', 'scroll']);
    expect(laidOut).toBe(200);
    expect(scrollTop).toBe(before + 200 * ROW_GROWTH);
  });

  // CSS scroll anchoring: the layout that a scroll read forces has already moved
  // scrollTop by the growth, so adding the growth again would jump a whole batch.
  it('does not compensate again for growth the browser already anchored', () => {
    localRender('activity', makeData(450), { navigate: () => {} });
    const before = scrollTop;
    let seen = BASE_HEIGHT;
    const settle = () => {
      const now = BASE_HEIGHT + ROW_GROWTH * laidOut;
      scrollTop += now - seen;
      seen = now;
    };
    Object.defineProperties(byId('feed'), {
      scrollTop: { get: () => { settle(); return scrollTop; }, set: (/** @type {number} */ v) => { scrollTop = v; } },
      scrollHeight: { get: () => { settle(); return seen; } },
    });
    lastIo().fire();
    expect(scrollTop).toBe(before + 200 * ROW_GROWTH);
  });
});
