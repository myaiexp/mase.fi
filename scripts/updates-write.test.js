// Unit tests for updates-write.sh's install step: atomic rename vs in-place cp.
// Sources the real file. Locking is in updates-write-lock.test.js.
import process from 'node:process';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync,
} from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, cleanup, lockDir, SCRIPTS_DIR } from './test-helpers.js';
import { runBash } from './test-spawn.js';

/** @type {string} */
let dir;

beforeEach(() => {
  dir = makeTempDir();
});
afterEach(() => cleanup(dir));

// source updates-write.sh and call write_updates_json <cand> <target>
/**
 * @param {string} candidate
 * @param {string} target
 * @param {Record<string, string>} [env]
 */
function writeViaShell(candidate, target, env = {}) {
  const script = `
    set -e
    source "${join(SCRIPTS_DIR, 'updates-write.sh')}"
    write_updates_json "$1" "$2"
  `;
  return runBash(script, [candidate, target], {
    // No BASH_ENV: a profile it names could put its own dirs ahead of a stub on PATH.
    env: { ...process.env, BASH_ENV: undefined, ...env },
  });
}

describe('write_updates_json — atomic branch (dir writable)', () => {
  it('installs a valid candidate via sibling rename (target content updated)', () => {
    const target = join(dir, 'updates.json');
    const cand = join(dir, 'cand.json');
    writeFileSync(target, JSON.stringify({ entries: [], projects: [] }));
    writeFileSync(cand, JSON.stringify({ entries: [{ text: 'new' }], projects: [] }));
    const r = writeViaShell(cand, target);
    expect(r.status).toBe(0);
    expect(JSON.parse(readFileSync(target, 'utf8')).entries[0].text).toBe('new');
    // The sibling temp became the target; nothing else is left beside it.
    expect(readdirSync(dir).sort()).toEqual(['cand.json', 'updates.json']);
  });

  // mktemp makes the sibling 0600, and nginx reads the store as another user.
  it.each([['0644', 0o644], ['0640', 0o640]])('keeps the target\'s mode (%s)', (_, mode) => {
    const target = join(dir, 'updates.json');
    const cand = join(dir, 'cand.json');
    writeFileSync(target, '{"entries":[]}');
    chmodSync(target, mode);
    writeFileSync(cand, '{"entries":[{"text":"new"}]}', { mode: 0o600 });
    expect(writeViaShell(cand, target).status).toBe(0);
    expect(readFileSync(target, 'utf8')).toContain('new');
    expect(statSync(target).mode & 0o777).toBe(mode);
  });

  it('creates a missing target world-readable (0644)', () => {
    const target = join(dir, 'updates.json');
    const cand = join(dir, 'cand.json');
    writeFileSync(cand, '{"entries":[]}', { mode: 0o600 });
    expect(writeViaShell(cand, target).status).toBe(0);
    expect(statSync(target).mode & 0o777).toBe(0o644);
  });

  it('leaves the target alone and removes its temp when the rename fails', () => {
    const target = join(dir, 'updates.json');
    const cand = join(dir, 'cand.json');
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'mv'), '#!/bin/sh\necho "mv shim: refused" >&2\nexit 1\n', { mode: 0o755 });
    writeFileSync(target, '{"entries":[],"projects":[]}');
    writeFileSync(cand, '{"entries":[{"text":"new"}]}');
    const before = readFileSync(target, 'utf8');
    const r = writeViaShell(cand, target, { PATH: `${bin}:${process.env.PATH}` });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('mv shim: refused');
    expect(readFileSync(target, 'utf8')).toBe(before);
    expect(readdirSync(dir).sort()).toEqual(['bin', 'cand.json', 'updates.json']);
  });

  // A plain mv would move the candidate into the directory and report success.
  it('fails when a directory is in the target\'s place, and puts nothing in it', () => {
    const target = join(dir, 'updates.json');
    const cand = join(dir, 'cand.json');
    mkdirSync(target);
    writeFileSync(cand, '{"entries":[]}');
    expect(writeViaShell(cand, target).status).not.toBe(0);
    expect(readdirSync(target)).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual(['cand.json', 'updates.json']);
  });

  it('refuses a malformed candidate without touching the target', () => {
    const target = join(dir, 'updates.json');
    const cand = join(dir, 'cand.json');
    writeFileSync(target, '{"entries":[],"projects":[]}');
    writeFileSync(cand, '{not json');
    const before = readFileSync(target, 'utf8');
    const r = writeViaShell(cand, target);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/malformed JSON/i);
    expect(readFileSync(target, 'utf8')).toBe(before);
  });

  // `jq empty` exits 0 on all three, so each used to pass the gate and be installed.
  it.each([
    ['a 0-byte file', ''],
    ['a non-object document', '[]'],
    ['an object without an entries array', '{"projects":[]}'],
    ['two concatenated documents', '{"entries":[]}{"entries":[]}'],
  ])('refuses %s as a candidate without touching the target', (_, content) => {
    const target = join(dir, 'updates.json');
    const cand = join(dir, 'cand.json');
    writeFileSync(target, '{"entries":[],"projects":[]}');
    writeFileSync(cand, content);
    const before = readFileSync(target, 'utf8');
    const r = writeViaShell(cand, target);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/malformed JSON/i);
    expect(readFileSync(target, 'utf8')).toBe(before);
  });
});

describe('write_updates_json — in-place cp fallback (dir not writable)', () => {
  it('still updates the target when only the file is writable (prod webroot shape)', () => {
    // Prod: mase-owned updates.json inside a www-data-owned webroot dir.
    // Simulate: dir mode 0555, file mode 0644 owned by us.
    const ro = join(dir, 'ro');
    mkdirSync(ro);
    const target = join(ro, 'updates.json');
    const cand = join(dir, 'cand.json'); // candidate lives outside ro dir
    writeFileSync(target, JSON.stringify({ entries: [{ text: 'old' }], projects: [] }));
    writeFileSync(cand, JSON.stringify({ entries: [{ text: 'from-inplace' }], projects: [] }));
    lockDir(ro); // directory not writable → no sibling mktemp/rename
    expect(statSync(ro).mode & 0o200).toBe(0); // not owner-writable

    const r = writeViaShell(cand, target);
    expect(r.status).toBe(0);
    expect(JSON.parse(readFileSync(target, 'utf8')).entries[0].text).toBe('from-inplace');
    // Written in place: no sibling temp beside the target.
    expect(readdirSync(ro)).toEqual(['updates.json']);
  });
});
