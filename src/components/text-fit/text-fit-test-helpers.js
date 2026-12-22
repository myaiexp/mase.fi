// Shared canvas and ResizeObserver mocks and the mount helper for the <base-text-fit> test files
import { beforeAll, vi } from 'vitest';
import { $, shadow } from '../../dom-test-helpers.js';

// Every ResizeObserver the component constructs, so lifecycle tests can assert
// on the exact instance it disconnects.
/** @type {{ disconnect: import('vitest').Mock }[]} */
export const resizeObservers = [];

/** Registers the mocks, then imports the component; call at the top level of a test file. */
export function installTextFitHooks() {
  // Canvas mock MUST be installed before pretext initializes.
  // Pretext caches the canvas context as a module-level singleton on first use.
  beforeAll(async () => {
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

    await import('./text-fit.js'); // registers <base-text-fit>
  });
}

/**
 * Mount an element, let the 200px ResizeObserver callback land, return its #text.
 * At 8px per character a line holds 25 characters.
 * @param {string} text
 * @param {Record<string, string>} [attrs]
 */
export async function mountText(text, attrs = {}) {
  const el = document.createElement('base-text-fit');
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.textContent = text;
  document.body.appendChild(el);
  await new Promise(r => setTimeout(r, 0));
  return { el, textEl: $('#text', shadow(el)) };
}
