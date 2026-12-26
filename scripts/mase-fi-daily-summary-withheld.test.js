// Tests that the daily summary reads withheld commits and never publishes their subjects
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { makeTempDir, cleanup, writeJson, readJson, runScript, todayHelsinki } from './test-helpers.js';
import { writeClaudeStub, readClaudeArgv, readClaudeStdin } from './claude-stub.js';

vi.setConfig({ testTimeout: 20_000 });

/** @type {string} */
let dir;
/** @type {string} */
let TODAY;
beforeEach(() => { dir = makeTempDir(); TODAY = todayHelsinki(); });
afterEach(() => cleanup(dir));

/** @param {string[]} subjects @param {{ output?: string, exitCode?: number }} claude */
function summarize(subjects, claude) {
  const file = join(dir, 'updates.json');
  const n = subjects.length;
  writeJson(file, { projects: [], entries: [{ date: TODAY, project: 'closed', text: `${n} commits`, category: 'log', count: n }] });
  writeJson(join(dir, 'commits.json'), { entries: subjects.map((text) => ({ date: TODAY, project: 'closed', text, category: 'log' })) });
  const r = runScript('mase-fi-daily-summary', [], { UPDATES_FILE: file, CLAUDE_BIN: writeClaudeStub(dir, claude) });
  expect(r.status).toBe(0);
  return readJson(file).entries.filter((e) => e.category === 'daily').map((e) => e.summary);
}

describe('mase-fi-daily-summary — withheld commits', () => {
  it('summarizes them from the private store, not from the count row', () => {
    expect(summarize(['feat: one', 'fix: two'], { output: 'reworked the import' })).toEqual(['reworked the import']);
    const prompt = readClaudeStdin(dir);
    expect(prompt).toContain('feat: one\nfix: two');
    expect(prompt).not.toContain('2 commits');
  });

  // Every account on the machine can read a process's arguments; the store is owner-only.
  it('passes no subject on the claude command line', () => {
    summarize(['feat: one', 'fix: two'], { output: 'reworked the import' });
    expect(readClaudeArgv(dir).join('\n')).not.toMatch(/feat: one|fix: two/);
  });

  it('sends a single withheld commit to the summarizer instead of posting its subject', () => {
    expect(summarize(['feat: the only one'], { output: 'added an export' })).toEqual(['added an export']);
  });

  it('posts nothing when that summary fails', () => {
    expect(summarize(['feat: the only one'], { exitCode: 1 })).toEqual([]);
  });

  // The store keeps every withheld subject ever moved, so the day filter is what keeps a
  // project's history out of the prompt and idle projects out of the feed.
  it('reads only the summarized day from the store', () => {
    const file = join(dir, 'updates.json');
    /** @param {string} project @param {string} text @param {string} [date] */
    const commit = (project, text, date = TODAY) => ({ date, project, text, category: 'log' });
    writeJson(file, { projects: [], entries: [{ ...commit('closed', '2 commits'), count: 2 }] });
    writeJson(join(dir, 'commits.json'), { entries: [
      commit('closed', 'feat: one'), commit('closed', 'fix: two'),
      commit('closed', 'feat: older', '2026-01-01'),
      commit('idle', 'feat: idle older', '2026-01-01'),
    ] });
    const r = runScript('mase-fi-daily-summary', [], { UPDATES_FILE: file, CLAUDE_BIN: writeClaudeStub(dir, { output: 'reworked the import' }) });
    expect(r.status).toBe(0);
    expect(readClaudeStdin(dir)).toMatch(/^<commits>\s*feat: one\nfix: two\s*<\/commits>$/);
    expect(readJson(file).entries.filter((e) => e.category === 'daily').map((e) => e.project)).toEqual(['closed']);
  });

  // Read as empty, a broken store would silently drop every withheld project's daily line.
  it.each([
    ['torn JSON', '{"entries":[{"date":"2026'],
    ['an object with no entries array', '{"rows":[]}'],
  ])('aborts and leaves the feed alone when the store is %s', (_label, content) => {
    const file = join(dir, 'updates.json');
    const store = join(dir, 'commits.json');
    writeJson(file, { projects: [], entries: [{ date: TODAY, project: 'open', text: 'feat: public', category: 'log' }] });
    writeFileSync(store, content);
    const before = readFileSync(file, 'utf8');
    const r = runScript('mase-fi-daily-summary', [], { UPDATES_FILE: file });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`${store} is not a valid commit store`);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(readFileSync(store, 'utf8')).toBe(content);
  });
});
