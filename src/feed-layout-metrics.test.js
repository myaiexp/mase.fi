// @vitest-environment jsdom
// layoutAllRows and layoutRowOrFallback: each row's own width, read/write order, unmeasurable rows.
// @chenglou/pretext/rich-inline is mocked as in feed-layout.test.js.
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@chenglou/pretext/rich-inline', () => ({
  prepareRichInline: vi.fn(),
  walkRichInlineLineRanges: vi.fn(),
  materializeRichInlineLineRange: vi.fn(),
}));

import { prepareRichInline, walkRichInlineLineRanges } from '@chenglou/pretext/rich-inline';
import { layoutAllRows, layoutRowOrFallback } from './feed-layout.js';
import { makeRow, setNormalPath } from './feed-layout-test-helpers.js';
import { $, $$, stubRect } from './dom-test-helpers.js';

beforeEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
});

/** @param {{ raw: string, width: number }[]} specs one row per spec, its .msg stubbed to `width` */
function makeFeed(specs) {
  const feed = document.createElement('div');
  for (const { raw, width } of specs) {
    const row = makeRow({ raw });
    stubRect($('.msg', row), { width });
    feed.appendChild(row);
  }
  document.body.appendChild(feed);
  return feed;
}

// The width each walk wrapped at, in call order.
const walkedWidths = () => vi.mocked(walkRichInlineLineRanges).mock.calls.map((c) => c[1]);

describe('layoutAllRows', () => {
  it('does nothing for a feed with no rows', () => {
    layoutAllRows(makeFeed([]));
    expect(prepareRichInline).not.toHaveBeenCalled();
  });

  it('skips a row with no .msg and lays out the rest', () => {
    const feed = makeFeed([{ raw: 'a', width: 300 }]);
    const bare = document.createElement('div');
    bare.className = 'feed-row';
    feed.prepend(bare);
    setNormalPath([[{ itemIndex: 0, text: 'x', gapBefore: 0 }]]);

    layoutAllRows(feed);
    expect(walkedWidths()).toEqual([300]);
  });

  it('leaves a row with no measurable width as it is', () => {
    const feed = makeFeed([{ raw: 'a', width: 0 }]);
    $('.msg', feed).textContent = 'laid out earlier';

    layoutAllRows(feed);
    expect(prepareRichInline).not.toHaveBeenCalled();
    expect($('.msg', feed).textContent).toBe('laid out earlier');
  });

  it('lays out every row at its own measured width, in the .msg font', () => {
    const feed = makeFeed([{ raw: 'first', width: 300 }, { raw: 'second', width: 204 }]);
    for (const msg of $$('.msg', feed)) msg.style.font = '13px monospace';
    setNormalPath([[{ itemIndex: 0, text: 'x', gapBefore: 0 }]]);

    layoutAllRows(feed);

    expect(walkedWidths()).toEqual([300, 204]);
    for (const [items] of vi.mocked(prepareRichInline).mock.calls) {
      expect(items).toEqual([expect.objectContaining({ font: '13px monospace' })]);
    }
    for (const msg of $$('.msg', feed)) expect(msg.querySelector('.line')).not.toBeNull();
  });

  // Reading a width after writing a row forces a reflow per row.
  it('reads every width before writing any row', () => {
    const feed = makeFeed([{ raw: 'first', width: 300 }, { raw: 'second', width: 204 }]);
    setNormalPath([[{ itemIndex: 0, text: 'x', gapBefore: 0 }]]);
    /** @type {number[]} */
    const writtenAtRead = [];
    for (const msg of $$('.msg', feed)) {
      const read = msg.getBoundingClientRect;
      msg.getBoundingClientRect = () => {
        writtenAtRead.push(feed.querySelectorAll('.line').length);
        return read();
      };
    }

    layoutAllRows(feed);
    expect(writtenAtRead).toEqual([0, 0]);
    expect(feed.querySelectorAll('.line')).toHaveLength(2);
  });
});

describe('layoutRowOrFallback', () => {
  it('lays the row out at its own width', () => {
    const feed = makeFeed([{ raw: 'first', width: 300 }, { raw: 'second', width: 204 }]);
    setNormalPath([[{ itemIndex: 0, text: 'x', gapBefore: 0 }]]);
    layoutRowOrFallback($('.feed-row:last-child', feed));
    expect(walkedWidths()).toEqual([204]);
  });

  it('restores the plain text when the width cannot be measured', () => {
    const feed = makeFeed([{ raw: 'real text', width: 0 }]);
    $('.msg', feed).textContent = '%#!&';
    layoutRowOrFallback($('.feed-row', feed));
    expect($('.msg', feed).textContent).toBe('real text');
  });
});
