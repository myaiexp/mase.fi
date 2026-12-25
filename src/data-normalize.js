// Raw updates.json entry → UI entry shape, shared by the hot and archive loaders
/** @import { Entry, Project, RawEntry, RawProject } from './types.js' */
import { normalizeDate } from './dates.js';

// Row guards for raw updates.json data: a row that fails one is skipped, so one
// bad row written by a script cannot throw inside normalization and empty the
// whole feed. An entry's project is optional but must be a string when present.
/** @param {unknown} e @returns {e is RawEntry} */
export function isRawEntry(e) {
  return !!e && typeof e === 'object' && (!('project' in e) || e.project == null || typeof e.project === 'string');
}

// A project without a string channel has nowhere to render, so it is skipped too.
/** @param {unknown} p @returns {p is RawProject} */
export function isRawProject(p) {
  return !!p && typeof p === 'object' && 'channel' in p && typeof p.channel === 'string';
}

/**
 * A project's routing slug: a non-empty string `slug`, otherwise `channel`,
 * lowercased. The primary key buildRefToChannel files the project under; an
 * entry's project ref may equally be the channel alias, so never compare a ref
 * to this directly — resolve the ref through buildRefToChannel.
 * @param {Pick<RawProject, 'slug' | 'channel'>} p
 * @returns {string}
 */
export function projectSlug(p) {
  // A truthy non-string slug (1, true) must not win `||`: the typeof check
  // would then return '' and buildRefToChannel would drop the project, so
  // its entries miss the channel and fall through to the category route.
  const slug = typeof p.slug === 'string' ? p.slug : '';
  const raw = slug || p.channel;
  return typeof raw === 'string' ? raw.toLowerCase() : '';
}

/**
 * The lookup key for a raw `project` reference (an entry's `project`, or a
 * stats key that counts entries by it): lowercased, '' when absent. A ref is
 * whatever the writer stamped — a project's slug or its channel name — and
 * resolves to a channel through buildRefToChannel.
 * @param {string | null | undefined} project
 * @returns {string}
 */
export function projectRefKey(project) {
  return (project || '').toLowerCase();
}

/** Build the project-ref → channel lookup over (raw or normalized) projects.
 *  Each project's slug (projectSlug) is its primary key. When channel differs, it is a second key,
 *  unless some project's slug already owns that string — the slug owner wins
 *  and the alias is skipped rather than stealing the other channel.
 *  @param {Pick<RawProject, 'slug' | 'channel'>[] | null | undefined} projects
 *  @returns {Map<string, string>} */
export function buildRefToChannel(projects) {
  /** @type {Map<string, string>} */
  const refToChannel = new Map();
  const list = projects || [];
  for (const p of list) {
    const slug = projectSlug(p);
    if (slug) refToChannel.set(slug, p.channel);
  }
  for (const p of list) {
    const channelKey = typeof p.channel === 'string' ? p.channel.toLowerCase() : '';
    if (channelKey && !refToChannel.has(channelKey)) {
      refToChannel.set(channelKey, p.channel);
    }
  }
  return refToChannel;
}

/**
 * How many entries a row counts as in totals, heat and sparklines: a count row
 * stands for that many commits, every other row for one.
 * @param {Pick<Entry, 'count'>} e
 * @returns {number}
 */
export function rowWeight(e) {
  return e.count ?? 1;
}

/** A usable `count` on a log row, else undefined. @param {RawEntry} e @returns {number | undefined} */
function commitCount(e) {
  const n = e.count;
  return e.category === 'log' && typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * Pick a nick for an entry based on category.
 * - log → 'git' (commit firehose)
 * - anything else with a project → the project ref: #home reads as a
 *   per-project standup (each project "speaks" its own colour-coded line; nick
 *   colours are name-hashed), and a project channel's daily summaries and
 *   feature entries all speak as that project.
 * - project-less → 'mase'.
 * @param {string | undefined} category
 * @param {string | undefined} ref
 * @returns {string}
 */
export function pickNick(category, ref) {
  if (category === 'log') return 'git';
  return ref || 'mase';
}

/**
 * Normalize one raw entry into the UI shape:
 *   - projectRef:     the raw `project` lowercased (projectRefKey) — the slug
 *                     or channel alias the writer stamped, not necessarily the
 *                     project's `slug`
 *   - projectChannel: the channel that ref resolves to, or undefined — the
 *                     target of the feed's clickable #project chip
 *   - channel:        where the row routes — projectChannel, else the category
 *                     fallback (daily→home, log→activity)
 * plus the normalized date, a nick and seq (the row's index in its source
 * file, which compareEntries uses to order same-day rows). Returns null for an unroutable entry (no
 * mapped project and no category fallback). This is the only place the entry
 * shape is built — the hot path and the archive merge both call it, so archived
 * rows can't drift.
 * @param {RawEntry} e
 * @param {Map<string, string>} refToChannel
 * @param {number} seq
 * @returns {Entry | null}
 */
export function normalizeEntry(e, refToChannel, seq) {
  const ref = projectRefKey(e.project);
  const projectChannel = refToChannel.get(ref);
  const channel = projectChannel
    || (e.category === 'daily' ? 'home' : e.category === 'log' ? 'activity' : null);
  if (!channel) return null;
  const count = commitCount(e);
  return {
    channel,
    category: e.category,
    date: normalizeDate(e.date),
    nick: pickNick(e.category, ref),
    text: e.text || e.summary || '',
    projectRef: ref || undefined,
    projectChannel,
    seq,
    ...(count === undefined ? {} : { count }),
  };
}
