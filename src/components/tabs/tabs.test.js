// @vitest-environment jsdom
// <base-tabs> tests: rendering, selection, keyboard nav, tab-change, ARIA panel wiring
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createTabs, tabButtons, visiblePanels, collectTabChanges } from './tabs-test-helpers.js';
import { $$shadow, $shadow, HOSTILE_MARKUP, expectLiteralMarkup, press, shadow } from '../../dom-test-helpers.js';

beforeAll(async () => {
  await import('./tabs.js');
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('base-tabs', () => {
  it('renders tab buttons from child base-tab labels', () => {
    const { tabs } = createTabs([
      { label: 'Alpha' },
      { label: 'Beta' },
      { label: 'Gamma' },
    ]);
    const bar = $shadow('[role="tablist"]', tabs);
    expect(bar).toBeTruthy();
    const buttons = tabButtons(tabs);
    expect(buttons.length).toBe(3);
    expect((buttons[0].textContent ?? '').trim()).toBe('Alpha');
    expect((buttons[1].textContent ?? '').trim()).toBe('Beta');
    expect((buttons[2].textContent ?? '').trim()).toBe('Gamma');
  });

  it('shows markup in a tab label as text', () => {
    const { tabs } = createTabs([{ label: HOSTILE_MARKUP }]);
    expectLiteralMarkup(tabButtons(tabs)[0]);
  });

  it('first tab is active by default', () => {
    const { tabs, tabEls } = createTabs([
      { label: 'One' },
      { label: 'Two' },
    ]);
    expect(tabs.activeIndex).toBe(0);
    expect(visiblePanels(tabEls)).toEqual([0]);
    const buttons = tabButtons(tabs);
    expect(buttons[0].getAttribute('aria-selected')).toBe('true');
    expect(buttons[1].getAttribute('aria-selected')).toBe('false');
  });

  it('clicking tab button switches active panel', () => {
    const { tabs, tabEls } = createTabs([
      { label: 'First', content: 'Panel 1' },
      { label: 'Second', content: 'Panel 2' },
    ]);
    const buttons = tabButtons(tabs);
    buttons[1].click();
    expect(tabs.activeIndex).toBe(1);
    expect(visiblePanels(tabEls)).toEqual([1]);
    expect(buttons[1].getAttribute('aria-selected')).toBe('true');
    expect(buttons[0].getAttribute('aria-selected')).toBe('false');
  });

  it('selectTab(index) switches programmatically', () => {
    const { tabs, tabEls } = createTabs([
      { label: 'A' },
      { label: 'B' },
      { label: 'C' },
    ]);
    tabs.selectTab(2);
    expect(tabs.activeIndex).toBe(2);
    expect(visiblePanels(tabEls)).toEqual([2]);
    const buttons = tabButtons(tabs);
    expect(buttons[2].getAttribute('aria-selected')).toBe('true');
    expect(buttons[0].getAttribute('aria-selected')).toBe('false');
  });

  it('tab-change event fires with correct index and label', () => {
    const { tabs } = createTabs([
      { label: 'X' },
      { label: 'Y' },
    ]);
    const events = collectTabChanges(tabs);
    tabs.selectTab(1);
    expect(events.length).toBe(1);
    expect(events[0].index).toBe(1);
    expect(events[0].label).toBe('Y');
  });

  it('disabled tab cannot be selected', () => {
    const { tabs, tabEls } = createTabs([
      { label: 'Enabled' },
      { label: 'Disabled', disabled: true },
    ]);
    tabs.selectTab(1);
    // Should remain on 0
    expect(tabs.activeIndex).toBe(0);
    expect(visiblePanels(tabEls)).toEqual([0]);
    const buttons = tabButtons(tabs);
    expect(buttons[0].getAttribute('aria-selected')).toBe('true');
  });

  it('arrow keys navigate between tabs', () => {
    const { tabs, tabEls } = createTabs([
      { label: 'P' },
      { label: 'Q' },
      { label: 'R' },
    ]);
    const bar = $shadow('[role="tablist"]', tabs);
    // Start at 0, ArrowRight => 1
    press(bar, 'ArrowRight');
    expect(tabs.activeIndex).toBe(1);
    expect(visiblePanels(tabEls)).toEqual([1]);
    // ArrowRight => 2
    press(bar, 'ArrowRight');
    expect(tabs.activeIndex).toBe(2);
    expect(visiblePanels(tabEls)).toEqual([2]);
    // ArrowRight wraps => 0
    press(bar, 'ArrowRight');
    expect(tabs.activeIndex).toBe(0);
    expect(visiblePanels(tabEls)).toEqual([0]);
    // ArrowLeft wraps => 2
    press(bar, 'ArrowLeft');
    expect(tabs.activeIndex).toBe(2);
    expect(visiblePanels(tabEls)).toEqual([2]);
  });

  it('arrow keys are cancelled, so the page does not scroll sideways; other keys are not', () => {
    const { tabs } = createTabs([{ label: 'P' }, { label: 'Q' }]);
    const bar = $shadow('[role="tablist"]', tabs);
    expect(press(bar, 'ArrowRight').defaultPrevented).toBe(true);
    expect(press(bar, 'ArrowLeft').defaultPrevented).toBe(true);
    expect(press(bar, 'ArrowDown').defaultPrevented).toBe(false); // vertical scroll stays
  });

  // Alt+Left / Cmd+Left are the browser's Back.
  it.each(['ctrlKey', 'metaKey', 'altKey'])('an arrow held with %s is left to the browser', (mod) => {
    const { tabs } = createTabs([{ label: 'P' }, { label: 'Q' }]);
    const e = press($shadow('[role="tablist"]', tabs), 'ArrowLeft', { [mod]: true });
    expect(e.defaultPrevented).toBe(false);
    expect(tabs.activeIndex).toBe(0);
  });

  it('arrow keys move focus to the newly selected tab button, skipping disabled tabs', () => {
    const { tabs } = createTabs([
      { label: 'P' },
      { label: 'Q', disabled: true },
      { label: 'R' },
    ]);
    const buttons = tabButtons(tabs);
    buttons[0].focus();
    expect(shadow(tabs).activeElement).toBe(buttons[0]);

    press(buttons[0], 'ArrowRight');
    expect(shadow(tabs).activeElement).toBe(buttons[2]);
    expect(buttons[2].getAttribute('tabindex')).toBe('0');

    press(buttons[2], 'ArrowLeft');
    expect(shadow(tabs).activeElement).toBe(buttons[0]);
  });

  it('arrow keys focus the live button when a tab-change listener rebuilds the tablist', () => {
    const { tabs, tabEls } = createTabs([{ label: 'P' }, { label: 'Q' }]);
    tabs.addEventListener('tab-change', () => tabEls[0].setAttribute('label', 'P (seen)'));
    const first = tabButtons(tabs)[0];
    first.focus();

    press(first, 'ArrowRight');

    expect(shadow(tabs).activeElement).toBe(tabButtons(tabs)[1]);
  });

  it('selecting programmatically leaves focus where it was', () => {
    const { tabs } = createTabs([{ label: 'P' }, { label: 'Q' }]);
    const outside = document.createElement('input');
    document.body.appendChild(outside);
    outside.focus();

    tabs.selectTab(1);

    expect(document.activeElement).toBe(outside);
    expect(shadow(tabs).activeElement).toBeNull();
  });

  // nextEnabledIndex stops after one lap; a loop without that bound never
  // returns here and the key press hangs the page.
  it.each(['ArrowRight', 'ArrowLeft'])('%s returns without moving when every tab is disabled', (key) => {
    const { tabs } = createTabs([
      { label: 'P', disabled: true },
      { label: 'Q', disabled: true },
      { label: 'R', disabled: true },
    ]);
    const bar = $shadow('[role="tablist"]', tabs);
    const before = tabs.activeIndex;
    const events = collectTabChanges(tabs);

    press(bar, key);

    expect(tabs.activeIndex).toBe(before);
    expect(events).toEqual([]);
  });

  it.each([['Enter'], [' ']])('%j commits the focused tab and fires tab-change', (key) => {
    const { tabs } = createTabs([
      { label: 'P' },
      { label: 'Q' },
    ]);
    const bar = $shadow('[role="tablist"]', tabs);
    press(bar, 'ArrowRight');
    const events = collectTabChanges(tabs);

    const e = press(bar, key);

    expect(events).toEqual([{ index: 1, label: 'Q' }]);
    expect(e.defaultPrevented).toBe(true);
    const buttons = tabButtons(tabs);
    expect(buttons[1].getAttribute('aria-selected')).toBe('true');
  });

  it('active attribute on base-tab sets initial selection', () => {
    const { tabs, tabEls } = createTabs([
      { label: 'First' },
      { label: 'Second', active: true },
      { label: 'Third' },
    ]);
    expect(tabs.activeIndex).toBe(1);
    expect(visiblePanels(tabEls)).toEqual([1]);
    const buttons = tabButtons(tabs);
    expect(buttons[1].getAttribute('aria-selected')).toBe('true');
    expect(buttons[0].getAttribute('aria-selected')).toBe('false');
  });

  it('user selection survives a rebuild triggered by a tab attribute change', () => {
    // Markup marks Second (index 1) active; user then clicks First (index 0).
    const { tabs, tabEls } = createTabs([
      { label: 'First' },
      { label: 'Second', active: true },
      { label: 'Third' },
    ]);
    expect(tabs.activeIndex).toBe(1);
    expect(visiblePanels(tabEls)).toEqual([1]);

    tabButtons(tabs)[0].click();
    expect(tabs.activeIndex).toBe(0);
    expect(visiblePanels(tabEls)).toEqual([0]);

    // A host app edits an unrelated tab's label — this fires attributeChanged-
    // Callback, which reruns _updateTabs (a full rebuild). The user's selection
    // must survive rather than snapping back to the originally-marked Second.
    tabEls[2].setAttribute('label', 'Third!');

    expect(tabs.activeIndex).toBe(0);
    expect(visiblePanels(tabEls)).toEqual([0]);
    const buttons = tabButtons(tabs);
    expect(buttons[0].getAttribute('aria-selected')).toBe('true');
    expect(buttons[1].getAttribute('aria-selected')).toBe('false');
  });
});

describe('base-tabs ARIA panel wiring', () => {
  it('gives each panel role=tabpanel and points the tab and the panel at each other', () => {
    const { tabs, tabEls } = createTabs([
      { label: 'Alpha' },
      { label: 'Beta' },
    ]);
    const buttons = $$shadow('[role="tab"]', tabs);
    expect(buttons).toHaveLength(2);
    buttons.forEach((btn, i) => {
      const panelId = btn.getAttribute('aria-controls');
      expect(panelId).toBeTruthy();
      expect(tabEls[i].id).toBe(panelId);
      expect(tabEls[i].getAttribute('role')).toBe('tabpanel');
      expect(tabEls[i].getAttribute('aria-labelledby')).toBe(btn.id);
    });
    expect(new Set(buttons.map((b) => b.id)).size).toBe(2);
  });

  it('keeps an author-set panel id and the same button id across a rebuild', () => {
    const { tabs, tabEls } = createTabs([{ label: 'Alpha' }, { label: 'Beta' }]);
    tabEls[0].id = 'custom-panel';
    tabs._updateTabs();
    const btn = $shadow('[role="tab"]', tabs);
    expect(tabEls[0].id).toBe('custom-panel');
    expect(btn.getAttribute('aria-controls')).toBe('custom-panel');
    expect(tabEls[0].getAttribute('aria-labelledby')).toBe(btn.id);
    const buttonId = btn.id;
    tabs._updateTabs();
    const again = $shadow('[role="tab"]', tabs);
    expect(again.id).toBe(buttonId);
    expect(tabEls[0].getAttribute('aria-labelledby')).toBe(buttonId);
  });
});
