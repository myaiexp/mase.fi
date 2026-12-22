// Tests that mase-fi-purge-private removes rows stamped with a private project's
// channel alias (showcase-extra.json), not only those stamped with its helm name.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, readJson, runScript } from './test-helpers.js';

const EXTRAS = [
  { name: 'Solver', slug: 'my-solver', channel: 'solver', url: null, desc: '' },
  { name: 'Prices', slug: 'spot-price', channel: 'porssi', url: null, desc: '' },
];
/** @param {string} project */
const feature = (project) => ({ date: '2026-10-01', category: 'feature', project, text: 't' });
/** @param {string} project */
const oldLog = (project) => ({ date: '2026-01-01', category: 'log', project, text: 't' });

/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let archive;
/** @type {string} */
let extraFile;

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  archive = join(dir, 'updates-archive.json');
  extraFile = join(dir, 'extra.json');
  writeJson(extraFile, EXTRAS);
});
afterEach(() => cleanup(dir));

/** @param {string} name the one private project */
function run(name) {
  const api = join(dir, 'private.json');
  writeJson(api, { private: [{ name }] });
  return runScript('mase-fi-purge-private', [], {
    UPDATES_FILE: file,
    ARCHIVE_FILE: archive,
    BACKUP_DIR: join(dir, 'backups'),
    PRIVATE_API: `file://${api}`,
    SHOWCASE_EXTRA: extraFile,
    TODAY: '2026-10-11',
    LOG_HOT_DAYS: '90',
  });
}
/** @param {string} path */
const projectsIn = (path) => readJson(path).entries.map((e) => e.project);

describe('mase-fi-purge-private — channel aliases', () => {
  // .projects is empty: the channel refresh runs first and may have dropped the row.
  it('removes alias-stamped rows from the hot file and the archive, and keeps other aliases', () => {
    writeJson(file, { projects: [], entries: ['solver', 'Solver', 'my-solver', 'porssi', 'beta'].map(feature) });
    writeJson(archive, { entries: ['solver', 'my-solver', 'porssi'].map(oldLog) });
    const r = run('my-solver');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('purged 5 row(s) for: my-solver, solver');
    expect(projectsIn(file)).toEqual(['porssi', 'beta']);
    expect(projectsIn(archive)).toEqual(['porssi']);
  });

  it('removes slug-stamped rows when helm lists the project under its channel name', () => {
    writeJson(file, { projects: [], entries: ['solver', 'my-solver', 'beta'].map(feature) });
    expect(run('solver').status).toBe(0);
    expect(projectsIn(file)).toEqual(['beta']);
  });

  it('reports an alias mentioned in another project\'s text', () => {
    writeJson(file, { projects: [], entries: [{ ...feature('beta'), text: 'shared with solver' }] });
    expect(run('my-solver').stdout).toContain('still mentioned: beta 2026-10-01 (feature)');
  });

  it('still purges helm names when the alias list is unreadable, but exits non-zero', () => {
    writeFileSync(extraFile, 'not json');
    writeJson(file, { projects: [], entries: ['my-solver', 'beta'].map(feature) });
    const list = join(dir, 'projects.json');
    writeJson(list, { projects: [EXTRAS[0]] });
    const r = run('my-solver');
    expect(r.status).not.toBe(0);
    expect(readJson(list)).toEqual({ projects: [] });
    expect(r.stderr).toMatch(/alias/);
    expect(projectsIn(file)).toEqual(['beta']);
  });
});
