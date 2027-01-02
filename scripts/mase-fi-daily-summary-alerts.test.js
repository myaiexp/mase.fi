// Golden-file tests for mase-fi-daily-summary's alerts: the compact FAILED/degraded
// pushes, the degraded-run pushes (summaries claude failed, which post no daily, projects
// whose feed embargo could not be checked), the on_exit FAILED push on a hard abort, and
// the notify transport (argv to mase-notify, best-effort on failure). A recording fake
// mase-notify (NOTIFY_CMD) stands in for the real one; `claude -p` is stubbed via CLAUDE_BIN and the showcase API is
// unreachable, so every run is hermetic.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { chmodSync, existsSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { makeTempDir, cleanup, writeJson, readJson, runScript, todayHelsinki, SCRIPTS_DIR, writeHelmStub } from './test-helpers.js';
import { writeClaudeStub } from './claude-stub.js';

/** @type {string} */
let TODAY;
/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let extraFile;

/** @param {import('./test-helpers.js').Row[]} entries */
const seed = (entries) => writeJson(file, { entries, projects: [] });
/**
 * @param {string} project
 * @param {string} text
 * @param {string} [date]
 */
const log = (project, text, date = TODAY) => ({ date, project, text, category: 'log' });
const dailies = () => readJson(file).entries.filter((e) => e.category === 'daily');

// Base env: unreachable showcase API (the .projects refresh no-ops). Each test layers
// fakeNotify's env (NOTIFY_CMD pointing at a recording stub) on top.
const baseEnv = () => ({
  UPDATES_FILE: file,
  SHOWCASE_API: 'http://127.0.0.1:1/x',
  SHOWCASE_EXTRA: extraFile,
});
/** @param {Record<string, string>} [env] */
const run = (env = {}) => runScript('mase-fi-daily-summary', [], { ...baseEnv(), ...env });

// Recording stand-in for mase-notify: appends "Title: <argv1>" and "Body: <argv2>"
// per call, plus an "Argc" line so a stray extra argument shows. `exitCode` makes it
// fail like an undelivered notify.
/** @param {number} [exitCode] */
const fakeNotify = (exitCode = 0) => {
  const out = join(dir, 'notify-calls');
  const cmd = join(dir, 'fake-mase-notify');
  writeFileSync(cmd, `#!/usr/bin/env bash
printf 'Argc: %s\\nTitle: %s\\nBody: %s\\n' "$#" "$1" "$2" >> ${JSON.stringify(out)}
exit ${exitCode}
`);
  chmodSync(cmd, 0o755);
  const read = () => (existsSync(out) ? readFileSync(out, 'utf8') : '');
  return {
    env: { NOTIFY_CMD: cmd },
    pushes: read,
    argv: read,
    stdin: read,
  };
};
// No log for today → the skip path, which still compacts.
const seedSkip = () => seed([log('beta', 'old commit', '2026-01-01')]);

beforeEach(() => {
  // Capture per-test, not at module load — a file that straddles Helsinki
  // midnight would otherwise seed yesterday into a script computing today.
  TODAY = todayHelsinki();
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  extraFile = join(dir, 'extra.json');
  writeFileSync(extraFile, '[]');
});
afterEach(() => cleanup(dir));

describe('mase-fi-daily-summary — private purge and commit withhold', () => {
  it.each([
    ['purge', 'PURGE_BIN'],
    ['commit withhold', 'WITHHOLD_BIN'],
  ])('alerts, still exits 0 and finishes the run when the %s fails', (step, bin) => {
    seed([log('alpha', 'feat(alpha): only')]);
    const curl = fakeNotify();
    const stub = join(dir, 'failing-step');
    writeFileSync(stub, '#!/usr/bin/env bash\nexit 1\n');
    chmodSync(stub, 0o755);
    const r = run({ ...curl.env, [bin]: stub });
    expect(r.status).toBe(0);
    expect(curl.pushes().match(/^Title: .*$/gm)).toEqual([`Title: mase.fi ${step} FAILED (exit 1)`]);
    expect(dailies().map((e) => e.summary)).toEqual(['feat(alpha): only']);
  });
});

describe('mase-fi-daily-summary — compact alerts (finding #9443)', () => {
  it('pushes a FAILED alert, exits 0, and leaves both files alone on a malformed archive', () => {
    seedSkip();
    const arch = join(dir, 'updates-archive.json');
    writeFileSync(arch, '{ torn');
    const before = readFileSync(file, 'utf8');
    const curl = fakeNotify();
    const r = run({ ...curl.env, ARCHIVE_FILE: arch });
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/not a valid .*archive/);
    expect(curl.pushes()).toMatch(/compact FAILED/);
    expect(readFileSync(arch, 'utf8')).toBe('{ torn');
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('pushes a degraded alert when the archive cannot be created', () => {
    seedSkip();
    const curl = fakeNotify();
    const r = run({ ...curl.env, ARCHIVE_FILE: join(dir, 'missing-dir', 'a.json') });
    expect(r.status).toBe(0);
    expect(curl.pushes()).toMatch(/compact degraded/);
    expect(readJson(file).entries.map((e) => e.text)).toEqual(['old commit']);
  });

  it('pushes nothing on a clean compact', () => {
    seedSkip();
    const curl = fakeNotify();
    const r = run(curl.env);
    expect(r.status).toBe(0);
    expect(curl.pushes()).toBe('');
    expect(readJson(join(dir, 'updates-archive.json')).entries.map((e) => e.text)).toEqual(['old commit']);
  });

  it('compacts on the write path too, after the day\'s summaries land', () => {
    seed([log('alpha', 'feat(alpha): only'), log('beta', 'ancient commit', '2026-01-01')]);
    const curl = fakeNotify();
    const r = run({ ...curl.env, CLAUDE_BIN: writeClaudeStub(dir, { exitCode: 1 }) });
    expect(r.status).toBe(0);
    expect(dailies()).toHaveLength(1);
    expect(curl.pushes()).toBe('');
    expect(readJson(join(dir, 'updates-archive.json')).entries.map((e) => e.text)).toEqual(['ancient commit']);
  });
});

// Both paths end in a successful run whose output is thinner than it should be: the
// push is the only signal, since stdout goes to a journal nobody is reading.
describe('mase-fi-daily-summary — degraded-run alerts', () => {
  const DEGRADED = /^Title: mase\.fi daily-summary degraded$/gm;
  /** @param {ReturnType<typeof fakeNotify>} curl */
  const titles = (curl) => curl.stdin().match(DEGRADED) ?? [];

  it('pushes one alert with the failed ratio when claude fails', () => {
    seed([log('alpha', 'feat: one'), log('alpha', 'feat: two'), log('beta', 'fix: a'), log('beta', 'fix: b'), log('gamma', 'chore: solo')]);
    const curl = fakeNotify();
    const r = run({ ...curl.env, CLAUDE_BIN: writeClaudeStub(dir, { exitCode: 1 }) });
    expect(r.status).toBe(0);
    expect(dailies().map((e) => e.summary)).toEqual(['chore: solo']);
    // One consolidated push, not one per project; gamma's single commit never reached claude.
    expect(titles(curl)).toHaveLength(1);
    expect(curl.argv()).toContain(`${TODAY}: 2/2 summarized project(s) got no daily entry`);
    expect(curl.argv()).toContain(`rerun: TODAY=${TODAY} mase-fi-daily-summary`);
  });

  it('pushes an alert counting the projects whose feed embargo could not be checked', () => {
    seed([log('unreachable', 'feat: a thing'), log('alpha', 'feat(alpha): visible')]);
    const curl = fakeNotify();
    const r = run({ ...curl.env, HELM_BIN: writeHelmStub(dir, { unknown: ['unreachable'] }) });
    expect(r.status).toBe(0);
    expect(dailies().map((e) => e.project)).toEqual(['alpha']);
    expect(titles(curl)).toHaveLength(1);
    expect(curl.argv()).toContain(`${TODAY}: 1 project(s) got no daily entry — their feed embargo could not be checked`);
    expect(curl.argv()).toContain(`rerun: TODAY=${TODAY} mase-fi-daily-summary`);
  });

  it('pushes both alerts when a run hits both', () => {
    seed([log('unreachable', 'feat: a thing'), log('alpha', 'feat: one'), log('alpha', 'feat: two')]);
    const curl = fakeNotify();
    run({
      ...curl.env,
      HELM_BIN: writeHelmStub(dir, { unknown: ['unreachable'] }),
      CLAUDE_BIN: writeClaudeStub(dir, { exitCode: 1 }),
    });
    expect(titles(curl)).toHaveLength(2);
    expect(curl.argv()).toMatch(/1 project\(s\) got no daily entry/);
    expect(curl.argv()).toMatch(/1\/1 summarized project\(s\) got no daily entry/);
  });

  // An embargoed project is the gate working, and a summary claude did write is not degraded.
  it('pushes nothing for an embargoed project or a summary that came back', () => {
    seed([log('held-back', 'feat: hidden'), log('alpha', 'feat: one'), log('alpha', 'feat: two')]);
    const curl = fakeNotify();
    const r = run({
      ...curl.env,
      HELM_BIN: writeHelmStub(dir, { embargoed: ['held-back'] }),
      CLAUDE_BIN: writeClaudeStub(dir, { output: 'shipped two things' }),
    });
    expect(r.status).toBe(0);
    expect(dailies().map((e) => e.summary)).toEqual(['shipped two things']);
    expect(curl.pushes()).toBe('');
  });
});

describe('mase-fi-daily-summary — hard-abort alert (on_exit)', () => {
  // {"entries":[1]} is valid JSON with an entries array, but the first .category
  // select indexes a number: jq errors and set -e aborts mid-run. on_exit is the
  // only thing that turns that into a push instead of a silently stale homepage.
  it('pushes "daily-summary FAILED (exit N)" and leaves updates.json untouched', () => {
    writeFileSync(file, '{"entries":[1]}');
    const curl = fakeNotify();
    const r = run(curl.env);
    expect(r.status).not.toBe(0);
    expect(curl.pushes()).toMatch(new RegExp(`daily-summary FAILED \\(exit ${r.status}\\)`));
    expect(readFileSync(file, 'utf8')).toBe('{"entries":[1]}');
  });

  // A vanished or misconfigured store is a broken homepage, not a day with nothing to do.
  it('pushes the FAILED alert and creates nothing when the store does not exist', () => {
    const curl = fakeNotify();
    const before = readdirSync(dir);
    const r = run(curl.env);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`No updates.json at ${file}`);
    expect(curl.pushes().match(/^Title: .*$/gm)).toEqual(['Title: mase.fi daily-summary FAILED (exit 1)']);
    expect(readdirSync(dir).filter((f) => f !== 'notify-calls')).toEqual(before);
  });

  it('stays quiet on an intentional skip (exit 0)', () => {
    seedSkip();
    const curl = fakeNotify();
    expect(run(curl.env).status).toBe(0);
    expect(curl.pushes()).not.toMatch(/daily-summary FAILED/);
  });
});

describe('mase-fi-daily-summary — notify transport', () => {
  // A torn archive forces a compact FAILED push, the cheapest way to reach notify_send.
  const tornArchive = () => {
    const arch = join(dir, 'updates-archive.json');
    writeFileSync(arch, '{ torn');
    return arch;
  };

  it('invokes the notify command with exactly title and body as argv', () => {
    seedSkip();
    const n = fakeNotify();
    run({ ...n.env, ARCHIVE_FILE: tornArchive() });
    expect(n.pushes()).toMatch(/^Argc: 2$/m);
    expect(n.pushes()).toMatch(/^Title: mase\.fi compact FAILED \(exit \d+\)$/m);
    expect(n.pushes()).toMatch(/^Body: .*updates\.json not compacted/m);
  });

  it('survives a failing notify command: still exits 0 and logs it', () => {
    seedSkip();
    const n = fakeNotify(1);
    const r = run({ ...n.env, ARCHIVE_FILE: tornArchive() });
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/notify failed \(non-fatal\)/);
  });

  it('gives up on a notify command that never returns after NOTIFY_TIMEOUT', () => {
    seedSkip();
    // sleep runs as a child of the stub, not exec'd: the timeout must reach the
    // whole process tree, as with the real mase-notify → helm → curl chain.
    const cmd = join(dir, 'hanging-mase-notify');
    writeFileSync(cmd, '#!/usr/bin/env bash\nsleep 30\nexit 0\n');
    chmodSync(cmd, 0o755);
    const started = Date.now();
    const r = run({ NOTIFY_CMD: cmd, NOTIFY_TIMEOUT: '1', ARCHIVE_FILE: tornArchive() });
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/notify failed \(non-fatal\)/);
  }, 40_000);

  // The alert can come from the EXIT trap, where a surviving notify would keep the run alive.
  it('kills a notify command that ignores SIGTERM', () => {
    seedSkip();
    const cmd = join(dir, 'stubborn-mase-notify');
    const marker = join(dir, 'outlived-sigkill');
    writeFileSync(cmd, `#!/usr/bin/env bash\ntrap '' TERM\nsleep 12\ntouch '${marker}'\n`);
    chmodSync(cmd, 0o755);
    expect(run({ NOTIFY_CMD: cmd, NOTIFY_TIMEOUT: '1', ARCHIVE_FILE: tornArchive() }).status).toBe(0);
    expect(existsSync(marker)).toBe(false);
  }, 40_000);

  it('survives a missing notify command', () => {
    seedSkip();
    const r = run({ NOTIFY_CMD: join(dir, 'does-not-exist'), ARCHIVE_FILE: tornArchive() });
    expect(r.status).toBe(0);
  });

  it('keeps no ntfy URL or token handling in the script', () => {
    for (const f of ['mase-fi-daily-summary', 'daily-summary-notify.sh']) {
      expect(readFileSync(join(SCRIPTS_DIR, f), 'utf8')).not.toMatch(/ntfy|NTFY/i);
    }
  });
});
