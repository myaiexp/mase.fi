// Intra-day feed order: day-only stamps tie, so the writers' prepend order decides
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchData, entriesFor } from './data.js';
import { loadArchive } from './data-archive.js';
import { logStats } from './log-stats.js';
import { stubFetch } from './data-test-helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Shaped like production /updates.json: every stamp is a bare day, commit and
// feature rows are prepended one at a time (newest first in the file), and a
// day's summary lines are prepended as one block in reading order.
const PROJECTS = [{ name: 'Site', channel: 'site' }];
const ENTRIES = [
  { category: 'daily', project: 'site', date: '2026-11-12', summary: 'line 1' },
  { category: 'daily', project: 'site', date: '2026-11-12', summary: 'line 2' },
  { category: 'log', project: 'site', date: '2026-11-12', text: 'c3 newest' },
  { category: 'feature', project: 'site', date: '2026-11-12', text: 'f2 newer' },
  { category: 'log', project: 'site', date: '2026-11-12', text: 'c2' },
  { category: 'feature', project: 'site', date: '2026-11-12', text: 'f1 older' },
  { category: 'log', project: 'site', date: '2026-11-12', text: 'c1 oldest' },
  { category: 'log', project: 'site', date: '2026-11-11', text: 'b2 newer' },
  { category: 'log', project: 'site', date: '2026-11-11', text: 'b1 older' },
];

/** @param {import('./types.js').Entry[]} rows */
const texts = (rows) => rows.map((e) => e.text);

describe('intra-day entry order (finding #13741)', () => {
  it('reads #activity oldest → newest inside each day, so the bottom row is the newest commit', async () => {
    stubFetch({ projects: PROJECTS, entries: ENTRIES });
    const data = await fetchData();
    const activity = entriesFor('activity', data);
    expect(texts(activity)).toEqual(['b1 older', 'b2 newer', 'c1 oldest', 'c2', 'c3 newest']);
    expect(logStats(data).last).toBe(activity[activity.length - 1]);
    expect(logStats(data).first).toBe(activity[0]);
  });

  it('keeps a summary in line order on #home', async () => {
    stubFetch({ projects: PROJECTS, entries: ENTRIES });
    const data = await fetchData();
    expect(texts(entriesFor('home', data))).toEqual(['line 1', 'line 2']);
  });

  it('puts a project channel\'s features oldest → newest, then that day\'s summary', async () => {
    stubFetch({ projects: PROJECTS, entries: ENTRIES });
    const data = await fetchData();
    expect(texts(entriesFor('site', data))).toEqual(['f1 older', 'f2 newer', 'line 1', 'line 2']);
  });

  it('keeps hot rows below same-day archived rows after the archive merge', async () => {
    stubFetch({ projects: PROJECTS, entries: ENTRIES, stats: { archive: true } });
    const data = await fetchData();
    stubFetch({
      entries: [
        { category: 'log', project: 'site', date: '2026-11-11', text: 'a-late' },
        { category: 'log', project: 'site', date: '2026-01-01', text: 'ancient' },
      ],
    });
    await loadArchive(data);
    const activity = entriesFor('activity', data);
    expect(texts(activity)).toEqual(['ancient', 'a-late', 'b1 older', 'b2 newer', 'c1 oldest', 'c2', 'c3 newest']);
    expect(logStats(data).last).toBe(activity[activity.length - 1]);
  });
});
