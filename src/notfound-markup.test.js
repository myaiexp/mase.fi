// @vitest-environment jsdom
// Exact markup the smart 404 renderers produce: the links and class vocabulary
// that 404.html's stylesheet targets, one state at a time.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderConfident, renderFuzzy, renderNone } from './notfound-page.js';
import { installNotFound, removeNotFound, PLAN, candidate } from './notfound-test-helpers.js';
import { byId, press, stubReducedMotion } from './dom-test-helpers.js';

const HOME = '<a href="/">mase.fi</a>';
const BIG = '<a class="big" href="/explorer"><span class="arr">→</span><span class="bu">/explorer</span>'
  + '<span class="bname">map explorer</span></a>';
const CANDIDATES = [candidate('/explorer', 'map explorer', 1), candidate('/games', '', 2)];

beforeEach(() => {
  installNotFound();
  vi.useFakeTimers();
});

afterEach(removeNotFound);

describe('smart 404 markup', () => {
  it('confident state: label, suggestion, tail note and both hint rows', () => {
    renderConfident('/explorer/operator', { ...PLAN, state: 'confident', tail: '/operator', diff: true });

    expect(byId('sugg').innerHTML).toBe(`<div class="label">did you mean</div>${BIG}`);
    expect(byId('tailnote').innerHTML).toBe('the tail <b>/operator</b> matched nothing · the head resolves');
    expect(byId('fhints').innerHTML).toBe(
      `<span class="hint-d">esc or any key to stay · enter to go now · ${HOME} for the full directory</span>`
      + `<span class="hint-m">${HOME} · tap anywhere to stay</span>`,
    );
  });

  it('confident state with reduced motion: hints promise no key or tap, as none is wired', () => {
    stubReducedMotion(true);
    renderConfident('/explorer/x', { ...PLAN, state: 'confident', tail: '/x', diff: false });

    expect(byId('fhints').innerHTML).toBe(
      `<span class="hint-d">${HOME} for the full directory</span><span class="hint-m">${HOME}</span>`,
    );
    press(document, 'Enter');
    press(document, 'Escape');
    document.body.dispatchEvent(new Event('touchstart', { bubbles: true }));
    expect(location.replace).not.toHaveBeenCalled();
    expect(byId('countbox').hidden).toBe(false);
  });

  it('a suggestion without a caption has no caption span', () => {
    renderConfident('/explorer/x', { ...PLAN, state: 'confident', targetCaption: '', tail: '/x', diff: false });
    expect(byId('sugg').querySelector('.bname')).toBeNull();
  });

  it('fuzzy state: candidate rows, footer and hints', () => {
    renderFuzzy('/explrer', CANDIDATES);

    expect(byId('sugg').innerHTML).toBe(
      '<div class="label">closest matches</div><div class="cands">'
      + '<a class="cand first" href="/explorer"><span class="croute">→ /explorer</span>'
      + '<span class="cname">map explorer</span><span class="creason">1 char off</span></a>'
      + '<a class="cand" href="/games"><span class="croute">→ /games</span>'
      + '<span class="creason">2 chars off</span></a></div>'
      + '<div class="cfoot">no auto-redirect — pick one, or <a href="/">browse everything</a>.</div>',
    );
    expect(byId('fhints').innerHTML).toBe(
      '<span class="hint-d">1–2 to jump · h for home</span>'
      + `<span class="hint-m">${HOME} for the full directory</span>`,
    );
  });

  it('none state: home suggestion and hints', () => {
    renderNone(0);

    expect(byId('sugg').innerHTML).toBe(
      '<a class="big" href="/"><span class="arr">→</span><span class="bu">mase.fi</span>'
      + '<span class="bname">the full directory</span></a>',
    );
    expect(byId('fhints').innerHTML).toBe(
      '<span class="hint-d">enter for home</span>'
      + `<span class="hint-m">${HOME} for the full directory</span>`,
    );
  });

  it('cancelling the countdown leaves the note and the short hints', () => {
    renderConfident('/explorer/x', { ...PLAN, state: 'confident', tail: '/x', diff: false });
    byId('staybtn').click();

    expect(byId('cancelnote').innerHTML).toBe(
      '<span class="x">✕ </span>redirect cancelled — staying put. '
      + `<a href="/explorer">/explorer</a> · ${HOME}`,
    );
    expect(byId('fhints').innerHTML).toBe(
      `<span class="hint-d">${HOME} for the full directory</span><span class="hint-m">${HOME}</span>`,
    );
  });
});
