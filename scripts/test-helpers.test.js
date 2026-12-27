// Tests for the script-test harness itself: runScript must never let a pipeline
// script reach the live store, the claude CLI, the showcase API or mase-notify by omission.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import process from 'node:process';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { runScript, scriptEnv, makeTempDir, cleanup, SCRIPTS_DIR } from './test-helpers.js';
import { runBash, spawnBounded, TIME_LIMIT_MS } from './test-spawn.js';

const LIVE_VARS = [
  'UPDATES_FILE', 'ARCHIVE_FILE', 'CLAUDE_BIN', 'SHOWCASE_API', 'PRIVATE_API',
  'BACKUP_DIR', 'PURGE_BIN', 'NOTIFY_CMD', 'SHOWCASE_EXTRA', 'WITHHOLD_BIN', 'COMMITS_FILE',
];
// A name that resolves to no script: if the guard ever regresses, bash fails on the
// missing file instead of a real pipeline script running against the live store.
const NO_SCRIPT = 'no-such-script-for-harness-test';
const saved = Object.fromEntries(LIVE_VARS.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

/**
 * Whether the process whose pid was written to `pidFile` is still running.
 * @param {string} pidFile
 */
function isRunning(pidFile) {
  const pid = Number(readFileSync(pidFile, 'utf8'));
  expect(pid).toBeGreaterThan(0); // kill(0) would signal our own group and always succeed
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('the time limit on spawned scripts', () => {
  /** @type {string} */
  let dir;
  beforeEach(() => { dir = makeTempDir(); });
  afterEach(() => cleanup(dir));

  // The child outlives a kill aimed at bash alone, as a blocked flock would.
  const HANG = 'sleep 20 & echo $! > "$1"; echo partial output >&2; wait';

  it('runBash throws, quoting the script and its stderr, and kills what the script started', async () => {
    const pidFile = join(dir, 'pid');
    const hang = () => runBash(HANG, [pidFile], { timeoutMs: 2000 });
    expect(hang).toThrow(/Still running after 2000ms[^]*sleep 20[^]*stderr:\npartial output/);
    await vi.waitFor(() => expect(isRunning(pidFile)).toBe(false));
  });

  it('runScript throws, naming the script, and kills what the script started', async () => {
    const pidFile = join(dir, 'pid');
    writeFileSync(join(dir, 'hangs'), HANG);
    const name = relative(SCRIPTS_DIR, join(dir, 'hangs'));
    const hang = () => runScript(name, [pidFile], { UPDATES_FILE: join(dir, 'updates.json') }, { timeoutMs: 2000 });
    expect(hang).toThrow(/Still running after 2000ms[^]*hangs[^]*stderr:\npartial output/);
    await vi.waitFor(() => expect(isRunning(pidFile)).toBe(false));
  });

  it('runBash returns the output and status of a script that finishes, passing args, env and input', () => {
    const r = runBash('echo "$1 $WORD $(cat)"; exit 3', ['a b'], { env: { ...process.env, WORD: 'c' }, input: 'd' });
    expect(r).toEqual({ status: 3, stdout: 'a b c d\n', stderr: '' });
  });
});

// A loaded machine stretches a run past vitest's 5 s default; the spawn limit, which names
// the command that hung, has to be what ends one.
it('gives a test that spawns more time than one spawned command may take', ({ task }) => {
  expect(task.timeout).toBeGreaterThan(TIME_LIMIT_MS);
});

describe('runScript', () => {
  it('refuses to run without an explicit UPDATES_FILE (the script default is the live store)', () => {
    expect(() => runScript(NO_SCRIPT, [], {})).toThrow(/UPDATES_FILE must be set/);
  });

  it('refuses an UPDATES_FILE inherited from the host env instead of passed by the test', () => {
    process.env.UPDATES_FILE = '/var/lib/mase-fi/updates.json';
    expect(() => runScript(NO_SCRIPT, [], {})).toThrow(/UPDATES_FILE must be set/);
  });
});

/**
 * Narrow an env value the test expects to be set.
 * @param {string | undefined} v
 * @returns {string}
 */
function def(v) {
  if (v === undefined) throw new Error('expected env var to be set');
  return v;
}

describe('scriptEnv', () => {
  /** @param {Record<string, string>} [overrides] */
  const env = (overrides = {}) => scriptEnv({ UPDATES_FILE: '/x/updates.json', ...overrides });

  it('points every live endpoint at a dead or throwaway target when the test omits it', () => {
    const e = env();
    expect(e.SHOWCASE_API).toBe('http://127.0.0.1:1/');
    expect(e.PRIVATE_API).toBe('http://127.0.0.1:1/');
    expect(def(e.BACKUP_DIR).startsWith(tmpdir())).toBe(true);
    expect(e.BACKUP_DIR).not.toContain('/var/lib/mase-fi');
    expect(spawnBounded(def(e.PURGE_BIN)).status).toBe(0);
    expect(def(e.NOTIFY_CMD).startsWith(tmpdir())).toBe(true);
    expect(spawnBounded(def(e.NOTIFY_CMD), ['t', 'b']).status).toBe(0);
    expect(def(e.UPDATES_LOCK).startsWith(tmpdir())).toBe(true);
    expect(def(e.HELM_BIN).startsWith(tmpdir())).toBe(true);
    expect(def(e.CLAUDE_BIN).startsWith(tmpdir())).toBe(true);
    expect(def(e.SHOWCASE_EXTRA).startsWith(tmpdir())).toBe(true);
    expect('ARCHIVE_FILE' in e).toBe(false); // the script derives it beside UPDATES_FILE
  });

  it('the default CLAUDE_BIN fails loudly instead of answering', () => {
    const r = spawnBounded(def(env().CLAUDE_BIN), ['-p']);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe('');
  });

  it('host env values never leak through: only the test decides these', () => {
    process.env.CLAUDE_BIN = '/home/mase/.local/bin/claude';
    process.env.SHOWCASE_API = 'http://localhost:9754/api/projects/showcase';
    process.env.PRIVATE_API = 'http://localhost:9754/api/projects/private';
    process.env.BACKUP_DIR = '/var/lib/mase-fi/backups';
    process.env.PURGE_BIN = '/home/mase/Projects/mase.fi/scripts/mase-fi-purge-private';
    process.env.NOTIFY_CMD = '/usr/local/bin/mase-notify';
    process.env.SHOWCASE_EXTRA = '/home/mase/Projects/mase.fi/scripts/showcase-extra.json';
    process.env.ARCHIVE_FILE = '/var/lib/mase-fi/updates-archive.json';
    const e = env();
    expect(e.CLAUDE_BIN).not.toBe('/home/mase/.local/bin/claude');
    expect(e.SHOWCASE_API).toBe('http://127.0.0.1:1/');
    expect(e.PRIVATE_API).toBe('http://127.0.0.1:1/');
    expect(e.BACKUP_DIR).not.toBe('/var/lib/mase-fi/backups');
    expect(e.PURGE_BIN).not.toBe('/home/mase/Projects/mase.fi/scripts/mase-fi-purge-private');
    expect(e.NOTIFY_CMD).not.toBe('/usr/local/bin/mase-notify');
    expect(e.SHOWCASE_EXTRA).not.toBe('/home/mase/Projects/mase.fi/scripts/showcase-extra.json');
    expect('ARCHIVE_FILE' in e).toBe(false);
  });

  it('a value the test passes wins over the hermetic default', () => {
    const e = env({ SHOWCASE_API: 'http://127.0.0.1:1/x', ARCHIVE_FILE: '/x/a.json' });
    expect(e.SHOWCASE_API).toBe('http://127.0.0.1:1/x');
    expect(e.ARCHIVE_FILE).toBe('/x/a.json');
  });
});
