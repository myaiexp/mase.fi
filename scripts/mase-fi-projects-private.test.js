// Tests that mase-fi-projects re-checks helm's private list under the updates lock,
// so a channel list fetched earlier cannot re-publish a project made private since.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, readJson, runScript } from './test-helpers.js';

const ACME = { name: 'Acme Inc', slug: 'acme', url: 'https://mase.fi/acme', tagline: 'secret' };
const BETA = { name: 'Beta', slug: 'beta', url: 'https://mase.fi/beta', tagline: '' };
const OLD = { name: 'Old', slug: 'old', channel: 'old', url: null, desc: '' };

/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let list;
/** @type {string} */
let privateFile;

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  list = join(dir, 'projects.json');
  privateFile = join(dir, 'private.json');
  writeJson(file, { entries: [], projects: [OLD] });
});
afterEach(() => cleanup(dir));

/**
 * @param {{ showcase?: unknown[], extra?: unknown[], env?: Record<string, string> }} [opts]
 */
function run({ showcase = [ACME, BETA], extra = [], env = {} } = {}) {
  writeJson(join(dir, 'showcase.json'), showcase);
  writeJson(join(dir, 'extra.json'), extra);
  return runScript('mase-fi-projects', [], {
    UPDATES_FILE: file,
    UPDATES_LOCK: join(dir, 'updates.lock'),
    SHOWCASE_API: `file://${join(dir, 'showcase.json')}`,
    SHOWCASE_EXTRA: join(dir, 'extra.json'),
    PRIVATE_API: `file://${privateFile}`,
    ...env,
  });
}

/** @param {string} path */
const slugs = (path) => readJson(path).projects.map((p) => p.slug);

describe('mase-fi-projects — private projects on a stale channel list', () => {
  it('drops a listed project that the private list also names, from both files', () => {
    writeJson(privateFile, { private: [{ name: 'Acme', source: 'own setting' }] });
    const r = run();
    expect(r.status).toBe(0);
    expect(slugs(file)).toEqual(['beta']);
    expect(slugs(list)).toEqual(['beta']);
    expect(r.stdout).toContain('wrote 1 public channels');
  });

  it('drops an override row whose helm name or channel is private', () => {
    writeJson(privateFile, { private: [{ name: 'spot-price' }, { name: 'mill' }] });
    run({
      showcase: [BETA, { ...ACME, slug: 'spot-price' }, { ...ACME, slug: 'mill-solver' }],
      extra: [
        { name: 'P', slug: 'spot-price', channel: 'porssi', url: null, desc: '' },
        { name: 'M', slug: 'mill-solver', channel: 'mill', url: null, desc: '' },
      ],
    });
    expect(slugs(file)).toEqual(['beta']);
  });

  it('publishes an empty list when every listed project has gone private', () => {
    writeJson(privateFile, { private: [{ name: 'acme' }] });
    const r = run({ showcase: [ACME] });
    expect(r.status).toBe(0);
    expect(slugs(file)).toEqual([]);
    expect(slugs(list)).toEqual([]);
  });

  // The helm stub runs after the channel list is fetched and before the script takes the
  // lock. It hands the lock to a background child that makes acme private and only then
  // releases it, so a private list read before the lock was held would still be empty.
  it('reads the private list while holding the lock, not before', () => {
    writeJson(privateFile, { private: [] });
    writeJson(join(dir, 'private-later.json'), { private: [{ name: 'acme' }] });
    const HELM_BIN = join(dir, 'helm-goes-private');
    writeFileSync(HELM_BIN, `#!/usr/bin/env bash
exec 9>>"$UPDATES_LOCK"
flock 9
(sleep 1; cp "${dir}/private-later.json" "${privateFile}") </dev/null >/dev/null 2>&1 &
exit 0
`);
    chmodSync(HELM_BIN, 0o755);
    const extra = [{ name: 'Outside', slug: 'outside', channel: 'outside', url: null, desc: '' }];
    const r = run({ extra, env: { UPDATES_LOCK: join(dir, 'updates.lock'), HELM_BIN } });
    expect(r.status).toBe(0);
    expect(slugs(file)).toEqual(['beta', 'outside']);
  });

  it.each([
    ['cannot be reached', null],
    ['is not JSON', 'not json'],
    ['has no private array', '{"error":"db down"}'],
    ['holds a row without a usable name', '{"private":[{"name":"zeta"},{"source":"own setting"}]}'],
  ])('writes nothing and exits non-zero when the private list %s', (_what, reply) => {
    if (reply !== null) writeFileSync(privateFile, reply);
    const before = readFileSync(file, 'utf8');
    const r = run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/\.projects unchanged/);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(existsSync(list)).toBe(false);
  });
});
