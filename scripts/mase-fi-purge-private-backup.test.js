// Tests that mase-fi-purge-private refuses to purge when its pre-purge copy
// cannot be made: that copy is the only recovery from a wrong private list.
import process from 'node:process';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, runScript } from './test-helpers.js';

/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let archive;
/** @type {string} */
let backup;
/** @type {string[]} */
const locked = [];

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  archive = join(dir, 'updates-archive.json');
  backup = join(dir, 'backups');
  writeJson(file, {
    projects: [{ name: 'Acme', slug: 'acme', channel: 'acme', url: null, desc: '' }],
    entries: [
      { date: '2026-10-01', category: 'log', project: 'acme', text: 'secret log' },
      { date: '2026-10-01', category: 'log', project: 'beta', text: 'kept log' },
    ],
  });
  writeJson(archive, { entries: [{ date: '2026-01-01', category: 'log', project: 'acme', text: 'old secret' }] });
});
afterEach(() => {
  for (const d of locked.splice(0)) chmodSync(d, 0o755);
  cleanup(dir);
});

// Runs a purge of `acme` and asserts it failed before either live file changed.
/** @param {Record<string, string | undefined>} env */
function expectNothingWritten(env) {
  const hotBefore = readFileSync(file, 'utf8');
  const archBefore = readFileSync(archive, 'utf8');
  const apiFile = join(dir, 'private.json');
  writeFileSync(apiFile, JSON.stringify({ private: [{ name: 'acme' }] }));
  const r = runScript('mase-fi-purge-private', [], {
    UPDATES_FILE: file,
    ARCHIVE_FILE: archive,
    BACKUP_DIR: backup,
    PRIVATE_API: `file://${apiFile}`,
    TODAY: '2026-10-11',
    ...env,
  });
  expect(r.status).not.toBe(0);
  expect(r.stderr).toMatch(/nothing written/);
  expect(r.stdout).not.toMatch(/purged/);
  expect(readFileSync(file, 'utf8')).toBe(hotBefore);
  expect(readFileSync(archive, 'utf8')).toBe(archBefore);
}

describe('mase-fi-purge-private without a pre-purge copy', () => {
  it('writes nothing when the backup directory cannot be created', () => {
    const ro = join(dir, 'ro');
    mkdirSync(ro);
    chmodSync(ro, 0o555);
    locked.push(ro);
    backup = join(ro, 'backups');
    expectNothingWritten({});
    expect(existsSync(backup)).toBe(false);
  });

  it('writes nothing and leaves no partial copy when the copy fails', () => {
    const shims = join(dir, 'shims');
    mkdirSync(shims);
    writeFileSync(join(shims, 'cp'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    // BASH_ENV would re-source ~/.bashrc in the script's bash and could put
    // another cp ahead of the shim.
    expectNothingWritten({ PATH: `${shims}:${process.env.PATH}`, BASH_ENV: undefined });
    expect(readdirSync(backup).filter((n) => n.includes('.pre-purge.'))).toEqual([]);
  });
});
