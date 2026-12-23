// Tests for build-shared-copies: hash-named copies whose name and printed pin both follow the bytes
import process from 'node:process';
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inlineBaseCss } from './build-base-css.js';
import { SHARED_ASSETS, writeSharedCopies } from './build-shared-copies.js';
import { makeTempDir, cleanup, SCRIPTS_DIR } from './test-helpers.js';

/** @type {string[]} */
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) cleanup(d); });

/** A dist/ holding the shared files. @param {string} css @param {string} js */
function dist(css = 'body{}\n', js = 'window.x=1\n') {
  const dir = makeTempDir();
  dirs.push(dir);
  writeFileSync(join(dir, 'base.css'), css);
  writeFileSync(join(dir, 'base-components.js'), js);
  return dir;
}

/** @param {string} body */
const sri = (body) => `sha384-${createHash('sha384').update(body).digest('base64')}`;

describe('writeSharedCopies', () => {
  it('copies each shared file byte for byte to a name carrying its hash', () => {
    const dir = dist();
    const copies = writeSharedCopies(dir);
    expect(copies.map((c) => c.name)).toEqual(SHARED_ASSETS);
    const hex = createHash('sha384').update('body{}\n').digest('hex').slice(0, 16);
    expect(copies[0].path).toBe(`shared/base.${hex}.css`);
    expect(readFileSync(join(dir, copies[0].path), 'utf8')).toBe('body{}\n');
    expect(copies[0].integrity).toBe(sri('body{}\n'));
    expect(copies[1].path).toMatch(/^shared\/base-components\.[0-9a-f]{16}\.js$/);
    expect(readFileSync(join(dir, copies[1].path), 'utf8')).toBe('window.x=1\n');
  });

  it('gives changed bytes a new URL and leaves an unchanged file on its old one', () => {
    const before = writeSharedCopies(dist());
    const after = writeSharedCopies(dist('body{color:red}\n'));
    expect(after[0].path).not.toBe(before[0].path);
    expect(after[1].path).toBe(before[1].path);
  });

  it('throws when a shared file was not built, instead of publishing a partial set', () => {
    const dir = makeTempDir();
    dirs.push(dir);
    writeFileSync(join(dir, 'base.css'), 'body{}\n');
    expect(() => writeSharedCopies(dir)).toThrow(/base-components\.js/);
    expect(readdirSync(dir)).toEqual(['base.css']);
  });
});

// A copy is served from /shared/, so a relative url() in the sheet would resolve there.
it('the published sheet has no relative url()', () => {
  const css = inlineBaseCss(join(SCRIPTS_DIR, '../src/base.css'));
  for (const [, url] of css.matchAll(/url\(\s*['"]?([^'")]+)/g)) {
    expect(url).toMatch(/^(\/|https:|data:)/);
  }
});

describe('CLI', () => {
  const run = (/** @type {string[]} */ ...args) =>
    spawnSync(process.execPath, [join(SCRIPTS_DIR, 'build-shared-copies.js'), ...args], { encoding: 'utf8' });

  it('writes the copies and prints each URL with its pin', () => {
    const dir = dist();
    const r = run(dir);
    expect(r.status).toBe(0);
    expect(readdirSync(join(dir, 'shared'))).toHaveLength(2);
    expect(r.stdout).toContain('https://mase.fi/shared/base.');
    expect(r.stdout).toContain(sri('body{}\n'));
  });

  it('exits 2 with the usage line when no dist dir is given', () => {
    const r = run();
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^usage:/);
  });
});
