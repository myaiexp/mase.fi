// Guard: every versioned font URL in the source carries the content hash of the file it names.
//
// A `?v=` URL is served immutable for a year, so a copy left on the old hash after a font is
// regenerated keeps returning visitors on the old file. The copies are found by scanning, so
// a new one is covered without being listed here.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));

/** @param {string} dir */
const textFilesUnder = (dir) =>
  readdirSync(`${root}${dir}`, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(css|html|js|md)$/.test(file))
    .map((file) => `${dir}/${file}`);

const files = [
  ...readdirSync(root).filter((file) => file.endsWith('.html')),
  ...textFilesUnder('src'),
  // docs/plans holds dated records, which keep the hash of their day.
  ...textFilesUnder('docs').filter((file) => !file.startsWith('docs/plans/')),
];

const refs = files.flatMap((file) =>
  [...readFileSync(`${root}${file}`, 'utf8').matchAll(/([\w-]+\.woff2)\?v=([\w-]+)/g)].map(
    ([, font, hash]) => ({ file, font, hash }),
  ),
);

/** @param {string} font */
const contentHash = (font) =>
  createHash('sha256').update(readFileSync(`${root}src/fonts/${font}`)).digest('hex').slice(0, 8);

describe('versioned font URLs', () => {
  it('finds the copies in base.css and the error page', () => {
    expect(refs.map((ref) => ref.file)).toEqual(
      expect.arrayContaining(['src/base/tokens.css', '404.html']),
    );
  });

  it('carry the content hash of the font file', () => {
    expect(refs).toEqual(refs.map((ref) => ({ ...ref, hash: contentHash(ref.font) })));
  });
});
