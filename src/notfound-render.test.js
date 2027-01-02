// @vitest-environment jsdom
// Renderer tests for the smart 404 page: fuzzy keyboard jumps, none-state Enter,
// 403 restyle, and renderConfident's wiring and truncation. Preview guard, HEAD
// ladder and countdown live in notfound-page.test.js.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderConfident, renderFuzzy, renderNone, applyRealStatus } from './notfound-page.js';
import { installNotFound, removeNotFound, PLAN, candidate } from './notfound-test-helpers.js';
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

const CANDIDATES = [candidate('/explorer', 'map explorer', 1), candidate('/games', 'games', 2)];

beforeEach(() => {
  ({ loc, replace, hrefWrites, fetchMock } = installNotFound());
});

afterEach(removeNotFound);

describe('renderFuzzy / renderNone / applyRealStatus / renderConfident', () => {
  it('1–n jumps to a candidate and h goes home', () => {
    renderFuzzy('/exploer', CANDIDATES);
    press(document, '2');
    expect(hrefWrites).toEqual(['/games']);
    hrefWrites.length = 0;
    press(document, 'h');
    expect(hrefWrites).toEqual(['/']);
  });

  it('any other key, and a digit without a candidate, does nothing', () => {
    renderFuzzy('/exploer', CANDIDATES);
    for (const key of ['0', '3', 'x', 'Enter', 'Escape']) press(document, key);
    expect(hrefWrites).toEqual([]);
  });

  it('1–n with ctrl/meta/alt held (browser tab switching) does not jump', () => {
    renderFuzzy('/exploer', CANDIDATES);
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
      press(document, '1', { [mod]: true });
      press(document, 'h', { [mod]: true });
    }
    expect(hrefWrites).toEqual([]);
  });

  it('a candidate with an unsafe target links home, by click and by number key', () => {
    renderFuzzy('/evil', [candidate('//evil.com', 'evil', 1)]);
    expect($('#sugg .cand').getAttribute('href')).toBe('/');
    press(document, '1');
    expect(hrefWrites).toEqual(['/']);
  });

  it('Enter on the none-state goes home', () => {
    renderNone(3);
    press(document, 'Enter');
    expect(hrefWrites).toEqual(['/']);
  });

  it('any other key on the none-state does nothing', () => {
    renderNone(3);
    for (const key of ['h', '1', 'Escape', ' ']) press(document, key);
    expect(hrefWrites).toEqual([]);
  });

  it('Enter with ctrl/meta/alt held on the none-state does not go home', () => {
    renderNone(3);
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) press(document, 'Enter', { [mod]: true });
    expect(hrefWrites).toEqual([]);
  });

  it('applyRealStatus restyles the page on a 403 and skips that probe in preview', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    await applyRealStatus('/secret');
    expect(byId('badge').textContent).toBe('HTTP 403');
    expect(byId('ghost').textContent).toBe('403');
    expect(byId('errline').textContent).toBe('error: forbidden');
    expect(document.title).toBe('mase.fi — forbidden');
    expect(byId('badge').classList.contains('warn')).toBe(true);
    expect(byId('dot').classList.contains('warn')).toBe(true);
    expect(getComputedStyle($('#sugg a.big')).fontSize).toBe('32px');

    loc.pathname = '/404.html';
    fetchMock.mockClear();
    await applyRealStatus('/secret');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // start() does not await this probe, so a throw would be an unhandled rejection.
  it('applyRealStatus keeps the 404 look when the probe gets no answer', async () => {
    fetchMock.mockRejectedValue(new TypeError('network down'));
    await expect(applyRealStatus('/secret')).resolves.toBeUndefined();
    expect(byId('badge').classList.contains('warn')).toBe(false);
    expect(byId('ghost').textContent).toBe('404');
  });

  it('renderConfident wires the suggestion and starts the countdown', () => {
    vi.useFakeTimers();
    renderConfident('/explorer/operator', { ...PLAN, state: 'confident', tail: '/operator', diff: true });
    const link = $('#sugg a.big');
    expect(link.getAttribute('href')).toBe('/explorer');
    expect(byId('tailnote').hidden).toBe(false);
    expect(byId('countbox').hidden).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(replace).toHaveBeenCalledWith('/explorer');
  });

  it('clamps an over-long typed path to 160 chars and explains the truncation', () => {
    vi.useFakeTimers();
    const long = '/explorer/' + 'x'.repeat(190); // 200 chars
    renderConfident(long, { ...PLAN, state: 'confident', tail: long.slice(9), diff: true });
    const shown = byId('phead').textContent + byId('ptail').textContent;
    expect(shown).toBe(long.slice(0, 160));
    expect(byId('pellip').hidden).toBe(false);
    const note = byId('pnote');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain('200 chars');
  });

  it('shows a path of exactly 160 chars whole, with no truncation note', () => {
    vi.useFakeTimers();
    const path = '/explorer/' + 'x'.repeat(150);
    renderConfident(path, { ...PLAN, state: 'confident', tail: path.slice(9), diff: true });
    expect(byId('phead').textContent + byId('ptail').textContent).toBe(path);
    expect(byId('pellip').hidden).toBe(true);
    expect(byId('pnote').hidden).toBe(true);
  });
});
