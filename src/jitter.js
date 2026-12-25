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

// Scramble the text inside `msg` and leave its elements alone: the row keeps its lines,
// so its height, and the feed stays scrolled to its end. `seen` maps each text node to
// its real text and to what the last frame wrote there. A node holding anything else was
// rewritten since (a resize relayout, a search mark), so its text now is the real one.
/**
 * @param {HTMLElement} msg
 * @param {number} p
 * @param {WeakMap<Text, { real: string, written: string }>} seen
 */
function scrambleMsg(msg, p, seen) {
  const walker = document.createTreeWalker(msg, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = /** @type {Text} */ (walker.currentNode);
    const last = seen.get(node);
    const real = last && last.written === node.data ? last.real : node.data;
    const written = scramble(real, p);
    seen.set(node, { real, written });
    node.data = written;
  }
}

/** Play jitter on a list of { row } pairs from buildRows. Each row gets 2–3 scrambled frames before settling.
 *  The frames overwrite the text in .msg, and `settle(row)` rebuilds it when the row's
 *  animation ends. It is rebuilt rather than restored from a copy taken here: a
 *  copy would undo a resize relayout or a search highlight that reached the row
 *  mid-animation. */
/**
 * @param {{ row: HTMLElement }[]} rowEntries
 * @param {(row: HTMLElement) => void} settle
 */
export function playJitter(rowEntries, settle) {
  if (prefersReducedMotion()) return;
  /** @type {WeakMap<Text, { real: string, written: string }>} */
  const seen = new WeakMap();
  rowEntries.forEach(({ row }, i) => {
    const msgEl = /** @type {HTMLElement} */ (row.querySelector('.msg'));
    const nickEl = /** @type {HTMLElement} */ (row.querySelector('.nick'));
    const originalNick = /** @type {string} */ (nickEl.textContent);
    row.classList.add('jitter');
    row.classList.add('arriving');
    row.style.animationDelay = (i * STAGGER_MS) + 'ms';
    const start = i * STAGGER_MS + 40;
    const frames = 2 + Math.floor(Math.random() * 2);
    for (let f = 0; f < frames; f++) {
      const at = start + f * (JITTER_MS / (frames + 1));
      timers.push(setTimeout(() => {
        scrambleMsg(msgEl, 0.55 - f * 0.18, seen);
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
