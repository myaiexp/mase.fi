// @vitest-environment jsdom
// The home logo's beam grid, measured in a fallback font, is measured again when the web font arrives
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clearCache } from '@chenglou/pretext';
import { $$, stubFonts, stubReducedMotion, stubTextMeasure } from './dom-test-helpers.js';

// resetModules leaves pretext alone, so one stub and an emptied cache serve every test.
const measure = stubTextMeasure();
/** @type {typeof import('./beam.js')} */
let beam;
/** @type {ReturnType<typeof stubFonts>} */
let fonts;
/** @type {HTMLElement} */
let host;

const lefts = () => $$('.bch', host).map((el) => el.style.left);

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  stubReducedMotion(false);
  measure.charWidth = 8;
  clearCache();
  fonts = stubFonts();
  host = document.createElement('pre');
  // jsdom has no layout: without a pinned offsetParent the host counts as hidden.
  Object.defineProperty(host, 'offsetParent', { get: () => document.body });
  document.body.replaceChildren(host);
  beam = await import('./beam.js');
});

afterEach(() => {
  beam.unmountBeam();
  fonts.restore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('beam after a font swap', () => {
  it('spaces the glyphs at the new character width, with one loop running', () => {
    beam.mountBeam(host, 'ABC');
    expect(lefts()).toEqual(['0px', '8px', '16px']);
    measure.charWidth = 10;
    fonts.loadingDone();
    expect(lefts()).toEqual(['0px', '10px', '20px']);
    expect(host.style.width).toBe('30px');
    expect(vi.getTimerCount()).toBe(1);
  });

  it('leaves an unmounted beam unmounted', () => {
    beam.mountBeam(host, 'ABC');
    beam.unmountBeam();
    fonts.loadingDone();
    expect(lefts()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
