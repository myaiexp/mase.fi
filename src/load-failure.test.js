// @vitest-environment jsdom
// A failed /updates.json or /updates-archive.json load becomes one sentence in
// the pane, and the home card stops calling the log live — so a stranger can
// tell a failure from an empty day. Until the load settles, index.html's own
// notice says it is under way.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appData, stubFetch } from './data-test-helpers.js';
import { stubReducedMotion } from './dom-test-helpers.js';
import { archiveData, ioInstances, installFeedDom, later, removeFeedStubs, rows } from './feed-test-helpers.js';

/** @import { AppData } from './types.js' */

/** @type {typeof import('./feed.js').renderFeed} */
let renderFeed;
/** @type {typeof import('./data.js').fetchData} */
let fetchData;
/** @type {typeof import('./data.js').loadArchive} */
let loadArchive;
/** @type {typeof import('./pinned.js').renderPinned} */
let renderPinned;

beforeEach(async () => {
  vi.resetModules();
  installFeedDom();
  stubReducedMotion(true);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  ({ renderFeed } = await import('./feed.js'));
  ({ fetchData, loadArchive } = await import('./data.js'));
  ({ renderPinned } = await import('./pinned.js'));
});

afterEach(removeFeedStubs);

const notices = () => [...document.querySelectorAll('#feed .load-notice')].map(el => el.textContent);
/** @param {string} id @param {AppData} data */
const render = (id, data) => renderFeed(id, data, { immediate: true, navigate: () => {} });

describe('hot file still loading', () => {
  const loading = () => document.querySelectorAll('#feed .sys-notice');

  // The feed as the page ships it, before any script has filled it.
  beforeEach(() => {
    const html = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');
    const shipped = new window.DOMParser().parseFromString(html, 'text/html').getElementById('feed');
    document.body.replaceChildren(/** @type {HTMLElement} */ (shipped));
  });

  it('the page says it is loading before any data arrives', () => {
    expect(loading()).toHaveLength(1);
    expect(loading()[0].textContent).toMatch(/^-!-.*loading/);
  });

  it.each([true, false])('the first render removes that line (loadFailed: %s)', (loadFailed) => {
    render('home', appData({ loadFailed }));
    expect(loading()).toHaveLength(0);
    expect(notices()).toHaveLength(loadFailed ? 1 : 0);
  });
});

describe('hot file failure', () => {
  it('fetchData flags loadFailed on a failed fetch and not on success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    expect((await fetchData()).loadFailed).toBe(true);
    stubFetch({ entries: [], projects: [] });
    expect((await fetchData()).loadFailed).toBe(false);
  });

  it.each(['home', 'activity', 'some-project'])('says so in the %s pane', (id) => {
    render(id, appData({ loadFailed: true }));
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toMatch(/couldn.t load the log/);
    expect(rows()).toHaveLength(0);
  });

  it('adds nothing when the load worked, even on an empty channel', () => {
    render('home', appData({ loadFailed: false }));
    expect(notices()).toEqual([]);
  });

  it('the home card stops saying live', () => {
    const pinned = document.createElement('div');
    pinned.id = 'pinned';
    document.body.appendChild(pinned);
    const right = () => pinned.querySelector('.card-head .right')?.textContent;
    renderPinned('home', appData({ loadFailed: true }));
    expect(right()).not.toMatch(/live/);
    renderPinned('home', appData({ loadFailed: false }));
    expect(right()).toMatch(/live/);
  });
});

describe('archive failure', () => {
  it('loadArchive flags archiveFailed, and a later success clears it', async () => {
    const data = archiveData(1);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('timeout')));
    await loadArchive(data);
    expect(data.archiveFailed).toBe(true);
    stubFetch({ entries: [] });
    await loadArchive(data);
    expect(data.archiveFailed).toBe(false);
  });

  it('puts one sentence at the top of #activity when the archive fetch fails', async () => {
    vi.stubGlobal('fetch', later((_, reject) => reject(new Error('timeout'))));
    render('activity', archiveData(50));
    ioInstances.at(-1)?.fire();
    await vi.waitFor(() => expect(notices()).toHaveLength(1));
    expect(notices()[0]).toMatch(/older history didn.t load/);
    // Above the oldest row: that is where the history stops.
    const feed = /** @type {HTMLElement} */ (document.getElementById('feed'));
    const kids = [...feed.children];
    expect(kids.indexOf(/** @type {Element} */ (feed.querySelector('.load-notice')))).toBeLessThan(kids.indexOf(rows()[0]));
  });
});
