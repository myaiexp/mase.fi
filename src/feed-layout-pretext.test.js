// @vitest-environment jsdom
// layoutRowAtWidth() against the real @chenglou/pretext: where a row's text wraps, that the
// chip never splits, and that no text is lost. Characters are a fixed 8px wide. The
// fallbacks and fragment rendering are covered with a mock in feed-layout.test.js.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { layoutRowAtWidth } from './feed-layout.js';
import { makeRow } from './feed-layout-test-helpers.js';
import { $, $$, stubTextMeasure } from './dom-test-helpers.js';

const FONT = '13px monospace';
const RAW = 'shipped the new route planner with offline maps';

beforeAll(() => { stubTextMeasure(8); });
afterAll(() => { vi.unstubAllGlobals(); });

/** @param {Parameters<typeof makeRow>[0]} opts @param {number} width */
function layout(opts, width) {
  const row = makeRow(opts);
  layoutRowAtWidth(row, width, FONT);
  return { msg: $('.msg', row), lines: $$('.line', row).map((l) => l.textContent) };
}

describe('layoutRowAtWidth with the real pretext', () => {
  // The space a line breaks at stays on that line's end, where it takes no width.
  it('wraps a chip and a long body at word boundaries', () => {
    const { msg, lines } = layout({ raw: RAW, project: 'explorer' }, 200);
    expect(lines).toEqual(['#explorershipped the new ', 'route planner with ', 'offline maps']);
    expect($('.line:first-child > .proj-pill', msg).textContent).toBe('#explorer');
    expect(msg.textContent).toBe('#explorer' + RAW);
  });

  it('wraps a row with no chip', () => {
    const { msg, lines } = layout({ raw: RAW }, 200);
    expect(lines).toEqual(['shipped the new route ', 'planner with offline maps']);
    expect(msg.textContent).toBe(RAW);
  });

  it('keeps inline code in one piece', () => {
    const raw = 'fix(feed): skip rows of `buildRows` when a=b';
    const { msg, lines } = layout({ raw }, 200);
    expect(lines).toEqual(['fix(feed): skip rows of ', '`buildRows` when a=b']);
    expect(msg.textContent).toBe(raw);
  });

  // '#explorer' is 72px and 'shipped the' 88px: 160px of text, 164px with the gap.
  it('counts the 4px chip gap toward the first line', () => {
    const row = { raw: RAW, project: 'explorer' };
    expect(layout(row, 164).lines[0]).toBe('#explorershipped the ');
    expect(layout(row, 163).lines[0]).toBe('#explorershipped ');
  });

  // '#explorer' and the gap take 76px, and 'shipped' 56px: 132px in all.
  it.each([100, 131])('moves a first word that does not fit beside the chip to the next line (%ipx)', (width) => {
    const { msg, lines } = layout({ raw: RAW, project: 'explorer' }, width);
    expect(lines[0]).toBe('#explorer');
    expect(lines[1]).toMatch(/^shipped /);
    expect($('.line:first-child > .proj-pill', msg).textContent).toBe('#explorer');
    expect(msg.textContent).toBe('#explorer' + RAW);
  });

  it('keeps a first word that just fits beside the chip', () => {
    expect(layout({ raw: RAW, project: 'explorer' }, 132).lines[0]).toBe('#explorershipped ');
    expect(layout({ raw: 'shipped', project: 'explorer' }, 132).lines).toEqual(['#explorershipped']);
  });

  it('starts a first word longer than a whole line on the line after the chip', () => {
    const raw = 'internationalization done';
    const { msg, lines } = layout({ raw, project: 'explorer' }, 100);
    expect(lines).toEqual(['#explorer', 'internationa', 'lization ', 'done']);
    expect(msg.textContent).toBe('#explorer' + raw);
  });

  it('keeps a chip wider than the column whole, on a line of its own', () => {
    const { msg, lines } = layout({ raw: RAW, project: 'my-long-project' }, 100);
    expect($$('.proj-pill', msg).map((p) => p.textContent)).toEqual(['#my-long-project']);
    expect(lines[0]).toBe('#my-long-project');
    expect(msg.textContent).toBe('#my-long-project' + RAW);
  });

  it('loses no text when a word is longer than a line', () => {
    const raw = 'see https://mase.fi/explorer/a/very/long/path?x=1 for pörssi 🎮 maps';
    const { msg, lines } = layout({ raw, project: 'explorer' }, 160);
    expect(lines.length).toBeGreaterThan(3);
    expect(msg.textContent).toBe('#explorer' + raw);
  });
});
