// @vitest-environment jsdom
// Unit tests for playJitter(rowEntries) — the modem-decode arrival animation.
// Pins the accessibility guard: when prefers-reduced-motion is set, playJitter()
// early-exits with zero side effects (no classes, no animationDelay, no DOM
// mutation, no timers). The contrasting motion-allowed case proves the animated
// path actually runs: it tags the row, schedules timers, scrambles the text
// mid-flight, then hands the row to the caller's settle() to be rebuilt. jsdom has
// no matchMedia, so it is stubbed; fake timers drive the staggered scramble/settle
// setTimeouts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { playJitter, clearJitter } from './jitter.js';
import { stubReducedMotion } from './dom-test-helpers.js';

// Build a feed row with the .msg / .nick children playJitter queries and mutates.
// dataset.raw is the row's source of truth, as populateRow leaves it in feed.js.
/**
 * @param {string} msgText
 * @param {string} nickText
 */
function makeRow(msgText, nickText) {
  const row = document.createElement('div');
  row.dataset.raw = msgText;
  const msg = document.createElement('span');
  msg.className = 'msg';
  msg.textContent = msgText;
  const nick = document.createElement('span');
  nick.className = 'nick';
  nick.textContent = nickText;
  row.append(nick, msg);
  return { row, msg, nick };
}

// Stand-in for feed.js's settle: rebuild .msg from the row's source of truth.
const settle = (/** @type {HTMLElement} */ row) => {
  /** @type {HTMLElement} */ (row.querySelector('.msg')).textContent = row.dataset.raw ?? null;
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  clearJitter();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('playJitter — prefers-reduced-motion early-exit', () => {
  it('applies no jitter: no classes, no animationDelay, no DOM mutation, no timers', () => {
    stubReducedMotion(true);
    const { row, msg, nick } = makeRow('hello world', 'mase');

    playJitter([{ row }], settle);

    // The guard returned before touching the row at all.
    expect(row.classList.contains('jitter')).toBe(false);
    expect(row.classList.contains('arriving')).toBe(false);
    expect(row.style.animationDelay).toBe('');
    expect(msg.textContent).toBe('hello world');
    expect(nick.textContent).toBe('mase');
    // No scramble/restore timers were scheduled.
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('playJitter — motion allowed', () => {
  it('tags the row, schedules timers, and sets the stagger delay', () => {
    stubReducedMotion(false);
    const { row } = makeRow('hello world', 'mase');

    playJitter([{ row }], settle);

    // Synchronous side effects of the animated path.
    expect(row.classList.contains('jitter')).toBe(true);
    expect(row.classList.contains('arriving')).toBe(true);
    expect(row.style.animationDelay).toBe('0ms'); // i === 0 → 0 * STAGGER_MS
    // Scramble frames + the final restore are queued on timers.
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it('scrambles the text mid-animation then settles the row', () => {
    stubReducedMotion(false);
    // Math.random === 0 → every char falls below the scramble probability, so
    // the frame text is guaranteed to differ from the (alphabetic) original.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { row, msg, nick } = makeRow('hello world', 'mase');

    playJitter([{ row }], settle);

    // First scramble frame fires at i*STAGGER_MS + 40 = 40ms (i === 0).
    vi.advanceTimersByTime(40);
    expect(msg.textContent).not.toBe('hello world');
    expect(nick.textContent).not.toBe('mase');

    // The settle timer fires at start + JITTER_MS = 40 + 320 = 360ms.
    vi.advanceTimersByTime(400);
    expect(msg.textContent).toBe('hello world');
    expect(nick.textContent).toBe('mase');
    expect(row.classList.contains('jitter')).toBe(false);
  });

  // The frames overwrite .msg in place. Putting back a copy taken at the start
  // would undo whatever reached the row mid-animation: a resize relayout (new
  // line breaks) or a search (its <mark>s). settle() rebuilds from current state.
  it('rebuilds .msg through settle() at the end, not from a copy taken at the start', () => {
    stubReducedMotion(false);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { row, msg } = makeRow('hello world', 'mase');
    let lines = 1; // the line count a real layout derives from the feed width
    const layout = vi.fn((r) => {
      const words = r.dataset.raw.split(' ');
      const per = Math.ceil(words.length / lines);
      msg.replaceChildren(...Array.from({ length: lines }, (_, i) => {
        const line = document.createElement('span');
        line.className = 'line';
        line.textContent = words.slice(i * per, (i + 1) * per).join(' ');
        return line;
      }));
    });
    layout(row);
    layout.mockClear();
    expect(msg.querySelectorAll('.line')).toHaveLength(1);

    playJitter([{ row }], layout);
    vi.advanceTimersByTime(40);
    expect(msg.textContent).not.toBe('hello world');
    lines = 2; // the feed narrowed mid-animation
    expect(layout).not.toHaveBeenCalled();

    vi.advanceTimersByTime(400);
    expect(layout).toHaveBeenCalledTimes(1);
    expect(layout).toHaveBeenCalledWith(row);
    expect([...msg.querySelectorAll('.line')].map((l) => l.textContent)).toEqual(['hello', 'world']);
  });

  // The feed is scrolled to its end before the animation. A frame that changed how many
  // lines a row takes would move that end away from the reader.
  it('scrambles inside the laid-out lines, so a frame cannot change the row height', () => {
    stubReducedMotion(false);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { row, msg } = makeRow('', 'mase');
    msg.innerHTML = '<span class="line"><span class="proj-pill">#helm</span>first</span><span class="line">second</span>';
    const pill = msg.querySelector('.proj-pill');

    playJitter([{ row }], settle);
    vi.advanceTimersByTime(40);
    const lines = [...msg.children];
    expect(lines.map((l) => l.className)).toEqual(['line', 'line']);
    expect(lines.map((l) => l.textContent?.length)).toEqual(['#helmfirst'.length, 'second'.length]);
    expect(lines.map((l) => l.textContent)).not.toContain('second');
    expect(msg.querySelector('.proj-pill')).toBe(pill);
  });

  /** A frame that scrambles every letter, then one that scrambles none. */
  function scrambledThenClean() {
    stubReducedMotion(false);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    const made = makeRow('hello world', 'mase');
    playJitter([{ row: made.row }], settle);
    vi.advanceTimersByTime(40);
    expect(made.msg.textContent).not.toBe('hello world');
    random.mockReturnValue(0.99);
    return { ...made, nextFrame: () => vi.advanceTimersByTime(110) };
  }

  it('each frame scrambles the real text, not the previous frame', () => {
    const { msg, nextFrame } = scrambledThenClean();
    nextFrame();
    expect(msg.textContent).toBe('hello world');
  });

  it.each([
    ['replaced by a resize relayout', (/** @type {HTMLElement} */ msg) => { msg.textContent = 'hello'; }],
    ['cut by a search mark', (/** @type {HTMLElement} */ msg) => { /** @type {Text} */ (msg.firstChild).data = 'hello'; }],
  ])('a frame does not bring back text that was %s', (_how, edit) => {
    const { msg, nextFrame } = scrambledThenClean();
    edit(msg);
    nextFrame();
    expect(msg.textContent).toBe('hello');
  });

  it('settles each row once, in stagger order', () => {
    stubReducedMotion(false);
    const made = [makeRow('one', 'a'), makeRow('two', 'b'), makeRow('three', 'c')];
    /** @type {(string | undefined)[]} */
    const settled = [];
    playJitter(made.map(({ row }) => ({ row })), (row) => { settled.push(row.dataset.raw); settle(row); });
    vi.advanceTimersByTime(2000);
    expect(settled).toEqual(['one', 'two', 'three']);
    expect(made.map(({ msg }) => msg.textContent)).toEqual(['one', 'two', 'three']);
    expect(made.some(({ row }) => row.classList.contains('jitter'))).toBe(false);
  });

  it('clearJitter cancels pending scramble/settle timers so later ticks write nothing', () => {
    stubReducedMotion(false);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { row, msg, nick } = makeRow('hello world', 'mase');

    playJitter([{ row }], settle);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    const msgAtCancel = msg.textContent;
    const nickAtCancel = nick.textContent;

    clearJitter();
    expect(vi.getTimerCount()).toBe(0);
    expect(() => clearJitter()).not.toThrow();

    // Past start (40) + JITTER_MS (320). No scramble frame, no settle call.
    vi.advanceTimersByTime(1000);
    expect(msg.textContent).toBe(msgAtCancel);
    expect(nick.textContent).toBe(nickAtCancel);
    expect(msg.textContent).toBe('hello world');
  });
});
