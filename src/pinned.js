// Pinned hero card renderers — one per channel kind
import { LOGO, PROJECT_ART, sparkbar } from './ascii.js';
import { logStats, commitsForProject } from './log-stats.js';
import { dayOf, timeOf } from './dates.js';
import { mountBeam, unmountBeam } from './beam.js';
import { escapeHtml } from './html.js';
/** @import { AppData, Project, ProjectLink } from './types.js' */
/** @typedef {[string, string, string?]} PinRow */

// heat → status business rule. Single source for the >0.6 / >0.3 breakpoints so
// the desktop hero card and the mobile hero line can't silently diverge.
/** @param {number} heat */
function heatStatus(heat) {
  if (heat > 0.6) return { cardBadge: '● shipping', cardLine: 'actively shipping', mobileLabel: 'shipping' };
  if (heat > 0.3) return { cardBadge: '● steady', cardLine: 'steady', mobileLabel: 'steady' };
  return { cardBadge: '○ idle', cardLine: 'idle', mobileLabel: 'idle' };
}

// "try demo" anchor when this channel has a published demo (demos/<channel>/).
// Single source for the /demos/ URL shape. `demos` is the canonical always-present
// slug list from fetchData (never undefined). Returns '' when there's no demo;
// `arrow` appends the → glyph (desktop card only).
/**
 * @param {string} channel
 * @param {string[]} demos
 * @param {{arrow?: boolean}} [opts]
 */
function demoLinkHtml(channel, demos, { arrow = false } = {}) {
  if (!demos.includes(channel)) return '';
  return '<a class="demo-link" href="/demos/' + escapeHtml(channel) + '/">try demo' +
    (arrow ? ' →' : '') + '</a>';
}

// One {label, href} link as an anchor — the card's links row and the hero line
// both render project and home links through it.
/** @param {ProjectLink} l */
function linkHtml(l) {
  return '<a href="' + escapeHtml(l.href) + '">' + escapeHtml(l.label) + '</a>';
}

// #home's quick links, shown on the desktop card and the mobile hero line.
const HOME_LINKS = [
  { label: 'activity', href: '#/activity' },
  { label: 'github', href: 'https://github.com/myaiexp' },
];

// The project behind a channel id, or undefined for home/activity/unknown ids.
/**
 * @param {string} id
 * @param {AppData} data
 */
function projectFor(id, data) {
  return data.projects.find(p => p.channel === id);
}

/**
 * @param {Array<[string, string]>} meta
 * @param {string} [right]
 */
export function cardHead(meta, right) {
  const chips = meta
    .map(([k, v]) => '<span class="ch-meta"><i>' + escapeHtml(k) + '</i><b>' + escapeHtml(v) + '</b></span>')
    .join('');
  return '<div class="card-head">' + chips +
    '<span class="spacer"></span>' +
    '<span class="right">' + escapeHtml(right || '') + '</span>' +
    '</div>';
}

// Shared pinned-card skeleton. `rows` are [dt, ddHtml, ddClass?] — ddHtml is
// already escaped at the call site; ddClass is required for CSS that targets
// `dd.accent` / `dd.links` (colour + flex gap), not a descendant.
/**
 * @param {{meta: Array<[string, string]>, right: string, art: string, tagline: string, rows: PinRow[]}} card
 */
function pinCard({ meta, right, art, tagline, rows }) {
  const dl = rows.map(([dt, ddHtml, ddClass]) => {
    const cls = ddClass ? ' class="' + escapeHtml(ddClass) + '"' : '';
    return '<dt>' + escapeHtml(dt) + '</dt><dd' + cls + '>' + ddHtml + '</dd>';
  }).join('');
  return '<div class="card">' +
    cardHead(meta, right) +
    '<div class="card-body pin-grid">' +
    '<pre class="ascii">' + escapeHtml(art) + '</pre>' +
    '<div>' +
    '<p class="pin-tagline">' + tagline + '</p>' +
    '<dl class="pin-meta">' + dl + '</dl>' +
    '</div></div></div>';
}

/** @param {AppData} data */
function pinnedHome(data) {
  const { totalCommits, buckets, last, logRange } = logStats(data, 28);
  // The channel's age is when its log starts (YYYY-MM of the #activity range).
  const since = logRange ? logRange.from.slice(0, 7) : '—';
  const maxV = Math.max(1, ...buckets);
  const spark = sparkbar(buckets, maxV);
  // Every dynamic value (date slices + project) is escapeHtml'd; the accent span
  // is a static wrapper.
  const lastStr = last
    ? `${escapeHtml(dayOf(last.date))} \xb7 ${escapeHtml(timeOf(last.date))} \xb7 <span class="accent">${escapeHtml(last.projectRef || '—')}</span>`
    : '—';
  return pinCard({
    meta: [['modes', '+ntr'], ['users', '1'], ['since', since]],
    // A failed /updates.json load renders this card from empty data; the feed
    // says why, and the badge must not claim the log is live.
    right: data.loadFailed ? '○ offline' : '● live',
    art: LOGO,
    tagline: '<b>mase</b> — software, in progress. this is the always-on log: what i shipped, what i broke, what i thought was worth writing down.',
    rows: [
      ['projects', data.projects.length + ' active', 'accent'],
      ['commits', totalCommits + ' \xb7 ' + spark],
      ['last push', lastStr],
      ['links', HOME_LINKS.map(linkHtml).join(''), 'links'],
    ],
  });
}

/**
 * @param {Project} p
 * @param {AppData} data
 */
function pinnedProject(p, data) {
  const art = /** @type {Record<string, string>} */ (PROJECT_ART)[p.channel] || '';
  const commits = commitsForProject(p, data);
  const status = heatStatus(p.heat);
  const demoLink = demoLinkHtml(p.channel, data.demos, { arrow: true });
  const linksHtml = demoLink + p.links.map(linkHtml).join('');
  return pinCard({
    meta: [['heat', (p.heat * 100 | 0) + '%'], ['commits', String(commits)]],
    right: status.cardBadge,
    art,
    tagline: escapeHtml(p.description || p.name || p.channel),
    rows: [
      ['activity', commits + ' commits \xb7 heat ' + (p.heat * 100 | 0) + '%'],
      ['status', status.cardLine, 'accent'],
      ['links', linksHtml, 'links'],
    ],
  });
}

// The #activity stream art: one row per category (log in commits, the others in
// rows), bars decorative, the box widened to the widest count so the right border
// stays aligned.
/** @param {Record<string, number>} counts */
function streamArt(counts) {
  const rows = [['log', '▇▇▇▇▇▇▇▇▇'], ['feature', '▇▇▇'], ['daily', '▇▇▇▇▇']]
    .map(([cat, bar]) => [cat, bar, String(counts[cat] || 0)]);
  const w = Math.max(2, ...rows.map(([, , n]) => n.length));
  const inner = 24 + w; // '  ' + label(9) + bar(9) + '  ' + count + '  '
  return [
    '  ╭─ stream ' + '─'.repeat(inner - 9) + '╮',
    ...rows.map(([cat, bar, n]) => '  │  ' + cat.padEnd(9) + bar.padEnd(9) + '  ' + n.padStart(w) + '  │'),
    '  ╰' + '─'.repeat(inner) + '╯',
  ].join('\n');
}

/** @param {AppData} data */
function pinnedActivity(data) {
  const { counts, totalCommits, totalUpdates, buckets: recent, logRange } = logStats(data, 28);
  const range = logRange ? escapeHtml(logRange.from) + ' → ' + escapeHtml(logRange.to) : '—';
  // Real recent commit rate: average commits per ACTIVE day over the last 28
  // days (idle days excluded so the figure reflects "when I push, ~N/day" rather
  // than a calendar average diluted to near-zero). Recomputed every render — no
  // stale hardcoded constant. '—' when there's been no recent activity.
  const activeDays = recent.filter(n => n > 0).length;
  const rate = activeDays
    ? '~' + Math.round(recent.reduce((a, b) => a + b, 0) / activeDays) + '/day'
    : '—';
  return pinCard({
    meta: [['modes', '+mn'], ['source', 'deploy'], ['rate', rate]],
    right: 'live tail',
    art: streamArt(counts),
    tagline: 'every deploy logs its commits here: one line per commit for projects with a public repo, one line per day for the rest.',
    rows: [
      ['total', totalCommits + ' commits \xb7 ' + totalUpdates + ' updates', 'accent'],
      ['range', range],
      ['source', 'deploy → updates.json'],
    ],
  });
}

/**
 * Replace #hero-line content with a mobile-only quick-access row.
 * @param {string} id
 * @param {AppData} data
 */
export function renderHeroLine(id, data) {
  // activity and unmatched channels: empty string — CSS :empty hides the element
  /** @type {HTMLElement} */ (document.getElementById('hero-line')).innerHTML = heroLineHtml(id, data);
}

// The arrow, then the present parts joined by a · separator. '' when the channel
// has no hero line (activity, unmatched ids).
/**
 * @param {string} id
 * @param {AppData} data
 */
function heroLineHtml(id, data) {
  let parts;
  if (id === 'home') {
    parts = HOME_LINKS.map(linkHtml);
  } else {
    const project = projectFor(id, data);
    if (!project) return '';
    const link = project.links[0];
    parts = [
      demoLinkHtml(id, data.demos),
      link ? linkHtml(link) : '',
      '<span class="status">' + heatStatus(project.heat).mobileLabel + '</span>',
    ].filter(Boolean);
  }
  return '<span class="arr">→</span> ' + parts.join(' <span class="sep">\xb7</span> ');
}

/**
 * Replace #pinned content with the channel-appropriate card.
 * @param {string} id
 * @param {AppData} data
 */
export function renderPinned(id, data) {
  let html = '';
  if (id === 'home') html = pinnedHome(data);
  else if (id === 'activity') html = pinnedActivity(data);
  else {
    const project = projectFor(id, data);
    if (project) html = pinnedProject(project, data);
  }
  // html is built from escapeHtml-sanitized data; static markup only elsewhere
  const pinnedEl = /** @type {HTMLElement} */ (document.getElementById('pinned'));
  // Tear down the home-channel beam *before* replacing markup — mountBeam only
  // runs its previous cleanup on the next mount, which never happens if we
  // leave #home. Home remounts immediately after this.
  unmountBeam();
  pinnedEl.innerHTML = html;
  // Home channel only: instrument the LOGO <pre> with the pretext-measured
  // beam destruction effect. `mountBeam` no-ops on reduced-motion / hidden hosts
  // and self-cleans the previous mount via its activeCleanup tracking.
  if (id === 'home') {
    const asciiEl = /** @type {HTMLElement | null} */ (pinnedEl.querySelector('.ascii'));
    if (asciiEl) mountBeam(asciiEl, LOGO);
  }
}
