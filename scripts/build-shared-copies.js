// Copy the built base.css and base-components.js to hash-named files in shared/
//
// An app that pins a file with integrity="sha384-…" links the copy, never the plain URL.
// The plain URL's bytes change with every design-system change, and browsers and the
// Cloudflare edge may each serve the old bytes for days (stale-while-revalidate), so no
// pin on it can match every cache. A copy's URL carries its hash, so its bytes never
// change. The server build only ever adds to the web root's shared/, so a copy pinned
// months ago still loads.
import process from 'node:process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHARED_ASSETS = ['base.css', 'base-components.js'];

/**
 * Write `<dist>/shared/<name>.<hash>.<ext>` for every shared asset.
 * Reads all of them before writing any, so a missing one publishes nothing.
 * @param {string} dist
 * @returns {{ name: string, path: string, integrity: string }[]} `path` is relative to `dist`
 */
export function writeSharedCopies(dist) {
  const built = SHARED_ASSETS.map((name) => {
    const bytes = readFileSync(join(dist, name));
    const digest = createHash('sha384').update(bytes).digest();
    const { name: stem, ext } = parse(name);
    return {
      name,
      bytes,
      path: `shared/${stem}.${digest.toString('hex').slice(0, 16)}${ext}`,
      integrity: `sha384-${digest.toString('base64')}`,
    };
  });
  mkdirSync(join(dist, 'shared'), { recursive: true });
  return built.map(({ name, bytes, path, integrity }) => {
    writeFileSync(join(dist, path), bytes);
    return { name, path, integrity };
  });
}

// CLI: node scripts/build-shared-copies.js <dist-dir>
// realpath for the same reason as build-base-css.js: argv[1] may be a symlinked path.
const entry = process.argv[1];
if (entry && existsSync(entry) && fileURLToPath(import.meta.url) === realpathSync(entry)) {
  const dist = process.argv[2];
  if (!dist) {
    console.error('usage: node scripts/build-shared-copies.js <dist-dir>');
    process.exit(2);
  }
  for (const { path, integrity } of writeSharedCopies(dist)) {
    console.log(`https://mase.fi/${path}  integrity="${integrity}"`);
  }
}
