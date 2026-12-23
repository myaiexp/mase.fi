// Tests for the feed files' inactivity timeout: slow downloads finish, stalled ones abort
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchFeedJson, fetchJson, FETCH_TIMEOUT_MS } from './fetch-json.js';
import { fetchData } from './data.js';
import { loadArchive } from './data-archive.js';
import { appData, jsonChunks, stubStreamedFetch } from './data-test-helpers.js';

// Seven gaps of 5s (six chunks, then the close): 35s in total, never 8s of silence.
const GAP_MS = 5000;
const SLOW_TOTAL_MS = GAP_MS * 7;
const slowChunks = (/** @type {unknown} */ payload) => jsonChunks(payload, 6);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchFeedJson', () => {
  it('loads a body that keeps arriving past the timeout', async () => {
    stubStreamedFetch(slowChunks({ entries: ['a', 'b'] }), GAP_MS);
    const settled = expect(fetchFeedJson('/x')).resolves.toEqual({ entries: ['a', 'b'] });
    await vi.advanceTimersByTimeAsync(SLOW_TOTAL_MS);
    await settled;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts a body that stalls, one timeout after its last chunk', async () => {
    stubStreamedFetch(slowChunks({ entries: ['a', 'b'] }), GAP_MS, { stallAfter: 3 });
    let failed = false;
    const p = fetchFeedJson('/x');
    p.catch(() => { failed = true; });
    const settled = expect(p).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(GAP_MS * 3 + FETCH_TIMEOUT_MS - 1);
    expect(failed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await settled;
  });

  it('aborts when no headers arrive within the timeout', async () => {
    vi.stubGlobal('fetch', vi.fn((/** @type {string} */ _url, /** @type {RequestInit & { signal: AbortSignal }} */ init) => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    })));
    const settled = expect(fetchFeedJson('/x')).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS);
    await settled;
  });

  it('gives the body a full window however late the headers came', async () => {
    const [chunk] = jsonChunks([1], 1);
    vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ _url, /** @type {RequestInit & { signal: AbortSignal }} */ init) => {
      await new Promise((resolve) => { setTimeout(resolve, 7000); });
      return new Response(new ReadableStream({
        start(ctl) {
          init.signal.addEventListener('abort', () => ctl.error(init.signal.reason));
          setTimeout(() => { if (!init.signal.aborted) { ctl.enqueue(chunk); ctl.close(); } }, 7000);
        },
      }));
    }));
    const settled = expect(fetchFeedJson('/x')).resolves.toEqual([1]);
    await vi.advanceTimersByTimeAsync(14_000);
    await settled;
  });

  it('decodes a multi-byte character split across chunks', async () => {
    const bytes = new TextEncoder().encode('["pörssi → 🎮"]');
    stubStreamedFetch(Array.from(bytes, (b) => Uint8Array.of(b)), 1);
    const settled = expect(fetchFeedJson('/x')).resolves.toEqual(['pörssi → 🎮']);
    await vi.advanceTimersByTimeAsync(bytes.length + 1);
    await settled;
  });

  it('rejects a body cut off mid-JSON', async () => {
    stubStreamedFetch(slowChunks({ entries: ['a', 'b'] }).slice(0, 3), 1);
    const settled = expect(fetchFeedJson('/x')).rejects.toBeInstanceOf(SyntaxError);
    await vi.advanceTimersByTimeAsync(10);
    await settled;
  });

  it('rejects a non-2xx', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"entries":[]}', { status: 503 })));
    await expect(fetchFeedJson('/x')).rejects.toThrow('/x HTTP 503');
  });
});

describe('which loads the timeout caps in total', () => {
  it('fetchJson still cuts off a slow body at the total cap', async () => {
    stubStreamedFetch(slowChunks([1, 2, 3, 4, 5, 6]), GAP_MS);
    const settled = expect(fetchJson('/x')).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS);
    await settled;
  });

  it('fetchData loads updates.json over a slow link', async () => {
    const payload = { projects: [], entries: [{ category: 'daily', date: '2026-01-01', text: 'slow but fine' }] };
    stubStreamedFetch(slowChunks(payload), GAP_MS, { only: '/updates.json' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = fetchData();
    await vi.advanceTimersByTimeAsync(SLOW_TOTAL_MS);
    const data = await p;
    expect(data.loadFailed).toBe(false);
    expect(data.entries.map((e) => e.text)).toEqual(['slow but fine']);
  });

  it('loadArchive loads the archive over a slow link', async () => {
    const payload = { entries: [{ category: 'log', date: '2026-01-01', text: 'old commit' }] };
    stubStreamedFetch(slowChunks(payload), GAP_MS, { only: '/updates-archive.json' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = loadArchive(appData({ hasArchive: true }));
    await vi.advanceTimersByTimeAsync(SLOW_TOTAL_MS);
    const data = await p;
    expect(data.archiveLoaded).toBe(true);
    expect(data.entries.map((e) => e.text)).toEqual(['old commit']);
  });
});
