// Feed order for normalized entries: date, then the writers' prepend order
/** @import { Entry } from './types.js' */

// Writers stamp a bare day, so every row of one day carries the same date and
// the tie needs a rule. Commit and feature rows are prepended one at a time
// (newest first in the file), so a lower seq is newer. A day's summary is
// prepended as one block in reading order, so its lines keep ascending seq, and
// it is written after the day's activity, so it sorts after that day's other rows.
// Each branch compares seq the same way for every pair it sees, which keeps the
// comparator transitive across mixed categories.
/** @param {Entry} e @returns {number} */
const rank = (e) => (e.category === 'daily' ? 1 : 0);

/**
 * Ascending feed order (oldest first): date, then non-daily before daily, then
 * seq — descending for non-daily rows, ascending for daily lines. The one
 * comparator for every sort of data.entries and for logStats' first/last.
 * @param {Entry} a
 * @param {Entry} b
 * @returns {number}
 */
export function compareEntries(a, b) {
  // Code-unit order: dates are normalized YYYY-MM-DDTHH:MM strings.
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  return ra === 1 ? a.seq - b.seq : b.seq - a.seq;
}
