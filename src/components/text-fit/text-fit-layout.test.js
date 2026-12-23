// Unit tests for the pure text-fit-layout algorithms: justifyLines, truncate, wrapOptimal.
import { describe, it, expect, beforeAll } from 'vitest';
import { stubTextMeasure } from '../../dom-test-helpers.js';

const DEFAULT_FONT = '13px monospace';

/** @import { Prepared } from './text-fit-layout.js' */
/** @type {typeof import('./text-fit-layout.js').justifyLines} */
let justifyLines;
/** @type {typeof import('./text-fit-layout.js').truncate} */
let truncate;
/** @type {typeof import('./text-fit-layout.js').wrapOptimal} */
let wrapOptimal;
/** @type {typeof import('@chenglou/pretext').prepareWithSegments} */
let prepareWithSegments;
beforeAll(async () => {
  stubTextMeasure(); // 8px per character
  ({ justifyLines, truncate, wrapOptimal } = await import('./text-fit-layout.js'));
  ({ prepareWithSegments } = await import('@chenglou/pretext'));
});

/** @param {string} text @returns {Prepared} */
function prep(text) {
  /** @type {Prepared} */
  const result = prepareWithSegments(text, DEFAULT_FONT);
  result._font = DEFAULT_FONT;
  return result;
}

describe('justifyLines', () => {
  it('returns empty for empty text', () => {
    const result = justifyLines(prep(''), 200, 0);
    expect(result).toEqual([]);
  });

  it('returns lines with wordSpacing for non-last lines', () => {
    const result = justifyLines(prep('one two three four five six seven eight nine ten eleven twelve'), 200, 0);
    expect(result.length).toBeGreaterThan(1);
    // First line should have wordSpacing
    if (result.length > 1) {
      expect(result[0].wordSpacing).toBeDefined();
      expect(result[0].wordSpacing).toBeGreaterThan(0);
    }
    // Last line should NOT have wordSpacing
    expect(result[result.length - 1].wordSpacing).toBeUndefined();
  });

  it('handles single-word lines without wordSpacing', () => {
    // A line with just one word has no spaces to distribute
    const result = justifyLines(prep('Supercalifragilisticexpialidocious is a long word'), 200, 0);
    // Any line with 0 spaces should not have wordSpacing
    for (const line of result) {
      const spaceCount = (line.text.match(/ /g) || []).length;
      if (spaceCount === 0) {
        expect(line.wordSpacing).toBeUndefined();
      }
    }
  });
});

describe('truncate', () => {
  it('returns full text when it fits', () => {
    const prepared = prep('Hello');
    // 5 chars * 8px = 40px, maxWidth 200 -> fits
    const result = truncate(prepared, 200, 1);
    expect(result).toBe('Hello');
  });

  it('keeps the longest prefix that fits beside the ellipsis', () => {
    // 200px holds 25 chars: 24 of text plus the ellipsis.
    expect(truncate(prep('A'.repeat(50)), 200, 1)).toBe('A'.repeat(24) + '…');
  });

  it('returns only the ellipsis when nothing fits beside it', () => {
    expect(truncate(prep('A'.repeat(50)), 8, 1)).toBe('…');
  });

  it('fills maxLines lines and truncates the last', () => {
    const five = 'word word word word word';
    expect(truncate(prep('word '.repeat(100)), 200, 3)).toBe(`${five} \n${five} \n${five}…`);
  });

  it('handles empty text', () => {
    const prepared = prep('');
    const result = truncate(prepared, 200, 1);
    expect(result).toBe('');
  });
});

describe('wrapOptimal', () => {
  it('returns empty string for null prepared', () => {
    // null is off-contract on purpose: the guard for an unprepared element is what's tested.
    expect(wrapOptimal(/** @type {any} */ (null), 200, 2)).toBe('');
  });

  it('returns empty string for empty text', () => {
    expect(wrapOptimal(prep(''), 200, 2)).toBe('');
  });

  it('balances line widths when text fits within maxLines', () => {
    // Greedy wrapping at 200px gives 'aaa bbb ccc ddd eee fff' / 'ggg hhh'.
    const text = 'aaa bbb ccc ddd eee fff ggg hhh';
    expect(wrapOptimal(prep(text), 200, 2)).toBe('aaa bbb ccc ddd \neee fff ggg hhh');
  });

  it('balances over the lines the text needs, not over maxLines', () => {
    expect(wrapOptimal(prep('aaa bbb ccc'), 200, 3)).toBe('aaa bbb ccc');
    const text = 'aaa bbb ccc ddd eee fff ggg hhh';
    expect(wrapOptimal(prep(text), 200, 5)).toBe('aaa bbb ccc ddd \neee fff ggg hhh');
  });

  it('truncates last line with ellipsis when text exceeds maxLines', () => {
    const five = 'word word word word word';
    expect(wrapOptimal(prep('word '.repeat(100)), 200, 2)).toBe(`${five} \n${five}…`);
  });

  it('wraps greedily without truncation when maxLines is 0', () => {
    // 100px holds 12 chars.
    expect(wrapOptimal(prep('aaa bbb ccc ddd eee'), 100, 0)).toBe('aaa bbb ccc \nddd eee');
  });
});

// The mock measures UTF-16 code units, so half an emoji measures narrower than the
// whole one, as a lone surrogate does in a browser.
describe('ellipsis cut on multi-code-unit characters', () => {
  /** @type {{ name: string, char: string }[]} */
  const chars = [
    { name: 'an emoji', char: '😀' },
    { name: 'a ZWJ sequence', char: '👩‍💻' },
    { name: 'a flag', char: '🇫🇮' },
    { name: 'a combining mark', char: 'e\u0301' },
  ];

  it.each(chars)('drops $name whole when only part of it fits', ({ char }) => {
    // 200px holds 25 code units: the character ends the line, one unit too wide
    // once the ellipsis is added.
    const head = 'A'.repeat(25 - char.length);
    const line = head + char + 'A'.repeat(30);
    expect(truncate(prep(line), 200, 1)).toBe(head + '…');
    expect(wrapOptimal(prep(line), 200, 1)).toBe(head + '…');
    expect(justifyLines(prep(line), 200, 1)).toEqual([{ text: head + '…' }]);
  });

  it.each(chars)('keeps $name when all of it fits', ({ char }) => {
    const fits = 'A'.repeat(24 - char.length) + char;
    expect(truncate(prep(fits + 'A'.repeat(30)), 200, 1)).toBe(fits + '…');
  });
});
