// @vitest-environment jsdom
// start() end to end: the smart-404 ladder from typed path to rendered state —
// junk guard, parent-prefix HEAD hit, fuzzy rung (unique hit → countdown, close
// candidates → pick-list), none state. HEADs and GET /projects.json are served
// separately so each rung is driven on its own.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { start } from './notfound-page.js';
import { installNotFound, removeNotFound } from './notfound-test-helpers.js';
import { hungFetch } from './data-test-helpers.js';
import { $, byId, press } from './dom-test-helpers.js';
/** @import { NotFoundEnv } from './notfound-test-helpers.js' */

/** @type {NotFoundEnv['loc']} */
let loc;
/** @type {NotFoundEnv['replace']} */
let replace;
/** @type {NotFoundEnv['hrefWrites']} */
let hrefWrites;
/** @type {NotFoundEnv['fetchMock']} */
let fetchMock;
/** @type {NotFoundEnv['warn']} */
let warn;

beforeEach(() => {
  ({ loc, replace, hrefWrites, fetchMock, warn } = installNotFound());
  vi.useFakeTimers();
});

afterEach(removeNotFound);

/** @param {string} slug @param {string} url @param {string} [desc] */
const project = (slug, url, desc = '') => ({ slug, name: slug, desc, url });
const EXPLORER = project('explorer', 'https://mase.fi/explorer', 'map explorer');
const GAMES = project('games', 'https://mase.fi/games');

// HEAD answers 200 for paths in `live`, 403 for paths in `forbidden` and 404 otherwise; GET /projects.json
// serves `projects`, or 404s when it is null. Any other GET 404s, so a routes
// load from the full updates.json feed finds nothing.
/** @param {{ live?: string[], forbidden?: string[], projects?: unknown[] | null }} [served] */
function serve({ live = [], forbidden = [], projects = null } = {}) {
  fetchMock.mockImplementation(async (url, opts = {}) => {
    if (opts.method === 'HEAD') {
      const ok = live.includes(url);
      return { ok, status: ok ? 200 : forbidden.includes(url) ? 403 : 404 };
    }
    if (!projects || url !== '/projects.json') return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ projects }) };
  });
}

// Every request start() made, as "METHOD url", sorted: HEADs and the routes GET
// interleave by design (they run in parallel), so only the set is stable.
const requests = () => fetchMock.mock.calls.map(([u, o]) => `${o?.method ?? 'GET'} ${u}`).sort();
const bigLink = () => $('#sugg a.big');
// Run well past the 5s countdown: a confident plan has redirected once by then.
const runOut = () => vi.advanceTimersByTime(10_000);

describe('start() — the matching ladder', () => {
  it('skips the ladder on junk paths', async () => {
    loc.pathname = '/wp-admin/setup.php';
    await start();
    // applyRealStatus still HEADs the typed path (403 vs 404 restyle);
    // parent prefixes and projects.json must not run.
    expect(requests()).toEqual(['HEAD /wp-admin/setup.php']);
    expect(bigLink().getAttribute('href')).toBe('/');
    expect(byId('phead').textContent).toBe('/wp-admin/setup.php');
    // 404.html ships that link; only the rendered none state answers Enter.
    press(document, 'Enter');
    expect(hrefWrites).toEqual(['/']);
  });

  it('a live parent prefix wins: countdown to it, named from projects.json', async () => {
    loc.pathname = '/explorer/operator';
    // The project url's trailing slash must not hide its name from the prefix.
    serve({ live: ['/explorer'], projects: [GAMES, { ...EXPLORER, url: 'https://mase.fi/explorer/' }] });
    await start();
    expect(requests()).toEqual(['GET /projects.json', 'HEAD /explorer', 'HEAD /explorer/operator']);
    expect(bigLink().getAttribute('href')).toBe('/explorer');
    expect($('.bname', bigLink()).textContent).toBe('map explorer');
    expect(byId('tailnote').hidden).toBe(false);
    expect(byId('tailnote').textContent).toContain('/operator');
    vi.advanceTimersByTime(4999);
    expect(replace).not.toHaveBeenCalled();
    runOut();
    expect(replace).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith('/explorer');
  });

  it('in preview, ?p= drives the ladder and the real-status HEAD is skipped', async () => {
    loc.pathname = '/404.html';
    loc.search = '?p=/explorer/x';
    serve({ live: ['/explorer'] });
    await start();
    expect(requests()).toEqual(['GET /projects.json', 'HEAD /explorer']);
    expect(byId('phead').textContent).toBe('/explorer');
    expect(byId('ptail').textContent).toBe('/x');
    expect(bigLink().getAttribute('href')).toBe('/explorer');
  });

  it('a unique fuzzy hit counts down to that route with no tail diff', async () => {
    loc.pathname = '/exploer';
    serve({ projects: [EXPLORER, GAMES] });
    await start();
    expect(requests()).toEqual(['GET /projects.json', 'HEAD /exploer']);
    expect(byId('phead').textContent).toBe('/exploer');
    expect(bigLink().getAttribute('href')).toBe('/explorer');
    expect(byId('tailnote').hidden).toBe(true);
    runOut();
    expect(replace).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith('/explorer');
  });

  it('never counts down to the path that just 404\'d (an EXTRA_ROUTES path that is down)', async () => {
    loc.pathname = '/demos/';
    serve({ projects: [EXPLORER, GAMES] });
    await start();
    expect(bigLink().getAttribute('href')).toBe('/');
    expect(byId('countbox').hidden).toBe(true);
    runOut();
    expect(replace).not.toHaveBeenCalled();
  });

  it('never counts down to a parent prefix the probe already found dead', async () => {
    loc.pathname = '/explorer/operator';
    serve({ projects: [EXPLORER, GAMES] });
    await start();
    expect(requests()).toContain('HEAD /explorer');
    expect(document.querySelector('#sugg a[href="/explorer"]')).toBeNull();
    runOut();
    expect(replace).not.toHaveBeenCalled();
  });

  it('a project route whose deployment is down does not loop on itself', async () => {
    loc.pathname = '/explorer';
    serve({ projects: [{ ...EXPLORER, url: 'https://mase.fi/explorer/' }, GAMES] });
    await start();
    expect(document.querySelector('#sugg a[href^="/explorer"]')).toBeNull();
    runOut();
    expect(replace).not.toHaveBeenCalled();
  });

  it('a project that moved to a subdomain redirects to its *.mase.fi origin', async () => {
    loc.pathname = '/prospect';
    serve({ projects: [project('prospect', 'https://prospect.mase.fi', 'lead finder')] });
    await start();
    expect(bigLink().getAttribute('href')).toBe('https://prospect.mase.fi');
    expect($('.bname', bigLink()).textContent).toBe('lead finder — moved to a subdomain');
    runOut();
    expect(replace).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith('https://prospect.mase.fi');
  });

  it('off-site project urls never become a redirect target', async () => {
    loc.pathname = '/evil';
    serve({
      projects: [
        project('evil', 'https://mase.fi.evil.com/'),
        project('evil', 'https://evil.com/evil'),
        project('evil', 'javascript:alert(1)'),
      ],
    });
    await start();
    expect(document.querySelector('#sugg .cand')).toBeNull();
    expect(bigLink().getAttribute('href')).toBe('/');
    expect($('.bname', bigLink()).textContent).toBe('the full directory');
    runOut();
    expect(replace).not.toHaveBeenCalled();
    expect(hrefWrites).toEqual([]);
  });

  // The host is mase.fi, so buildRoutes keeps the row; its path alone is a scheme-relative url.
  it('a mase.fi url whose path is //host links home and never redirects', async () => {
    loc.pathname = '/evil.com';
    serve({ projects: [project('evil', 'https://mase.fi//evil.com/x')] });
    await start();
    expect($('.bu', bigLink()).textContent).toBe('/evil.com');
    expect(bigLink().getAttribute('href')).toBe('/');
    runOut();
    expect(replace).not.toHaveBeenCalled();
    expect(hrefWrites).toEqual([]);
  });

  it('close candidates render a pick-list and never auto-redirect', async () => {
    loc.pathname = '/game';
    serve({ projects: [GAMES, project('gems', 'https://mase.fi/gems')] });
    await start();
    const cands = [...document.querySelectorAll('#sugg .cand')];
    expect(cands.map((a) => a.getAttribute('href'))).toEqual(['/games', '/gems']);
    expect($('.creason', cands[0]).textContent).toBe('1 char off');
    expect(document.querySelector('#sugg a.big')).toBeNull();
    expect(byId('countbox').hidden).toBe(true);
    runOut();
    expect(replace).not.toHaveBeenCalled();
    expect(hrefWrites).toEqual([]);
  });

  it('no prefix and no fuzzy hit: none state counts real projects, not EXTRA_ROUTES', async () => {
    loc.pathname = '/zzqqxx/deep';
    serve({ projects: [EXPLORER, GAMES] });
    await start();
    expect(requests()).toEqual(['GET /projects.json', 'HEAD /zzqqxx', 'HEAD /zzqqxx/deep']);
    expect(bigLink().getAttribute('href')).toBe('/');
    expect($('.bname', bigLink()).textContent).toBe('the full directory — 2 active projects');
    expect(byId('countbox').hidden).toBe(true);
    runOut();
    expect(replace).not.toHaveBeenCalled();
  });

  it('with projects.json down, EXTRA_ROUTES still match and a miss falls to plain none', async () => {
    serve();
    loc.pathname = '/blgo';
    await start();
    expect(bigLink().getAttribute('href')).toBe('/blog');
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0])).toContain('/projects.json HTTP 404');

    removeNotFound();
    ({ loc, replace } = installNotFound());
    vi.useFakeTimers();
    loc.pathname = '/zzqqxx';
    await start();
    expect(bigLink().getAttribute('href')).toBe('/');
    expect($('.bname', bigLink()).textContent).toBe('the full directory');
    runOut();
    expect(replace).not.toHaveBeenCalled();
  });

  // The renderers replace the suggestion, and the 403 answer can land on either side of that.
  it.each([
    { when: 'before', headMs: 0, routesMs: 100 },
    { when: 'after', headMs: 100, routesMs: 0 },
  ])('a 403 that arrives $when the suggestion renders restyles the page', async ({ headMs, routesMs }) => {
    loc.pathname = '/explorer/secret';
    serve({ live: ['/explorer'], forbidden: ['/explorer/secret'], projects: [EXPLORER] });
    const answer = /** @type {NonNullable<ReturnType<typeof fetchMock.getMockImplementation>>} */ (fetchMock.getMockImplementation());
    fetchMock.mockImplementation(async (url, opts) => {
      const ms = url === '/projects.json' ? routesMs : url === '/explorer/secret' ? headMs : 0;
      await new Promise((resolve) => { setTimeout(resolve, ms); });
      return answer(url, opts);
    });
    start();
    await vi.advanceTimersByTimeAsync(200);
    expect(bigLink().getAttribute('href')).toBe('/explorer');
    expect(getComputedStyle(bigLink()).fontSize).toBe('32px');
    expect(byId('badge').classList.contains('warn')).toBe(true);
    expect(byId('dot').classList.contains('warn')).toBe(true);
  });

  it('a 404 keeps the full-size suggestion', async () => {
    loc.pathname = '/explorer/x';
    serve({ live: ['/explorer'] });
    await start();
    expect(getComputedStyle(bigLink()).fontSize).toBe('38px');
  });

  it('a hung projects.json is cut off at 1500ms: the page still renders, with a warning', async () => {
    loc.pathname = '/blgo';
    const hung = hungFetch();
    fetchMock.mockImplementation((url, opts) => (
      opts?.method === 'HEAD' ? Promise.resolve({ ok: false, status: 404 }) : hung(url, opts)
    ));
    const done = start();
    await vi.advanceTimersByTimeAsync(1500);
    await done;
    expect(bigLink().getAttribute('href')).toBe('/blog');
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0])).toContain('/projects.json timed out');
  });
});
