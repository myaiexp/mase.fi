// Typed DOM lookups, a mount for empty elements by id, a key press, geometry, text-width,
// font-load and reduced-motion stubs, a literal-markup assertion, a document-listener
// tracker and a next-task wait for the test suites: a missing element throws, never
// returns null. Every lookup takes the selector first and the scope second, like
// querySelector on a root.
import { expect, vi } from 'vitest';

/**
 * The first match for `sel` under `root`. A miss throws with the selector, which
 * reads better in a failure than the TypeError a null dereference would give.
 * @param {string} sel
 * @param {ParentNode} [root]
 * @returns {HTMLElement}
 */
export function $(sel, root = document) {
  const el = root.querySelector(sel);
  if (!el) throw new Error(`no element matches ${sel}`);
  return /** @type {HTMLElement} */ (el);
}

/**
 * Every match for `sel` under `root`, as an array.
 * @param {string} sel
 * @param {ParentNode} [root]
 * @returns {HTMLElement[]}
 */
export function $$(sel, root = document) {
  return /** @type {HTMLElement[]} */ ([...root.querySelectorAll(sel)]);
}

/**
 * The element with id `id`; throws when the document has none.
 * @param {string} id
 * @returns {HTMLElement}
 */
export function byId(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`no element has id ${id}`);
  return el;
}

/**
 * Append one empty `tag` element per id to the body, in order, and return them in
 * that order. What the body already holds stays: clearing it is the suite's own step.
 * @template {keyof HTMLElementTagNameMap} [T='div']
 * @param {string[]} ids
 * @param {T} [tag]
 * @returns {HTMLElementTagNameMap[T][]}
 */
export function mountIds(ids, tag = /** @type {T} */ ('div')) {
  return ids.map((id) => {
    const el = document.createElement(tag);
    el.id = id;
    document.body.appendChild(el);
    return el;
  });
}

/**
 * A custom element's open shadow root. Throws when it has none, which in these
 * tests means the element never upgraded.
 * @param {Element} el
 * @returns {ShadowRoot}
 */
export function shadow(el) {
  if (!el.shadowRoot) throw new Error(`<${el.localName}> has no shadow root`);
  return el.shadowRoot;
}

/**
 * The first match for `sel` inside `host`'s shadow root; throws on a miss.
 * @param {string} sel
 * @param {Element} host
 * @returns {HTMLElement}
 */
export function $shadow(sel, host) {
  return $(sel, shadow(host));
}

/**
 * Every match for `sel` inside `host`'s shadow root, as an array.
 * @param {string} sel
 * @param {Element} host
 * @returns {HTMLElement[]}
 */
export function $$shadow(sel, host) {
  return $$(sel, shadow(host));
}

/**
 * Press `key` on `target` as a browser delivers it: bubbling, composed and cancelable.
 * jsdom performs no default action (no scroll, no text insertion, no focus move), so a
 * handler that must stop one shows it only through the returned event's `defaultPrevented`.
 * @param {EventTarget} target
 * @param {string} key
 * @param {KeyboardEventInit} [init] modifiers
 * @returns {KeyboardEvent}
 */
export function press(target, key, init = {}) {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

/**
 * Give `el` a fixed getBoundingClientRect. Unnamed sides default to a 100×40 box
 * at the given top, so a test names only the edges its maths reads.
 * @param {HTMLElement} el
 * @param {Partial<Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'width' | 'height'>>} rect
 */
export function stubRect(el, rect) {
  const { top = 0, left = 0, width = 100, height = 40 } = rect;
  const full = { top, left, width, height, bottom: top + height, right: left + width, ...rect };
  el.getBoundingClientRect = () => ({ ...full, x: full.left, y: full.top, toJSON: () => full });
}

/**
 * Drop stubRect's own-property override so the prototype method is visible again.
 * @param {HTMLElement} el
 */
export function unstubRect(el) {
  Reflect.deleteProperty(el, 'getBoundingClientRect');
}

/**
 * Stub OffscreenCanvas, which jsdom and node lack, so the real pretext library measures
 * every character as `charWidth` px wide. Call it before the first layout: pretext keeps
 * the first canvas context it gets for the life of the module. Assign the returned
 * object's `charWidth` to change what later measurements see, as a font swap does; an
 * entry in `fontWidths` is the width in that font alone.
 * @param {number} [charWidth]
 * @returns {{ charWidth: number, fontWidths: Record<string, number> }}
 */
export function stubTextMeasure(charWidth = 8) {
  /** @type {{ charWidth: number, fontWidths: Record<string, number> }} */
  const measure = { charWidth, fontWidths: {} };
  const ctx = {
    measureText: (/** @type {string} */ text) => ({
      width: text.length * (measure.fontWidths[ctx.font] ?? measure.charWidth),
    }),
    font: '',
  };
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return ctx; }
  });
  return measure;
}

/**
 * Give the document a `fonts` event target, which jsdom lacks. Call it before the code
 * under test first subscribes: font-load.js listens on the first one it sees.
 * @returns {{ loadingDone: () => void, restore: () => void }}
 */
export function stubFonts() {
  const fonts = new window.EventTarget();
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
  return {
    loadingDone: () => { fonts.dispatchEvent(new window.Event('loadingdone')); },
    restore: () => { Reflect.deleteProperty(document, 'fonts'); },
  };
}

/**
 * Stub matchMedia, which jsdom lacks, so prefers-reduced-motion reads as `reduced`.
 * Any other query reports no match, so code asking the wrong one fails its test.
 * Undo with vi.unstubAllGlobals().
 * @param {boolean} reduced
 */
export function stubReducedMotion(reduced) {
  vi.stubGlobal('matchMedia', (/** @type {string} */ query) => ({
    matches: reduced && query === '(prefers-reduced-motion: reduce)',
    media: query,
  }));
}

/**
 * Record document listeners from now on. `live()` names the event types added
 * since and not removed again; `restore()` puts the real methods back. A removal
 * counts only with the capture flag the listener was added with, as in the DOM.
 * @returns {{ live: () => string[], restore: () => void }}
 */
export function trackDocumentListeners() {
  const add = vi.spyOn(document, 'addEventListener');
  const remove = vi.spyOn(document, 'removeEventListener');
  /** @param {boolean | EventListenerOptions | undefined} options */
  const capture = (options) => (typeof options === 'object' ? !!options.capture : !!options);
  return {
    live: () => add.mock.calls
      .filter(([type, fn, opts]) => !remove.mock.calls.some(
        ([t, f, o]) => t === type && f === fn && capture(o) === capture(opts),
      ))
      .map(([type]) => type),
    restore: () => { add.mockRestore(); remove.mockRestore(); },
  };
}

/**
 * Record every listener added to window from now on; the returned function removes them.
 * A suite that wires a page module per test needs it: window outlives the test, so an
 * earlier test's handler would answer a later test's key press.
 * @returns {() => void}
 */
export function trackWindowListeners() {
  const add = vi.spyOn(window, 'addEventListener');
  return () => {
    for (const [type, fn, opts] of add.mock.calls) window.removeEventListener(type, fn, opts);
    add.mockRestore();
  };
}

/**
 * Resolve in the next task, after every queued microtask and any zero-delay timer
 * set earlier. Await it for work that lands that late: the outside-click listener an
 * overlay attaches one task after opening, a MutationObserver or stubbed ResizeObserver
 * callback, or the continuation of an already settled promise.
 * @returns {Promise<void>}
 */
export function nextTask() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

/** A caller-supplied string that becomes an element if it ever reaches an HTML sink. */
export const HOSTILE_MARKUP = '<img src=x onerror=1>';

/**
 * Assert that `el` shows HOSTILE_MARKUP as literal text, not as a parsed element.
 * @param {Element} el
 */
export function expectLiteralMarkup(el) {
  expect(el.textContent).toBe(HOSTILE_MARKUP);
  expect(el.querySelector('img')).toBeNull();
}
