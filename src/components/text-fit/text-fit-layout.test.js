// Unit tests for the pure text-fit-layout algorithms: justifyLines, truncate, wrapOptimal.
import { describe, it, expect, beforeAll, vi } from 'vitest';

const DEFAULT_FONT = '13px monospace';

// Canvas mock MUST be installed before pretext initializes.
// Pretext caches the canvas context as a module-level singleton on first use.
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
  const mockCtx = {
    measureText: (/** @type {string} */ text) => ({ width: text.length * 8 }), // 8px per char (monospace sim)
    font: '',
  };
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return mockCtx; }
  });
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
