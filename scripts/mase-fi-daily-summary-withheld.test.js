// Tests that the daily summary reads withheld commits and never publishes their subjects
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { makeTempDir, cleanup, writeJson, readJson, runScript, todayHelsinki, writeClaudeStub, readClaudeArgv } from './test-helpers.js';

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
    const prompt = readClaudeArgv(dir)[1];
    expect(prompt).toContain('feat: one\nfix: two');
    expect(prompt).not.toContain('2 commits');
  });

  it('sends a single withheld commit to the summarizer instead of posting its subject', () => {
    expect(summarize(['feat: the only one'], { output: 'added an export' })).toEqual(['added an export']);
  });

  it('posts nothing when that summary fails', () => {
    expect(summarize(['feat: the only one'], { exitCode: 1 })).toEqual([]);
  });
});
