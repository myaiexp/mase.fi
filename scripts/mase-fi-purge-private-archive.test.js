// Tests that mase-fi-purge-private refuses an invalid archive: it must fail, so the
// nightly run alerts that private rows are still public, and must not overwrite history.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, runScript, BAD_ARCHIVES } from './test-helpers.js';

/** @type {string} */
let dir;

beforeEach(() => {
  dir = makeTempDir();
});
afterEach(() => cleanup(dir));

describe('mase-fi-purge-private — invalid archive', () => {
  it.each(BAD_ARCHIVES)('exits 1 and writes nothing when the archive is %s', (_label, content) => {
    const file = join(dir, 'updates.json');
    const archive = join(dir, 'updates-archive.json');
    const backup = join(dir, 'backups');
    const api = join(dir, 'private.json');
    writeJson(file, {
      projects: [],
      entries: [{ date: '2026-10-01', category: 'log', project: 'acme', text: 'secret' }],
    });
    writeFileSync(archive, content);
    writeJson(api, { private: [{ name: 'acme' }] });
    const before = readFileSync(file, 'utf8');

    const r = runScript('mase-fi-purge-private', [], {
      UPDATES_FILE: file,
      ARCHIVE_FILE: archive,
      BACKUP_DIR: backup,
      PRIVATE_API: `file://${api}`,
      TODAY: '2026-10-11',
    });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`${archive} is not a valid {entries:[...]} archive — nothing written`);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(readFileSync(archive, 'utf8')).toBe(content);
    expect(existsSync(backup)).toBe(false);
  });
});
