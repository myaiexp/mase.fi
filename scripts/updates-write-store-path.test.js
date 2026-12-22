// Tests that every writer takes the store path from updates-write.sh's UPDATES_FILE_DEFAULT.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCRIPTS_DIR } from './test-helpers.js';

// The store path has one owner (idea #2487): a writer that hardcodes it drifts the
// moment the store moves, and writes to a file nginx no longer serves.

// Every mase-fi-* command that mentions the store, read from the directory so a new
// one is covered without being listed. Matching the file name as well as the variable
// keeps a command that hardcodes the path, or never sources updates-write.sh, in the list.
const storeCommands = readdirSync(SCRIPTS_DIR)
  .filter((name) => /^mase-fi-[^.]+$/.test(name))
  .filter((name) => /UPDATES_FILE|updates\.json|updates-write\.sh/.test(readFileSync(join(SCRIPTS_DIR, name), 'utf8')));

describe('UPDATES_FILE_DEFAULT — the one store path', () => {
  it('points at the mase-owned store dir outside the webroot', () => {
    const r = spawnSync('bash', ['-c', `source "${join(SCRIPTS_DIR, 'updates-write.sh')}"; echo "$UPDATES_FILE_DEFAULT"`], { encoding: 'utf8' });
    expect(r.stdout.trim()).toBe('/var/lib/mase-fi/updates.json');
  });

  // it.each over an empty list registers no tests, so a broken scan would pass silently.
  it('finds the store commands to check', () => {
    expect(storeCommands).toEqual(expect.arrayContaining(['mase-fi-update', 'mase-fi-purge-private']));
  });

  it.each(storeCommands)(
    '%s defaults UPDATES_FILE to UPDATES_FILE_DEFAULT, not a literal path',
    (name) => {
      const src = readFileSync(join(SCRIPTS_DIR, name), 'utf8');
      expect(src).toMatch(/\$\{UPDATES_FILE:-\$UPDATES_FILE_DEFAULT\}/);
      expect(src).not.toMatch(/\/var\/(www|lib)\/[^\s"]*updates\.json/);
    },
  );
});
