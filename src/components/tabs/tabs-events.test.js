// @vitest-environment jsdom
// The tab-change event of <base-tabs> reaches a listener outside the component
import { it, expect, beforeAll, afterEach } from 'vitest';
import { createTabs, collectTabChanges } from './tabs-test-helpers.js';

beforeAll(async () => {
  await import('./tabs.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

it('tab-change bubbles out of a shadow root that holds the tabs', () => {
  const { tabs } = createTabs([{ label: 'A' }, { label: 'B' }]);
  const host = document.createElement('div');
  document.body.append(host);
  host.attachShadow({ mode: 'open' }).append(tabs);
  const events = collectTabChanges(document.body);
  tabs.selectTab(1);
  expect(events).toEqual([{ index: 1, label: 'B' }]);
});
