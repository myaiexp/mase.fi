// Unit tests for updates-write.sh's locking: the O_NOFOLLOW lock open and the
// two locked wrappers. Sources the real file.
import process from 'node:process';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, statSync, symlinkSync, lstatSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, SCRIPTS_DIR } from './test-helpers.js';

/** @type {string} */
let dir;

beforeEach(() => {
  dir = makeTempDir();
});
afterEach(() => cleanup(dir));

// source updates-write.sh and call ensure_updates_lock against $1
/** @param {string} path */
function ensureLock(path) {
  const script = `
    set -e
    source "${join(SCRIPTS_DIR, 'updates-write.sh')}"
    UPDATES_JSON_LOCK="$1"
    ensure_updates_lock
  `;
  return spawnSync('bash', ['-c', script, '--', path], { encoding: 'utf8' });
}

describe('ensure_updates_lock — O_NOFOLLOW, no truncate', () => {
  it('creates a regular 0600 lock file when the path is free', () => {
    const lock = join(dir, 'updates.json.lock');
    const r = ensureLock(lock);
    expect(r.status).toBe(0);
    expect(lstatSync(lock).isSymbolicLink()).toBe(false);
    expect(statSync(lock).mode & 0o777).toBe(0o600);
  });

  // Anyone who can open the lock for reading can flock it and stall every writer.
  it('tightens an existing group/world-readable lock to 0600, contents kept', () => {
    const lock = join(dir, 'updates.json.lock');
    writeFileSync(lock, 'sentinel-bytes');
    chmodSync(lock, 0o644);
    const r = ensureLock(lock);
    expect(r.status).toBe(0);
    expect(statSync(lock).mode & 0o777).toBe(0o600);
    expect(readFileSync(lock, 'utf8')).toBe('sentinel-bytes');
  });

  it('refuses a symlink and leaves the victim file intact', () => {
    const victim = join(dir, 'victim');
    const lock = join(dir, 'updates.json.lock');
    writeFileSync(victim, 'do-not-clobber');
    symlinkSync(victim, lock);
    const r = ensureLock(lock);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/lock/i);
    expect(readFileSync(victim, 'utf8')).toBe('do-not-clobber');
    expect(lstatSync(lock).isSymbolicLink()).toBe(true);
  });
});

// source updates-write.sh and call run_under_updates_lock <target> <label> _fn [args...]
/**
 * @param {string} target
 * @param {string} fnBody
 * @param {string[]} [args]
 * @param {{ label?: string, prelude?: string, env?: Record<string, string> }} [opts]
 *   `prelude` is bash run just before the call, with the lock path in $UPDATES_JSON_LOCK.
 */
function runUnderLock(target, fnBody, args = [], { label = 'test-label', prelude = '', env = {} } = {}) {
  const lockPath = join(dir, 'updates.json.lock');
  const script = `
    set -e
    source "${join(SCRIPTS_DIR, 'updates-write.sh')}"
    UPDATES_JSON_LOCK="$3"
    _fn() { ${fnBody}
    }
    target="$1"; label="$2"; shift 3
    ${prelude}
    # Left of ||, as the writers call it: bash ignores errexit inside the function there.
    run_under_updates_lock "$target" "$label" _fn "$@" || exit $?
  `;
  return spawnSync('bash', ['-c', script, '--', target, label, lockPath, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

describe('run_under_updates_lock — the one owner of the lock steps', () => {
  it('runs the function with its args while holding the flock', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, JSON.stringify({ entries: [] }));
    // A second, non-blocking flock on the same path must fail while fn runs.
    const r = runUnderLock(
      target,
      'echo "args:$*"; if flock -n "$UPDATES_JSON_LOCK" true; then echo free; else echo held; fi',
      ['a', 'b c'],
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('args:a b c');
    expect(r.stdout).toContain('held');
  });

  it("returns the function's status", () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, JSON.stringify({ entries: [] }));
    expect(runUnderLock(target, 'return 7').status).toBe(7);
  });

  it('refuses without calling the function when the lock stays busy', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, JSON.stringify({ entries: [{ text: 'keep' }] }));
    const before = readFileSync(target);
    // flock belongs to the open file description, so fd 8 blocks the function's own
    // open of the lock file exactly as another process would.
    const r = runUnderLock(target, 'echo CALLED; echo clobbered > "$1"', [target], {
      prelude: 'exec 8>>"$UPDATES_JSON_LOCK"; flock -n 8',
      env: { UPDATES_LOCK_WAIT: '1' },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/lock busy >1s — test-label/);
    expect(r.stdout).not.toContain('CALLED');
    expect(readFileSync(target).equals(before)).toBe(true);
  });

  it('refuses a malformed target without calling the function', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, '{ not json');
    const r = runUnderLock(target, 'echo CALLED');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/malformed JSON — test-label/);
    expect(r.stdout).not.toContain('CALLED');
  });

  it('refuses a 0-byte target without calling the function', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, '');
    const r = runUnderLock(target, 'echo CALLED');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/malformed JSON — test-label/);
    expect(r.stdout).not.toContain('CALLED');
  });
});

// source updates-write.sh and call with_updates_lock <target> <label> <fn>
/**
 * @param {string} target
 * @param {string} transformBody
 * @param {{ label?: string, lock?: string }} [opts]
 */
function withLock(target, transformBody, { label = 'test-label', lock } = {}) {
  const lockPath = lock || join(dir, 'updates.json.lock');
  const script = `
    set -e
    source "${join(SCRIPTS_DIR, 'updates-write.sh')}"
    UPDATES_JSON_LOCK="$3"
    _xform() { ${transformBody}
    }
    with_updates_lock "$1" "$2" _xform
  `;
  return spawnSync('bash', ['-c', script, '--', target, label, lockPath], {
    encoding: 'utf8',
  });
}

describe('with_updates_lock — locked read-modify-write', () => {
  it('applies the transform and installs the candidate', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, JSON.stringify({ entries: [], projects: [] }));
    const r = withLock(target, 'jq \'.entries += [{"text":"x"}]\' "$1" > "$2"');
    expect(r.status).toBe(0);
    expect(JSON.parse(readFileSync(target, 'utf8')).entries).toEqual([{ text: 'x' }]);
  });

  it('skips the write when the transform returns 2', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, JSON.stringify({ entries: [{ text: 'keep' }], projects: [] }));
    const before = readFileSync(target, 'utf8');
    const r = withLock(target, 'echo "appeared during the run"; return 2');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/appeared during the run/);
    expect(readFileSync(target, 'utf8')).toBe(before);
  });

  it('passes a refusal (3) through without writing or calling it a failure', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, JSON.stringify({ entries: [{ text: 'keep' }], projects: [] }));
    const before = readFileSync(target, 'utf8');
    const r = withLock(target, 'echo "{}" > "$2"; return 3');
    expect(r.status).toBe(3);
    expect(r.stderr).not.toMatch(/failed to write/);
    expect(readFileSync(target, 'utf8')).toBe(before);
  });

  it('refuses a malformed target without touching it', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, '{ not json');
    const before = readFileSync(target, 'utf8');
    const r = withLock(target, 'jq . "$1" > "$2"');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/malformed JSON/i);
    expect(r.stderr).toMatch(/test-label/);
    expect(readFileSync(target, 'utf8')).toBe(before);
  });

  it('does not write when the transform fails', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, JSON.stringify({ entries: [], projects: [] }));
    const before = readFileSync(target, 'utf8');
    const r = withLock(target, 'echo "transform blew up" >&2; return 1');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/failed to write/i);
    expect(readFileSync(target, 'utf8')).toBe(before);
  });

  it('does not install a candidate the transform left malformed', () => {
    const target = join(dir, 'updates.json');
    writeFileSync(target, JSON.stringify({ entries: [], projects: [] }));
    const before = readFileSync(target, 'utf8');
    const r = withLock(target, 'printf "{ half" > "$2"');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/failed to write .* — test-label/);
    expect(readFileSync(target, 'utf8')).toBe(before);
  });

  it('does not truncate an existing lock file (9>> not 9>)', () => {
    const target = join(dir, 'updates.json');
    const lock = join(dir, 'updates.json.lock');
    writeFileSync(target, JSON.stringify({ entries: [], projects: [] }));
    writeFileSync(lock, 'sentinel-bytes');
    const r = withLock(target, 'jq . "$1" > "$2"', { lock });
    expect(r.status).toBe(0);
    expect(readFileSync(lock, 'utf8')).toContain('sentinel-bytes');
  });

  it('refuses a symlink lock path and leaves the victim intact', () => {
    const target = join(dir, 'updates.json');
    const victim = join(dir, 'victim');
    const lock = join(dir, 'updates.json.lock');
    writeFileSync(target, JSON.stringify({ entries: [], projects: [] }));
    writeFileSync(victim, 'do-not-clobber');
    symlinkSync(victim, lock);
    const r = withLock(target, 'jq . "$1" > "$2"', { lock });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/lock (open failed|unusable|not owned)/i);
    expect(readFileSync(victim, 'utf8')).toBe('do-not-clobber');
    expect(JSON.parse(readFileSync(target, 'utf8')).entries).toEqual([]);
  });
});
