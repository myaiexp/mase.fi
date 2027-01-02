// @vitest-environment jsdom
// Unit tests for pinned.js's renderPinned — activity card: commit and update totals, log date
// range, and the recent (last-28d) commit rate. See pinned.test.js for the
// shared cardHead/home coverage and jsdom harness note.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderPinned } from './pinned.js';
import { appData, entry } from './data-test-helpers.js';
import { $, mountIds, stubReducedMotion } from './dom-test-helpers.js';

beforeEach(() => {
  // Pin the clock: utcNoonDaysAgo builds fixtures from "now" and the recent-rate
  // window reads "now" again, so a run straddling 00:00 UTC would shift buckets.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-27T10:00:00Z'));
  stubReducedMotion(true);
  mountIds(['pinned', 'hero-line']);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const pinnedEl = () => $('#pinned');

describe('renderPinned — activity', () => {
  it('renders the activity card with its commit and update totals and a log date range', () => {
    const data = {
      stats: {},
      projects: [],
      entries: [
        entry('log', 'activity', { date: '2026-01-01T08:00' }),
        entry('log', 'activity', { date: '2026-03-15T08:00' }),
        entry('daily', 'home', { date: '2026-02-01T08:00', text: 'd' }),
      ],
    };
    renderPinned('activity', appData(data));
    const html = pinnedEl().innerHTML;
    expect(html).toContain('2 commits \xb7 1 updates');
    expect(html).toContain('2026-01-01 → 2026-03-15'); // first → last log entry
  });

  // deploy and helm's VPS-copy timer write the log rows; no git hook does.
  it('names deploys, not git hooks, as the source of the feed', () => {
    renderPinned('activity', appData({ entries: [entry('log', 'activity', { date: '2026-01-01T08:00' })] }));
    const text = pinnedEl().textContent;
    expect(text).toContain('deploy → updates.json');
    expect(text).not.toMatch(/post-receive|hook/);
  });

  it('uses precomputed stats for total and range when the hot file is a window', () => {
    // After compact, data.entries is the recent slice; the card must still
    // show all-history figures from stats (finding #8804).
    const data = {
      projects: [],
      entries: [
        entry('log', 'activity', { date: '2026-08-01T08:00' }),
        entry('daily', 'home', { date: '2026-08-01T08:00', text: 'd' }),
      ],
      stats: { archivedLogs: 11735, logFirst: '2026-03-05', logLast: '2026-09-02' },
    };
    renderPinned('activity', appData(data));
    const html = pinnedEl().innerHTML;
    // 11735 archived + 1 hot log; the daily is the one update
    expect(html).toContain('11736 commits \xb7 1 updates');
    expect(html).toContain('2026-03-05 → 2026-09-02');
    expect(html).not.toContain('2026-08-01 → 2026-08-01');
  });

  // One row can stand for a day's commits, so the card must not call the sum entries.
  it('counts a count row as its commits, apart from the updates', () => {
    renderPinned('activity', appData({
      entries: [
        entry('log', 'activity', { date: '2026-06-27', text: '12 commits', count: 12 }),
        entry('log', 'activity', { date: '2026-06-27' }),
        entry('daily', 'home', { date: '2026-06-27' }),
        entry('feature', 'explorer', { date: '2026-06-27' }),
      ],
    }));
    const total = [...pinnedEl().querySelectorAll('dt')].find((dt) => dt.textContent === 'total');
    expect(total?.nextElementSibling?.textContent).toBe('13 commits \xb7 2 updates');
  });

  it('shows an em-dash range when there are no log entries', () => {
    renderPinned('activity', appData({ projects: [], entries: [], stats: {} }));
    const html = pinnedEl().innerHTML;
    expect(html).toContain('0 commits \xb7 0 updates');
    expect(html).toContain('<dt>range</dt><dd>—</dd>');
  });

  // A UTC-noon date string N days ago. logStats buckets by UTC calendar day, so
  // building the string in UTC terms keeps the bucket index deterministic in any
  // runner timezone (noon keeps it clear of the window's start/end edges).
  const utcNoonDaysAgo = (/** @type {number} */ n) => {
    const d = new Date();
    d.setUTCHours(12, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - n);
    const p = (/** @type {number} */ x) => String(x).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T12:00`;
  };

  it('shows a recent rate computed as average commits per active day (~N/day)', () => {
    const data = {
      stats: {},
      projects: [],
      entries: [
        // 4 commits one recent day + 2 another recent day → 6 / 2 active days = ~3.
        entry('log', 'activity', { date: utcNoonDaysAgo(3) }),
        entry('log', 'activity', { date: utcNoonDaysAgo(3) }),
        entry('log', 'activity', { date: utcNoonDaysAgo(3) }),
        entry('log', 'activity', { date: utcNoonDaysAgo(3) }),
        entry('log', 'activity', { date: utcNoonDaysAgo(7) }),
        entry('log', 'activity', { date: utcNoonDaysAgo(7) }),
      ],
    };
    renderPinned('activity', appData(data));
    expect(pinnedEl().innerHTML).toContain('~3/day');
  });

  it('shows an em-dash rate when there is no recent (last-28d) activity', () => {
    const data = {
      stats: {},
      projects: [],
      // Older than the 28-day window → no active days → '—', never a stale number.
      entries: [entry('log', 'activity', { date: utcNoonDaysAgo(60) })],
    };
    renderPinned('activity', appData(data));
    const html = pinnedEl().innerHTML;
    expect(html).toContain('<i>rate</i><b>—</b>');
  });
});

describe('renderPinned — activity stream art (finding #11019)', () => {
  // The art's numbers, top to bottom: log, feature, daily.
  const artCounts = () => [...$('pre.ascii', pinnedEl()).textContent.matchAll(/(\d+)\s+│/g)].map((m) => Number(m[1]));

  it('counts logs by the archive-cut rule, so log and feature + daily match the total row', () => {
    const data = {
      projects: [],
      entries: [
        entry('log', 'activity', { date: '2026-08-01T08:00' }),
        entry('log', 'activity', { date: '2026-08-02T08:00' }),
        entry('feature', 'explorer', { date: '2026-08-01T08:00', nick: 'explorer', text: 'f' }),
        entry('daily', 'home', { date: '2026-08-01T08:00', text: 'd' }),
      ],
      stats: { archivedLogs: 11735 },
    };
    renderPinned('activity', appData(data));
    expect(artCounts()).toEqual([11737, 1, 1]);
    expect(pinnedEl().innerHTML).toContain('11737 commits \xb7 2 updates');
  });

  it('shows 0 for a category that has no rows', () => {
    renderPinned('activity', appData({ entries: [entry('log', 'activity')] }));
    expect(artCounts()).toEqual([1, 0, 0]);
  });

  it('keeps the box borders aligned however wide the counts grow', () => {
    const data = { projects: [], entries: [entry('log', 'activity')], stats: { archivedLogs: 123456 } };
    renderPinned('activity', appData(data));
    const widths = $('pre.ascii', pinnedEl()).textContent.split('\n').map((l) => [...l].length);
    expect(new Set(widths).size).toBe(1);
  });

  it('extends a compact-time logLast with a newer in-memory log', () => {
    // Deploys prepend logs between nightly compacts, so stats.logLast goes stale.
    const data = {
      projects: [],
      entries: [entry('log', 'activity', { date: '2026-09-05T08:00' })],
      stats: { archivedLogs: 10, logFirst: '2026-03-05', logLast: '2026-09-02' },
    };
    renderPinned('activity', appData(data));
    expect(pinnedEl().innerHTML).toContain('2026-03-05 → 2026-09-05');
  });

  // normalizeStats keeps any string logFirst/logLast from updates.json.
  it('escapes a stats log range instead of injecting it', () => {
    const data = { projects: [], entries: [], stats: { logFirst: '<s>first</s>', logLast: '<u>last</u>' } };
    renderPinned('activity', appData(data));
    expect(pinnedEl().querySelector('s')).toBeNull();
    expect(pinnedEl().querySelector('u')).toBeNull();
    expect(pinnedEl().innerHTML).toContain('&lt;s&gt;first&lt;/s&gt; → &lt;u&gt;last&lt;/u&gt;');
  });
});
