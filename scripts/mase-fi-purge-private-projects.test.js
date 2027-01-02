// Tests that mase-fi-purge-private keeps projects.json, the public channel list
// the 404 page reads, free of private projects.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, readJson, runScript } from './test-helpers.js';

const ACME = { name: 'Acme', slug: 'acme', channel: 'acme', url: 'https://mase.fi/acme', desc: '' };
const BETA = { name: 'Beta', slug: 'beta', channel: 'beta', url: 'https://mase.fi/beta', desc: '' };

/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let list;

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  list = join(dir, 'projects.json');
});
afterEach(() => cleanup(dir));

/** @param {string} [reply] the private API's body */
function run(reply = JSON.stringify({ private: [{ name: 'acme' }] })) {
  const api = join(dir, 'private.json');
  writeFileSync(api, reply);
  return runScript('mase-fi-purge-private', [], {
    UPDATES_FILE: file,
    BACKUP_DIR: join(dir, 'backups'),
    PRIVATE_API: `file://${api}`,
  });
}

describe('mase-fi-purge-private — projects.json', () => {
  it('drops the private project from projects.json along with the feed', () => {
    writeJson(file, { entries: [], projects: [ACME, BETA] });
    writeJson(list, { projects: [ACME, BETA] });
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('for: acme');
    expect(readJson(file).projects).toEqual([BETA]);
    expect(readJson(list)).toEqual({ projects: [BETA] });
  });

  it('drops a row that has the private name only as its slug', () => {
    const hidden = { ...ACME, channel: 'acme-app' };
    writeJson(file, { entries: [], projects: [hidden, BETA] });
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('purged 1 row(s) for: acme\n');
    expect(readJson(file).projects).toEqual([BETA]);
    expect(readJson(list)).toEqual({ projects: [BETA] });
  });

  it('repairs a projects.json that still lists it when the feed is already clean', () => {
    writeJson(file, { entries: [], projects: [BETA] });
    writeJson(list, { projects: [ACME, BETA] });
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('nothing to purge\n');
    expect(readJson(list)).toEqual({ projects: [BETA] });
  });

  it('publishes an empty list for a feed that has no projects array', () => {
    writeJson(file, { entries: [] });
    expect(run().status).toBe(0);
    expect(readJson(list)).toEqual({ projects: [] });
  });

  it('exits non-zero when projects.json cannot be rewritten, so the nightly run alerts', () => {
    writeJson(file, { entries: [], projects: [ACME, BETA] });
    mkdirSync(join(list, 'in-the-way'), { recursive: true });
    const r = run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/projects\.json/);
    expect(readJson(file).projects).toEqual([BETA]);
  });

  it('does not touch projects.json when the private list is unusable', () => {
    writeJson(file, { entries: [], projects: [ACME, BETA] });
    const r = run('not json');
    expect(r.status).toBe(1);
    expect(existsSync(list)).toBe(false);
  });
});
