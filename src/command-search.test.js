// @vitest-environment jsdom
// applySearch on rows shaped like renderFeed's output: the real layoutRowAtWidth builds
// .line spans holding .proj-pill elements and bare body text nodes.
// pretext is mocked so each test chooses where the lines break.
import { describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@chenglou/pretext/rich-inline', () => ({
  prepareRichInline: vi.fn(() => ({})),
  walkRichInlineLineRanges: vi.fn(),
  materializeRichInlineLineRange: vi.fn(),
}));

import { walkRichInlineLineRanges, materializeRichInlineLineRange } from '@chenglou/pretext/rich-inline';
import { layoutRowAtWidth } from './feed-layout.js';
import { applySearch } from './command-search.js';
import { $ } from './dom-test-helpers.js';

// One pretext fragment; itemIndex points into buildItems' list [pill?, body].
/**
 * @param {number} itemIndex
 * @param {string} text
 * @param {number} [gapBefore]
 */
const frag = (itemIndex, text, gapBefore = 0) => ({ itemIndex, text, gapBefore });

// A node's children as text, <mark> runs bracketed: ['x ', '[ab]', ' z'].
/** @param {Node} el */
const shape = (el) => [...el.childNodes].map((n) => (n.nodeName === 'MARK' ? `[${n.textContent}]` : n.textContent));

/** @param {Element} row */
const dimmed = (row) => row.classList.contains('search-dim');

/** @type {HTMLElement} */
let feed;

// A .feed-row as populateRow leaves it, laid out by layoutRowAtWidth with pretext
// returning `lines` (one fragment array per line), appended to the feed.
/**
 * @param {{ raw: string, project?: string, feature?: boolean, lines: ReturnType<typeof frag>[][] }} opts
 */
function addRow({ raw, project = '', feature = false, lines }) {
  const row = document.createElement('div');
  row.className = `feed-row cat-${feature ? 'feature' : 'log'}`;
  row.dataset.raw = raw;
  if (project) row.dataset.projectRef = project;
  const msg = document.createElement('div');
  msg.className = 'msg';
  row.append(msg);
  vi.mocked(walkRichInlineLineRanges).mockImplementationOnce((_prepared, _width, cb) => {
    lines.forEach((_, i) => cb(/** @type {never} */ (i))); // mocked pretext: the range is just the line index
    return lines.length;
  });
  vi.mocked(materializeRichInlineLineRange).mockImplementation(
    (_prepared, i) => /** @type {never} */ (/** @type {unknown} */ ({ fragments: lines[/** @type {number} */ (/** @type {unknown} */ (i))] })), // mocked pretext shapes
  );
  layoutRowAtWidth(row, 300, '13px monospace');
  feed.append(row);
  return row;
}

beforeEach(() => {
  document.body.replaceChildren();
  feed = document.createElement('div');
  document.body.append(feed);
});

describe('applySearch on laid-out feed rows', () => {
  it('marks a mixed-case substring in its own casing and dims rows that miss', () => {
    const hit = addRow({ raw: 'Shipped the WORLD map', lines: [[frag(0, 'Shipped the WORLD map')]] });
    const miss = addRow({ raw: 'goodbye moon', lines: [[frag(0, 'goodbye moon')]] });
    applySearch(feed, 'world');
    expect(shape($('.msg > .line', hit))).toEqual(['Shipped the ', '[WORLD]', ' map']);
    expect(dimmed(hit)).toBe(false);
    expect(dimmed(miss)).toBe(true);
    expect(miss.querySelector('mark')).toBeNull();
  });

  it('wraps every hit in a text node, with and without text before it', () => {
    const row = addRow({ raw: 'ab x ab y ab z', lines: [[frag(0, 'ab x ab y ab z')]] });
    applySearch(feed, 'ab');
    expect(shape($('.line', row))).toEqual(['[ab]', ' x ', '[ab]', ' y ', '[ab]', ' z']);
  });

  it('highlights inside the pill and a gap-offset body span, leaving elements intact', () => {
    const row = addRow({
      raw: 'fixed the helm tabs',
      project: 'helm',
      feature: true,
      lines: [[frag(0, '#helm'), frag(1, 'fixed the helm tabs', 4)]],
    });
    applySearch(feed, 'helm');
    const line = $('.msg > .line', row);
    const [pill, body] = line.children;
    expect(line.children).toHaveLength(2);
    expect(pill.className).toBe('proj-pill');
    expect(shape(pill)).toEqual(['#', '[helm]']);
    expect(shape(body)).toEqual(['fixed the ', '[helm]', ' tabs']);
  });

  it.each([
    ['helm', ['#', '[helm]']],
    ['#helm', ['[#helm]']],
  ])('%j matches a row by its project chip when the text does not contain it', (needle, pillShape) => {
    const hit = addRow({ raw: 'fix tabs', project: 'helm', lines: [[frag(0, '#helm'), frag(1, 'fix tabs')]] });
    const miss = addRow({ raw: 'fix tabs', project: 'demos', lines: [[frag(0, '#demos'), frag(1, 'fix tabs')]] });
    expect(applySearch(feed, needle)).toBe(1);
    expect(dimmed(hit)).toBe(false);
    expect(shape($('.proj-pill', hit))).toEqual(pillShape);
    expect(dimmed(miss)).toBe(true);
    expect(miss.querySelector('mark')).toBeNull();
  });

  it('matches a chip whose project ref has capitals', () => {
    const row = addRow({ raw: 'fix tabs', project: 'Helm', lines: [[frag(0, '#Helm'), frag(1, 'fix tabs')]] });
    expect(applySearch(feed, '#helm')).toBe(1);
    expect(shape($('.proj-pill', row))).toEqual(['[#Helm]']);
  });

  // The chip and the text are separate elements: "helmfix" is on screen nowhere.
  it.each(['helmfix', 'helm fix'])('%j does not match across the chip and the text', (needle) => {
    const row = addRow({ raw: 'fix tabs', project: 'helm', lines: [[frag(0, '#helm'), frag(1, 'fix tabs')]] });
    expect(applySearch(feed, needle)).toBe(0);
    expect(dimmed(row)).toBe(true);
  });

  it('"#" does not match a row without a chip', () => {
    const row = addRow({ raw: 'fix tabs', lines: [[frag(0, 'fix tabs')]] });
    expect(applySearch(feed, '#')).toBe(0);
    expect(dimmed(row)).toBe(true);
  });

  it('leaves a match that straddles a line break unmarked but the row undimmed', () => {
    const row = addRow({ raw: 'deploy pipeline', lines: [[frag(0, 'deploy ')], [frag(0, 'pipeline')]] });
    applySearch(feed, 'y p');
    expect(row.querySelector('mark')).toBeNull();
    expect(dimmed(row)).toBe(false);
    expect([...row.querySelectorAll('.msg > .line')].map((l) => l.textContent)).toEqual(['deploy ', 'pipeline']);
  });

  it('an empty needle clears marks and dimming and re-merges each text run', () => {
    const hit = addRow({ raw: 'ab x ab', lines: [[frag(0, 'ab x ab')]] });
    const miss = addRow({ raw: 'zzz', lines: [[frag(0, 'zzz')]] });
    applySearch(feed, 'ab');
    applySearch(feed, '');
    expect(feed.querySelector('mark')).toBeNull();
    expect(dimmed(hit)).toBe(false);
    expect(dimmed(miss)).toBe(false);
    const line = $('.line', hit);
    expect(line.childNodes).toHaveLength(1);
    expect(line.textContent).toBe('ab x ab');
  });

  it('a new term searches the merged text, not the previous marks', () => {
    const row = addRow({ raw: 'ab x ab', lines: [[frag(0, 'ab x ab')]] });
    applySearch(feed, 'ab');
    // "b x" spans the first mark's edge; it only matches once that mark is unwrapped.
    applySearch(feed, 'b x');
    expect(shape($('.line', row))).toEqual(['a', '[b x]', ' ab']);
  });

  it('skips rows without a .msg and dims a row with no data-raw', () => {
    const notice = document.createElement('div');
    notice.className = 'feed-row';
    notice.textContent = 'server ab notice';
    const noRaw = document.createElement('div');
    noRaw.className = 'feed-row';
    noRaw.append(Object.assign(document.createElement('div'), { className: 'msg', textContent: 'ab' }));
    feed.append(notice, noRaw);
    applySearch(feed, 'ab');
    expect(dimmed(notice)).toBe(false);
    expect(notice.querySelector('mark')).toBeNull();
    expect(dimmed(noRaw)).toBe(true);
  });

  it('adds no stylesheet of its own to the page', () => {
    applySearch(feed, 'a');
    expect(document.querySelector('style')).toBeNull();
  });
});

describe('.search-dim styling', () => {
  it('comes from feed.css', () => {
    const style = document.createElement('style');
    style.textContent = readFileSync(join(import.meta.dirname, 'styles/feed.css'), 'utf8');
    document.head.append(style);
    onTestFinished(() => style.remove());
    const row = document.createElement('div');
    row.className = 'feed-row search-dim';
    document.body.append(row);
    expect(getComputedStyle(row).opacity).toBe('0.28');
  });
});
