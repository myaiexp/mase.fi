// Re-runs layout after a web font loads, with pretext's cached widths dropped first
import { clearCache } from '@chenglou/pretext';

// pretext caches each measured word under the CSS font string, which reads the same
// before and after `font-display: swap` replaces the fallback. Re-preparing text
// without clearing that cache returns the fallback's widths.

/** @type {Set<() => void>} */
const subscribers = new Set();
let listening = false;

function onLoadingDone() {
  clearCache();
  // A copy: a subscriber may unsubscribe and subscribe again from its callback.
  for (const relayout of [...subscribers]) relayout();
}

/**
 * Call `relayout` after each font load, once the stale widths are gone.
 * Subscribe before or right after the first measurement. The one document listener
 * stays after the last subscriber leaves, because the widths it cached stay too.
 * @param {() => void} relayout
 * @returns {() => void} unsubscribe
 */
export function onFontLoad(relayout) {
  if (!listening && document.fonts) {
    document.fonts.addEventListener('loadingdone', onLoadingDone);
    listening = true;
  }
  subscribers.add(relayout);
  return () => { subscribers.delete(relayout); };
}
