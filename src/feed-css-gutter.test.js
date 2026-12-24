// The feed must reserve its scrollbar's width whether or not its rows overflow.
//
// layoutMeasurableRows reads every .msg width while the new rows are still empty. If
// wrapping them is what makes the scrollbar appear, each .msg ends up narrower than the
// width its lines were wrapped at, and .msg clips the line ends. jsdom has no layout or
// scrollbars, so this pins the CSS text instead.
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rules } from './css-test-helpers.js';

const css = readFileSync(fileURLToPath(new URL('./styles/feed.css', import.meta.url)), 'utf8');

it('.feed keeps a stable scrollbar gutter', () => {
  const feed = rules(css).filter(([sel]) => sel === '.feed').map(([, body]) => body).join(';');
  expect(feed).toMatch(/scrollbar-gutter\s*:\s*stable\b/);
});
