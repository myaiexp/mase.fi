// Tests that a count row ("12 commits") weighs as its commits in totals, heat and buckets
import { describe, it, expect, afterEach, vi } from 'vitest';
import { entriesFor, fetchData } from './data.js';
import { commitsForProject, logStats } from './log-stats.js';
import { stubFetch } from './data-test-helpers.js';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

/** @param {unknown} count */
async function load(count) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-27T10:00:00Z'));
  stubFetch({
    projects: [{ channel: 'closed', slug: 'closed' }, { channel: 'open', slug: 'open' }],
    entries: [
      { date: '2026-06-27', project: 'closed', category: 'log', text: '12 commits', count },
      ...['a', 'b', 'c'].map((text) => ({ date: '2026-06-27', project: 'open', category: 'log', text })),
    ],
    stats: { archivedLogs: 5, archivedByProject: { closed: 5 } },
  });
  return fetchData();
}
/** @param {import('./types.js').AppData} data @param {string} channel */
const byChannel = (data, channel) => /** @type {import('./types.js').Project} */ (data.projects.find((p) => p.channel === channel));

describe('count rows', () => {
  it('count as their commits everywhere a total is shown, and render as one row', async () => {
    const data = await load(12);
    const stats = logStats(data, 3);
    expect(stats.totalCommits).toBe(20);
    expect(stats.buckets).toEqual([0, 0, 15]);
    expect(commitsForProject(byChannel(data, 'closed'), data)).toBe(17);
    expect(byChannel(data, 'closed').heat).toBe(1);
    expect(byChannel(data, 'open').heat).toBe(0.25);
    expect(entriesFor('activity', data)).toHaveLength(4);
  });

  it.each([0, -3, 1.5, '12', null])('a count of %j is ignored: the row weighs one', async (count) => {
    expect(logStats(await load(count), 3).totalCommits).toBe(9);
  });

  it('a count on a row that is no commit log is ignored', async () => {
    stubFetch({ projects: [], entries: [{ date: '2026-06-27', category: 'daily', summary: 'x', count: 12 }] });
    expect((await fetchData()).entries[0]).not.toHaveProperty('count');
  });
});
