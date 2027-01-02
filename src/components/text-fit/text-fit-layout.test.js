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
/** @type {typeof import('./text-fit-layout.js').doPrepare} */
let doPrepare;
/** @type {ReturnType<typeof stubTextMeasure>} */
let measure;
beforeAll(async () => {
  measure = stubTextMeasure(); // 8px per character
  ({ doPrepare, justifyLines, truncate, wrapOptimal } = await import('./text-fit-layout.js'));
});

/** @param {string} text @returns {Prepared} */
function prep(text) {
  return doPrepare(text, DEFAULT_FONT);
}

describe('justifyLines', () => {
  it('returns empty for empty text', () => {
    const result = justifyLines(prep(''), 200, 0);
    expect(result).toEqual([]);
  });

  it('stretches every non-last line to exactly maxWidth', () => {
    const result = justifyLines(prep('one two three four five six seven eight nine ten eleven twelve'), 200, 0);
    expect(result.length).toBeGreaterThan(1);
    // 'one two three four five': 184px of ink, 4 gaps, 16px of slack.
    expect(result[0].wordSpacing).toBe(4);
    for (const { text, wordSpacing } of result.slice(0, -1)) {
      // The space the line broke at collapses when painted, so it neither
      // takes up width nor stretches.
      const painted = text.trimEnd();
      const gaps = painted.split(' ').length - 1;
      expect(painted.length * 8 + gaps * (wordSpacing ?? 0)).toBeCloseTo(200);
    }
    expect(result[result.length - 1].wordSpacing).toBeUndefined();
  });

  it('leaves a single-word line that falls short of maxWidth unstretched', () => {
    // 16 characters are 128px of 200px, and the two words do not fit together.
    const result = justifyLines(prep(`${'a'.repeat(16)} ${'b'.repeat(16)}`), 200, 0);
    expect(result).toHaveLength(2);
    expect(result[0].wordSpacing).toBeUndefined();
  });

  // A space is 8px here, so a gap may grow by 16px.
  it.each([
    ['stretches a line whose gaps grow by two spaces', 21, 16],
    ['leaves a line ragged when its gaps would grow by more', 20, undefined],
  ])('%s', (_name, letters, wordSpacing) => {
    // 'aa… b' and a next word too long to join it: one gap takes all the slack of 200px.
    const text = `${'a'.repeat(letters)} b ${'c'.repeat(20)}`;
    expect(justifyLines(prep(text), 200, 0)[0].wordSpacing).toBe(wordSpacing);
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

  it('measures the cut in the font the text was prepared in', () => {
    const font = '26px monospace';
    measure.fontWidths[font] = 16;
    // 200px holds 12 of these: 11 of text plus the ellipsis.
    expect(truncate(doPrepare('A'.repeat(50), font), 200, 1)).toBe('A'.repeat(11) + '…');
  });

  it('returns only the ellipsis when nothing fits beside it', () => {
    expect(truncate(prep('A'.repeat(50)), 8, 1)).toBe('…');
  });

  it('fills maxLines lines and truncates the last', () => {
    const five = 'word word word word word';
    expect(truncate(prep('word '.repeat(100)), 200, 3)).toBe(`${five} \n${five} \n${five}…`);
  });

  it('returns the full text when maxLines is 0', () => {
    expect(truncate(prep('A'.repeat(50)), 200, 0)).toBe('A'.repeat(50));
  });

  it('handles empty text', () => {
    const prepared = prep('');
    const result = truncate(prepared, 200, 1);
    expect(result).toBe('');
  });
});

describe('wrapOptimal', () => {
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

// 200px holds 25 characters: 20 of filler, then the word, which wraps after its 5th.
describe('a word the browser would keep whole', () => {
  const FILLER = 'aaaa bbbb cccc dddd ';

  it.each([
    'eeee`ffff', 'eee `ffff`', 'eeee(ffff)', 'eeee[ffff]', 'eeee=ffff', 'eeee<ffff>', 'eeee&ffff',
    'eeee#ffff', 'eeee@ffff', 'eeee*ffff', 'eeee~ffff', 'eeee^ffff', 'eee "ffff"', 'eee (`ffff`)',
    'eeeee`fff', 'eeeee=fff', 'eeeee/fff', 'eeee(`äfff`)', "eeee='ff'",
  ])('%s goes to the next line in one piece', (word) => {
    const text = FILLER + word;
    const split = text.lastIndexOf(' ') + 1;
    const lines = wrapOptimal(prep(text), 200, 0).split('\n');
    expect(lines).toEqual([text.slice(0, split), text.slice(split)]);
    expect(justifyLines(prep(text), 200, 0).map((l) => l.text)).toEqual(lines);
    expect(truncate(prep(text), 200, 2)).toBe(text);
    expect(truncate(prep(`${text} gggg hhhh iiii jjjj kkkk`), 200, 2).split('\n')[0]).toBe(lines[0]);
  });

  // Not '/': Firefox breaks after it and Chrome, whose rules pretext uses here, does not.
  it.each(['eeee-ffff', 'eeee?ffff'])('%s still breaks after its fifth character', (word) => {
    expect(wrapOptimal(prep(FILLER + word), 200, 0).split('\n')).toEqual([FILLER + word.slice(0, 5), word.slice(5)]);
  });

  it('still breaks beside Chinese text, which wraps anywhere', () => {
    expect(wrapOptimal(prep(FILLER + 'eee`漢字漢字'), 200, 0).split('\n')).toHaveLength(2);
    expect(wrapOptimal(prep(FILLER + 'eeee漢`ffff'), 200, 0).split('\n')).toEqual([`${FILLER}eeee漢`, '`ffff']);
  });
});
