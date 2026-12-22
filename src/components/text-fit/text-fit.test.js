// @vitest-environment jsdom
// Tests for <base-text-fit>: render modes, the title tooltip, and the connect/disconnect lifecycle.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { $, $$, shadow } from '../../dom-test-helpers.js';

// Every ResizeObserver the component constructs, so lifecycle tests can assert
// on the exact instance it disconnects.
/** @type {{ disconnect: import('vitest').Mock }[]} */
const resizeObservers = [];

// Canvas mock MUST be installed before pretext initializes.
// Pretext caches the canvas context as a module-level singleton on first use.
beforeAll(() => {
  const mockCtx = {
    measureText: (/** @type {string} */ text) => ({ width: text.length * 8 }), // 8px per char (monospace sim)
    font: '',
  };
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return mockCtx; }
  });
  HTMLCanvasElement.prototype.getContext = /** @type {HTMLCanvasElement['getContext']} */ (/** @type {unknown} */ (() => mockCtx));

  // Mock ResizeObserver (not available in jsdom)
  vi.stubGlobal('ResizeObserver', class {
    /** @param {(entries: { target: Element, contentRect: { width: number } }[]) => void} cb */
    constructor(cb) { this._cb = cb; resizeObservers.push(this); }
    /** @param {Element} el */
    observe(el) {
      Promise.resolve().then(() => this._cb([{ target: el, contentRect: { width: 200 } }]));
    }
    unobserve() {}
    disconnect = vi.fn();
  });
});

// Import AFTER mocks are installed
beforeAll(async () => {
  await import('./text-fit.js'); // registers <base-text-fit>
});

/**
 * Mount an element, let the 200px ResizeObserver callback land, return its #text.
 * At 8px per character a line holds 25 characters.
 * @param {string} text
 * @param {Record<string, string>} [attrs]
 */
async function mountText(text, attrs = {}) {
  const el = document.createElement('base-text-fit');
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.textContent = text;
  document.body.appendChild(el);
  await new Promise(r => setTimeout(r, 0));
  return { el, textEl: $('#text', shadow(el)) };
}

const FIVE_WORDS = 'word word word word word';

describe('base-text-fit', () => {
  it('renders full text when it fits', async () => {
    const el = document.createElement('base-text-fit');
    el.textContent = 'Short';
    document.body.appendChild(el);
    await new Promise(r => setTimeout(r, 0));
    // 'Short' = 5 chars * 8px = 40px, container is 200px -> fits
    expect($('#text', shadow(el)).textContent).toBe('Short');
  });

  it('truncates to the longest prefix that fits beside the ellipsis', async () => {
    const { textEl } = await mountText('A'.repeat(50));
    expect(textEl.textContent).toBe('A'.repeat(24) + '…');
  });

  it('truncates to exactly `lines` lines, the ellipsis on the last', async () => {
    const { textEl } = await mountText('word '.repeat(100), { lines: '3' });
    expect(textEl.textContent).toBe(`${FIVE_WORDS} \n${FIVE_WORDS} \n${FIVE_WORDS}…`);
  });

  // nowrap collapses the newlines truncate() joins its lines with, so only a
  // one-line limit may set it; '' leaves the stylesheet's pre-wrap in force.
  /** @type {{ attrs: Record<string, string>, whiteSpace: string }[]} */
  const whiteSpaceCases = [
    { attrs: {}, whiteSpace: 'nowrap' },
    { attrs: { mode: 'fit', lines: '1' }, whiteSpace: 'nowrap' },
    { attrs: { lines: 'junk' }, whiteSpace: 'nowrap' },
    { attrs: { lines: '3' }, whiteSpace: '' },
    { attrs: { mode: 'fit', lines: '3' }, whiteSpace: '' },
    { attrs: { lines: '0' }, whiteSpace: '' },
    { attrs: { mode: 'wrap' }, whiteSpace: '' },
  ];
  it.each(whiteSpaceCases)('white-space override for $attrs is $whiteSpace', async ({ attrs, whiteSpace }) => {
    const { textEl } = await mountText('word '.repeat(100), attrs);
    expect(textEl.style.whiteSpace).toBe(whiteSpace);
  });

  it('has no stylesheet rule that puts #text on one line', async () => {
    const { el } = await mountText('any');
    // jsdom has no adoptedStyleSheets, so the CSS is in a <style>, which it
    // leaves unparsed inside a shadow root.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync($('style', shadow(el)).textContent);
    const rules = /** @type {CSSStyleRule[]} */ (Array.from(sheet.cssRules))
      .filter(r => r.selectorText.includes('#text'));
    expect(rules.map(r => r.style.whiteSpace)).toEqual(['pre-wrap']);
  });

  it('follows a live change of the line limit', async () => {
    const { el, textEl } = await mountText('word '.repeat(100));
    el.setAttribute('lines', '3');
    expect(textEl.style.whiteSpace).toBe('');
    el.removeAttribute('lines');
    expect(textEl.style.whiteSpace).toBe('nowrap');
  });

  it('sets title to full text for tooltip', () => {
    const el = document.createElement('base-text-fit');
    el.textContent = 'Full original text here';
    document.body.appendChild(el);
    expect(el.title).toBe('Full original text here');
  });

  it('does not overwrite existing title attribute', () => {
    const el = document.createElement('base-text-fit');
    el.setAttribute('title', 'Custom tooltip');
    el.textContent = 'Some text';
    document.body.appendChild(el);
    expect(el.title).toBe('Custom tooltip');
  });

  it('lines=0 disables truncation', async () => {
    const { textEl } = await mountText('A'.repeat(50), { lines: '0' });
    expect(textEl.textContent).toBe('A'.repeat(50));
  });

  it('lines=0 collapses markup whitespace, which pre-wrap would paint', async () => {
    const { textEl } = await mountText('\n    two\n    words\n  ', { lines: '0' });
    expect(textEl.textContent).toBe('two words');
  });

  it('paints text synchronously on connect (no blank frame before RO fires)', () => {
    const el = document.createElement('base-text-fit');
    el.textContent = 'Sync paint';
    document.body.appendChild(el);
    // No await: assert immediately, before the async ResizeObserver callback.
    // jsdom has no layout so width is 0 -> full-text fallback paints at once.
    expect($('#text', shadow(el)).textContent).toBe('Sync paint');
  });

});

describe('base-text-fit lifecycle', () => {
  // jsdom has no document.fonts; give each test a real EventTarget in its place
  // so the loadingdone wiring is reachable.
  /** @type {EventTarget} */
  let fonts;
  beforeEach(() => {
    fonts = new window.EventTarget();
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(document, 'fonts');
    vi.restoreAllMocks();
  });

  it('disconnects both observers and removes the font listener on disconnect', () => {
    const moDisconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const add = vi.spyOn(fonts, 'addEventListener');
    const remove = vi.spyOn(fonts, 'removeEventListener');
    const el = document.createElement('base-text-fit');
    el.textContent = 'bye';
    document.body.appendChild(el);
    const ro = resizeObservers[resizeObservers.length - 1];
    expect(ro.disconnect).not.toHaveBeenCalled();

    document.body.removeChild(el);

    expect(ro.disconnect).toHaveBeenCalledTimes(1);
    expect(moDisconnect).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith('loadingdone', expect.any(Function));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('loadingdone', add.mock.calls[0][1]);
  });

  it('re-renders and retitles when the text changes after connect', async () => {
    const el = document.createElement('base-text-fit');
    el.textContent = 'old';
    document.body.appendChild(el);
    el.textContent = 'new';
    await Promise.resolve(); // MutationObserver callbacks run as microtasks
    expect($('#text', shadow(el)).textContent).toBe('new');
    expect(el.title).toBe('new');
  });

  it('keeps an author title when the text changes after connect', async () => {
    const el = document.createElement('base-text-fit');
    el.setAttribute('title', 'Custom tooltip');
    el.textContent = 'old';
    document.body.appendChild(el);
    el.textContent = 'new';
    await Promise.resolve();
    expect(el.title).toBe('Custom tooltip');
  });

  it('retitles on reconnect when the text changed while detached', () => {
    const el = document.createElement('base-text-fit');
    el.textContent = 'first';
    document.body.appendChild(el);
    document.body.removeChild(el);
    el.textContent = 'second';
    document.body.appendChild(el);
    expect(el.title).toBe('second');
  });

  it('re-renders on fonts loadingdone while connected, and not after disconnect', () => {
    const el = document.createElement('base-text-fit');
    el.textContent = 'font swap';
    document.body.appendChild(el);
    const textEl = $('#text', shadow(el));

    textEl.textContent = 'stale';
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(textEl.textContent).toBe('font swap');

    document.body.removeChild(el);
    textEl.textContent = 'stale';
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(textEl.textContent).toBe('stale');
  });

  it('warns once that hyphenate is a no-op, however many elements set it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 2; i++) {
      const el = document.createElement('base-text-fit');
      el.setAttribute('hyphenate', '');
      document.body.appendChild(el);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/hyphenate attribute is a no-op/);
  });
});

describe('base-text-fit mode=justify', () => {
  it('renders justified lines as block spans with word-spacing', async () => {
    const el = document.createElement('base-text-fit');
    el.setAttribute('mode', 'justify');
    el.setAttribute('lines', '0');
    // Use text where middle lines don't perfectly fill 200px (25 chars at 8px/char)
    el.textContent = 'over the lazy dog and then some more words to fill this out well';
    document.body.appendChild(el);
    await new Promise(r => setTimeout(r, 0));
    const spans = $$('.jl', shadow(el));
    expect(spans.length).toBeGreaterThan(1);
    // At least one non-last line should have word-spacing (lines that don't fill maxWidth exactly)
    const hasJustified = Array.from(spans).slice(0, -1).some(s => s.style.cssText.includes('word-spacing'));
    expect(hasJustified).toBe(true);
    // Last line should NOT have word-spacing (left-aligned)
    expect(spans[spans.length - 1].style.cssText).not.toContain('word-spacing');
  });

  it('truncates last line when lines limit exceeded', async () => {
    const el = document.createElement('base-text-fit');
    el.setAttribute('mode', 'justify');
    el.setAttribute('lines', '2');
    el.textContent = 'word '.repeat(100);
    document.body.appendChild(el);
    await new Promise(r => setTimeout(r, 0));
    const spans = $$('.jl', shadow(el));
    expect(spans.length).toBe(2);
    expect(spans[1].textContent).toBe(`${FIVE_WORDS}…`);
  });

  it('renders single line without word-spacing when text fits', async () => {
    const el = document.createElement('base-text-fit');
    el.setAttribute('mode', 'justify');
    el.setAttribute('lines', '0');
    el.textContent = 'Short text';
    document.body.appendChild(el);
    await new Promise(r => setTimeout(r, 0));
    const spans = $$('.jl', shadow(el));
    expect(spans.length).toBe(1);
    // Single line = last line, no word-spacing
    expect(spans[0].style.wordSpacing).toBe('');
  });
});

describe('base-text-fit mode=wrap', () => {
  it('wraps and truncates last line with ellipsis when exceeding lines limit', async () => {
    const { textEl } = await mountText('word '.repeat(100), { mode: 'wrap', lines: '3' });
    expect(textEl.textContent).toBe(`${FIVE_WORDS} \n${FIVE_WORDS} \n${FIVE_WORDS}…`);
  });

  it('keeps text that fits one line on one line', async () => {
    const { textEl } = await mountText('tiny', { mode: 'wrap', lines: '2' });
    expect(textEl.textContent).toBe('tiny');
  });
});
