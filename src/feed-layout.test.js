// @vitest-environment jsdom
// Unit tests for layoutRowAtWidth(): the normal (pretext-succeeds) path, the two
// fallbacks — zero/negative width (pretext never invoked) and pretext throwing
// (caught -> renderFallback) — literal markup in row text, and early returns.
// layoutAllRows / layoutRowOrFallback are tested in feed-layout-metrics.test.js.
// @chenglou/pretext/rich-inline is fully mocked so each branch (incl. the
// regression-prone fallbacks) is driven deterministically without depending on
// real text measurement; feed-layout-pretext.test.js runs the real library.
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock the rich-inline subpath the module under test imports. These vi.fn()s let
// each test choose: succeed (normal path) or throw (catch -> fallback).
vi.mock('@chenglou/pretext/rich-inline', () => ({
  prepareRichInline: vi.fn(),
  walkRichInlineLineRanges: vi.fn(),
  materializeRichInlineLineRange: vi.fn(),
}));

import {
  prepareRichInline,
  walkRichInlineLineRanges,
  materializeRichInlineLineRange,
} from '@chenglou/pretext/rich-inline';
import { layoutRowAtWidth } from './feed-layout.js';
import { makeRow, setNormalPath } from './feed-layout-test-helpers.js';
import { $ } from './dom-test-helpers.js';

const FONT = '13px monospace';

beforeEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
});

describe('layoutRowAtWidth — normal (pretext) path', () => {
  it('renders a flat list of .line spans with proj-pill and bare-text fragments, no star on feature rows', () => {
    const row = makeRow({ raw: 'shipped a thing', project: 'explorer', target: '/explorer', feature: true });
    const msg = $('.msg', row);
    msg.textContent = 'stale content'; // proves replaceChildren() wipes prior content
    document.body.appendChild(row);

    // buildItems for a feature+project row -> [ '#explorer', body ]
    setNormalPath([[
      { itemIndex: 0, text: '#explorer', gapBefore: 0 },
      { itemIndex: 1, text: 'shipped a thing', gapBefore: 0 },
    ]]);

    layoutRowAtWidth(row, 300, FONT);

    const lines = msg.querySelectorAll('.line');
    expect(lines.length).toBe(1);

    const pill = $('.line .proj-pill', msg);
    expect(pill).not.toBeNull();
    expect(pill.textContent).toBe('#explorer');
    expect(pill.dataset.targetChannel).toBe('/explorer');

    expect(msg.textContent).not.toContain('★');

    // body rendered as a bare text node inside the line (no wrapper element)
    expect(msg.textContent).toContain('shipped a thing');
    expect(msg.textContent).not.toContain('stale content');

    // pretext fed the buildItems output at the requested width
    expect(prepareRichInline).toHaveBeenCalledTimes(1);
    const items = vi.mocked(prepareRichInline).mock.calls[0]?.[0];
    expect(items?.map(i => i.text)).toEqual(['#explorer', 'shipped a thing']);
    expect(vi.mocked(walkRichInlineLineRanges).mock.calls[0]?.[1]).toBe(300);
  });

  it('renders a gapBefore fragment as a span with margin-left', () => {
    const row = makeRow({ raw: 'body text', project: 'explorer' });
    const msg = $('.msg', row);
    document.body.appendChild(row);

    // itemIndex 1 = body item: not a pill (no '#'), gapBefore>0 -> span
    setNormalPath([[{ itemIndex: 1, text: 'body', gapBefore: 6 }]]);

    layoutRowAtWidth(row, 300, FONT);

    const span = $('.line span', msg);
    expect(span).not.toBeNull();
    expect(span.className).toBe(''); // not a proj-pill
    expect(span.textContent).toBe('body');
    expect(span.style.marginLeft).toBe('6px');
  });

  it('omits data-target-channel on the pill when the row has no target', () => {
    const row = makeRow({ raw: 'no target', project: 'explorer' });
    const msg = $('.msg', row);
    document.body.appendChild(row);

    setNormalPath([[{ itemIndex: 0, text: '#explorer', gapBefore: 0 }]]);

    layoutRowAtWidth(row, 300, FONT);

    const pill = $('.proj-pill', msg);
    expect(pill).not.toBeNull();
    expect(pill.dataset.targetChannel).toBeUndefined();
  });

  it('emits one .line span per range the walker yields', () => {
    const row = makeRow({ raw: 'two lines', project: 'explorer' });
    const msg = $('.msg', row);
    document.body.appendChild(row);

    setNormalPath([
      [{ itemIndex: 1, text: 'two', gapBefore: 0 }],
      [{ itemIndex: 1, text: 'lines', gapBefore: 0 }],
    ]);

    layoutRowAtWidth(row, 300, FONT);

    expect(msg.querySelectorAll('.line').length).toBe(2);
    expect(materializeRichInlineLineRange).toHaveBeenCalledTimes(2);
  });
});

describe('layoutRowAtWidth — zero/negative-width fallback (pretext not invoked)', () => {
  for (const width of [0, -10, NaN, undefined]) {
    it(`renders plain-text fallback at width=${String(width)} without calling pretext`, () => {
      const row = makeRow({ raw: 'fallback body', project: 'explorer', target: '/explorer', feature: true });
      const msg = $('.msg', row);
      document.body.appendChild(row);

      layoutRowAtWidth(row, /** @type {number} */ (width), FONT); // undefined width on purpose

      const pill = $('.proj-pill', msg);
      expect(pill).not.toBeNull();
      expect(pill.textContent).toBe('#explorer');
      expect(pill.dataset.targetChannel).toBe('/explorer');

      expect(msg.textContent).toBe('#explorerfallback body');
      expect(msg.querySelector('.line')).toBeNull(); // not the pretext path

      // pretext must never be touched on the zero-width branch
      expect(prepareRichInline).not.toHaveBeenCalled();
      expect(walkRichInlineLineRanges).not.toHaveBeenCalled();
    });
  }

  it('omits the pill when the row has no project', () => {
    const row = makeRow({ raw: 'plain line' });
    const msg = $('.msg', row);
    document.body.appendChild(row);

    layoutRowAtWidth(row, 0, FONT);

    expect(msg.querySelector('.proj-pill')).toBeNull();
    expect(msg.textContent).toBe('plain line');
  });
});

describe('layoutRowAtWidth — pretext-throws fallback (caught -> renderFallback)', () => {
  it('falls back to plain text when prepareRichInline throws, without walking ranges', () => {
    vi.mocked(prepareRichInline).mockImplementation(() => {
      throw new Error('pretext boom');
    });

    const row = makeRow({ raw: 'caught body', project: 'explorer' });
    const msg = $('.msg', row);
    document.body.appendChild(row);

    expect(() => layoutRowAtWidth(row, 300, FONT)).not.toThrow();

    expect(prepareRichInline).toHaveBeenCalledTimes(1);
    // the throw short-circuits before any range walking / materializing
    expect(walkRichInlineLineRanges).not.toHaveBeenCalled();
    expect(materializeRichInlineLineRange).not.toHaveBeenCalled();

    const pill = $('.proj-pill', msg);
    expect(pill).not.toBeNull();
    expect(pill.textContent).toBe('#explorer');
    expect(msg.textContent).toContain('caught body');
    expect(msg.querySelector('.line')).toBeNull();
  });
});

// Commit subjects and project refs are arbitrary text; ones that mention tags are
// ordinary in a web project and must show as typed, never parse as markup.
describe('layoutRowAtWidth — markup in row text stays literal', () => {
  const RAW = 'fix <img src=x onerror=alert(1)> & <mark>';
  const PROJECT = '<img src=y>';

  for (const [label, gapBefore] of /** @type {[string, number][]} */ ([
    ['a bare text node (no gap)', 0],
    ['a span (gapBefore)', 6],
  ])) {
    it(`on the pretext path, body as ${label}`, () => {
      const row = makeRow({ raw: RAW, project: PROJECT });
      const msg = $('.msg', row);
      setNormalPath([[
        { itemIndex: 0, text: '#' + PROJECT, gapBefore: 0 },
        { itemIndex: 1, text: RAW, gapBefore },
      ]]);

      layoutRowAtWidth(row, 300, FONT);

      expect(msg.querySelector('.line')).not.toBeNull(); // the pretext path ran
      expect($('.proj-pill', msg).textContent).toBe('#' + PROJECT);
      expect(msg.textContent).toBe('#' + PROJECT + RAW);
      expect(msg.querySelector('img, mark')).toBeNull();
    });
  }

  it('on the zero-width fallback', () => {
    const row = makeRow({ raw: RAW, project: PROJECT });
    const msg = $('.msg', row);

    layoutRowAtWidth(row, 0, FONT);

    expect($('.proj-pill', msg).textContent).toBe('#' + PROJECT);
    expect(msg.textContent).toBe('#' + PROJECT + RAW);
    expect(msg.querySelector('img, mark')).toBeNull();
  });
});

describe('layoutRowAtWidth — early returns', () => {
  it('does nothing (no throw) when the row has no .msg', () => {
    const row = document.createElement('div');
    row.className = 'feed-row';
    row.dataset.raw = 'orphan';
    document.body.appendChild(row);

    expect(() => layoutRowAtWidth(row, 300, FONT)).not.toThrow();
    expect(prepareRichInline).not.toHaveBeenCalled();
  });

  it('clears .msg and skips pretext when there is no text to lay out', () => {
    const row = makeRow(); // no project, no raw -> only an empty body item
    const msg = $('.msg', row);
    msg.textContent = 'leftover';
    document.body.appendChild(row);

    layoutRowAtWidth(row, 300, FONT);

    expect(msg.textContent).toBe('');
    expect(prepareRichInline).not.toHaveBeenCalled();
  });
});
