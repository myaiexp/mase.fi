// Unit tests for the channel registry: its order and contents, and the chHeat/chAccent
// channel-temperature reads. The heading rule (name) lives in channel-name.test.js.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { proj } from './channels-test-helpers.js';
import { appData } from './data-test-helpers.js';

/** @type {typeof import('./registry.js')} */
let registry;

/** A channel the test expects to exist. */
const ch = (/** @type {string} */ id) => {
  const c = registry.channelById(id);
  if (!c) throw new Error(`no channel ${id}`);
  return c;
};

// A fresh module each time: some tests read the registry before it is built.
beforeEach(async () => {
  vi.resetModules();
  registry = await import('./registry.js');
});

// ---- buildRegistry -------------------------------------------------------

describe('buildRegistry', () => {
  it('builds the channel registry as [home, ...projects, activity]', () => {
    registry.buildRegistry(appData({ projects: [
      proj({ channel: 'a', description: 'da' }),
      proj({ channel: 'b', description: 'db' }),
    ] }));
    expect(registry.getChannels().map((c) => c.id)).toEqual(['home', 'a', 'b', 'activity']);
    expect(registry.getChannels()[0]?.group).toBe('system');
    expect(registry.getChannels()[1]?.group).toBe('projects');
    expect(ch('a').topic).toBe('da');
    expect(ch('a').project).toBeTruthy();
  });

  it('fills a blank topic from the name, then the channel', () => {
    registry.buildRegistry(appData({ projects: [
      proj({ channel: 'helm', description: '', name: 'Helm' }),
      proj({ channel: 'bare', description: '' }),
    ] }));
    expect(ch('helm').topic).toBe('Helm');
    expect(ch('bare').topic).toBe('bare');
  });

  it('a rebuild replaces the registry, dropping stale channels', () => {
    registry.buildRegistry(appData({ projects: [proj({ channel: 'a', description: 'da' })] }));
    expect(registry.channelById('a')).toBeTruthy();
    registry.buildRegistry(appData({ projects: [proj({ channel: 'b', description: 'db' })] }));
    expect(registry.channelById('a')).toBeUndefined(); // stale channel gone after rebuild
    expect(registry.channelById('b')).toBeTruthy();
  });
});

// ---- chHeat --------------------------------------------------------------

describe('chHeat', () => {
  it('project channel returns its project.heat', () => {
    registry.buildRegistry(appData({ projects: [proj({ channel: 'explorer', heat: 0.73 })] }));
    expect(registry.chHeat('explorer')).toBe(0.73);
  });

  it('home (no registry entry) → 1.0', () => {
    expect(registry.chHeat('home')).toBe(1.0);
  });

  it('home present in registry but without a project → still 1.0', () => {
    registry.buildRegistry(appData()); // home added as a project-less system channel
    expect(registry.chHeat('home')).toBe(1.0);
  });

  it('activity → 0.85', () => {
    expect(registry.chHeat('activity')).toBe(0.85);
  });

  it('unknown id → 0.5 fallback', () => {
    expect(registry.chHeat('whatever')).toBe(0.5);
  });

  it('project.heat wins over the id-based branches (precedence)', () => {
    // A project literally named "home" overwrites the system-home entry, so the
    // registry's home entry carries a project — chHeat must use project.heat,
    // proving the project check runs before the id === 'home' branch.
    registry.buildRegistry(appData({ projects: [proj({ channel: 'home', heat: 0.2 })] }));
    expect(registry.chHeat('home')).toBe(0.2);
  });
});

// ---- chAccent ------------------------------------------------------------
// Exact strings verified against the live formula; see the math in registry.js.

describe('chAccent', () => {
  it('maps the 0.5 baseline (unknown id) to the base accent', () => {
    expect(registry.chAccent('unknown')).toBe('oklch(0.620 0.140 78.0)');
  });

  it('maps home (heat 1.0) to the hot end', () => {
    expect(registry.chAccent('home')).toBe('oklch(0.700 0.165 71.0)');
  });

  it('maps activity (heat 0.85) per the L/C/H formula', () => {
    expect(registry.chAccent('activity')).toBe('oklch(0.676 0.158 73.1)');
  });

  it('hotter channel yields higher lightness than a colder one', () => {
    registry.buildRegistry(appData({ projects: [proj({ channel: 'hot', heat: 1 }), proj({ channel: 'cold', heat: 0 })] }));
    const lightness = (/** @type {string} */ s) => parseFloat(/** @type {RegExpMatchArray} */ (s.match(/oklch\(([\d.]+)/))[1]);
    expect(lightness(registry.chAccent('hot'))).toBeGreaterThan(lightness(registry.chAccent('cold')));
  });
});
