// Unit tests for the all-history stat rules: logStats totals, counts, range + commitsForProject.
import { describe, it, expect } from 'vitest';
import { logStats, commitsForProject } from './log-stats.js';
import { entry, appData, project as proj } from './data-test-helpers.js';
/** @import { Entry } from './types.js' */

// stats is always present on fetchData's output, possibly empty.
/** @param {Entry[]} entries */
function dataWith(entries) {
  return appData({ entries });
}

// ---- logStats.totalCommits -----------------------------------------------

describe('logStats totalCommits', () => {
  it('returns 0 for empty entries', () => {
    expect(logStats(dataWith([])).totalCommits).toBe(0);
  });

  it('counts only log entries in a mixed dataset', () => {
    const data = dataWith([
      entry('log', 'activity'),
      entry('log', 'explorer'),
      entry('daily', 'home'),
      entry('feature', 'explorer'),
      entry('project', 'explorer'),
    ]);
    expect(logStats(data).totalCommits).toBe(2);
  });

  it('returns 0 when there are no log entries', () => {
    const data = dataWith([entry('daily', 'home'), entry('feature', 'explorer')]);
    expect(logStats(data).totalCommits).toBe(0);
  });

  it('counts a log entry whose date is unparseable', () => {
    const data = dataWith([
      entry('log', 'activity', { date: 'not-a-date' }),
      entry('log', 'activity'),
    ]);
    expect(logStats(data).totalCommits).toBe(2);
  });

  it('adds stats.archivedLogs to the in-memory log count for the all-history total', () => {
    // After a retention cut the hot file holds only recent logs; the pinned
    // The home card's commit total must keep the all-history count (finding #8804),
    // including logs prepended since the last compact.
    const data = appData({
      entries: [entry('log', 'activity'), entry('log', 'activity')],
      stats: { archivedLogs: 9666 },
      archiveLoaded: false,
    });
    expect(logStats(data).totalCommits).toBe(9668);
    expect(logStats(data).buckets.length).toBe(28); // buckets still from in-memory
  });

  it('does not add archivedLogs after the archive has been merged into memory', () => {
    const data = appData({
      entries: [entry('log', 'activity'), entry('log', 'activity')],
      stats: { archivedLogs: 100 },
      archiveLoaded: true,
    });
    expect(logStats(data).totalCommits).toBe(2);
  });

  it('falls back to a snapshot totalCommits when archivedLogs is absent', () => {
    const data = appData({
      entries: [entry('log', 'activity'), entry('log', 'activity')],
      stats: { totalCommits: 9668 },
    });
    expect(logStats(data).totalCommits).toBe(9668);
  });

  it('prefers the merged rows over a snapshot totalCommits once the archive is in memory', () => {
    // A compact from before archivedLogs existed carries only the snapshot. After
    // a merge every log row is in memory, so the in-memory count is the total.
    const data = appData({
      entries: [entry('log', 'activity'), entry('log', 'activity'), entry('log', 'activity')],
      stats: { totalCommits: 9000 },
      archiveLoaded: true,
    });
    expect(logStats(data).totalCommits).toBe(3);
  });

  it('ignores a non-numeric stats.totalCommits and falls back to counting', () => {
    const data = appData({
      entries: [entry('log', 'activity')],
      stats: /** @type {any} */ ({ totalCommits: 'nope' }), // wrong type on purpose
    });
    expect(logStats(data).totalCommits).toBe(1);
  });
});

// ---- logStats.totalEntries -----------------------------------------------

describe('logStats totalEntries', () => {
  const rows = () => [
    entry('log', 'activity'),
    entry('log', 'activity'),
    entry('daily', 'home'),
    entry('feature', 'explorer'),
  ];

  it('is the row count for an uncompacted file', () => {
    expect(logStats(dataWith(rows())).totalEntries).toBe(4);
  });

  it('is the non-log rows plus the all-history log total after a retention cut', () => {
    // 2 non-log rows + (100 archived + 2 hot logs); same figure the #home card
    // shows as its commit total, so the two cards cannot disagree.
    const data = appData({ entries: rows(), stats: { archivedLogs: 100 }, archiveLoaded: false });
    const { totalEntries, totalCommits } = logStats(data);
    expect(totalCommits).toBe(102);
    expect(totalEntries).toBe(104);
  });

  it('is the in-memory row count once the archive is merged', () => {
    const data = appData({ entries: rows(), stats: { archivedLogs: 100 }, archiveLoaded: true });
    expect(logStats(data).totalEntries).toBe(4);
  });

  it('adds the non-log rows to a snapshot totalCommits', () => {
    const data = appData({ entries: rows(), stats: { totalCommits: 50 } });
    expect(logStats(data).totalEntries).toBe(52);
  });
});

// ---- commitsForProject ---------------------------------------------------

describe('commitsForProject', () => {
  const hot = () => [
    entry('log', 'helm'),
    entry('log', 'helm'),
    entry('feature', 'helm'), // not a commit
    entry('log', 'other'), // another channel
  ];
  const project = proj({ slug: 'helm-app', channel: 'helm' });

  // Snapshot keys are raw entry.project strings: a slug-stamped and an
  // alias-stamped key are distinct rows of the same project, so both count.
  it('sums every commitsByProject key that routes to the project', () => {
    const data = appData({ projects: [project], entries: hot(), stats: { commitsByProject: { 'helm-app': 42, helm: 7, other: 5 } } });
    expect(commitsForProject(project, data)).toBe(49);
  });

  it('counts a channel-stamped snapshot key', () => {
    const data = appData({ projects: [project], entries: hot(), stats: { commitsByProject: { helm: 7 } } });
    expect(commitsForProject(project, data)).toBe(7);
    const bare = proj({ channel: 'helm' });
    expect(commitsForProject(bare, { ...data, projects: [bare] })).toBe(7);
  });

  it('counts the project channel log rows in memory without a stat', () => {
    expect(commitsForProject(project, dataWith(hot()))).toBe(2);
  });

  it('ignores non-numeric counts and inherited keys', () => {
    const data = appData({ projects: [project], entries: hot(), stats: /** @type {any} */ ({ commitsByProject: { 'helm-app': 'x', helm: null } }) /* bad counts on purpose */ });
    expect(commitsForProject(project, data)).toBe(2);
    const odd = proj({ slug: 'constructor', channel: 'toString' });
    const inherited = appData({ projects: [odd], entries: hot(), stats: { commitsByProject: {} } });
    expect(commitsForProject(odd, inherited)).toBe(0);
  });
});

// Deploys prepend logs to the hot file between nightly compacts, so a per-project
// count must be archived (compact-time) + in-memory (live), like logStats' total.
describe('commitsForProject — live between compacts (idea #4713)', () => {
  const hot = () => [
    entry('log', 'helm'),
    entry('log', 'helm'),
    entry('log', 'helm'), // prepended by a deploy after the last compact
    entry('log', 'other'),
  ];
  const project = proj({ slug: 'helm', channel: 'helm' });

  it('adds the archived count to the project log rows in memory', () => {
    const data = appData({ projects: [project], entries: hot(), stats: { archivedByProject: { helm: 40 }, commitsByProject: { helm: 42 } } });
    expect(commitsForProject(project, data)).toBe(43);
  });

  it('matches archive keys case-insensitively against the routing slug', () => {
    const data = appData({ projects: [project], entries: hot(), stats: { archivedByProject: { Helm: 10, helm: 5, other: 9 } } });
    expect(commitsForProject(project, data)).toBe(18);
  });

  // normalizeEntry routes a row stamped with the channel name to the project, so
  // once the archive merges those rows count in memory; before the merge their
  // archived count must already be included, or the total jumps on scroll-up.
  it('counts archive keys stamped with the channel alias', () => {
    const own = proj({ slug: 'helm-app', channel: 'helm' });
    const data = appData({ projects: [own], entries: hot(), stats: { archivedByProject: { 'helm-app': 10, helm: 99 } } });
    expect(commitsForProject(own, data)).toBe(112);
  });

  it('leaves an alias key to the project whose slug owns it', () => {
    const own = proj({ slug: 'helm-app', channel: 'helm' });
    const legacy = proj({ slug: 'helm', channel: 'helm-legacy' });
    const data = appData({ projects: [own, legacy], entries: hot(), stats: { archivedByProject: { 'helm-app': 10, helm: 99 } } });
    expect(commitsForProject(own, data)).toBe(13);
    expect(commitsForProject(legacy, data)).toBe(99);
  });

  it('counts only memory once the archive is merged', () => {
    const data = appData({ projects: [project], entries: hot(), archiveLoaded: true, stats: { archivedByProject: { helm: 40 } } });
    expect(commitsForProject(project, data)).toBe(3);
  });

  it('treats a project absent from the archive as zero archived', () => {
    const data = appData({ projects: [project], entries: hot(), stats: { archivedByProject: {} } });
    expect(commitsForProject(project, data)).toBe(3);
  });

  it('ignores non-numeric archived counts', () => {
    const data = appData({ projects: [project], entries: hot(), stats: /** @type {any} */ ({ archivedByProject: { helm: 'x', HELM: 2 } }) /* bad count on purpose */ });
    expect(commitsForProject(project, data)).toBe(5);
  });
});

// ---- logStats.counts / first / logRange ------------------------------------

describe('logStats counts', () => {
  it('counts non-log rows from memory and logs by the archive-cut rule', () => {
    const data = appData({
      entries: [entry('log', 'activity'), entry('feature', 'explorer'), entry('daily', 'home'), entry('daily', 'home')],
      stats: { archivedLogs: 40 },
    });
    const s = logStats(data);
    expect(s.counts).toEqual({ log: 41, feature: 1, daily: 2 });
    expect(s.totalEntries).toBe(44);
  });
});

describe('logStats first', () => {
  it('returns the oldest log entry regardless of input order, ignoring non-logs', () => {
    const data = dataWith([
      entry('log', 'activity', { date: '2026-03-20T08:00' }),
      entry('log', 'activity', { date: '2026-01-10T08:00' }),
      entry('daily', 'home', { date: '2025-01-01T08:00' }),
    ]);
    expect(logStats(data).first?.date).toBe('2026-01-10T08:00');
  });
});

describe('logStats logRange', () => {
  it('is null with no logs and no compact-time range', () => {
    expect(logStats(dataWith([entry('daily', 'home')])).logRange).toBeNull();
  });

  it('spans the in-memory logs when stats has no range', () => {
    const data = dataWith([
      entry('log', 'activity', { date: '2026-01-10T08:00' }),
      entry('log', 'activity', { date: '2026-03-20T08:00' }),
    ]);
    expect(logStats(data).logRange).toEqual({ from: '2026-01-10', to: '2026-03-20' });
  });

  it('takes the wider end from stats and memory', () => {
    const data = appData({
      entries: [entry('log', 'activity', { date: '2026-08-01T08:00' })],
      stats: { logFirst: '2026-03-05', logLast: '2026-07-30' },
    });
    expect(logStats(data).logRange).toEqual({ from: '2026-03-05', to: '2026-08-01' });
  });

  it('uses the compact-time range alone when no log is in memory', () => {
    const data = appData({ entries: [], stats: { logFirst: '2026-03-05', logLast: '2026-09-02' } });
    expect(logStats(data).logRange).toEqual({ from: '2026-03-05', to: '2026-09-02' });
  });
});
