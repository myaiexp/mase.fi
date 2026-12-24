// Shared jsdom harness for the smart-404 DOM-driver tests
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';
import { stubReducedMotion } from './dom-test-helpers.js';
/** @import { Candidate, Route, Suggestion } from './notfound.js' */

// A writable location stand-in: replace() is a spy and href writes are recorded
// instead of navigating, so a test can assert on every redirect sink.
/** @param {{ pathname?: string, search?: string, origin?: string }} [opts] */
function stubLocation({ pathname = '/missing', search = '', origin = 'https://mase.fi' } = {}) {
  const replace = vi.fn();
  /** @type {string[]} */
  const hrefWrites = [];
  const loc = {
    pathname,
    search,
    origin,
    replace,
  };
  Object.defineProperty(loc, 'href', {
    configurable: true,
    get() { return `${loc.origin}${loc.pathname}${loc.search}`; },
    set(/** @type {string} */ v) { hrefWrites.push(v); },
  });
  vi.stubGlobal('location', loc);
  return { loc, replace, hrefWrites };
}

const PAGE = readFileSync(join(import.meta.dirname, '../404.html'), 'utf8');

/** Mount 404.html's own body and stylesheet, as shipped. Its script would call start()
 *  a second time, and its noscript rules are for a browser without scripting. */
function mountDom() {
  const page = new window.DOMParser().parseFromString(PAGE, 'text/html');
  for (const el of page.querySelectorAll('script, noscript')) el.remove();
  document.body.replaceChildren(...page.querySelectorAll('style'), ...page.body.childNodes);
}

// Document listeners added during a test. The page's keydown/click handlers
// would otherwise leak into the next test and fire against its DOM.
/** @type {[string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][]} */
const tracked = [];

/** @typedef {ReturnType<typeof installNotFound>} NotFoundEnv */

/** Stub location, matchMedia (motion allowed), fetch (every request 404s) and
 *  console.warn (a failed routes load warns), mount the page, and track document listeners. Returns the stubs. */
export function installNotFound() {
  tracked.length = 0;
  const { loc, replace, hrefWrites } = stubLocation();
  stubReducedMotion(false);
  /** @type {(url: string, opts?: RequestInit) => Promise<Record<string, unknown>>} */
  const notFound = async () => ({ ok: false, status: 404, json: async () => ({}) });
  const fetchMock = vi.fn(notFound);
  vi.stubGlobal('fetch', fetchMock);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  mountDom();
  const origAdd = document.addEventListener.bind(document);
  vi.spyOn(document, 'addEventListener').mockImplementation((type, fn, opts) => {
    tracked.push([type, fn, opts]);
    origAdd(type, fn, opts);
  });
  return { loc, replace, hrefWrites, fetchMock, warn };
}

/** Undo installNotFound: listeners, stubbed globals, spies, fake timers, DOM. */
export function removeNotFound() {
  for (const [type, fn, opts] of tracked) document.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
}

/** @type {Suggestion} The explorer suggestion the countdown/markup tests share. */
export const PLAN = { target: '/explorer', targetLabel: '/explorer', targetCaption: 'map explorer' };

/**
 * A fuzzy candidate (path-kind unless told otherwise).
 * @param {string} href
 * @param {string} caption
 * @param {number} distance
 * @param {Route['kind']} [kind]
 * @returns {Candidate}
 */
export function candidate(href, caption, distance, kind = 'path') {
  /** @type {Route} */
  const route = { href, label: href, caption, keys: [], kind };
  return { route, distance };
}
