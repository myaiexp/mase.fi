// Tests for mase-fi-withhold-commits: which commit text leaves the feed, and the counts left
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  makeTempDir, cleanup, writeJson, readJson, runScript, writeHelmStub, readHelmCalls, lockFile, BAD_ARCHIVES,
} from './test-helpers.js';

vi.setConfig({ testTimeout: 20_000 });

/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let archive;
/** @type {string} */
let store;

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  archive = join(dir, 'updates-archive.json');
  store = join(dir, 'commits.json');
});
afterEach(() => cleanup(dir));

/** @param {unknown} project @param {string} date @param {string} text */
const log = (project, date, text) => ({ date, project, text, category: 'log' });
/** @param {string} project @param {string} date @param {number} count */
const counted = (project, date, count) => ({
  date, project, text: `${count} commit${count === 1 ? '' : 's'}`, category: 'log', count,
});
/** @param {Parameters<typeof writeHelmStub>[1]} helm @param {Record<string, string>} [env] */
const run = (helm, env = {}) => runScript('mase-fi-withhold-commits', [], {
  UPDATES_FILE: file, TODAY: '2026-10-11', HELM_BIN: writeHelmStub(dir, helm), ...env,
});

describe('mase-fi-withhold-commits', () => {
  it('replaces a non-public project\'s commits with one count row per day, in both files', () => {
    const feature = { date: '2026-10-10', project: 'closed', text: 'shipped', category: 'feature' };
    writeJson(file, { projects: [], entries: [
      log('closed', '2026-10-10', 'c'), log('open', '2026-10-10', 'x'), feature,
      log('closed', '2026-10-10', 'b'), log('closed', '2026-10-09', 'a'),
    ] });
    writeJson(archive, { entries: [log('closed', '2025-01-01', 'old1'), log('closed', '2025-01-01', 'old2'), log('open', '2025-01-01', 'y')] });

    const r = run({ notPublic: ['closed'] });

    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(readJson(file).entries).toEqual([
      counted('closed', '2026-10-10', 2), log('open', '2026-10-10', 'x'), feature, counted('closed', '2026-10-09', 1),
    ]);
    expect(readJson(archive).entries).toEqual(expect.arrayContaining([counted('closed', '2025-01-01', 2), log('open', '2025-01-01', 'y')]));
    expect(readJson(archive).entries).toHaveLength(2);
    expect(readJson(store).entries.map((e) => e.text).sort()).toEqual(['a', 'b', 'c', 'old1', 'old2']);
    expect(statSync(store).mode & 0o777).toBe(0o600);
    // The totals the page shows are the same as before the text was withheld.
    expect(readJson(file).stats).toMatchObject({ totalCommits: 7, totalEntries: 8, archivedLogs: 3, commitsByProject: { closed: 5, open: 2 }, archivedByProject: { closed: 2, open: 1 } });
  });

  it('adds later text to a day that already has a count row', () => {
    writeJson(store, { entries: [log('closed', '2026-10-10', 'a'), log('closed', '2026-10-10', 'b')] });
    writeJson(file, { projects: [], entries: [log('closed', '2026-10-10', 'c'), counted('closed', '2026-10-10', 2)] });
    expect(run({ notPublic: ['closed'] }).status).toBe(0);
    expect(readJson(file).entries).toEqual([counted('closed', '2026-10-10', 3)]);
  });

  it('is idempotent, and finishes a run that stopped after the store was written', () => {
    writeJson(store, { entries: [log('closed', '2026-10-10', 'a')] });
    writeJson(file, { projects: [], entries: [log('closed', '2026-10-10', 'a')] });
    run({ notPublic: ['closed'] });
    const after = readFileSync(file, 'utf8');
    expect(readJson(file).entries).toEqual([counted('closed', '2026-10-10', 1)]);
    expect(readJson(store).entries).toHaveLength(1);
    expect(run({ notPublic: ['closed'] }).stdout).toContain('no commit text to withhold');
    expect(readFileSync(file, 'utf8')).toBe(after);
  });

  it('withholds rows whose project is missing, which no repo can vouch for', () => {
    writeJson(file, { projects: [], entries: [log(undefined, '2026-10-10', 'whose')] });
    expect(run({}).status).toBe(0);
    expect(readJson(file).entries[0].text).toBe('1 commit');
  });

  it('keeps the text of a project it could not check, moves the others, and exits 1', () => {
    writeJson(file, { projects: [], entries: [log('odd', '2026-10-10', 'kept'), log('closed', '2026-10-10', 'gone')] });
    const r = run({ notPublic: ['closed'], repoUnknown: ['odd'] });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('could not check the repo of 1 project(s)');
    expect(readJson(file).entries.map((e) => e.text)).toEqual(['kept', '1 commit']);
  });

  it.each(BAD_ARCHIVES)('writes nothing when the commit store is %s', (_label, content) => {
    writeJson(file, { projects: [], entries: [log('closed', '2026-10-10', 'a')] });
    const before = readFileSync(file, 'utf8');
    writeFileSync(store, content);
    expect(run({ notPublic: ['closed'] }).status).not.toBe(0);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(readFileSync(store, 'utf8')).toBe(content);
    expect(existsSync(archive)).toBe(false);
  });

  it.each(BAD_ARCHIVES)('writes nothing when the archive is %s', (_label, content) => {
    writeJson(file, { projects: [], entries: [log('closed', '2026-10-10', 'a')] });
    const before = readFileSync(file, 'utf8');
    writeFileSync(archive, content);
    const r = run({ notPublic: ['closed'] });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`${archive} is not a valid archive — nothing written`);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(readFileSync(archive, 'utf8')).toBe(content);
    expect(existsSync(store)).toBe(false);
  });

  // The store holds the only copy of a subject once its feed row is a count.
  it('leaves the text in both feed files when the commit store cannot be written', () => {
    const ro = join(dir, 'ro');
    mkdirSync(ro);
    const lockedStore = join(ro, 'commits.json');
    writeJson(lockedStore, { entries: [] });
    lockFile(lockedStore);
    writeJson(file, { projects: [], entries: [log('closed', '2026-10-10', 'a')] });
    writeJson(archive, { entries: [log('closed', '2025-01-01', 'old')] });
    const before = [file, archive].map((f) => readFileSync(f, 'utf8'));
    const r = run({ notPublic: ['closed'] }, { COMMITS_FILE: lockedStore });
    expect(r.status).not.toBe(0);
    // The install failed, not the readiness check before it.
    expect(r.stderr).toContain('cp: ');
    expect([file, archive].map((f) => readFileSync(f, 'utf8'))).toEqual(before);
    expect(readJson(lockedStore).entries).toEqual([]);
  });

  it('keeps the text and exits 1 when helm does not answer within HELM_TIMEOUT', () => {
    writeJson(file, { projects: [], entries: [log('slow', '2026-10-10', 'kept')] });
    const started = Date.now();
    const r = run({ repoHanging: ['slow'] }, { HELM_TIMEOUT: '1' });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('could not check the repo of 1 project(s)');
    expect(readJson(file).entries[0].text).toBe('kept');
  });

  // helm calls a name it has never heard of public, so it must be asked about the slug.
  describe('a row stamped with a channel alias', () => {
    /** @type {string} */
    let extra;
    beforeEach(() => {
      extra = join(dir, 'extra.json');
      writeJson(file, { projects: [], entries: [log('solver', '2026-10-10', 'secret')] });
    });

    it('is withheld when the project behind the alias is not public', () => {
      writeJson(extra, [{ slug: 'my-solver', channel: 'solver' }]);
      expect(run({ notPublic: ['my-solver'] }, { SHOWCASE_EXTRA: extra }).status).toBe(0);
      expect(readHelmCalls(join(dir, 'helm-stub'))).toEqual(['project repo-public my-solver']);
      expect(readJson(file).entries).toEqual([counted('solver', '2026-10-10', 1)]);
      expect(readJson(store).entries.map((e) => e.text)).toEqual(['secret']);
    });

    it('keeps its text and exits 1 when the alias list cannot be read', () => {
      writeFileSync(extra, 'not json');
      const r = run({ notPublic: ['my-solver'] }, { SHOWCASE_EXTRA: extra });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('could not check the repo of 1 project(s)');
      expect(readHelmCalls(join(dir, 'helm-stub'))).toEqual([]);
      expect(readJson(file).entries).toEqual([log('solver', '2026-10-10', 'secret')]);
    });
  });
});
