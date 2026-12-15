// @vitest-environment jsdom
// Projects with no loaded entries are hidden from the sidebar list only: they
// stay in the registry (the hash and "/" still open them) and the mobile tab bar
// keeps its recency slice.
import { describe, it, expect, beforeEach } from 'vitest';
import { renderChanlist } from './sidebar.js';
import { buildRegistry, channelById } from './registry.js';
import { appData, entry } from './data-test-helpers.js';
import { $$ } from './dom-test-helpers.js';

function mount() {
  document.body.replaceChildren();
  for (const id of ['chanlist', 'tabbar']) {
    const el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
  }
}

const sidebarIds = () => $$('#chanlist .chan').map(el => el.dataset.ch);
const tabIds = () => $$('#tabbar .tab').map(el => el.dataset.ch);

describe('sidebar hides empty projects', () => {
  const data = appData({
    projects: [
      { channel: 'routed', slug: 'routed', heat: 0.5 },
      { channel: 'by-alias', slug: 'alias-slug', heat: 0.5 },
      // Shares 'routed' as its slug; normalizeEntry sends the rows to 'routed'.
      { channel: 'shadowed', slug: 'routed', heat: 0 },
      { channel: 'empty', slug: 'empty', heat: 0 },
    ],
    entries: [
      entry('daily', 'routed', { projectRef: 'routed', projectChannel: 'routed' }),
      // Stamped with the channel name, not the slug: listed by where it routes.
      entry('log', 'activity', { projectRef: 'by-alias', projectChannel: 'by-alias' }),
      entry('daily', 'home'),
    ],
  });

  beforeEach(() => {
    mount();
    buildRegistry(data);
    renderChanlist(data, () => {});
  });

  it('lists a project only when a loaded entry routes to its channel', () => {
    expect(sidebarIds()).toEqual(['home', 'activity', 'routed', 'by-alias']);
  });

  it('keeps the empty project in the registry and the tab bar', () => {
    expect(channelById('empty')).toBeTruthy();
    expect(tabIds()).toContain('empty');
  });

  it('hides every project when nothing is loaded, but not home or activity', () => {
    mount();
    // No entries array at all, not just an empty one: the list must still render.
    const none = appData({ projects: data.projects, entries: undefined });
    buildRegistry(none);
    renderChanlist(none, () => {});
    expect(sidebarIds()).toEqual(['home', 'activity']);
  });
});
