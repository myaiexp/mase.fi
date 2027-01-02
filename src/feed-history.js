// What each feed has on screen of its channel's history, and whether older rows can follow
/** @import { AppData, Entry } from './types.js' */

// Per-feed windowing state, written by feed.js alone and reset wholesale on every renderFeed.
/**
 * @typedef {object} WindowState
 * @property {Entry[]} entries the channel's full ascending entry list
 * @property {number} shown how many newest rows are materialized: always the last `shown`
 *   of `entries`, which loadArchiveOrRetireSentinel restores after a merge
 * @property {string} channelId
 * @property {IntersectionObserver | null} io the live top-sentinel observer
 * @property {AppData} data
 * @property {boolean} loadingArchive this render's archive load is in flight
 * @property {boolean} archiveSettled this render's archive load has succeeded or failed
 * @property {boolean} ended no older row can appear any more
 * @property {boolean} rowsMissing a file failed to load, so rows are missing
 */
/** @type {WeakMap<HTMLElement, WindowState>} */
export const windowState = new WeakMap();

/**
 * What the feed's rows are of its channel's history: 'more' while scrolling up can add
 * older ones, 'partial' when it cannot but some failed to load, else 'complete'. Up to
 * date whenever the feed fires feed:relayout or feed:end.
 * @param {HTMLElement} $feed
 * @returns {'more' | 'partial' | 'complete'}
 */
export function historyState($feed) {
  const state = windowState.get($feed);
  if (state && !state.ended) return 'more';
  return state?.rowsMissing ? 'partial' : 'complete';
}
