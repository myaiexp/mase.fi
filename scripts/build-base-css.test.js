// Tests for build-base-css: in-place import inlining, header drop, the malformed-index
// refusals, and the CLI `pnpm build` runs
import process from 'node:process';
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineBaseCss } from './build-base-css.js';
import { makeTempDir, cleanup, SCRIPTS_DIR } from './test-helpers.js';

/** @type {string[]} */
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) cleanup(d); });

/**
 * A throwaway index + partials tree; returns the index path.
 * @param {string} index
 * @param {Record<string, string>} partials
 */
function tree(index, partials) {
  const dir = makeTempDir();
  dirs.push(dir);
  mkdirSync(join(dir, 'base'));
  for (const [name, body] of Object.entries(partials)) writeFileSync(join(dir, 'base', name), body);
  writeFileSync(join(dir, 'base.css'), index);
  return join(dir, 'base.css');
}

describe('inlineBaseCss', () => {
  it('replaces each import line in place and drops each partial header', () => {
    const index = tree(
      "/* head */\n\n@import url('./base/a.css');\n@import url('./base/b.css');\n",
      { 'a.css': '/* partial a */\n.a{}\n\n', 'b.css': '/* partial b */\n.b{}\n' },
    );
    expect(inlineBaseCss(index)).toBe('/* head */\n\n.a{}\n\n.b{}\n');
  });

  it('refuses an import that is not a ./base/ partial', () => {
    const index = tree("@import url('https://evil.example/x.css');\n", {});
    expect(() => inlineBaseCss(index)).toThrow(/unsupported import/);
  });

  it('refuses a partial with no one-line header comment', () => {
    const index = tree("@import url('./base/a.css');\n", { 'a.css': '.a{}\n' });
    expect(() => inlineBaseCss(index)).toThrow(/must open with a one-line/);
  });

  it('inlines the real index into a sheet with no imports, using every partial once', () => {
    const indexPath = fileURLToPath(new URL('../src/base.css', import.meta.url));
    const out = inlineBaseCss(indexPath);
    expect(out).not.toMatch(/@import/);
    const partials = readdirSync(fileURLToPath(new URL('../src/base/', import.meta.url)));
    const imported = [...readFileSync(indexPath, 'utf8').matchAll(/\.\/base\/([a-z-]+\.css)/g)].map((m) => m[1]);
    expect(imported.slice().sort()).toEqual(partials.slice().sort());
  });
});

describe('CLI', () => {
  const SCRIPT = join(SCRIPTS_DIR, 'build-base-css.js');
  const published = inlineBaseCss(join(SCRIPTS_DIR, '../src/base.css'));

  /** @param {string} script @param {string[]} args */
  const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  function outDir() {
    const dir = makeTempDir();
    dirs.push(dir);
    return dir;
  }

  it('writes the published sheet to the given path', () => {
    const out = join(outDir(), 'base.css');
    const r = run(SCRIPT, out);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(readFileSync(out, 'utf8')).toBe(published);
  });

  it('exits 2 with the usage line when no path is given', () => {
    const r = run(SCRIPT);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^usage: node scripts\/build-base-css\.js <out-path>/);
  });

  // Node resolves symlinks in import.meta.url but not in argv[1]. A guard that
  // compares them raw exits 0 here without writing, and the build carries on.
  it('writes the sheet when run through a symlinked path', () => {
    const dir = outDir();
    const link = join(dir, 'scripts');
    symlinkSync(SCRIPTS_DIR, link);
    const out = join(dir, 'base.css');
    const r = run(join(link, 'build-base-css.js'), out);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(existsSync(out)).toBe(true);
    expect(readFileSync(out, 'utf8')).toBe(published);
  });
});
