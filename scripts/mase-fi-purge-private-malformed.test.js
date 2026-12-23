// Tests that mase-fi-purge-private keeps rows whose project is missing or not a
// string, even when the private list itself holds blank or non-string names.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, readJson, runScript } from './test-helpers.js';

/** @type {string} */
let dir;
beforeEach(() => { dir = makeTempDir(); });
afterEach(() => cleanup(dir));

// One private row, and one row per way a project field can be malformed.
/**
 * @param {string} date
 * @param {string} where
 */
const rowsOn = (date, where) => {
  const row = { date, category: 'log' };
  return {
    secret: { ...row, project: 'acme', text: `${where} secret` },
    kept: [
      { ...row, text: `${where} no project` },
      { ...row, project: null, text: `${where} null project` },
      { ...row, project: 42, text: `${where} numeric project` },
      { ...row, project: '', text: `${where} blank project` },
    ],
  };
};

/** @param {import('./test-helpers.js').Row[]} rows */
const byText = (rows) => [...rows].sort((a, b) => String(a.text).localeCompare(String(b.text)));

describe('mase-fi-purge-private — malformed names and project fields', () => {
  // Every non-string project compares as "", so a "" in the name list would match
  // all of them in both files.
  it('removes only the named project when the private list also holds unusable names', () => {
    const file = join(dir, 'updates.json');
    const archive = join(dir, 'updates-archive.json');
    const apiFile = join(dir, 'private.json');
    const hot = rowsOn('2026-10-01', 'hot');
    const old = rowsOn('2026-01-01', 'archived');
    const bareProject = { name: 'No slug or channel' };
    writeJson(file, { projects: [bareProject], entries: [hot.secret, ...hot.kept] });
    writeJson(archive, { entries: [old.secret, ...old.kept] });
    writeFileSync(apiFile, JSON.stringify({
      private: [{ name: '' }, { name: null }, { name: 7 }, {}, { name: 'acme' }],
    }));

    const r = runScript('mase-fi-purge-private', [], {
      UPDATES_FILE: file,
      ARCHIVE_FILE: archive,
      BACKUP_DIR: join(dir, 'backups'),
      PRIVATE_API: `file://${apiFile}`,
      TODAY: '2026-10-11',
      LOG_HOT_DAYS: '90',
    });

    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('purged 2 row(s) for: acme\n');
    expect(readJson(file).entries).toEqual(hot.kept);
    expect(readJson(file).projects).toEqual([bareProject]);
    // The compact sorts the archive, so compare it in one fixed order.
    expect(byText(readJson(archive).entries)).toEqual(byText(old.kept));
  });
});
