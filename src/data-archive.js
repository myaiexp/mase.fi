// Lazy-load archived log entries into an already-normalized data object
/** @import { AppData, Entry, RawEntry } from './types.js' */
import { buildRefToChannel, isRawEntry, normalizeEntry } from './data-normalize.js';
import { fetchFeedJson } from './fetch-json.js';
import { compareEntries } from './entry-order.js';

const ARCHIVE_URL = '/updates-archive.json';

// One fetch per data object at a time: a re-render of #activity while a load is
// in flight joins it instead of starting a second fetch.
/** @type {WeakMap<AppData, Promise<AppData>>} */
const inflight = new WeakMap();

/** @param {Entry} e */
const entryKey = (e) => `${e.date}\0${e.projectRef || ''}\0${e.text}`;

// The archive holds only logs, but a stray non-log row must not merge — it would
// surface in #home or a project channel. Malformed rows (isRawEntry) are dropped
// so one bad row cannot fail the whole merge.
// seq starts past every hot row's: a larger seq sorts a log earlier within its
// day, so on a day split across both files the archived rows stay above the hot
// ones. The archive's own order carries no intra-day meaning — the compact
// re-sorts it by unique_by(log_key) — and nothing here can recover it.
/**
 * @param {unknown[]} rawEntries
 * @param {Map<string, string>} refToChannel
 * @param {number} seqBase
 * @returns {Entry[]}
 */
function normalizeArchivedLogs(rawEntries, refToChannel, seqBase) {
  // A log row always routes (category fallback → activity), so normalizeEntry never returns null here.
  return /** @type {Entry[]} */ (rawEntries
    .filter((e) => isRawEntry(e) && e.category === 'log')
    .map((e, i) => normalizeEntry(/** @type {RawEntry} */ (e), refToChannel, seqBase + i)));
}

/** One past the largest seq in memory (0 when empty). @param {Entry[]} entries */
function nextSeq(entries) {
  let max = -1;
  for (const e of entries) if (e.seq > max) max = e.seq;
  return max + 1;
}

/** @param {AppData} data @returns {Promise<AppData>} */
async function fetchAndMerge(data) {
  try {
    const raw = /** @type {{ entries?: unknown } | null} */ (await fetchFeedJson(ARCHIVE_URL));
    // A payload without an entries array is a failure, not an empty merge:
    // marking it loaded would drop stats.archivedLogs from the totals.
    if (!Array.isArray(raw?.entries)) throw new Error(ARCHIVE_URL + ' has no entries array');
    const archived = normalizeArchivedLogs(/** @type {unknown[]} */ (raw.entries), buildRefToChannel(data.projects), nextSeq(data.entries));
    const seen = new Set(data.entries.map(entryKey));
    const extra = archived.filter((e) => !seen.has(entryKey(e)));
    if (extra.length) {
      data.entries = data.entries.concat(extra).sort(compareEntries);
    }
    data.archiveLoaded = true;
    data.archiveFailed = false;
  } catch (err) {
    console.warn('loadArchive: failed to load ' + ARCHIVE_URL + '; totals stay on stats.archivedLogs', err);
    data.archiveFailed = true;
  }
  return data;
}

/**
 * Fetch /updates-archive.json and merge its logs into data.entries in place.
 * Never rejects. data.archiveLoaded means "the archive rows are in data.entries":
 * it is set only after a successful merge, because logStats reads it to stop
 * adding stats.archivedLogs to the in-memory commits. A failed load warns, sets
 * data.archiveFailed (the feed says so in the pane) and leaves archiveLoaded
 * false, so the all-history totals stay intact; whether to try again is the
 * caller's call (the feed asks once per render).
 * No-op when there is no archive or it was already merged.
 * @param {AppData} data
 * @returns {Promise<AppData>}
 */
export function loadArchive(data) {
  if (!data.hasArchive || data.archiveLoaded) return Promise.resolve(data);
  let pending = inflight.get(data);
  if (!pending) {
    pending = fetchAndMerge(data).finally(() => inflight.delete(data));
    inflight.set(data, pending);
  }
  return pending;
}
