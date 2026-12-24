// Modem-decode arrival animation for the last 14 feed rows
import { scramble } from './ascii.js';
import { prefersReducedMotion } from './motion.js';

const JITTER_MS = 320;
const STAGGER_MS = 38;

/** @type {ReturnType<typeof setTimeout>[]} */
let timers = [];

/** Cancel all pending jitter timers (e.g. on channel switch or search). */
export function clearJitter() {
  timers.forEach(clearTimeout);
  timers = [];
}

/** Play jitter on a list of { row } pairs from buildRows. Each row gets 2–3 scrambled frames before settling.
 *  The frames overwrite .msg in place, and `settle(row)` rebuilds it when the row's
 *  animation ends. It is rebuilt rather than restored from a copy taken here: a
 *  copy would undo a resize relayout or a search highlight that reached the row
 *  mid-animation. */
/**
 * @param {{ row: HTMLElement }[]} rowEntries
 * @param {(row: HTMLElement) => void} settle
 */
export function playJitter(rowEntries, settle) {
  if (prefersReducedMotion()) return;
  rowEntries.forEach(({ row }, i) => {
    const msgEl = /** @type {HTMLElement} */ (row.querySelector('.msg'));
    const nickEl = /** @type {HTMLElement} */ (row.querySelector('.nick'));
    const originalText = /** @type {string} */ (msgEl.textContent);
    const originalNick = /** @type {string} */ (nickEl.textContent);
    row.classList.add('jitter');
    row.classList.add('arriving');
    row.style.animationDelay = (i * STAGGER_MS) + 'ms';
    const start = i * STAGGER_MS + 40;
    const frames = 2 + Math.floor(Math.random() * 2);
    for (let f = 0; f < frames; f++) {
      const at = start + f * (JITTER_MS / (frames + 1));
      timers.push(setTimeout(() => {
        msgEl.textContent = scramble(originalText, 0.55 - f * 0.18);
        nickEl.textContent = scramble(originalNick, 0.4 - f * 0.15);
      }, at));
    }
    timers.push(setTimeout(() => {
      nickEl.textContent = originalNick; // before settle, which measures the row beside it
      settle(row);
      row.classList.remove('jitter');
    }, start + JITTER_MS));
  });
}
