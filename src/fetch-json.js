// Time-boxed fetch primitives shared by the data loaders and the 404 page

// A hung fetch with no AbortSignal stalls whatever awaits it — main.js awaits
// fetchData with no timeout of its own — so every loader goes through this cap.
export const FETCH_TIMEOUT_MS = 8000;

/**
 * fetch(url, init) aborted after `timeoutMs`. `read` runs on the Response inside
 * the time box, so a body that stalls mid-stream is cut off too; the default
 * returns the Response as-is. `read` may call `rearm` to restart the full window,
 * which turns the total cap into an inactivity one. Rejects on network error or
 * timeout.
 * A plain setTimeout rather than AbortSignal.timeout: the latter runs on
 * engine-internal timers that test fake timers cannot advance.
 *
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {number} [timeoutMs]
 * @param {(r: Response, rearm: () => void) => unknown} [read] default hands back the Response itself
 * @returns {Promise<unknown>}
 */
export async function fetchWithTimeout(url, init = {}, timeoutMs = FETCH_TIMEOUT_MS, read = (r) => r) {
  const ctl = new AbortController();
  const arm = () => setTimeout(() => ctl.abort(new DOMException(`${url} timed out`, 'TimeoutError')), timeoutMs);
  let timer = arm();
  const rearm = () => {
    clearTimeout(timer);
    timer = arm();
  };
  try {
    return await read(await fetch(url, { ...init, signal: ctl.signal }), rearm);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Throw on a non-2xx: a 4xx/5xx with a JSON error body (e.g. from a reverse
 * proxy) would otherwise parse as data and degrade silently instead of reaching
 * the caller's failure path.
 * @param {string} url
 * @param {Response} r
 */
function assertOk(url, r) {
  if (!r.ok) throw new Error(`${url} HTTP ${r.status}`);
}

/**
 * GET `url` and parse the body as JSON, all within `timeoutMs`. Rejects on
 * network error, timeout, a non-2xx status, or an unparseable body. For small
 * files; a feed file goes through fetchFeedJson.
 * @param {string} url
 * @param {number} [timeoutMs]
 * @returns {Promise<unknown>} untyped JSON: callers narrow it
 */
export function fetchJson(url, timeoutMs = FETCH_TIMEOUT_MS) {
  return fetchWithTimeout(url, {}, timeoutMs, (r) => {
    assertOk(url, r);
    return r.json();
  });
}

/**
 * fetchJson for the feed files, which are hundreds of KB gzipped and growing: a
 * cap on total time would fail every visitor below some bandwidth, on every
 * reload. The timeout limits silence instead: FETCH_TIMEOUT_MS until the headers,
 * then again from each chunk, so only a stalled transfer is aborted.
 * @param {string} url
 * @returns {Promise<unknown>} untyped JSON: callers narrow it
 */
export function fetchFeedJson(url) {
  return fetchWithTimeout(url, {}, FETCH_TIMEOUT_MS, async (r, rearm) => {
    assertOk(url, r);
    // No stream to watch (test stubs): the body read stays under the armed timer.
    if (!r.body) return r.json();
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      rearm();
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  });
}
