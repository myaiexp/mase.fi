// @vitest-environment jsdom
// Unit tests for the routing layer: getCurrentChannelId and initChannels. navigate
// lives in channels-navigate.test.js, applyInitialChannel (hash → initial channel
// fallback chain) in channels-hash.test.js and the registry in registry.test.js.
//
// DIVERGENCE FROM AUDIT #1442: the finding states getCurrentChannelId() "reads
// location.hash with a fallback to localStorage" and that navigate() "updates
// localStorage". Neither is true of the current code. getCurrentChannelId()
// returns a module-private `currentId` cursor that navigate() sets; there is NO
// localStorage anywhere in channels.js (only boot.js touches localStorage). The
// real fallback chain lives in parseHash(): location.hash → 'home' default, with
// navigate() coercing unknown ids to 'home'. These tests cover the routing
// fallbacks that actually exist.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { proj, seedData, setupDom, initCapturing } from './channels-test-helpers.js';
import { appData } from './data-test-helpers.js';
/** @import { AppData } from './types.js' */

// channels.js pulls in DOM-heavy renderers + a sibling data adapter. Stub them so
// these tests exercise the routing/registry logic channels.js OWNS, not its deps.
vi.mock('./data.js', () => ({ entriesFor: vi.fn(() => []) }));
vi.mock('./pinned.js', () => ({ renderPinned: vi.fn(), renderHeroLine: vi.fn() }));
vi.mock('./feed.js', () => ({ renderFeed: vi.fn() }));
// Run the transition callback synchronously so the render branch is observable.
vi.mock('./transition.js', () => ({ playSwitchTransition: vi.fn((/** @type {(() => void) | undefined} */ cb) => cb && cb()) }));
vi.mock('./sidebar.js', () => ({ setActiveChannel: vi.fn() }));

/** @type {typeof import('./channels.js')} */
let channels;
/** @type {typeof import('./registry.js')} */
let registry;

const capture = (/** @type {AppData} */ data) => initCapturing(channels, data);
const seed = () => capture(seedData());

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks(); // mock instances persist across resetModules — reset call history
  setupDom();
  window.history.replaceState(null, '', '/'); // clear any hash from a prior test (no event)
  channels = await import('./channels.js');
  registry = await import('./registry.js'); // the instance channels.js just loaded
});

// ---- getCurrentChannelId -------------------------------------------------

describe('getCurrentChannelId', () => {
  it('returns null before any navigation', () => {
    expect(channels.getCurrentChannelId()).toBeNull();
  });

  it('reflects the most recently navigated channel', () => {
    seed();
    channels.navigate('explorer');
    expect(channels.getCurrentChannelId()).toBe('explorer');
  });
});

// ---- initChannels --------------------------------------------------------

describe('initChannels', () => {
  it('builds the registry from the loaded data, again on a second call', () => {
    capture(appData({ projects: [proj({ channel: 'a' })] }));
    expect(registry.channelById('a')).toBeTruthy();
    capture(appData({ projects: [proj({ channel: 'b' })] }));
    expect(registry.getChannels().map((c) => c.id)).toEqual(['home', 'b', 'activity']);
  });

  it('wires hashchange so a hash change drives navigate(parseHash, fromHash)', () => {
    const handler = capture(appData({ projects: [proj({ channel: 'explorer', description: 'explorer topic' })] }));
    expect(typeof handler).toBe('function');
    window.history.replaceState(null, '', '#/explorer'); // browser would do this, then fire
    /** @type {() => void} */ (handler)();
    expect(channels.getCurrentChannelId()).toBe('explorer');
    expect(location.hash).toBe('#/explorer'); // fromHash path leaves the hash untouched
  });
});

