// Feed-row line layout: breaks each row's text and project chip into line spans with pretext, at the row's own .msg width
import {
  prepareRichInline,
  walkRichInlineLineRanges,
  layoutNextRichInlineLineRange,
  materializeRichInlineLineRange,
} from '@chenglou/pretext/rich-inline';
import { chipLabel } from './feed-rows.js';

/** @import { PreparedRichInline, RichInlineItem, RichInlineFragment, RichInlineLineRange } from '@chenglou/pretext/rich-inline' */

// 4px gap after the project chip; matches `.feed-row .proj-pill { margin-right: 4px }`.
const CHIP_GAP_PX = 4;

// Build fragment items for one row from the dataset attrs we stash at render time.
// `kind` is ours, not pretext's: it tells renderFragment which item is the chip.
/**
 * @param {HTMLElement} row
 * @param {string} font
 * @returns {(RichInlineItem & { kind?: string })[]}
 */
function buildItems(row, font) {
  /** @type {(RichInlineItem & { kind?: string })[]} */
  const items = [];
  const text = row.dataset.raw || '';
  const chip = chipLabel(row);

  if (chip) {
    items.push({ kind: 'chip', text: chip, font, break: 'never', extraWidth: CHIP_GAP_PX });
  }
  items.push({ text, font });
  return items;
}

// The lines of a row. pretext wraps a word that does not fit after a chip only when
// whitespace separates the two; ours have a CSS margin instead, so it would fill the
// rest of the chip's line with part of the first word. That line gets the chip alone.
/**
 * @param {PreparedRichInline} prepared
 * @param {number} width
 * @returns {RichInlineLineRange[]}
 */
function lineRanges(prepared, width) {
  /** @type {RichInlineLineRange[]} */
  const ranges = [];
  walkRichInlineLineRanges(prepared, width, (range) => { ranges.push(range); });
  // Two fragments on one line are always the chip and the start of the text.
  const [chip, body] = ranges[0]?.fragments ?? [];
  const splitsFirstWord = body && body.end.segmentIndex === 0 && body.end.graphemeIndex > 0;
  if (!splitsFirstWord) return ranges;

  let cursor = { itemIndex: body.itemIndex, segmentIndex: 0, graphemeIndex: 0 };
  const rewrapped = [{ fragments: [chip], width: chip.occupiedWidth, end: cursor }];
  for (let next; (next = layoutNextRichInlineLineRange(prepared, width, cursor)); cursor = next.end) {
    rewrapped.push(next);
  }
  return rewrapped;
}

// Render one fragment of a laid-out line into a child span/text-node tree.
// `frag.gapBefore` carries inter-item whitespace pretext normalized out of
// item text (e.g. the space after the project chip), so we materialize it as margin-left.
/**
 * @param {HTMLElement} parent
 * @param {RichInlineFragment} frag
 * @param {{ kind?: string }[]} items
 * @param {string | null} chipTarget
 */
function renderFragment(parent, frag, items, chipTarget) {
  const item = items[frag.itemIndex];
  /** @type {HTMLElement} */
  let el;
  if (item.kind === 'chip') {
    el = document.createElement('span');
    el.className = 'proj-pill';
    el.textContent = frag.text;
    if (chipTarget) el.dataset.targetChannel = chipTarget;
  } else if (frag.gapBefore > 0) {
    el = document.createElement('span');
    el.textContent = frag.text;
  } else {
    // Plain body fragment with no leading gap — render as a bare text node so
    // search's TreeWalker walks it without any wrapper noise.
    parent.appendChild(document.createTextNode(frag.text));
    return;
  }
  if (frag.gapBefore > 0) el.style.marginLeft = `${frag.gapBefore}px`;
  parent.appendChild(el);
}

// DOM fallback when pretext can't be invoked yet (zero width, layout failure).
/**
 * @param {Element} msg
 * @param {HTMLElement} row
 */
function renderFallback(msg, row) {
  msg.textContent = '';
  const chip = chipLabel(row);
  if (chip) {
    const pill = document.createElement('span');
    pill.className = 'proj-pill';
    pill.textContent = chip;
    if (row.dataset.targetChannel) pill.dataset.targetChannel = row.dataset.targetChannel;
    msg.appendChild(pill);
  }
  msg.appendChild(document.createTextNode(row.dataset.raw || ''));
}

/** Lay out one row's .msg using pretext rich-inline at the given width.
 *  Re-renders into a flat list of <span class="line"> elements. */
/**
 * @param {HTMLElement} row
 * @param {number} msgWidth
 * @param {string} font
 */
export function layoutRowAtWidth(row, msgWidth, font) {
  const msg = row.querySelector('.msg');
  if (!msg) return;
  const items = buildItems(row, font);
  if (!items.some(i => i.text)) {
    msg.textContent = '';
    return;
  }
  if (!(msgWidth > 0)) {
    renderFallback(msg, row);
    return;
  }

  let prepared;
  try {
    prepared = prepareRichInline(items);
  } catch {
    renderFallback(msg, row);
    return;
  }

  const chipTarget = row.dataset.targetChannel || null;
  const frag = document.createDocumentFragment();
  for (const range of lineRanges(prepared, msgWidth)) {
    const line = materializeRichInlineLineRange(prepared, range);
    const lineEl = document.createElement('span');
    lineEl.className = 'line';
    for (const f of line.fragments) renderFragment(lineEl, f, items, chipTarget);
    frag.appendChild(lineEl);
  }
  msg.replaceChildren(frag);
}

// The CSS font shorthand to feed pretext. Every .msg in the feed has the same font.
/** @param {Element} msg */
function msgFont(msg) {
  const cs = getComputedStyle(msg);
  return cs.font || `${cs.fontWeight || ''} ${cs.fontSize || ''} ${cs.fontFamily || ''}`.trim();
}

/** Lay out one row at its own .msg width. Unlike layoutMeasurableRows this never skips:
 *  with no measurable width the row gets layoutRowAtWidth's plain fallback, so a caller
 *  that overwrote .msg always gets real content back. */
/** @param {HTMLElement} row */
export function layoutRowOrFallback(row) {
  const msg = row.querySelector('.msg');
  if (msg) layoutRowAtWidth(row, msg.getBoundingClientRect().width, msgFont(msg));
}

/** Lay out `rows`, each at its own .msg width: every .feed-row is a separate grid,
 *  so its nick's length decides how much is left for .msg. All widths are read before
 *  any row is written, so the batch costs one reflow. A row with no measurable width
 *  (hidden feed) is left as it is. */
/** @param {Iterable<HTMLElement>} rows */
export function layoutMeasurableRows(rows) {
  /** @type {{ row: HTMLElement, width: number }[]} */
  const measured = [];
  let font = '';
  for (const row of rows) {
    const msg = row.querySelector('.msg');
    if (!msg) continue;
    font ||= msgFont(msg);
    measured.push({ row, width: msg.getBoundingClientRect().width });
  }
  for (const { row, width } of measured) if (width > 0) layoutRowAtWidth(row, width, font);
}

/** Lay out every .feed-row currently in the feed. */
/** @param {Element} feedEl */
export function layoutAllRows(feedEl) {
  layoutMeasurableRows(/** @type {NodeListOf<HTMLElement>} */ (feedEl.querySelectorAll('.feed-row')));
}
