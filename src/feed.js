// Feed pane rendering: newest-rows window, lazy scroll-up reveal, #activity archive load and load-failure notices
/** @import { AppData, Entry } from './types.js' */
import { entriesFor, loadArchive } from './data.js';
import { dayOf } from './dates.js';
import { playJitter, clearJitter } from './jitter.js';
import { layoutAllRows, layoutRowOrFallback, layoutMeasurableRows } from './feed-layout.js';
import { announceRelayout, ensureChipNav, ensureRelayout } from './feed-wiring.js';
import { buildRows } from './feed-rows.js';
import { keepFromBottom } from './scroll-anchor.js';
import { noticeLine } from './sys-notice.js';

const MAX_JITTER = 14;
// Rows materialized on first paint / revealed per scroll-up batch. Windowing
// caps the DOM build + pretext relayout to this many rows per channel switch,
// so #activity's thousands of log entries don't force a full-history layout
// pass on every switch and every resize. Older rows lazy-load when the top
// sentinel scrolls into view (see observeTopSentinel / revealOlder).
const WINDOW_SIZE = 200;

// One sentence per failure, so a stranger can tell it from an empty day.
const HOT_FAILED = "couldn't load the log (/updates.json failed), so this pane is empty because of that, not a quiet day. reload to retry.";
const ARCHIVE_FAILED = "older history didn't load (/updates-archive.json failed); the log goes back further than this. reopen #activity to retry.";
const ARCHIVE_LOADING = 'loading older history…';
// Long enough that a fast load adds and removes no line.
const LOADING_NOTICE_MS = 400;

// Per-feed windowing state: the full ascending entry list for the current
// channel, how many newest rows are materialized (always the last `shown` of
// that list, which loadArchiveOrRetireSentinel restores after a merge), the
// channel id, the live top-sentinel IntersectionObserver, and whether this
// render's archive load is in flight / settled. Reset wholesale on every renderFeed.
/**
 * @typedef {object} WindowState
 * @property {Entry[]} entries
 * @property {number} shown
 * @property {string} channelId
 * @property {IntersectionObserver | null} io
 * @property {AppData} data
 * @property {boolean} loadingArchive
 * @property {boolean} archiveSettled
 */
/** @type {WeakMap<HTMLElement, WindowState>} */
const windowState = new WeakMap();

/**
 * Render the feed for the given channel. Replaces #feed content.
 * @param {string} id
 * @param {AppData} data
 * @param {{ navigate?: (id: string) => void }} [opts]
 */
export function renderFeed(id, data, { navigate } = {}) {
  clearJitter();
  const entries = entriesFor(id, data);
  const $feed = /** @type {HTMLElement} */ (document.getElementById('feed'));

  // Drop the previous channel's lazy-load observer before rebuilding, so a rapid
  // switch can't leak observers or fire a reveal against the new channel's rows.
  windowState.get($feed)?.io?.disconnect();

  // Render only the newest WINDOW_SIZE entries; older ones lazy-load on scroll-up.
  const shown = Math.min(WINDOW_SIZE, entries.length);
  const { frag, rows } = buildRows(entries.slice(entries.length - shown), id);

  // The top sentinel precedes the rows and is watched by the IntersectionObserver
  // to materialize the next older batch. It exists only when older entries remain;
  // command.js reads that for its search hint, on the relayout announced below.
  const needsArchive = id === 'activity' && data.hasArchive && !data.archiveLoaded;
  const hasOlder = shown < entries.length || needsArchive;
  const sentinel = document.createElement('div');
  sentinel.className = 'feed-top-sentinel';
  sentinel.setAttribute('aria-hidden', 'true');
  $feed.replaceChildren(frag);
  if (hasOlder) $feed.prepend(sentinel);
  if (data.loadFailed) $feed.appendChild(noticeLine(HOT_FAILED, 'load-notice'));

  // Pretext lays out each .msg into <span class="line"> children.
  // Must run after rows are in the DOM so .msg has a measurable width.
  // ensureRelayout reads the row width, so it comes after the layout.
  layoutAllRows($feed);
  ensureRelayout($feed);
  ensureChipNav($feed, navigate);
  announceRelayout($feed);

  $feed.scrollTop = $feed.scrollHeight;

  /** @type {WindowState} */
  const state = { entries, shown, channelId: id, io: null, data, loadingArchive: false, archiveSettled: false };
  windowState.set($feed, state);
  if (hasOlder) observeTopSentinel($feed, state, sentinel);

  // playJitter applies the reduced-motion policy itself.
  // Each row is laid out again from dataset.raw at the width it has when its
  // scramble ends, then announced like any other relayout so an active search
  // (command.js) re-marks it.
  playJitter(rows.slice(-MAX_JITTER), (row) => {
    layoutRowOrFallback(row);
    announceRelayout($feed);
  });
}

// Watch the top sentinel; when it nears the top of the scroll viewport and older
// entries remain, prepend the next older batch. rootMargin prefetches a batch
// before the user hits the very top so the reveal feels seamless. Every call
// creates a new observer: renderFeed disconnects the previous render's first.
/**
 * @param {HTMLElement} $feed
 * @param {WindowState} state
 * @param {HTMLElement} sentinel
 */
function observeTopSentinel($feed, state, sentinel) {
  const io = new IntersectionObserver((records) => {
    if (records.some(r => r.isIntersecting)) revealOlder($feed, state, sentinel);
  }, { root: $feed, rootMargin: '300px 0px 0px 0px' });
  state.io = io;
  io.observe(sentinel);
}

// Prepend the WINDOW_SIZE entries just older than the current window, anchoring
// scroll so the viewport stays put as content grows above it. Only the newly
// added rows are laid out, so a reveal costs one batch, not the full history.
/**
 * @param {HTMLElement} $feed
 * @param {WindowState} state
 * @param {HTMLElement} sentinel
 */
function revealOlder($feed, state, sentinel) {
  const { entries, shown, channelId } = state;
  if (shown >= entries.length) {
    loadArchiveOrRetireSentinel($feed, state, sentinel);
    return;
  }

  const nextShown = Math.min(shown + WINDOW_SIZE, entries.length);
  const older = entries.slice(entries.length - nextShown, entries.length - shown);
  // The day the current window opens on, and its (now-leading) day header — used
  // to dedup the seam when the older batch ends on that same calendar day. An
  // empty window (#activity with every log archived) has no seam.
  const seamDay = shown > 0 ? dayOf(entries[entries.length - shown].date) : null;
  const seamHeader = $feed.querySelector('.feed-day');

  const { frag, rows } = buildRows(older, channelId);

  keepFromBottom($feed, () => {
    $feed.insertBefore(frag, sentinel.nextSibling);
    // Seam dedup: if the older batch's newest entry shares the window's opening day,
    // that day's header now appears twice — drop the window's (now mid-day) one.
    if (seamDay !== null && dayOf(older[older.length - 1].date) === seamDay) seamHeader?.remove();
    // populateRow leaves .msg empty and wrapping grows the rows, so they are laid
    // out in here: the anchoring would under-shoot if it measured them empty.
    layoutMeasurableRows(rows);
  });
  announceRelayout($feed);

  state.shown = nextShown;
  // That was the last in-memory batch: start the archive fetch (or retire the
  // sentinel) now instead of waiting for another intersection.
  if (nextShown >= entries.length) loadArchiveOrRetireSentinel($feed, state, sentinel);
}

// Every in-memory entry is on screen. #activity fetches the archive once per
// render and reveals what it adds; any other channel has nothing older, so the
// sentinel is retired.
/**
 * @param {HTMLElement} $feed
 * @param {WindowState} state
 * @param {HTMLElement} sentinel
 */
function loadArchiveOrRetireSentinel($feed, state, sentinel) {
  const { channelId, data } = state;
  if (channelId !== 'activity' || !data.hasArchive || state.archiveSettled) {
    dropSentinel($feed, state, sentinel);
    return;
  }
  if (state.loadingArchive) return;
  state.loadingArchive = true;
  // Going through loadArchive even when data.archiveLoaded is already true
  // refreshes state.entries for a render that started while another render's
  // fetch was still in flight. loadArchive never rejects: a failure leaves
  // data.archiveLoaded false and the entry list unchanged, so the sentinel
  // drops here — never a fetch per intersection. A later render may retry.
  const stopWaiting = noticeWhileWaiting($feed, state);
  loadArchive(data).then(() => {
    stopWaiting();
    if (windowState.get($feed) !== state) return;
    state.loadingArchive = false;
    state.archiveSettled = true;
    const previous = state.entries;
    const before = previous.length;
    state.entries = entriesFor(channelId, data);
    if (!sameTail(previous, state.entries, state.shown)) rebuildWindow($feed, state, sentinel);
    // Before the sentinel goes: dropSentinel announces the end of the feed, and
    // command.js then looks for this notice.
    if (data.archiveFailed) prependNotice($feed, ARCHIVE_FAILED);
    if (state.shown < state.entries.length) revealOlder($feed, state, sentinel);
    else dropSentinel($feed, state, sentinel);
    // navigate() already wrote the topic count from the hot window. The feed
    // can't import channels.js, so announce a merge that actually added rows.
    if (state.entries.length > before) $feed.dispatchEvent(new CustomEvent('feed:archive'));
  }).catch((err) => {
    // A render bug past the merge: retire the sentinel so every later
    // intersection does not rethrow, and leave a trace.
    console.warn('renderFeed: failed to reveal archived rows', err);
    if (windowState.get($feed) === state) prependNotice($feed, ARCHIVE_FAILED);
    dropSentinel($feed, state, sentinel);
  });
}

// Say that the archive is on its way if it takes a moment, until the returned function
// is called. Another render replaces the feed's content, this notice with it.
/**
 * @param {HTMLElement} $feed
 * @param {WindowState} state
 * @returns {() => void}
 */
function noticeWhileWaiting($feed, state) {
  /** @type {HTMLElement | undefined} */
  let notice;
  const timer = setTimeout(() => {
    if (windowState.get($feed) === state) notice = prependNotice($feed, ARCHIVE_LOADING, 'sys-notice');
  }, LOADING_NOTICE_MS);
  return () => {
    clearTimeout(timer);
    if (notice?.isConnected) keepFromBottom($feed, () => notice?.remove());
  };
}

// A notice above the oldest row — where the history stops — with the scroll
// anchored so the rows in view do not move down under the reader.
/**
 * @param {HTMLElement} $feed
 * @param {string} text
 * @param {string} [className]
 */
function prependNotice($feed, text, className = 'load-notice') {
  const notice = noticeLine(text, className);
  keepFromBottom($feed, () => $feed.prepend(notice));
  return notice;
}

// Whether the newest `shown` rows of two ascending lists are the same objects.
// entriesFor and the archive merge keep entry identity, so a difference means an
// archived row sorted among the materialized rows (an EPOCH-dated hot row, or a
// commit with an old date in the hot file).
/**
 * @param {Entry[]} a
 * @param {Entry[]} b
 * @param {number} shown
 */
function sameTail(a, b, shown) {
  for (let i = 1; i <= shown; i++) if (a[a.length - i] !== b[b.length - i]) return false;
  return true;
}

// Rebuild the materialized rows as the newest state.shown entries, so revealOlder's
// index math holds again. A row this pushes out of the window returns in its sorted
// place on a later reveal. Bottom-anchored because the newest rows stay put; server
// notices are not rows and stay at the end of the feed.
/**
 * @param {HTMLElement} $feed
 * @param {WindowState} state
 * @param {HTMLElement} sentinel
 */
function rebuildWindow($feed, state, sentinel) {
  clearJitter();
  const { entries, shown, channelId } = state;
  const { frag } = buildRows(entries.slice(entries.length - shown), channelId);
  keepFromBottom($feed, () => {
    $feed.querySelectorAll('.feed-row, .feed-day').forEach((el) => el.remove());
    $feed.insertBefore(frag, sentinel.nextSibling);
    layoutAllRows($feed);
  });
  announceRelayout($feed);
}

// No older rows can appear: stop observing the top sentinel, remove it and say so.
/**
 * @param {HTMLElement} $feed
 * @param {WindowState} state
 * @param {HTMLElement} sentinel
 */
function dropSentinel($feed, state, sentinel) {
  state.io?.disconnect();
  sentinel.remove();
  $feed.dispatchEvent(new CustomEvent('feed:end'));
}
