// Tests that the daily summary reads withheld commits and never publishes their subjects
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { makeTempDir, cleanup, writeJson, readJson, runScript, todayHelsinki } from './test-helpers.js';
import { writeClaudeStub, readClaudeArgv, readClaudeStdin } from './claude-stub.js';

/** @type {string} */
let dir;
/** @type {string} */
let TODAY;
beforeEach(() => { dir = makeTempDir(); TODAY = todayHelsinki(); });
afterEach(() => cleanup(dir));

/** @param {string[]} subjects @param {{ output?: string, exitCode?: number, prelude?: string }} claude @param {string} [project] */
function summarize(subjects, claude, project = 'closed') {
  const file = join(dir, 'updates.json');
  const n = subjects.length;
  writeJson(file, { projects: [], entries: [{ date: TODAY, project, text: `${n} commits`, category: 'log', count: n }] });
  writeJson(join(dir, 'commits.json'), { entries: subjects.map((text) => ({ date: TODAY, project, text, category: 'log' })) });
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

  const LONG = 'feat(export): write the nightly report as a table with one row per account, a total row, a footer and a link to the page it came from';

  it.each([
    ['verbatim', 'feat(export): add a CSV button', 'feat(export): add a CSV button'],
    ['lowercased', 'Add a CSV button', 'add a csv button'],
    ['without its type prefix', 'feat(export)!: add a CSV button', 'add a csv button'],
    ['behind the project name', 'feat: add a CSV button', 'closed: feat: add a CSV button'],
    ['repunctuated', 'fix: quote `name` in the CSV', 'quote name in the csv.'],
    ['lowercased from Ä, Ö and Å', 'feat: Ääkköset hakuun, ÖLJY ja Åbo', 'ääkköset hakuun, öljy ja åbo'],
    ['lowercased from Cyrillic', 'feat: Поиск по ЛОГУ', 'поиск по логу'],
    ['long enough to be truncated', LONG, LONG.toLowerCase()],
  ])('never posts a subject the summarizer repeats %s', (_label, subject, output) => {
    expect(summarize([subject], { output })).toEqual([]);
    expect(summarize(['fix: another', subject], { output })).toEqual([]);
  });

  it('never posts a repeated subject behind a project name with capitals', () => {
    expect(summarize(['feat: add a CSV button'], { output: 'Closed-App: add a csv button' }, 'Closed-App')).toEqual([]);
  });

  // A repo that turned private during the day has commits of both kinds on it.
  it('never posts a repeated subject when the project also has public commits that day', () => {
    const file = join(dir, 'updates.json');
    writeJson(file, { projects: [], entries: [{ date: TODAY, project: 'mixed', text: 'fix: a public one', category: 'log' }] });
    writeJson(join(dir, 'commits.json'), { entries: [{ date: TODAY, project: 'mixed', text: 'feat: add a CSV button', category: 'log' }] });
    const r = runScript('mase-fi-daily-summary', [], { UPDATES_FILE: file, CLAUDE_BIN: writeClaudeStub(dir, { output: 'add a csv button' }) });
    expect(r.status).toBe(0);
    expect(readClaudeStdin(dir)).toContain('fix: a public one\nfeat: add a CSV button');
    expect(readJson(file).entries.filter((e) => e.category === 'daily')).toEqual([]);
  });

  it('keeps the other lines of a reply that repeats a subject', () => {
    expect(summarize(['feat: add a CSV button', 'fix: two'], { output: 'add a csv button\nreworked the import' }))
      .toEqual(['reworked the import']);
  });

  it('posts a line that only contains a subject, or differs from it by a letter', () => {
    const output = 'add a csv button to the export page\nexports now also add a csv button\nhaku loytaa nimet';
    expect(summarize(['feat: add a CSV button', 'feat: Haku löytää nimet'], { output })).toEqual(output.split('\n'));
  });

  it('asks again when the whole reply was repeated subjects', () => {
    const again = join(dir, 'asked-once');
    const prelude = `if [[ -e '${again}' ]]; then echo 'exports gained a format'; exit 0; fi; touch '${again}'`;
    expect(summarize(['feat: add a CSV button'], { output: 'add a csv button', prelude })).toEqual(['exports gained a format']);
  });

  // The prompt's fixed answer for a day with nothing to report, so it gives nothing away.
  it('posts "maintenance" even when a subject says the same', () => {
    expect(summarize(['chore: maintenance'], { output: 'maintenance' })).toEqual(['maintenance']);
  });

  it('lets the summary of public commits repeat a subject', () => {
    const file = join(dir, 'updates.json');
    writeJson(file, { projects: [], entries: ['feat: add a CSV button', 'fix: two'].map((text) => ({ date: TODAY, project: 'open', text, category: 'log' })) });
    const r = runScript('mase-fi-daily-summary', [], { UPDATES_FILE: file, CLAUDE_BIN: writeClaudeStub(dir, { output: 'add a csv button' }) });
    expect(r.status).toBe(0);
    expect(readJson(file).entries.filter((e) => e.category === 'daily').map((e) => e.summary)).toEqual(['add a csv button']);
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
