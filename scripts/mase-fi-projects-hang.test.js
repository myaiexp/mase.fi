// Tests that mase-fi-projects gives up on a helm that accepts the connection and never
// answers. The private-list request runs under the updates lock, so a hang there would
// stop every other writer too.
import process from 'node:process';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, runScript, SCRIPTS_DIR } from './test-helpers.js';

/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let lock;
/** @type {import('node:net').Server} */
let server;
/** @type {string} */
let silentApi;

// runScript blocks this process, so the kernel completes curl's connection from the
// listen backlog and nothing ever answers it. The handler runs only once the script
// has ended, and drops the connection so close() can finish.
beforeEach(async () => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  lock = join(dir, 'updates.lock');
  writeJson(file, { entries: [], projects: [{ name: 'Old', slug: 'old', channel: 'old', url: null, desc: '' }] });
  server = createServer((socket) => socket.destroy());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  silentApi = `http://127.0.0.1:${port}/`;
});
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  cleanup(dir);
});

/** @param {Record<string, string>} env */
function run(env) {
  const showcase = join(dir, 'showcase.json');
  writeJson(showcase, [{ name: 'Beta', slug: 'beta', url: null, tagline: '' }]);
  return runScript('mase-fi-projects', [], {
    UPDATES_FILE: file,
    UPDATES_LOCK: lock,
    SHOWCASE_API: `file://${showcase}`,
    ...env,
  }, { killAfterMs: 10_000 });
}

describe('mase-fi-projects — a helm that never answers', () => {
  it('fails within PRIVATE_API_TIMEOUT, writes nothing and releases the lock', () => {
    const before = readFileSync(file, 'utf8');
    const r = run({ PRIVATE_API: silentApi, PRIVATE_API_TIMEOUT: '1' });
    expect(r.status).toBe(1); // null when killAfterMs had to end it
    expect(r.stderr).toContain('private API unreachable — .projects unchanged');
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(existsSync(join(dir, 'projects.json'))).toBe(false);
    expect(spawnSync('flock', ['-n', lock, 'true']).status).toBe(0);
  }, 20_000);

  it('leaves the list unchanged within SHOWCASE_API_TIMEOUT', () => {
    const before = readFileSync(file, 'utf8');
    const r = run({ SHOWCASE_API: silentApi, SHOWCASE_API_TIMEOUT: '1' });
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('showcase API unavailable');
    expect(readFileSync(file, 'utf8')).toBe(before);
  }, 20_000);

  it('waits less for the private list than other writers wait for the lock, by default', () => {
    const env = { ...process.env };
    delete env.PRIVATE_API_TIMEOUT;
    delete env.UPDATES_LOCK_WAIT;
    const r = spawnSync('bash', ['-c', `
      source "$1/updates-write.sh"; source "$1/private-projects.sh"
      echo "$PRIVATE_API_TIMEOUT $UPDATES_LOCK_WAIT"
    `, '--', SCRIPTS_DIR], { encoding: 'utf8', env });
    const [apiTimeout, lockWait] = r.stdout.trim().split(' ').map(Number);
    expect(apiTimeout).toBeGreaterThan(0); // curl reads 0 as no limit
    expect(apiTimeout).toBeLessThan(lockWait);
  });
});
