// Golden-file tests for mase-fi-purge-private: private rows leave both feed
// files, nothing is written when the private list is unusable, a backup exists
// only after a real removal, and old backups expire on every run.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, readJson, runScript, lockDir, lockFile } from './test-helpers.js';

/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let archive;
/** @type {string} */
let apiFile;
/** @type {string} */
let backup;

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  archive = join(dir, 'updates-archive.json');
  apiFile = join(dir, 'private.json');
  backup = join(dir, 'backups');
});
afterEach(() => cleanup(dir));

/** @param {unknown} value */
const setApi = (value) => {
  writeFileSync(apiFile, typeof value === 'string' ? value : JSON.stringify(value));
  return `file://${apiFile}`;
};
/** @param {Record<string, string>} [env] */
const run = (env = {}) => runScript('mase-fi-purge-private', [], {
  UPDATES_FILE: file,
  ARCHIVE_FILE: archive,
  BACKUP_DIR: backup,
  TODAY: '2026-10-11',
  LOG_HOT_DAYS: '90',
  ...env,
});

// A pre-purge copy whose mtime says it was written `days` ago.
/**
 * @param {string} name
 * @param {number} days
 */
function agedCopy(name, days) {
  mkdirSync(backup, { recursive: true });
  const path = join(backup, name);
  writeFileSync(path, '{}\n');
  const then = Date.now() / 1000 - days * 86400;
  utimesSync(path, then, then);
  return path;
}

const KEPT_LOG = { date: '2026-10-01', category: 'log', project: 'beta', text: 'kept log' };
const KEPT_FEATURE = { date: '2026-10-01', category: 'feature', project: 'beta', text: 'kept feature' };
const MENTION = { date: '2026-10-02', category: 'daily', project: 'home', summary: 'acme shipped x' };
const NOT_A_WORD = { date: '2026-10-03', category: 'daily', project: 'home', summary: 'packaging acme-tools' };
const BETA_PROJECT = { name: 'Beta', slug: 'beta', channel: 'beta', url: 'https://mase.fi/beta', desc: '' };
const ARCH_KEPT = { date: '2026-01-02', category: 'log', project: 'beta', text: 'old kept' };

function seedFull() {
  writeJson(file, {
    stats: { totalCommits: 99 },
    projects: [
      { name: 'Acme', slug: 'acme', channel: 'acme', url: null, desc: '' },
      { name: 'Alias', slug: 'other', channel: 'acme', url: null, desc: '' },
      BETA_PROJECT,
    ],
    entries: [
      { date: '2026-10-01', category: 'log', project: 'acme', text: 'secret log' },
      { date: '2026-10-01', category: 'daily', project: 'ACME', summary: 'secret daily' },
      { date: '2026-10-01', category: 'feature', project: 'acme', text: 'secret feature' },
      KEPT_LOG,
      KEPT_FEATURE,
      MENTION,
      NOT_A_WORD,
    ],
  });
  writeJson(archive, {
    entries: [
      { date: '2026-01-01', category: 'log', project: 'acme', text: 'old secret' },
      ARCH_KEPT,
    ],
  });
}

describe('mase-fi-purge-private', () => {
  it('removes private rows from both files and recomputes stats', () => {
    seedFull();
    const r = run({ PRIVATE_API: setApi({ private: [{ name: 'acme', source: 'own setting' }] }) });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('purged 6 row(s) for: acme');
    expect(r.stdout).toContain('still mentioned: home 2026-10-02 (daily)');
    expect(r.stdout).not.toContain('still mentioned: home 2026-10-03');
    const hot = readJson(file);
    expect(hot.entries).toEqual([KEPT_LOG, KEPT_FEATURE, MENTION, NOT_A_WORD]);
    expect(hot.projects).toEqual([BETA_PROJECT]);
    expect(hot.stats?.totalCommits).toBe(2);
    expect(hot.stats?.commitsByProject).toEqual({ beta: 2 });
    expect(readJson(archive).entries).toEqual([ARCH_KEPT]);
  });

  it('prints nothing to purge and does not write or back up when nothing matches', () => {
    writeJson(file, { stats: { totalCommits: 1 }, projects: [BETA_PROJECT], entries: [KEPT_LOG] });
    writeJson(archive, { entries: [ARCH_KEPT] });
    const hotMtime = statSync(file).mtimeMs;
    const archMtime = statSync(archive).mtimeMs;
    const r = run({ PRIVATE_API: setApi({ private: [{ name: 'acme' }] }) });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('nothing to purge\n');
    expect(statSync(file).mtimeMs).toBe(hotMtime);
    expect(statSync(archive).mtimeMs).toBe(archMtime);
    expect(readJson(file).entries).toEqual([KEPT_LOG]);
    expect(existsSync(backup)).toBe(false);
  });

  it('backs up both files unfiltered, mode 0600, and keeps the newest 20 pre-purge copies', () => {
    seedFull();
    const hotBefore = readFileSync(file, 'utf8');
    const archBefore = readFileSync(archive, 'utf8');
    mkdirSync(backup);
    for (let i = 0; i < 21; i++) {
      const stamp = `20200101T${String(i).padStart(6, '0')}Z`;
      writeFileSync(join(backup, `updates.json.pre-purge.${stamp}.json`), '{}\n');
    }
    const r = run({ PRIVATE_API: setApi({ private: [{ name: 'acme' }] }) });
    expect(r.status).toBe(0);
    const hotCopies = readdirSync(backup).filter((n) => n.startsWith('updates.json.pre-purge.')).sort();
    expect(hotCopies).toHaveLength(20);
    expect(hotCopies.some((n) => n.includes('20200101T000000Z'))).toBe(false);
    expect(hotCopies.some((n) => n.includes('20200101T000001Z'))).toBe(false);
    expect(hotCopies.some((n) => n.includes('20200101T000002Z'))).toBe(true);
    const newestHot = join(backup, /** @type {string} */ (hotCopies.at(-1)));
    expect(statSync(newestHot).mode & 0o777).toBe(0o600);
    expect(readFileSync(newestHot, 'utf8')).toBe(hotBefore);
    expect(statSync(backup).mode & 0o777).toBe(0o700);
    const archCopies = readdirSync(backup).filter((n) => n.startsWith('updates-archive.json.pre-purge.'));
    expect(archCopies).toHaveLength(1);
    const archCopy = join(backup, archCopies[0]);
    expect(statSync(archCopy).mode & 0o777).toBe(0o600);
    expect(readFileSync(archCopy, 'utf8')).toBe(archBefore);
  });

  describe('pre-purge copy expiry', () => {
    const OLD_HOT = 'updates.json.pre-purge.20260901T000000Z.json';
    const OLD_ARCH = 'updates-archive.json.pre-purge.20260901T000000Z.json';
    const RECENT = 'updates.json.pre-purge.20261001T000000Z.json';
    const UNRELATED = 'operator-note.json';

    function seedCopies() {
      return {
        oldHot: agedCopy(OLD_HOT, 32),
        oldArch: agedCopy(OLD_ARCH, 32),
        recent: agedCopy(RECENT, 29),
        unrelated: agedCopy(UNRELATED, 400),
      };
    }
    /** @param {ReturnType<typeof seedCopies>} paths */
    function expectExpired({ oldHot, oldArch, recent, unrelated }) {
      expect(existsSync(oldHot)).toBe(false);
      expect(existsSync(oldArch)).toBe(false);
      expect(existsSync(recent)).toBe(true);
      expect(existsSync(unrelated)).toBe(true);
    }

    it('removes copies past the age limit on a run that purges', () => {
      seedFull();
      const paths = seedCopies();
      const r = run({ PRIVATE_API: setApi({ private: [{ name: 'acme' }] }) });
      expect(r.status).toBe(0);
      expectExpired(paths);
      expect(readdirSync(backup).filter((n) => n.startsWith('updates.json.pre-purge.'))).toHaveLength(2);
    });

    it('removes them on a run with nothing to purge, the usual nightly case', () => {
      writeJson(file, { projects: [BETA_PROJECT], entries: [KEPT_LOG] });
      const paths = seedCopies();
      const r = run({ PRIVATE_API: setApi({ private: [{ name: 'acme' }] }) });
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('nothing to purge\n');
      expectExpired(paths);
    });

    it('removes them even when the private list cannot be read', () => {
      writeJson(file, { projects: [BETA_PROJECT], entries: [KEPT_LOG] });
      const paths = seedCopies();
      const r = run({ PRIVATE_API: 'http://127.0.0.1:1/private' });
      expect(r.status).toBe(1);
      expectExpired(paths);
    });

    it('leaves a copy someone moved into a subdirectory', () => {
      writeJson(file, { projects: [BETA_PROJECT], entries: [KEPT_LOG] });
      mkdirSync(join(backup, 'keep'), { recursive: true });
      const moved = agedCopy(join('keep', OLD_HOT), 400);
      expect(run({ PRIVATE_API: setApi({ private: [] }) }).status).toBe(0);
      expect(existsSync(moved)).toBe(true);
    });

    it('warns and carries on when a copy cannot be removed', () => {
      writeJson(file, { projects: [BETA_PROJECT], entries: [KEPT_LOG] });
      const oldHot = agedCopy(OLD_HOT, 32);
      lockDir(backup);
      const r = run({ PRIVATE_API: setApi({ private: [] }) });
      expect(r.status).toBe(0);
      expect(r.stderr).toMatch(/could not expire/);
      expect(existsSync(oldHot)).toBe(true);
    });
  });

  it.each([
    ['unreachable', () => 'http://127.0.0.1:1/private'],
    ['a reply without a private array', () => setApi({ nope: 1 })],
    ['non-JSON', () => setApi('not json')],
  ])('exits 1 and leaves the files untouched on %s', (_label, api) => {
    writeJson(file, { projects: [BETA_PROJECT], entries: [KEPT_LOG] });
    writeJson(archive, { entries: [ARCH_KEPT] });
    const before = readJson(file);
    const archBefore = readJson(archive);
    const r = run({ PRIVATE_API: api() });
    expect(r.status).toBe(1);
    expect(readJson(file)).toEqual(before);
    expect(readJson(archive)).toEqual(archBefore);
    expect(existsSync(backup)).toBe(false);
  });

  it('leaves the hot file untouched when the archive cannot be installed', () => {
    seedFull();
    const before = readJson(file);
    const archDir = join(dir, 'archro');
    mkdirSync(archDir);
    const archRo = join(archDir, 'updates-archive.json');
    renameSync(archive, archRo);
    lockFile(archRo);
    const r = run({
      ARCHIVE_FILE: archRo,
      PRIVATE_API: setApi({ private: [{ name: 'acme' }] }),
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/left untouched/);
    expect(readJson(file)).toEqual(before);
    expect(readJson(archRo).entries).toHaveLength(2);
  });

  it('purges the hot file when the archive is missing', () => {
    writeJson(file, {
      projects: [BETA_PROJECT, { name: 'Acme', slug: 'acme', channel: 'acme', url: null, desc: '' }],
      entries: [KEPT_LOG, { date: '2026-10-01', category: 'log', project: 'acme', text: 'secret' }],
    });
    const r = run({ PRIVATE_API: setApi({ private: [{ name: 'acme' }] }) });
    expect(r.status).toBe(0);
    expect(readJson(file).entries).toEqual([KEPT_LOG]);
    expect(readJson(file).projects).toEqual([BETA_PROJECT]);
    expect(readJson(archive).entries).toEqual([]);
  });

  it('reports a hot install failure after the archive was already updated', () => {
    seedFull();
    const before = readJson(file);
    const hotDir = join(dir, 'hotro');
    mkdirSync(hotDir);
    const hotRo = join(hotDir, 'updates.json');
    renameSync(file, hotRo);
    file = hotRo;
    lockFile(hotRo);
    const r = run({ PRIVATE_API: setApi({ private: [{ name: 'acme' }] }) });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/still in the hot file/);
    expect(readJson(hotRo)).toEqual(before);
    expect(readJson(archive).entries).toEqual([ARCH_KEPT]);
  });
});
