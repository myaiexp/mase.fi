// @vitest-environment jsdom
// onFontLoad: pretext's cached widths are dropped before any subscriber measures again
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as pretext from '@chenglou/pretext';
import { stubFonts, stubTextMeasure } from './dom-test-helpers.js';

// The real library, with its clear counted.
vi.mock('@chenglou/pretext', async (importOriginal) => {
  const real = /** @type {typeof import('@chenglou/pretext')} */ (await importOriginal());
  return { ...real, clearCache: vi.fn(real.clearCache) };
});

const measure = stubTextMeasure();
/** @type {ReturnType<typeof stubFonts>} */
let fonts;
/** @type {typeof import('./font-load.js').onFontLoad} */
let onFontLoad;

const width = () => pretext.measureNaturalWidth(pretext.prepareWithSegments('word', '13px monospace'));

beforeEach(async () => {
  vi.resetModules();
  // One pretext for the suite: the module reads through the same mock instance.
  vi.doMock('@chenglou/pretext', () => pretext);
  measure.charWidth = 8;
  pretext.clearCache();
  vi.mocked(pretext.clearCache).mockClear();
  fonts = stubFonts();
  ({ onFontLoad } = await import('./font-load.js'));
});
afterEach(() => { fonts.restore(); });

describe('onFontLoad', () => {
  it('clears the cache once per load, before the first subscriber runs', () => {
    expect(width()).toBe(32);
    /** @type {number[]} */
    const seen = [];
    onFontLoad(() => { seen.push(width()); });
    onFontLoad(() => { seen.push(width()); });
    measure.charWidth = 10;
    expect(width()).toBe(32); // cached: the reason the clear is needed
    fonts.loadingDone();
    expect(seen).toEqual([40, 40]);
    expect(pretext.clearCache).toHaveBeenCalledTimes(1);
  });

  it('stops calling a subscriber that left, and still clears the cache', () => {
    const cb = vi.fn();
    onFontLoad(cb)();
    fonts.loadingDone();
    expect(cb).not.toHaveBeenCalled();
    expect(pretext.clearCache).toHaveBeenCalledTimes(1);
  });

  it('runs a subscriber that resubscribes from its own callback once per load', () => {
    let calls = 0;
    let stop = () => {};
    const subscribe = () => {
      stop = onFontLoad(() => {
        stop();
        if (++calls < 50) subscribe(); // the cap ends a runaway loop instead of hanging the run
      });
    };
    subscribe();
    fonts.loadingDone();
    expect(calls).toBe(1);
  });

  it('is a no-op where the document has no font set', () => {
    fonts.restore();
    expect(() => onFontLoad(() => {})()).not.toThrow();
  });
});
