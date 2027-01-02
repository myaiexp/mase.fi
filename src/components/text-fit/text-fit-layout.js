// Pure text-layout algorithms for <base-text-fit> — justify, truncate, and
// optimal-wrap over a pretext `prepared` object. No DOM or element state; the
// custom element in text-fit.js imports these and owns lifecycle/rendering.
// All three take `maxLines` as a whole number, where 0 means no limit.

/** @import { LayoutLine, PreparedTextWithSegments } from '@chenglou/pretext' */
/** @typedef {PreparedTextWithSegments & { _font?: string }} Prepared A prepared text with the font stashed by doPrepare. */
/** @typedef {{ text: string, wordSpacing?: number }} JustifiedLine */

import { measureLineStats, materializeLineRange, walkLineRanges, measureNaturalWidth, prepareWithSegments } from '@chenglou/pretext';

export const DEFAULT_FONT = '13px monospace';

const ELLIPSIS = '…';

// How many spaces' width justifying may add to each gap of a line. Past that the holes read
// worse than a ragged edge: a narrow column has few gaps to share the slack of a long word.
const MAX_ADDED_SPACES = 2;

// Prepare `text` at `font`, stashing the font on the result so downstream
// re-measurement (truncateLastLine) can reprepare slices at the same font.
/**
 * @param {string} text
 * @param {string} font
 * @returns {Prepared}
 */
export function doPrepare(text, font) {
  const result = /** @type {Prepared} */ (prepareWithSegments(text, font));
  result._font = font;
  return result;
}

/** @param {Prepared} prepared */
function getFont(prepared) {
  return prepared._font || DEFAULT_FONT;
}

// The whole text, unwrapped. Empty text has no lines, so each caller returns early on it.
/** @param {Prepared} prepared */
function fullTextOf(prepared) {
  return prepared.segments.join('');
}

// Built on first use: most texts are never cut.
/** @type {Intl.Segmenter | undefined} */
let graphemes;

// The characters of `text`, a combined one whole. Without Intl.Segmenter (Firefox before
// 125) these are code points, which can split a combined emoji but never one surrogate pair.
/** @param {string} text */
function splitCharacters(text) {
  if (!Intl.Segmenter) return Array.from(text);
  graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return Array.from(graphemes.segment(text), (g) => g.segment);
}

// Cuts between graphemes: a code-unit cut can halve an emoji, and the lone
// surrogate left behind paints as a replacement glyph.
/**
 * @param {string} lineText
 * @param {number} maxWidth
 * @param {string} font
 */
function truncateLastLine(lineText, maxWidth, font) {
  const availWidth = maxWidth - measureNaturalWidth(doPrepare(ELLIPSIS, font));

  if (availWidth <= 0) return ELLIPSIS;

  // ends[j] is where the prefix of j graphemes stops. Its trimmed width is
  // monotonic non-decreasing in j, so binary search for the largest fitting
  // prefix in O(log N) measurements. j = 0 (the empty string, width 0) always
  // fits, so `best` is never left unset.
  const ends = [0];
  for (const char of splitCharacters(lineText)) ends.push(ends[ends.length - 1] + char.length);
  let lo = 0;
  let hi = ends.length - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const candidate = lineText.slice(0, ends[mid]).trimEnd();
    const candidateWidth = measureNaturalWidth(doPrepare(candidate, font));
    if (candidateWidth <= availWidth) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return lineText.slice(0, ends[best]).trimEnd() + ELLIPSIS;
}

// Wrap `prepared` at `width`, keeping at most `maxLines` lines. When that drops lines, the
// last one kept is cut to end in an ellipsis; its `width` stays that of the uncut line.
/**
 * @param {Prepared} prepared
 * @param {number} width
 * @param {number} maxLines
 * @returns {LayoutLine[]}
 */
function wrapLines(prepared, width, maxLines) {
  /** @type {LayoutLine[]} */
  const lines = [];
  const lineCount = walkLineRanges(prepared, width, (range) => {
    if (maxLines === 0 || lines.length < maxLines) lines.push(materializeLineRange(prepared, range));
  });
  if (lineCount > lines.length) {
    const last = lines[lines.length - 1];
    last.text = truncateLastLine(last.text, width, getFont(prepared));
  }
  return lines;
}

/** @param {LayoutLine[]} lines */
function joinLines(lines) {
  return lines.map((line) => line.text).join('\n');
}

// Width of one space. Measured between letters, as a trailing space has no paint width.
/** @param {string} font */
function spaceWidth(font) {
  return measureNaturalWidth(doPrepare('n n', font)) - measureNaturalWidth(doPrepare('nn', font));
}

// Break text into justified lines: non-last lines get a `wordSpacing` (px) that
// stretches them to maxWidth, unless that takes more than MAX_ADDED_SPACES a gap;
// the last line is left-aligned (wrapLines cuts it when the text overflows maxLines).
/**
 * @param {Prepared} prepared
 * @param {number} maxWidth
 * @param {number} maxLines
 * @returns {JustifiedLine[]}
 */
export function justifyLines(prepared, maxWidth, maxLines) {
  if (!fullTextOf(prepared)) return [];

  const lines = wrapLines(prepared, maxWidth, maxLines);
  const maxSpacing = MAX_ADDED_SPACES * spaceWidth(getFont(prepared));

  return lines.map(({ text, width }, i) => {
    if (i === lines.length - 1) return { text };
    // The space the line broke at is still in `text`, but it collapses when
    // painted and `width` excludes it, so it takes no share of the slack.
    const spaceCount = (text.trimEnd().match(/ /g) || []).length;
    const wordSpacing = spaceCount > 0 ? (maxWidth - width) / spaceCount : 0;
    return wordSpacing > 0 && wordSpacing <= maxSpacing ? { text, wordSpacing } : { text };
  });
}

// Truncate to at most `maxLines` lines at `maxWidth`, appending an ellipsis to
// the last line when the text overflows.
/**
 * @param {Prepared} prepared
 * @param {number} maxWidth
 * @param {number} maxLines
 */
export function truncate(prepared, maxWidth, maxLines) {
  const fullText = fullTextOf(prepared);
  if (!fullText) return '';

  if (maxLines === 0 || measureLineStats(prepared, maxWidth).lineCount <= maxLines) return fullText;

  return joinLines(wrapLines(prepared, maxWidth, maxLines));
}

// Wrap text to minimize ragged width. When it fits within maxLines, binary-
// search the narrowest width that needs no more lines than maxWidth does
// (balanced lines; aiming for maxLines would split words that fit). When it
// exceeds maxLines, wrap at maxWidth and end the last kept line with an ellipsis.
/**
 * @param {Prepared} prepared
 * @param {number} maxWidth
 * @param {number} maxLines
 */
export function wrapOptimal(prepared, maxWidth, maxLines) {
  if (!fullTextOf(prepared)) return '';

  const stats = measureLineStats(prepared, maxWidth);

  // If text fits within maxLines at maxWidth, do balanced-width binary search
  if (maxLines > 0 && stats.lineCount <= maxLines) {
    let lo = 1, hi = maxWidth;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const midStats = measureLineStats(prepared, mid);
      if (midStats.lineCount <= stats.lineCount) hi = mid;
      else lo = mid + 1;
    }
    return joinLines(wrapLines(prepared, lo, 0));
  }

  // No limit, or more lines than it allows
  return joinLines(wrapLines(prepared, maxWidth, maxLines));
}
