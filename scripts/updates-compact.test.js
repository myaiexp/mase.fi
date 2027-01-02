// Unit tests for compact_updates_json, the pure strip-commits + archive-logs
// transform in updates-compact.sh (no lock, no install).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, SCRIPTS_DIR, BAD_ARCHIVES } from './test-helpers.js';
import { runBash } from './test-spawn.js';

/** @type {string} */
let dir;
/** @type {string} */
let hotSrc;
/** @type {string} */
let archSrc;
/** @type {string} */
let hotDst;
/** @type {string} */
let archDst;

beforeEach(() => {
  dir = makeTempDir();
  hotSrc = join(dir, 'in.json');
  archSrc = join(dir, 'arch-in.json');
  hotDst = join(dir, 'hot-out.json');
  archDst = join(dir, 'arch-out.json');
});
afterEach(() => cleanup(dir));

// source updates-compact.sh (after updates-write.sh, its is_updates_json) and call compact_updates_json
/**
 * @param {string} hot
 * @param {string} arch
 * @param {string} hotOut
 * @param {string} archOut
 * @param {string} cutoff
 */
function compactViaShell(hot, arch, hotOut, archOut, cutoff) {
  const script = `
    set -e
    source "${join(SCRIPTS_DIR, 'updates-write.sh')}"; source "${join(SCRIPTS_DIR, 'updates-compact.sh')}"
    compact_updates_json "$1" "$2" "$3" "$4" "$5"
  `;
  return runBash(script, [hot, arch, hotOut, archOut, cutoff]);
}

/**
 * @param {string} file
 * @returns {import('./test-helpers.js').UpdatesDoc}
 */
const readOut = (file) => JSON.parse(readFileSync(file, 'utf8'));

describe('compact_updates_json — strip commits + archive old logs (finding #8804)', () => {
  it('strips commits from daily entries and keeps recent logs in the hot file', () => {
    writeFileSync(hotSrc, JSON.stringify({
      projects: [{ channel: 'beta' }],
      entries: [
        { date: '2026-08-01', category: 'daily', project: 'beta', summary: 'shipped', commits: ['c1', 'c2'] },
        { date: '2026-08-20', category: 'log', project: 'beta', text: 'recent' },
        { date: '2026-01-01', category: 'log', project: 'beta', text: 'ancient' },
        { date: '2026-08-15', category: 'feature', project: 'beta', text: 'feat' },
      ],
    }));
    writeFileSync(archSrc, JSON.stringify({ entries: [] }));
    const r = compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01');
    expect(r.status).toBe(0);
    expect(r.stderr).toBe('');
    const hot = readOut(hotDst);
    const arch = readOut(archDst);
    expect(hot.entries.every((e) => !('commits' in e))).toBe(true);
    expect(hot.entries.map((e) => e.text || e.summary).sort()).toEqual(['feat', 'recent', 'shipped']);
    expect(arch.entries).toEqual([
      { date: '2026-01-01', category: 'log', project: 'beta', text: 'ancient' },
    ]);
    expect(hot.stats).toMatchObject({
      totalCommits: 2,
      archivedLogs: 1,
      archive: true,
      logFirst: '2026-01-01',
      logLast: '2026-08-20',
      commitsByProject: { beta: 2 },
      archivedByProject: { beta: 1 },
    });
    expect(hot.stats?.totalEntries).toBe(4); // 2 non-logs in hot + 2 logs overall
  });

  it('is idempotent — a second compact does not duplicate archived logs', () => {
    writeFileSync(hotSrc, JSON.stringify({
      projects: [],
      entries: [
        { date: '2026-08-20', category: 'log', project: 'beta', text: 'recent' },
        { date: '2026-01-01', category: 'log', project: 'beta', text: 'ancient' },
      ],
    }));
    writeFileSync(archSrc, JSON.stringify({ entries: [] }));
    expect(compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01').status).toBe(0);
    // Feed the first output back in as the next input.
    const r = compactViaShell(hotDst, archDst, hotSrc, archSrc, '2026-06-01');
    expect(r.status).toBe(0);
    const arch = readOut(archSrc);
    expect(arch.entries).toHaveLength(1);
    expect(arch.entries[0].text).toBe('ancient');
    const hot = readOut(hotSrc);
    expect(hot.entries.filter((e) => e.category === 'log')).toHaveLength(1);
    expect(hot.stats?.totalCommits).toBe(2);
  });

  // Known trade-off, not an accident: rows carry a bare day and no commit hash, so
  // two same-day commits with one subject look the same as one commit logged twice.
  // helm's log-commits-to-updates already skips such a repeat before writing it.
  it('counts identical same-day logs as one commit, and archives one row for them', () => {
    const aged = { date: '2026-01-01', category: 'log', project: 'beta', text: 'fix lint' };
    const recent = { date: '2026-08-20', category: 'log', project: 'beta', text: 'fix lint' };
    writeFileSync(hotSrc, JSON.stringify({ projects: [], entries: [recent, recent, aged, aged] }));
    writeFileSync(archSrc, JSON.stringify({ entries: [] }));
    expect(compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01').status).toBe(0);
    expect(readOut(archDst).entries).toEqual([aged]);
    // Hot rows are only counted as one; the rows themselves stay until they age out.
    expect(readOut(hotDst).entries).toEqual([recent, recent]);
    expect(readOut(hotDst).stats).toMatchObject({
      totalCommits: 2, archivedLogs: 1, commitsByProject: { beta: 2 }, archivedByProject: { beta: 1 },
    });
  });

  it('keeps logs that share a subject but differ in day or project', () => {
    const rows = [
      { date: '2026-01-02', category: 'log', project: 'beta', text: 'fix lint' },
      { date: '2026-01-01', category: 'log', project: 'beta', text: 'fix lint' },
      { date: '2026-01-01', category: 'log', project: 'gamma', text: 'fix lint' },
    ];
    writeFileSync(hotSrc, JSON.stringify({ projects: [], entries: rows }));
    writeFileSync(archSrc, JSON.stringify({ entries: [] }));
    expect(compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01').status).toBe(0);
    expect(readOut(archDst).entries).toHaveLength(3);
    expect(readOut(hotDst).stats?.totalCommits).toBe(3);
  });

  // An interrupted run can leave a project-day's count row in both files with different
  // totals. Both placements, so neither input order nor file decides which one stays.
  it.each([
    ['the hot file', 2, 3],
    ['the archive', 3, 2],
  ])('keeps the larger of two count rows for one project and day when it is in %s', (_label, archived, aged) => {
    /** @param {number} count */
    const row = (count) => ({ date: '2026-01-01', category: 'log', project: 'closed', text: `${count} commits`, count });
    writeFileSync(hotSrc, JSON.stringify({ projects: [], entries: [row(aged)] }));
    writeFileSync(archSrc, JSON.stringify({ entries: [row(archived)] }));
    expect(compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01').status).toBe(0);
    expect(readOut(archDst).entries).toEqual([row(3)]);
    expect(readOut(hotDst).stats).toMatchObject({
      totalCommits: 3, archivedLogs: 3, commitsByProject: { closed: 3 }, archivedByProject: { closed: 3 },
    });
  });

  it('counts a row whose count is not a positive number as one commit', () => {
    const rows = Object.entries({ text: '3', zero: 0, negative: -2 })
      .map(([project, count]) => ({ date: '2026-08-20', category: 'log', project, text: 'x', count }));
    writeFileSync(hotSrc, JSON.stringify({ projects: [], entries: rows }));
    writeFileSync(archSrc, JSON.stringify({ entries: [] }));
    expect(compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01').status).toBe(0);
    expect(readOut(hotDst).stats).toMatchObject({ totalCommits: 3, commitsByProject: { text: 1, zero: 1, negative: 1 } });
  });

  // An object key must be a string: one numeric project used to fail the whole compact,
  // and with it the purge, which left the private rows public.
  it('keeps rows whose project is not a string and counts them with the project-less ones', () => {
    const projects = [undefined, null, 42, false, ['x'], { a: 1 }];
    /** @param {string} date */
    const malformed = (date) => projects.map((project, i) => (
      { date, category: 'log', text: `row ${i}`, ...(project === undefined ? {} : { project }) }));
    const recent = malformed('2026-08-20');
    writeFileSync(hotSrc, JSON.stringify({
      projects: [],
      entries: [...recent, ...malformed('2026-01-01'), { date: '2026-08-20', category: 'log', project: 'beta', text: 'ok' }],
    }));
    writeFileSync(archSrc, JSON.stringify({ entries: [] }));
    const r = compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(readOut(hotDst).entries.slice(0, -1)).toEqual(recent);
    expect(readOut(archDst).entries).toHaveLength(projects.length);
    expect(readOut(hotDst).stats).toMatchObject({
      totalCommits: 13, commitsByProject: { '': 12, beta: 1 }, archivedByProject: { '': 6 },
    });
  });

  it('keeps every log in the hot file when none are older than the cutoff', () => {
    writeFileSync(hotSrc, JSON.stringify({
      projects: [],
      entries: [{ date: '2026-08-20', category: 'log', project: 'beta', text: 'recent' }],
    }));
    writeFileSync(archSrc, JSON.stringify({ entries: [] }));
    expect(compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01').status).toBe(0);
    const hot = readOut(hotDst);
    const arch = readOut(archDst);
    expect(hot.entries).toHaveLength(1);
    expect(arch.entries).toHaveLength(0);
    expect(hot.stats?.archive).toBe(false);
    expect(hot.stats?.totalCommits).toBe(1);
  });

  it('treats a missing archive source as empty rather than failing', () => {
    writeFileSync(hotSrc, JSON.stringify({
      projects: [],
      entries: [{ date: '2026-01-01', category: 'log', project: 'beta', text: 'ancient' }],
    }));
    const r = compactViaShell(hotSrc, join(dir, 'no-such-archive.json'), hotDst, archDst, '2026-06-01');
    expect(r.status).toBe(0);
    expect(readOut(archDst).entries).toHaveLength(1);
  });

  it('takes logFirst and logLast from the dated logs, not from an undated one', () => {
    writeFileSync(hotSrc, JSON.stringify({
      projects: [],
      entries: [
        { date: '2026-08-20', category: 'log', project: 'beta', text: 'recent' },
        { category: 'log', project: 'beta', text: 'undated' },
        { date: '2026-01-01', category: 'log', project: 'beta', text: 'ancient' },
      ],
    }));
    expect(compactViaShell(hotSrc, '', hotDst, archDst, '2026-06-01').status).toBe(0);
    expect(readOut(hotDst).stats).toMatchObject({ logFirst: '2026-01-01', logLast: '2026-08-20', totalCommits: 3 });
  });

  it('keeps every log, undated ones included, when the cutoff is empty', () => {
    writeFileSync(hotSrc, JSON.stringify({
      projects: [],
      entries: [
        { date: '2026-01-01', category: 'log', project: 'beta', text: 'ancient' },
        { category: 'log', project: 'beta', text: 'undated' },
      ],
    }));
    const r = compactViaShell(hotSrc, '', hotDst, archDst, '');
    expect(r.status).toBe(0);
    expect(readOut(hotDst).entries.map((e) => e.text).sort()).toEqual(['ancient', 'undated']);
    expect(readOut(archDst).entries).toEqual([]);
    expect(readOut(hotDst).stats).toMatchObject({ archive: false, archivedLogs: 0, totalCommits: 2 });
  });
});

describe('compact_updates_json — refuses an archive it cannot parse (finding #9434)', () => {
  const seedHot = () => writeFileSync(hotSrc, JSON.stringify({
    projects: [],
    entries: [{ date: '2026-01-01', category: 'log', project: 'beta', text: 'ancient' }],
  }));

  for (const [label, content] of BAD_ARCHIVES) {
    it(`fails on ${label} and writes no output`, () => {
      seedHot();
      writeFileSync(archSrc, content);
      const r = compactViaShell(hotSrc, archSrc, hotDst, archDst, '2026-06-01');
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/not a valid .*archive/);
      expect(existsSync(hotDst)).toBe(false);
      expect(existsSync(archDst)).toBe(false);
      expect(readFileSync(archSrc, 'utf8')).toBe(content);
    });
  }
});

describe('hot_cutoff', () => {
  it('is today minus the retention window, in Helsinki', () => {
    const r = runBash(`
      source "${join(SCRIPTS_DIR, 'updates-write.sh')}"; source "${join(SCRIPTS_DIR, 'updates-compact.sh')}"
      hot_cutoff "$1" "$2"
    `, ['2026-10-11', '90']);
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe('2026-07-13');
  });
});
