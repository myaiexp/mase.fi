// @vitest-environment jsdom
// historyState: whether the feed can still reveal older rows, is short of rows that
// did not load, or holds them all — read at any time and from the feed's own events.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appData, entry } from './data-test-helpers.js';
import { byId } from './dom-test-helpers.js';
import { installFeedDom, removeFeedStubs, makeData, archiveData, later, lastIo, rows, sentinel } from './feed-test-helpers.js';

/** @import { AppData } from './types.js' */

/** @type {typeof import('./feed.js').renderFeed} */
let renderFeed;
/** @type {typeof import('./feed-history.js').historyState} */
let historyState;

async function importFeed() {
  ({ renderFeed } = await import('./feed.js'));
  ({ historyState } = await import('./feed-history.js'));
}

beforeEach(async () => {
  vi.resetModules();
  installFeedDom();
  await importFeed();
});

afterEach(() => {
  vi.doUnmock('./data.js');
  removeFeedStubs();
});

/** @param {AppData} data @param {string} [id] */
const render = (data, id = 'activity') => renderFeed(id, data, { navigate: () => {} });
const state = () => historyState(byId('feed'));

/** Record the state each feed event's listener reads. */
function recordEvents() {
  /** @type {string[]} */
  const seen = [];
  for (const name of ['feed:relayout', 'feed:end']) {
    byId('feed').addEventListener(name, () => seen.push(`${name} ${state()}`));
  }
  return seen;
}

const failFetch = () => {
  vi.stubGlobal('fetch', later((_, reject) => reject(new Error('timeout'))));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
};

describe('historyState', () => {
  it('is complete for a feed that was never rendered', () => {
    expect(state()).toBe('complete');
  });

  it('is complete when every row fits in the first window', () => {
    render(makeData(20));
    expect(state()).toBe('complete');
  });

  it('is more until the last batch in memory is revealed', () => {
    render(makeData(450));
    expect(state()).toBe('more');
    lastIo().fire(); // 200 → 400
    expect(state()).toBe('more');
    lastIo().fire(); // 400 → 450
    expect(state()).toBe('complete');
  });

  it('describes the new render, not the previous one, when a render announces itself', () => {
    render(makeData(450));
    const seen = recordEvents();
    render(makeData(20));
    render(makeData(450));
    expect(seen).toEqual(['feed:relayout complete', 'feed:relayout more']);
  });

  it('is more while the archive is unread, and complete once it is merged', async () => {
    vi.stubGlobal('fetch', later((resolve) => resolve({
      ok: true,
      json: async () => ({ entries: [{ date: '2026-01-01T10:00', project: 'Helm', category: 'log', text: 'archived' }] }),
    })));
    render(archiveData(20));
    lastIo().fire();
    expect(state()).toBe('more');
    await vi.waitFor(() => expect(rows()).toHaveLength(21));
    expect(state()).toBe('complete');
  });

  it('is already partial when a failed archive ends the feed', async () => {
    failFetch();
    render(archiveData(20));
    const seen = recordEvents();
    lastIo().fire();
    await vi.waitFor(() => expect(sentinel()).toBeNull());
    expect(seen).toEqual(['feed:end partial']);
  });

  it('is partial when the hot file did not load', () => {
    render(appData({ entries: [entry('log', 'activity')], loadFailed: true }));
    expect(state()).toBe('partial');
  });

  it('is complete on another channel after the archive failed on #activity', async () => {
    failFetch();
    const data = archiveData(20);
    data.entries.push(entry('daily', 'home', { text: 'home row' }));
    render(data);
    lastIo().fire();
    await vi.waitFor(() => expect(state()).toBe('partial'));
    render(data, 'home');
    expect(state()).toBe('complete');
    render(data); // #activity again: the archive gets another try
    expect(state()).toBe('more');
  });

  // The merged rows can never be scrolled to once the sentinel is gone.
  it('is partial when revealing merged archive rows throws', async () => {
    vi.resetModules();
    vi.doMock('./data.js', async (importOriginal) => {
      const real = /** @type {typeof import('./data.js')} */ (await importOriginal());
      return {
        ...real,
        loadArchive: vi.fn(async (/** @type {AppData} */ data) => {
          // A row that cannot be rendered, older than every other.
          const broken = Object.defineProperty({ ...data.entries[0] }, 'text', { get() { throw new Error('render bug'); } });
          data.entries = [broken, ...data.entries];
          return data;
        }),
      };
    });
    await importFeed();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(archiveData(20));
    lastIo().fire();
    await vi.waitFor(() => expect(sentinel()).toBeNull());
    expect(rows()).toHaveLength(20);
    expect(state()).toBe('partial');
  });
});
