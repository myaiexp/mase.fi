// Golden-file tests for mase-fi-daily-summary's reply cleaning: clean_lines()'s
// drop-regexes, the project-prefix strip and truncate_summary(). The regexes only ran through a canned-clean claude stub before this split — this
// file drives the narration/refusal/preamble paths the bug history cares about.
// Grouping + summary-branch and fallback/skip/lock-guard suites live in
// mase-fi-daily-summary.test.js, the ntfy alerts in mase-fi-daily-summary-alerts.test.js.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { makeTempDir, cleanup, writeJson, readJson, runScript, todayHelsinki, writeClaudeStub } from './test-helpers.js';

// Each run spawns the whole script, which passes vitest's 5s default under a full run.
vi.setConfig({ testTimeout: 20_000 });

/** @type {string} */
let TODAY;
/** @type {string} */
let dir;
/** @type {string} */
let file;
/** @type {string} */
let extraFile;

/** @param {import('./test-helpers.js').Row[]} entries */
const seed = (entries) => writeJson(file, { entries, projects: [] });
/**
 * @param {string} project
 * @param {string} text
 * @param {string} [date]
 */
const log = (project, text, date = TODAY) => ({ date, project, text, category: 'log' });
const dailies = () => readJson(file).entries.filter((e) => e.category === 'daily');

// Base env: point every external dependency at a dead end so the script can only
// touch our fixture — unreachable showcase API (internal .projects refresh
// no-ops), a no-op default NOTIFY_CMD (no push).
const baseEnv = () => ({
  UPDATES_FILE: file,
  SHOWCASE_API: 'http://127.0.0.1:1/x',
  SHOWCASE_EXTRA: extraFile,
});
/** @param {Record<string, string>} [env] */
const run = (env = {}) => runScript('mase-fi-daily-summary', [], { ...baseEnv(), ...env });

beforeEach(() => {
  // Capture per-test, not at module load — a file that straddles Helsinki
  // midnight would otherwise seed yesterday into a script computing today.
  TODAY = todayHelsinki();
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  extraFile = join(dir, 'extra.json');
  writeFileSync(extraFile, '[]');
});
afterEach(() => cleanup(dir));

describe('mase-fi-daily-summary — clean_lines drop rules', () => {
  const multi = () => seed([log('beta', 'c1'), log('beta', 'c2')]);

  it('keeps real changelog lines and drops preamble / narration / refusal noise', () => {
    multi();
    const dirty = [
      'Here are the summaries:',
      'two lines',
      'commits are all from a single day',
      'let me write the changelog',
      'I don\'t see any commits in your message',
      'working directory is empty',
      'please paste the commits',
      '- shipped dark mode toggle',
      '1. hardened the auth refresh path',
      '"quoted real work"',
      'Output:',
      '42 characters',
      'Summary:',
    ].join('\n');
    const CLAUDE_BIN = writeClaudeStub(dir, { output: dirty });
    run({ CLAUDE_BIN, MAX_LINES: '5' });
    expect(dailies().map((e) => e.summary)).toEqual([
      'shipped dark mode toggle',
      'hardened the auth refresh path',
      'quoted real work',
    ]);
  });

  it('drops trailing-colon lead-ins and "one per project" / distinct-threads meta', () => {
    multi();
    const dirty = [
      'Changes:',
      'Note: not a real summary:',
      'there appear to be three distinct threads',
      'emitting one per project',
      'added session claim locks',
    ].join('\n');
    const CLAUDE_BIN = writeClaudeStub(dir, { output: dirty });
    run({ CLAUDE_BIN });
    expect(dailies().map((e) => e.summary)).toEqual(['added session claim locks']);
  });

  // Asides that reached the public log (2026-03-18, 2026-06-02, 2026-08-05), next
  // to real lines that mention diffs and must survive.
  it('drops looking-at / no-diffs / going-by / based-on narration', () => {
    multi();
    const dirty = [
      'Looking at the commits',
      'two commits, no diffs shown — going by messages alone.',
      'based on the two most notable threads: the followup context prefix feature',
      'going by the commit messages, this was a cleanup day',
      'gallery shows per-cell diffs of what a candidate changes',
      'Foreman feed: events, diffs, classified announcements',
    ].join('\n');
    const CLAUDE_BIN = writeClaudeStub(dir, { output: dirty });
    run({ CLAUDE_BIN, MAX_LINES: '5' });
    expect(dailies().map((e) => e.summary)).toEqual([
      'gallery shows per-cell diffs of what a candidate changes',
      'Foreman feed: events, diffs, classified announcements',
    ]);
  });
});

describe('mase-fi-daily-summary — project prefix + truncation', () => {
  /**
   * The summary stored for project beta when claude replies with `reply`.
   * @param {string} reply
   */
  const stored = (reply) => {
    seed([log('beta', 'c1'), log('beta', 'c2')]);
    run({ CLAUDE_BIN: writeClaudeStub(dir, { output: reply }) });
    expect(dailies()).toHaveLength(1);
    return String(dailies()[0].summary);
  };
  const filler = 'word '.repeat(30).trim();

  it('strips a leading "project: " the model added', () => {
    expect(stored('beta: shipped x')).toBe('shipped x');
  });

  it('keeps a line of exactly 110 characters', () => {
    const line = 'one item, ' + 'x'.repeat(100);
    expect(line).toHaveLength(110);
    expect(stored(line)).toBe(line);
  });

  it('cuts an over-long list after its last whole item, with no ellipsis', () => {
    const items = Array.from({ length: 12 }, (_, i) => `list item ${i + 10}`);
    // 12 characters an item + ", ": eight end at 110, but the comma after the
    // eighth is past the limit, so seven are known to be whole.
    expect(stored(items.join(', '))).toBe(items.slice(0, 7).join(', '));
  });

  it('cuts at a word, with an ellipsis, when the only comma is near the start', () => {
    const summary = stored(`fixed login, ${filler}`);
    expect(summary).toMatch(/^fixed login, word .*word…$/);
    expect(summary.length).toBeGreaterThan(100);
    expect(summary.length).toBeLessThanOrEqual(111);
  });

  it('does not take the comma inside a number for a list separator', () => {
    const summary = stored(`${'word '.repeat(14)}backfilled 1,200 rows ${filler}`);
    expect(summary).toMatch(/backfilled 1,200 rows .*word…$/);
  });

  it('drops a parenthetical the cut left open', () => {
    const kept = 'word '.repeat(20).trim();
    expect(stored(`${kept} (and then a dangling parenthetical that never closes`)).toBe(kept);
  });

  it('drops an open parenthetical that follows a closed one', () => {
    const kept = `auth (oauth) ${'word '.repeat(16).trim()}`;
    expect(stored(`${kept} (and then a dangling parenthetical that never closes`)).toBe(kept);
  });

  it('keeps an open parenthetical when dropping it would lose most of the line', () => {
    const summary = stored(`new games (chess, go, ${filler})`);
    expect(summary).toMatch(/^new games \(chess, go, word .*word…$/);
  });
});
