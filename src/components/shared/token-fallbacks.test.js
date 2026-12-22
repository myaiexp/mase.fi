// Pins the components' token fallbacks to src/base/tokens.css, and to their one home.
//
// A fallback only renders where the consumer never defines the token, so a drifted copy
// is invisible on every page that loads base.css and in every diff that re-themes it.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { declarations } from '../../css-test-helpers.js';
import { token } from './token-fallbacks.js';

const tokens = declarations(readFileSync(fileURLToPath(new URL('../../base/tokens.css', import.meta.url)), 'utf8'));

/**
 * A token's value with its aliases followed (--text -> --fg-1 -> #fafafa).
 * @param {string} name
 * @returns {string | undefined}
 */
function resolve(name) {
  const value = tokens.get(name);
  const alias = value?.match(/^var\((--[a-z0-9-]+)\)$/);
  return alias ? resolve(alias[1]) : value;
}

describe('component token fallbacks', () => {
  it.each(Object.entries(token))('%s falls back to its tokens.css value', (key, css) => {
    const m = css.match(/^var\((--[a-z0-9-]+), (.+)\)$/);
    expect(m, `${key} is not var(--name, fallback): ${css}`).toBeTruthy();
    const [, name, fallback] = /** @type {RegExpMatchArray} */ (m);
    expect(name).toBe(`--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/(\d)/, '-$1')}`);
    expect(fallback).toBe(resolve(name));
  });

  // `inherit` is a keyword rather than a copied value: badge.js uses it to leave an
  // uncoloured chip in its parent's colour.
  it('no component writes its own fallback for a base.css token', () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && !f.endsWith('token-fallbacks.js'));
    expect(files).toContain('modal/modal-styles.js');

    const offenders = files.flatMap((f) => [...readFileSync(root + f, 'utf8').matchAll(/var\(\s*(--[a-z0-9-]+)\s*,\s*([^)]*)/g)]
      .filter(([, name, fallback]) => tokens.has(name) && fallback !== 'inherit')
      .map(([css]) => `${f}: ${css})`));
    expect(offenders).toEqual([]);
  });
});
