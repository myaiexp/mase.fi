// Shared fixtures for the channels routing tests: typed data builders, DOM skeleton, initChannels capture
import { vi } from 'vitest';
import { appData, project } from './data-test-helpers.js';
/** @import { AppData, Project } from './types.js' */

/**
 * A routing-test Project: the slug defaults to the channel and heat sits mid-scale.
 * @param {Partial<Project> & { channel: string }} p
 * @returns {Project}
 */
export function proj(p) {
  return project({ slug: p.channel, heat: 0.5, ...p });
}

/** The one-project data set the navigate-direct tests rely on (home/explorer/activity). */
export const seedData = () => appData({ projects: [proj({ channel: 'explorer', description: 'explorer topic', heat: 0.7 })] });

/** navigate() writes directly to these DOM nodes; recreate them each test. */
export function setupDom() {
  document.body.replaceChildren();
  for (const id of ['pane', 'topic-hash', 'topic-text', 'topic-meta']) {
    const el = document.createElement('span');
    el.id = id;
    document.body.appendChild(el);
  }
}

/**
 * Call initChannels but capture (and discard) the hashchange handler instead of
 * registering it, so no real listener leaks across tests. Returns the handler.
 * @param {typeof import('./channels.js')} channels
 * @param {AppData} data
 * @returns {(() => void) | undefined}
 */
export function initCapturing(channels, data) {
  /** @type {(() => void) | undefined} */
  let handler;
  const spy = vi.spyOn(window, 'addEventListener').mockImplementation((type, fn) => {
    if (type === 'hashchange') handler = /** @type {() => void} */ (fn);
  });
  channels.initChannels(data);
  spy.mockRestore();
  return handler;
}
