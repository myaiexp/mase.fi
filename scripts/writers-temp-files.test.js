// Tests that the feed writers leave none of their temporary files behind: they hold
// withheld commit subjects, private projects' rows and copies of the whole feed.
// mase-fi-daily-summary's own directories: mase-fi-daily-summary-tempdirs.test.js.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, readJson, runScript, writeHelmStub, lockFile } from './test-helpers.js';

/** @type {string} */
let dir;
/** @type {string} */
let tmp;
/** @type {string} */
let file;

beforeEach(() => {
  dir = makeTempDir();
  tmp = join(dir, 'tmp');
  mkdirSync(tmp);
  mkdirSync(join(dir, 'store'));
  file = join(dir, 'store', 'updates.json');
  const project = { name: 'Acme', slug: 'acme', channel: 'acme', url: null, desc: '' };
  writeJson(file, {
    projects: [project],
    entries: [
      { date: '2026-10-10', category: 'log', project: 'acme', text: 'feat: secret' },
      { date: '2026-10-10', category: 'feature', project: 'beta', text: 'kept' },
    ],
  });
  writeJson(join(dir, 'private.json'), { private: [{ name: 'acme' }] });
  writeJson(join(dir, 'none-private.json'), { private: [] });
  writeJson(join(dir, 'showcase.json'), [{ name: 'Beta', slug: 'beta', url: null, tagline: '' }]);
});
afterEach(() => cleanup(dir));

/** @type {[name: string, args: string[], env: () => Record<string, string>][]} */
const WRITERS = [
  ['mase-fi-update', ['beta', 'new'], () => ({})],
  ['mase-fi-compact-updates', [], () => ({})],
  ['mase-fi-purge-private', [], () => ({ PRIVATE_API: `file://${join(dir, 'private.json')}` })],
  ['mase-fi-withhold-commits', [], () => ({ HELM_BIN: writeHelmStub(dir, { notPublic: ['acme'] }) })],
  ['mase-fi-projects', [], () => ({
    SHOWCASE_API: `file://${join(dir, 'showcase.json')}`, PRIVATE_API: `file://${join(dir, 'none-private.json')}`,
  })],
];

describe.each(WRITERS)('%s leaves no temporary file', (name, args, env) => {
  const run = () => runScript(name, args, {
    UPDATES_FILE: file, TMPDIR: tmp, BACKUP_DIR: join(dir, 'backups'), TODAY: '2026-10-11', ...env(),
  });

  it('after a run that wrote the feed', () => {
    const before = readJson(file);
    expect(run().status).toBe(0);
    expect(readJson(file)).not.toEqual(before);
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('after a run that could not write it', () => {
    const before = readFileSync(file, 'utf8');
    lockFile(file);
    expect(run().status).not.toBe(0);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(readdirSync(tmp)).toEqual([]);
  });
});
