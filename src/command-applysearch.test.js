// @vitest-environment jsdom
// applySearch (feed highlight round-trip) driven through initCommand: typing in
// the command input marks matching #feed rows and dims the rest, including a
// feed:relayout re-apply. The lower-level applySearch(el, term) unit tests
// against pretext-laid-out rows live in command-search.test.js.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setupDom, setChannels, ch, type, feedRow } from './command-test-helpers.js';
import { appData } from './data-test-helpers.js';
import { $, byId, press } from './dom-test-helpers.js';

vi.mock('./registry.js', () => ({
  getChannels: vi.fn(() => []),
  chAccent: vi.fn(() => 'oklch(0.620 0.140 78.0)'),
}));
vi.mock('./channels.js', () => ({
  navigate: vi.fn(),
}));
vi.mock('./data.js', () => ({
  entriesFor: vi.fn(() => []),
}));

/** @type {typeof import('./command.js')} */
let command;
/** @type {typeof import('./registry.js')} */
let registry;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  setupDom();
  registry = await import('./registry.js');
  await import('./channels.js');
  await import('./data.js');
  command = await import('./command.js');
});

describe('applySearch', () => {
  beforeEach(() => {
    setChannels(registry, [ch('home')]);
    byId('feed').append(feedRow('hello world', 'hello world'), feedRow('goodbye moon', 'goodbye moon'));
    command.initCommand(appData());
  });

  it('says no matches beside the clear hint when no row contains the query', () => {
    type('zzz');
    const hint = byId('cmd-hint').textContent;
    expect(hint).toContain('no matches');
    expect(hint).toContain('esc');
    expect(hint).toContain('clear');
  });

  it('does not say no matches when a row contains the query', () => {
    type('world');
    const hint = byId('cmd-hint').textContent;
    expect(hint).not.toContain('no matches');
    expect(hint).toContain('esc');
    expect(hint).toContain('clear');
  });

  it('lowercases the typed query, marks matching rows and dims non-matching ones', () => {
    type('WORLD');
    const rows = [...document.querySelectorAll('.feed-row')];
    expect(rows[0].classList.contains('search-dim')).toBe(false);
    expect($('mark', rows[0]).textContent).toBe('world');
    expect(rows[1].classList.contains('search-dim')).toBe(true);
    expect(rows[1].querySelector('mark')).toBeNull();
  });

  it('un-dims a row that the next query matches', () => {
    type('world');
    type('goodbye');
    expect([...document.querySelectorAll('.feed-row')].map((r) => r.classList.contains('search-dim'))).toEqual([true, false]);
  });

  it('clearing the query removes all marks and un-dims every row', () => {
    type('world');
    type('');
    expect(document.querySelector('mark')).toBeNull();
    expect(document.querySelector('.search-dim')).toBeNull();
  });

  // Once the input holds a "/" jump or "?" help it no longer shows the query, so
  // the feed must not stay dimmed for it under the popup.
  it.each(['/', '/ho', '?'])('typing %j over an active search drops its marks and dimming', (value) => {
    type('world');
    expect(document.querySelector('mark')).not.toBeNull();
    type(value);
    expect(document.querySelector('mark')).toBeNull();
    expect(document.querySelector('.search-dim')).toBeNull();
    expect([...document.querySelectorAll('.feed-row .msg')].map((m) => m.textContent))
      .toEqual(['hello world', 'goodbye moon']);
  });

  // The global shortcuts replace the input value from outside the input.
  it.each(['/', '?'])('the global %j shortcut drops an active search', (key) => {
    const input = type('world');
    input.blur();
    press(document.body, key);
    expect(input.value).toBe(key);
    expect(document.querySelector('mark')).toBeNull();
    expect(document.querySelector('.search-dim')).toBeNull();
  });

  it('a search replaced by "/" is not re-applied by a later feed:relayout', () => {
    type('world');
    type('/');
    byId('feed').dispatchEvent(new CustomEvent('feed:relayout'));
    expect(document.querySelector('mark')).toBeNull();
    expect(document.querySelector('.search-dim')).toBeNull();
  });

  function stripSearchMarkup() {
    for (const row of document.querySelectorAll('.feed-row')) {
      const msg = $('.msg', row);
      msg.textContent = /** @type {HTMLElement} */ (row).dataset.raw ?? null;
      row.classList.remove('search-dim');
    }
  }

  it('re-applies marks and dimming when feed:relayout rebuilds .msg content', () => {
    type('world');
    stripSearchMarkup();
    expect(document.querySelector('mark')).toBeNull();
    expect(document.querySelector('.search-dim')).toBeNull();

    byId('feed').dispatchEvent(new CustomEvent('feed:relayout'));

    const rows = [...document.querySelectorAll('.feed-row')];
    expect(rows[0].classList.contains('search-dim')).toBe(false);
    expect($('mark', rows[0]).textContent).toBe('world');
    expect(rows[1].classList.contains('search-dim')).toBe(true);
    expect(rows[1].querySelector('mark')).toBeNull();
  });

  // Scroll-up, the archive load and a channel switch all change the rows under an
  // active search and announce it only through feed:relayout.
  it('drops "no matches" when feed:relayout brings in a matching row', () => {
    type('zzz');
    expect(byId('cmd-hint').textContent).toContain('no matches');
    byId('feed').prepend(feedRow('older zzz row', 'older zzz row'));
    byId('feed').dispatchEvent(new CustomEvent('feed:relayout'));
    expect(byId('cmd-hint').textContent).not.toContain('no matches');
    expect(byId('cmd-hint').textContent).toContain('clear');
  });

  it('says no matches when feed:relayout replaces the rows with none that match', () => {
    type('world');
    expect(byId('cmd-hint').textContent).not.toContain('no matches');
    byId('feed').replaceChildren(feedRow('another channel', 'another channel'));
    byId('feed').dispatchEvent(new CustomEvent('feed:relayout'));
    expect(byId('cmd-hint').textContent).toContain('no matches');
  });

  it.each(['/ho', ''])('feed:relayout leaves the hint alone when the input holds %j', (value) => {
    type('world');
    type(value);
    const before = byId('cmd-hint').innerHTML;
    byId('feed').dispatchEvent(new CustomEvent('feed:relayout'));
    expect(byId('cmd-hint').innerHTML).toBe(before);
  });

  it('is a no-op on feed:relayout when no search term is active', () => {
    byId('feed').dispatchEvent(new CustomEvent('feed:relayout'));
    expect(document.querySelector('mark')).toBeNull();
    expect(document.querySelector('.search-dim')).toBeNull();
    expect([...document.querySelectorAll('.feed-row .msg')].map((m) => m.textContent))
      .toEqual(['hello world', 'goodbye moon']);
  });
});
