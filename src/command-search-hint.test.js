// @vitest-environment jsdom
// The search hint against the real feed: a query that matches no loaded row is called
// "no matches" only when the feed holds every row it will ever show.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setupDom, type } from './command-test-helpers.js';
import { appData, entry } from './data-test-helpers.js';
import { byId } from './dom-test-helpers.js';
import {
  installFeedDom, removeFeedStubs, makeData, archiveData, later, lastIo, rows, sentinel,
} from './feed-test-helpers.js';

/** @import { AppData } from './types.js' */

vi.mock('./channels.js', () => ({ navigate: vi.fn() }));

/** @type {typeof import('./feed.js').renderFeed} */
let renderFeed;

beforeEach(async () => {
  vi.resetModules();
  installFeedDom();
  setupDom();
  ({ renderFeed } = await import('./feed.js'));
  (await import('./command.js')).initCommand(appData());
});

afterEach(removeFeedStubs);

/** @param {AppData} data */
const render = (data) => renderFeed('activity', data, { navigate: () => {} });
const hint = () => byId('cmd-hint').textContent;

const PARTIAL = 'no matches yet · scroll up for older · esc clear';
const NONE = 'no matches · esc clear';

describe('the command bar in each mode', () => {
  it('marks a search on the bar, which colours the prompt', () => {
    render(makeData(1));
    for (const [value, mode] of [['x', 'mode-search'], ['?', 'mode-help'], ['/h', 'mode-slash'], ['', undefined]]) {
      type(/** @type {string} */ (value));
      expect([...byId('cmd').classList].filter((c) => c.startsWith('mode-'))).toEqual(mode ? [mode] : []);
    }
  });

  it('takes the key hint of the "/" popup away when "?" opens help', () => {
    render(makeData(1));
    type('/h');
    expect(hint()).toContain('jump');
    type('?');
    expect(hint()).toBe('');
  });
});

describe('search hint while the feed has older rows to reveal', () => {
  it('points up instead of claiming there is no match, until the row is revealed', () => {
    render(makeData(450));
    type('commit 0'); // the oldest entry, two reveals away
    expect(hint()).toBe(PARTIAL);
    lastIo().fire(); // 200 → 400
    expect(hint()).toBe(PARTIAL);
    lastIo().fire(); // 400 → 450
    expect(hint()).toBe('esc clear');
  });

  it('says no matches once the last batch in memory is on screen without one', () => {
    render(makeData(250));
    type('zzz');
    expect(hint()).toBe(PARTIAL);
    lastIo().fire();
    expect(sentinel()).toBeNull();
    expect(hint()).toBe(NONE);
  });

  it('says no matches at once when every row fits in the first window', () => {
    render(makeData(20));
    type('zzz');
    expect(hint()).toBe(NONE);
  });

  it('is right for the new channel after a switch, in both directions', () => {
    render(makeData(450));
    type('zzz');
    render(makeData(20));
    expect(hint()).toBe(NONE);
    render(makeData(450));
    expect(hint()).toBe(PARTIAL);
  });
});

describe('search hint and the #activity archive', () => {
  it('points up while the archive is unread, then says no matches once it is merged', async () => {
    vi.stubGlobal('fetch', later((resolve) => resolve({
      ok: true,
      json: async () => ({ entries: [{ date: '2026-01-01T10:00', project: 'Helm', category: 'log', text: 'archived' }] }),
    })));
    render(archiveData(20));
    type('zzz');
    expect(hint()).toBe(PARTIAL);
    lastIo().fire();
    await vi.waitFor(() => expect(sentinel()).toBeNull());
    expect(rows()).toHaveLength(21);
    expect(hint()).toBe(NONE);
  });

  it('says no matches when the archive had nothing to add', async () => {
    vi.stubGlobal('fetch', later((resolve) => resolve({ ok: true, json: async () => ({ entries: [] }) })));
    render(archiveData(20));
    type('zzz');
    lastIo().fire();
    await vi.waitFor(() => expect(sentinel()).toBeNull());
    expect(hint()).toBe(NONE);
  });

  // The older rows exist but cannot be scrolled to, so neither other wording is true.
  it('claims only the loaded rows when the archive failed to load', async () => {
    vi.stubGlobal('fetch', later((_, reject) => reject(new Error('timeout'))));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(archiveData(20));
    type('zzz');
    lastIo().fire();
    await vi.waitFor(() => expect(sentinel()).toBeNull());
    expect(hint()).toBe('no matches in loaded rows · esc clear');
  });

  it.each(['', '/ho'])('leaves the hint alone when the feed ends while the input holds %j', async (value) => {
    render(makeData(250));
    type('zzz');
    type(value);
    const before = byId('cmd-hint').innerHTML;
    lastIo().fire();
    expect(sentinel()).toBeNull();
    expect(byId('cmd-hint').innerHTML).toBe(before);
  });
});

// The hint asks the feed (historyState), so how the feed marks its own nodes is its business.
describe('search hint and the nodes inside the feed', () => {
  const stripClasses = () => byId('feed').querySelectorAll('.feed-top-sentinel, .load-notice')
    .forEach((el) => el.removeAttribute('class'));

  it('still points up when the lazy-load sentinel has another class', () => {
    render(makeData(450));
    stripClasses();
    type('zzz');
    expect(hint()).toBe(PARTIAL);
  });

  it('still claims only the loaded rows when the failure notice has another class', () => {
    render(appData({ entries: [entry('log', 'activity')], loadFailed: true }));
    stripClasses();
    type('zzz');
    expect(hint()).toBe('no matches in loaded rows · esc clear');
  });
});

it('a hot file that failed to load is not reported as no matches', () => {
  render(appData({ entries: [entry('log', 'activity')], loadFailed: true }));
  type('zzz');
  expect(hint()).toBe('no matches in loaded rows · esc clear');
});
