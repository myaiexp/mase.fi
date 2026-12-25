// Guard: every module the coverage run measures has its own floor in vitest.config.js.
// The global floor lets one file rot while the aggregate holds, and a floor whose file was
// renamed matches nothing and passes, so both directions are checked.
import { readdirSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { describe, it, expect } from 'vitest';
import config from '../vitest.config.js';

const { include = [], exclude = [], thresholds = {} } = /** @type {{
  include?: string[], exclude?: string[], thresholds?: Record<string, unknown>
}} */ (config.test?.coverage ?? {});

/** @param {string[]} globs */
const matchesAny = (globs) => (/** @type {string} */ file) => globs.some((glob) => matchesGlob(file, glob));

const measured = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .map((file) => `src/${file}`)
  .filter(matchesAny(include))
  .filter((file) => !matchesAny(exclude)(file));
const floored = Object.keys(thresholds).filter((key) => key.includes('/'));

describe('per-file coverage floors', () => {
  it('sees the source modules', () => {
    expect(measured).toContain('src/main.js');
    expect(measured).not.toContain('src/main.test.js');
  });

  it('cover every measured module', () => {
    expect(measured.filter((file) => !floored.includes(file))).toEqual([]);
  });

  it('name only modules that exist', () => {
    expect(floored.filter((key) => !measured.includes(key))).toEqual([]);
  });
});
