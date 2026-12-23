// Shared test fixtures: full AppData, normalized entries and projects, fetch stubs
import { vi } from 'vitest';
import { emptyData } from './empty-data.js';

/** @import { AppData, Entry, Project, Stats } from './types.js' */
/** @typedef {Omit<Partial<AppData>, 'projects' | 'entries' | 'stats'> & { projects?: Partial<Project>[], entries?: Partial<Entry>[], stats?: Stats }} AppDataInit */

// A normalized entry as produced by fetchData(): { channel, category, date, nick, text, projectRef? }.
/**
 * @param {string} category
 * @param {string} channel
 * @param {Partial<Entry>} [extra]
 * @returns {Entry}
 */
export function entry(category, channel, extra = {}) {
  return {
    channel,
    category,
    date: '2026-01-01T00:00',
    nick: category === 'log' ? 'git' : 'mase',
    text: 't',
    projectRef: undefined,
    projectChannel: undefined,
    seq: 0,
    ...extra,
  };
}

/**
 * A full AppData with defaults, so a test names only the fields it cares about.
 * @param {AppDataInit} [init]
 * @returns {AppData}
 */
export function appData(init = {}) {
  // A fixed meta keeps fixtures deterministic; emptyData stamps Date.now().
  return /** @type {AppData} */ ({ ...emptyData([]), meta: { server: 'mase.fi', bootTime: 0 }, ...init });
}

/** @param {Partial<Project>} p @returns {Project} */
export function project(p) {
  return { name: undefined, channel: '', slug: '', description: '', links: [], heat: 0, lastActivity: 0, ...p };
}

/** @param {unknown} payload */
export function stubFetch(payload) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => payload }));
}

/**
 * A fetch that never answers until its signal aborts, then rejects with the abort
 * reason as a browser does. Without a signal it hangs for good. Returned unstubbed, so
 * a per-URL mock can hand it only the requests that should hang.
 */
export function hungFetch() {
  return vi.fn((/** @type {string} */ _url, /** @type {RequestInit | undefined} */ init) => (
    /** @type {Promise<never>} */ (new Promise((_, reject) => {
      const signal = init?.signal;
      signal?.addEventListener('abort', () => reject(signal.reason));
    }))
  ));
}

/**
 * Stub fetch with a real streamed Response: one chunk every `gapMs`, erroring on
 * abort as a browser's body does. `stallAfter` stops sending after that many
 * chunks without closing, like a connection that dies mid-download.
 * @param {Uint8Array[]} chunks
 * @param {number} gapMs
 * @param {{ stallAfter?: number, only?: string }} [opts] `only`: other URLs get a 404
 */
export function stubStreamedFetch(chunks, gapMs, { stallAfter = Infinity, only } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
    if (only && url !== only) return new Response('', { status: 404 });
    const signal = /** @type {AbortSignal} */ (init.signal);
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    return new Response(new ReadableStream({
      start(ctl) {
        let sent = 0;
        const step = () => {
          if (sent === chunks.length) return ctl.close();
          if (sent === stallAfter) return;
          ctl.enqueue(chunks[sent++]);
          timer = setTimeout(step, gapMs);
        };
        timer = setTimeout(step, gapMs);
        signal.addEventListener('abort', () => { clearTimeout(timer); ctl.error(signal.reason); });
      },
    }));
  }));
}

/** `payload` as JSON bytes cut into `n` near-equal chunks. @param {unknown} payload @param {number} n */
export function jsonChunks(payload, n) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const size = Math.ceil(bytes.length / n);
  return Array.from({ length: n }, (_, i) => bytes.slice(i * size, (i + 1) * size));
}
