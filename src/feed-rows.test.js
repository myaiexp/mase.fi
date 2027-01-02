// @vitest-environment jsdom
// buildRows: the time, nick and message columns of each row, the day headers
// between them, and which channel's rows carry project-chip data. The pure
// helpers (nickColor, dayLabel) are tested in feed.test.js.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildRows } from './feed-rows.js';
import { entry } from './data-test-helpers.js';
import { $, $$ } from './dom-test-helpers.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-06-27T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const older = entry('daily', 'home', { date: '2026-06-20T08:15', nick: 'alice', text: 'older text' });
const newer = entry('feature', 'home', { date: '2026-06-27T09:42', nick: 'mase', text: 'newer text' });

describe('buildRows', () => {
  it('fills the time and nick columns, in that order, before an empty message cell', () => {
    const { frag } = buildRows([older, newer], 'home');
    const columns = $$('.feed-row', frag).map((row) => [...row.children].map((c) => [c.className, c.textContent]));
    expect(columns).toEqual([
      [['ts', '08:15'], ['nick', 'alice'], ['msg', '']],
      [['ts', '09:42'], ['nick', 'mase'], ['msg', '']],
    ]);
  });

  it('colours each nick through --nick-color', () => {
    const { frag } = buildRows([older, newer], 'home');
    expect($$('.nick', frag).map((n) => n.style.getPropertyValue('--nick-color'))).toEqual(['#fbbf24', '#e8a308']);
  });

  it('tags each row with its category and raw text, and returns the rows in feed order', () => {
    const { frag, rows } = buildRows([older, newer], 'home');
    expect(rows).toEqual($$('.feed-row', frag));
    expect(rows.map((r) => r.className)).toEqual(['feed-row cat-daily', 'feed-row cat-feature']);
    expect(rows.map((r) => r.dataset.raw)).toEqual(['older text', 'newer text']);
  });

  it('puts a labelled day header above the first row of each day only', () => {
    const sameDay = entry('daily', 'home', { date: '2026-06-27T09:50', text: 'same day' });
    const { frag } = buildRows([older, newer, sameDay], 'home');
    const sequence = $$('.feed-day, .feed-row', frag)
      .map((el) => (el.classList.contains('feed-day') ? $('.d-label', el).textContent : el.dataset.raw));
    expect(sequence).toEqual([
      '2026-06-20', 'older text',
      'today \xb7 2026-06-27', 'newer text', 'same day',
    ]);
  });

  // feed.css styles and sizes each part by its class.
  it('draws a rule on both sides of the day label', () => {
    const header = $('.feed-day', buildRows([older], 'home').frag);
    expect([...header.children].map((el) => [el.className, el.textContent])).toEqual([
      ['d-rule', '──'], ['d-label', '2026-06-20'], ['d-rule-after', ''],
    ]);
  });

  describe('project-chip data', () => {
    const mapped = entry('log', 'activity', { projectRef: 'Helm', projectChannel: 'helm' });
    const unmapped = entry('log', 'activity', { projectRef: 'secret-tool' });
    const plain = entry('log', 'activity');
    /** @param {string} channelId */
    const chipData = (channelId) => $$('.feed-row', buildRows([mapped, unmapped, plain], channelId).frag)
      .map((r) => [r.getAttribute('data-project-ref'), r.getAttribute('data-target-channel')]);

    it('is set on #activity rows, with a target only when the ref has a channel', () => {
      expect(chipData('activity')).toEqual([['Helm', 'helm'], ['secret-tool', null], [null, null]]);
    });

    it.each(['home', 'helm'])('is absent on #%s rows', (channelId) => {
      expect(chipData(channelId)).toEqual([[null, null], [null, null], [null, null]]);
    });
  });
});
