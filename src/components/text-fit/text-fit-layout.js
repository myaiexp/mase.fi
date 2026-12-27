// Pure text-layout algorithms for <base-text-fit> — justify, truncate, and
// optimal-wrap over a pretext `prepared` object. No DOM or element state; the
// custom element in text-fit.js imports these and owns lifecycle/rendering.
// All three take `maxLines` as a whole number, where 0 means no limit.

/** @import { LayoutCursor, PreparedTextWithSegments } from '@chenglou/pretext' */
/** @typedef {PreparedTextWithSegments & { _font?: string }} Prepared A prepared text with the font stashed by doPrepare. */
/** @typedef {{ text: string, wordSpacing?: number }} JustifiedLine */

import { measureLineStats, layoutNextLine, materializeLineRange, walkLineRanges, measureNaturalWidth, prepareWithSegments } from '@chenglou/pretext';

export const DEFAULT_FONT = '13px monospace';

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

// Full rendered text of a prepared object, or null when there's nothing to
// render (null prepared, no segments, or empty text). Callers map null to their
// own empty value — [] for justifyLines, '' for truncate/wrapOptimal — so the
// three empty-input guards live in one place instead of being copy-pasted.
/** @param {Prepared | null} prepared */
function fullTextOf(prepared) {
  if (!prepared) return null;
  const segments = prepared.segments;
  if (!segments || segments.length === 0) return null;
  const fullText = segments.join('');
  return fullText || null;
}

// Wrap `prepared` at `width`, returning each line's text as an array. Callers
// join with '\n' (single-render) or slice before joining (overflow truncation).
/**
 * @param {Prepared} prepared
 * @param {number} width
 * @returns {string[]}
 */
function collectLines(prepared, width) {
  /** @type {string[]} */
  const lines = [];
  walkLineRanges(prepared, width, (range) => {
    lines.push(materializeLineRange(prepared, range).text);
  });
  return lines;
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
 * @param {string} ellipsis
 * @param {string} font
 */
function truncateLastLine(lineText, maxWidth, ellipsis, font) {
  const ellipsisPrep = doPrepare(ellipsis, font);
  const ellipsisWidth = measureNaturalWidth(ellipsisPrep);
  const availWidth = maxWidth - ellipsisWidth;

  if (availWidth <= 0) return ellipsis;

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
  return lineText.slice(0, ends[best]).trimEnd() + ellipsis;
}

// Width of one space. Measured between letters, as a trailing space has no paint width.
/** @param {string} font */
function spaceWidth(font) {
  return measureNaturalWidth(doPrepare('n n', font)) - measureNaturalWidth(doPrepare('nn', font));
}

// Break text into justified lines: non-last lines get a `wordSpacing` (px) that
// stretches them to maxWidth, unless that takes more than MAX_ADDED_SPACES a gap; the last line is left-aligned (or truncated with
// an ellipsis when the line count overflows maxLines).
/**
 * @param {Prepared} prepared
 * @param {number} maxWidth
 * @param {number} maxLines
 * @returns {JustifiedLine[]}
 */
export function justifyLines(prepared, maxWidth, maxLines) {
  if (fullTextOf(prepared) === null) return [];

  // One walk yields each line's text AND its paint width, avoiding a per-line
  // prepareWithSegments re-measure. The width here is identical to
  // measureNaturalWidth(doPrepare(line.text, font)) — same paint-width engine,
  // trailing whitespace excluded the same way — so reusing it is safe.
  /** @type {{ text: string, width: number }[]} */
  const allLines = [];
  walkLineRanges(prepared, maxWidth, (range) => {
    const line = materializeLineRange(prepared, range);
    allLines.push({ text: line.text, width: line.width });
  });

  const linesToShow = maxLines > 0 ? allLines.slice(0, maxLines) : allLines;
  const isOverflow = maxLines > 0 && allLines.length > maxLines;
  const font = getFont(prepared);
  const maxSpacing = MAX_ADDED_SPACES * spaceWidth(font);

  /** @type {JustifiedLine[]} */
  const result = [];
  for (let i = 0; i < linesToShow.length; i++) {
    const { text, width: naturalWidth } = linesToShow[i];
    const isLast = i === linesToShow.length - 1;

    if (isLast && isOverflow) {
      result.push({ text: truncateLastLine(text, maxWidth, '…', font) });
    } else if (isLast) {
      result.push({ text });
    } else {
      // The space the line broke at is still in `text`, but it collapses when
      // painted and `width` excludes it, so it takes no share of the slack.
      const spaceCount = (text.trimEnd().match(/ /g) || []).length;
      const wordSpacing = spaceCount > 0 ? (maxWidth - naturalWidth) / spaceCount : 0;
      result.push(wordSpacing > 0 && wordSpacing <= maxSpacing ? { text, wordSpacing } : { text });
    }
  }
  return result;
}

// Truncate to at most `maxLines` lines at `maxWidth`, appending an ellipsis to
// the last line when the text overflows.
/**
 * @param {Prepared} prepared
 * @param {number} maxWidth
 * @param {number} maxLines
 * @param {string} [ellipsis]
 */
export function truncate(prepared, maxWidth, maxLines, ellipsis = '…') {
  const fullText = fullTextOf(prepared);
  if (fullText === null) return '';

  if (maxLines === 0 || measureLineStats(prepared, maxWidth).lineCount <= maxLines) return fullText;

  // Walk lines, collecting all visible lines
  /** @type {string[]} */
  const lines = [];
  /** @type {LayoutCursor | undefined} */
  let cursor;
  for (let i = 0; i < maxLines; i++) {
    const line = layoutNextLine(prepared, maxWidth, cursor);
    if (!line) break;
    if (i < maxLines - 1) {
      lines.push(line.text);
    } else {
      // Last line: truncate to fit with ellipsis
      lines.push(truncateLastLine(line.text, maxWidth, ellipsis, getFont(prepared)));
    }
    cursor = line.end;
  }

  return lines.join('\n');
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
  if (fullTextOf(prepared) === null) return '';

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
    return collectLines(prepared, lo).join('\n');
  }

  // Text exceeds maxLines at maxWidth — wrap and truncate last line
  if (maxLines > 0 && stats.lineCount > maxLines) {
    const kept = collectLines(prepared, maxWidth).slice(0, maxLines);
    kept[maxLines - 1] = truncateLastLine(
      kept[maxLines - 1], maxWidth, '…', getFont(prepared)
    );
    return kept.join('\n');
  }

  // No limit: plain wrap at maxWidth
  return collectLines(prepared, maxWidth).join('\n');
}
