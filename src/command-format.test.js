// @vitest-environment jsdom
// formatRelativeActivity: the autocomplete popup's .cc-last "time since" column,
// driven through initCommand with data.entriesFor mocked per test.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { entriesAt, setupDom, setChannels, ch, type, items } from './command-test-helpers.js';
import { appData } from './data-test-helpers.js';
import { $ } from './dom-test-helpers.js';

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
/** @type {typeof import('./data.js')} */
let data;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  setupDom();
  registry = await import('./registry.js');
  await import('./channels.js');
  data = await import('./data.js');
  command = await import('./command.js');
});

describe('formatRelativeActivity (cc-last column)', () => {
  // 12:00 UTC is 15:00 in Helsinki (EEST). Fixtures are Helsinki wall-clock
  // stamps, the zone writers use, so ages are measured from 15:00.
  const NOW = new Date('2026-06-13T12:00:00Z');

  function lastCell() {
    type('/home');
    return $('.cc-last', items()[0]).textContent;
  }

  /** @param {string} iso */
  function entryAt(iso) {
    return entriesAt(iso);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    setChannels(registry, [ch('home')]);
    command.initCommand(appData());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(data.entriesFor).mockImplementation(() => []);
  });

  it("renders '3m' for an entry three minutes ago", () => {
    vi.mocked(data.entriesFor).mockReturnValue(entryAt('2026-06-13T14:57'));
    expect(lastCell()).toBe('3m');
  });

  it("renders '2h' for an entry two hours ago", () => {
    vi.mocked(data.entriesFor).mockReturnValue(entryAt('2026-06-13T13:00'));
    expect(lastCell()).toBe('2h');
  });

  it("renders '3d' for an entry three days ago", () => {
    vi.mocked(data.entriesFor).mockReturnValue(entryAt('2026-06-10T15:00'));
    expect(lastCell()).toBe('3d');
  });

  it.each([
    ['59m', '2026-06-13T14:01'],
    ['1h', '2026-06-13T14:00'],
    ['24h', '2026-06-12T15:01'],
    ['1d', '2026-06-12T15:00'],
  ])("renders '%s' at the edge of its unit", (label, iso) => {
    vi.mocked(data.entriesFor).mockReturnValue(entryAt(iso));
    expect(lastCell()).toBe(label);
  });

  it("renders '—' when the channel has no entries", () => {
    expect(lastCell()).toBe('—');
  });

  it("clamps a future-dated entry to '0m'", () => {
    vi.mocked(data.entriesFor).mockReturnValue(entryAt('2026-06-13T15:05'));
    expect(lastCell()).toBe('0m');
  });
});
