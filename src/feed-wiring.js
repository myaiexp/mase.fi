// Feed element wiring: chip clicks, relayout on resize/font load, its announcement
import { onFontLoad } from './font-load.js';
import { layoutAllRows } from './feed-layout.js';
import { keepFromBottom } from './scroll-anchor.js';

// Per-feed-element wiring state, keyed by the $feed node rather than held in
// module-level singletons. Keeping the state on the element means a fresh feed
// element — a new render target, or a fresh DOM in a test — gets its own wiring
// instead of inheriting a stale "already wired" flag. The state lives and dies
// with the element it keys on, so no reset hook is needed between renders/tests.
/** @type {WeakSet<HTMLElement>} */
const chipNavWired = new WeakSet();
/** @type {WeakMap<HTMLElement, ResizeObserver>} */
const resizeObservers = new WeakMap();

// Click-delegate proj-pill chips that carry a data-target-channel — those are the
// chips whose slug resolves to a sidebar channel. Unmapped chips have no
// data-target-channel and fall through to no-op. One listener per feed element.
// navigate is injected by the caller (channels.js) rather than imported, so the
// feed doesn't take an import edge back into the routing orchestrator.
/**
 * @param {HTMLElement} $feed
 * @param {((id: string) => void) | undefined} navigate
 */
export function ensureChipNav($feed, navigate) {
  if (chipNavWired.has($feed)) return;
  chipNavWired.add($feed);
  $feed.addEventListener('click', (e) => {
    const chip = /** @type {HTMLElement | null} */ (
      /** @type {Element} */ (e.target).closest('.proj-pill[data-target-channel]'));
    if (!chip || !$feed.contains(chip)) return;
    e.preventDefault();
    navigate?.(/** @type {string} */ (chip.dataset.targetChannel));
  });
}

// Laying a row out replaces its .msg content, so every layout pass must be followed
// by this: command.js re-applies an active search on it, and rows laid out without
// it lose their marks and dimming.
/** @param {HTMLElement} $feed */
export function announceRelayout($feed) {
  $feed.dispatchEvent(new CustomEvent('feed:relayout'));
}

// Lay out every materialized row again and announce it. Rows can gain or lose lines,
// so it is bottom-anchored: the newest row does not move away from a reader who is at
// or near it. A caller reacting to a resize passes the feed's height before it.
/**
 * @param {HTMLElement} $feed
 * @param {number} [heightBefore]
 */
function relayout($feed, heightBefore) {
  keepFromBottom($feed, () => layoutAllRows($feed), heightBefore);
  announceRelayout($feed);
}

/** @param {HTMLElement} $feed */
function rowWidthOf($feed) {
  const probe = $feed.querySelector('.feed-row');
  return probe ? probe.getBoundingClientRect().width : 0;
}

// Re-lay out feed rows when the row width changes (e.g. the pane reflowed on
// viewport resize), and when a web font arrives: rows laid out before that are
// wrapped at the fallback font's widths. A resize that changes only the pane's height
// (a shorter window, a pinned card that grew) wraps nothing again, but still keeps the
// row at the bottom edge there. The width compared is a whole .feed-row's,
// which only the feed decides. A .msg's also depends on its row's nick, so after a
// channel switch the first .msg could match the old width by chance and the resize
// would be missed. One observer and one font subscription per feed element,
// installed lazily on first render. Resizes are rAF-debounced so we don't thrash
// during drag-resize. The size/rAF state lives in this closure (not module scope),
// so each feed element tracks its own size independently. layoutAllRows only touches
// the materialized (windowed) rows, so the cost stays bounded.
/** @param {HTMLElement} $feed */
export function ensureRelayout($feed) {
  if (resizeObservers.has($feed)) return;
  // Seed with the post-initial-layout width so the observer's first auto-fire
  // doesn't trigger a redundant relayout right after renderFeed finishes.
  let lastRowWidth = rowWidthOf($feed);
  // Followed on every resize, so each one corrects only for its own height change.
  let lastHeight = $feed.clientHeight;
  let resizeRaf = 0;
  const obs = new ResizeObserver(() => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      const heightBefore = lastHeight;
      lastHeight = $feed.clientHeight;
      const w = rowWidthOf($feed);
      if (w && w !== lastRowWidth) {
        lastRowWidth = w;
        relayout($feed, heightBefore);
      } else if (lastHeight !== heightBefore) {
        // The rows wrap as before, or there are none: only the scroll position moves.
        keepFromBottom($feed, () => {}, heightBefore);
      }
    });
  });
  resizeObservers.set($feed, obs);
  obs.observe($feed);
  onFontLoad(() => relayout($feed));
}
