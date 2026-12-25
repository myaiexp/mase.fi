// All-history commit and update aggregates behind the pinned cards
/** @import { AppData, Entry, Project } from './types.js' */
import { dayOf, entryNow, parseEntryDate, utcDayStart } from './dates.js';
import { buildRefToChannel, projectRefKey, rowWeight } from './data-normalize.js';
import { compareEntries } from './entry-order.js';

/**
 * Single-pass aggregate for the pinned cards. A log row can stand for many
 * commits (rowWeight), so log figures here are commits, never rows; the topic
 * bar's "msgs" is the row count. Walks data.entries once:
 *   - counts:       rows per non-log category; `log` is totalCommits
 *   - totalCommits: all-history commit count (allHistoryCommits below)
 *   - totalUpdates: non-log rows (daily, feature). They are never archived, so
 *                   the in-memory count is all of them
 *   - buckets:      last-`days` per-day commit counts, oldest first (finite,
 *                   in-range dates only) — the #home heatstrip and the #activity rate
 *   - first / last: oldest / newest in-memory `log` entry by compareEntries (the
 *                   feed's order, so last is the #activity bottom row), or null
 *   - logRange:     all-history { from, to } log days, or null (logRange below)
 * Buckets are keyed by the entry stamp's calendar day (parseEntryDate → utcDayStart),
 * the day the feed's separators show, counted back from the writers' "today"
 * (entryNow) so an entry stamped on a Helsinki day that UTC has not reached yet
 * still lands in the last bucket. The finite-date guard is a nested branch (not
 * `continue`) so a malformed date still counts toward totalCommits and the
 * first/last comparison — only the day bucket needs a parseable date.
 * @param {AppData} data
 * @param {number} [days]
 */
export function logStats(data, days = 28) {
  /** @type {number[]} */
  const buckets = new Array(days).fill(0);
  const today = utcDayStart(new Date(entryNow()));
  /** @type {Record<string, number>} */
  const counts = {};
  let inMemoryCommits = 0;
  /** @type {Entry | null} */
  let first = null;
  /** @type {Entry | null} */
  let last = null;
  for (const e of data.entries) {
    if (e.category !== 'log') {
      const cat = String(e.category);
      counts[cat] = (counts[cat] || 0) + 1;
      continue;
    }
    inMemoryCommits += rowWeight(e);
    const d = parseEntryDate(e.date);
    if (Number.isFinite(d.getTime())) {
      // Whole days between the entry and today; the index counts back from the
      // newest (last) bucket. Both ends snap to midnight on the UTC-labelled axis,
      // so the difference is an exact day count with no DST drift.
      const idx = days - 1 - Math.round((today - utcDayStart(d)) / 86400000);
      if (idx >= 0 && idx < days) buckets[idx] += rowWeight(e);
    }
    if (!first || compareEntries(e, first) < 0) first = e;
    if (!last || compareEntries(e, last) > 0) last = e;
  }
  const totalUpdates = Object.values(counts).reduce((a, b) => a + b, 0);
  const totalCommits = allHistoryCommits(data, inMemoryCommits);
  counts.log = totalCommits;
  return { counts, totalCommits, totalUpdates, buckets, first, last, logRange: logRange(data, first, last) };
}

// All-history commit count.
//   - archive merged: every log row is in memory, so inMemoryCommits is the total
//   - archivedLogs present: the compact's count of archived commits plus those of the
//     hot rows, which stays live while deploys prepend logs between nightly compacts
//   - neither: a compact from before archivedLogs existed, so its totalCommits
//     snapshot; else inMemoryCommits (an uncompacted file holds every row)
/** @param {AppData} data @param {number} inMemoryCommits @returns {number} */
function allHistoryCommits(data, inMemoryCommits) {
  if (data.archiveLoaded) return inMemoryCommits;
  if (Number.isFinite(data.stats.archivedLogs)) return /** @type {number} */ (data.stats.archivedLogs) + inMemoryCommits;
  if (Number.isFinite(data.stats.totalCommits)) return /** @type {number} */ (data.stats.totalCommits);
  return inMemoryCommits;
}

/** A present, non-empty day string (the truthiness filter logRange keeps).
 *  @param {string | null | undefined} s @returns {s is string} */
const isDay = (s) => !!s;

// All-history first → last log day. The compact-time logFirst/logLast cover the
// archive but go stale as deploys prepend logs, and memory holds only the hot
// window until the archive merges, so each end takes the wider of the two.
// YYYY-MM-DD strings order lexically.
/**
 * @param {AppData} data @param {Entry | null} first @param {Entry | null} last
 * @returns {{ from: string, to: string } | null}
 */
function logRange(data, first, last) {
  const froms = [data.stats.logFirst, first && dayOf(first.date)].filter(isDay);
  const tos = [data.stats.logLast, last && dayOf(last.date)].filter(isDay);
  if (!froms.length || !tos.length) return null;
  return { from: froms.sort()[0], to: tos.sort()[tos.length - 1] };
}

/**
 * All-history commit count for one project channel, by the same cut rule as
 * allHistoryCommits: the commits of the channel's log rows in memory, plus
 * archivedByProject's compact-time count of archived commits when the archive is
 * not merged. A compact from before archivedByProject existed falls back to its
 * commitsByProject snapshot of all commits. Both maps are keyed by raw
 * entry.project refs, so a key counts for the project it resolves to through
 * buildRefToChannel — the routing normalizeEntry gives the same rows once they
 * load — and every key that resolves here is summed (a slug-stamped and an
 * alias-stamped key are distinct rows).
 * @param {Project} project
 * @param {AppData} data
 * @returns {number}
 */
export function commitsForProject(project, data) {
  const inMemory = data.entries
    .filter((e) => e.channel === project.channel && e.category === 'log')
    .reduce((sum, e) => sum + rowWeight(e), 0);
  if (data.archiveLoaded) return inMemory;
  const refToChannel = buildRefToChannel(data.projects);
  /** @param {Record<string, number> | undefined} counts @returns {number | undefined} */
  const routedCount = (counts) => {
    if (!counts) return undefined;
    let total;
    for (const [ref, n] of Object.entries(counts)) {
      if (Number.isFinite(n) && refToChannel.get(projectRefKey(ref)) === project.channel) total = (total || 0) + n;
    }
    return total;
  };
  const archived = data.stats.archivedByProject;
  if (archived) return inMemory + (routedCount(archived) || 0);
  return routedCount(data.stats.commitsByProject) ?? inMemory;
}
