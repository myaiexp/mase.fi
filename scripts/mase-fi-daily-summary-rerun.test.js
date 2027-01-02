// Tests for rerunning mase-fi-daily-summary: a rerun fills only the projects that have
// no daily row for the day, TODAY picks the day, and one claude failure is retried.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { makeTempDir, cleanup, writeJson, readJson, runScript, todayHelsinki, FAR_TIMEZONES, writeHelmStub, readHelmCalls } from './test-helpers.js';
import { writeClaudeStub } from './claude-stub.js';

/** @type {string} */
let TODAY;
/** @type {string} */
let dir;
/** @type {string} */
let file;

/** @param {import('./test-helpers.js').Row[]} entries */
const seed = (entries) => writeJson(file, { entries, projects: [] });
/**
 * @param {string} project
 * @param {string} text
 * @param {string} [date]
 */
const log = (project, text, date = TODAY) => ({ date, project, text, category: 'log' });
/**
 * @param {string} project
 * @param {string} summary
 */
const daily = (project, summary) => ({ date: TODAY, project, summary, category: 'daily' });
const dailies = () => readJson(file).entries.filter((e) => e.category === 'daily');
const summaries = () => Object.fromEntries(dailies().map((e) => [e.project, e.summary]));
/** @param {Record<string, string>} [env] */
const run = (env = {}) =>
  runScript('mase-fi-daily-summary', [], {
    UPDATES_FILE: file,
    SHOWCASE_API: 'http://127.0.0.1:1/x',
    SHOWCASE_EXTRA: join(dir, 'extra.json'),
    ...env,
  });

// Stub prelude: count the call, and fail it while the count is within `failures`.
/** @param {number} failures */
const failFirst = (failures) => {
  const calls = JSON.stringify(join(dir, 'claude-calls'));
  return `echo call >> ${calls}\n[[ $(wc -l < ${calls}) -le ${failures} ]] && exit 1`;
};
const claudeCalls = () => {
  const calls = join(dir, 'claude-calls');
  return existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').length : 0;
};

beforeEach(() => {
  TODAY = todayHelsinki();
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  writeFileSync(join(dir, 'extra.json'), '[]');
});
afterEach(() => cleanup(dir));

describe('mase-fi-daily-summary — rerun fills the gaps', () => {
  it('summarizes a project whose claude call failed, and leaves the others as they were', () => {
    seed([log('beta', 'c1'), log('beta', 'c2'), log('gamma', 'chore: solo')]);
    run({ CLAUDE_BIN: writeClaudeStub(dir, { exitCode: 1 }) });
    expect(summaries()).toEqual({ gamma: 'chore: solo' });

    const r = run({ CLAUDE_BIN: writeClaudeStub(dir, { output: 'shipped the thing' }) });
    expect(r.status).toBe(0);
    expect(dailies()).toHaveLength(2);
    expect(summaries()).toEqual({ beta: 'shipped the thing', gamma: 'chore: solo' });
  });

  it('fills a project whose embargo check failed, asking helm only about that project', () => {
    seed([log('unreachable', 'feat: a thing'), log('alpha', 'feat(alpha): visible')]);
    run({ HELM_BIN: writeHelmStub(dir, { unknown: ['unreachable'] }) });
    expect(summaries()).toEqual({ alpha: 'feat(alpha): visible' });

    const HELM_BIN = writeHelmStub(dir, { name: 'helm-back-up' });
    run({ HELM_BIN });
    expect(dailies()).toHaveLength(2);
    expect(summaries()).toEqual({ alpha: 'feat(alpha): visible', unreachable: 'feat: a thing' });
    // Twice: before its commits are read and again before its row is written.
    expect(readHelmCalls(HELM_BIN)).toEqual(['project embargo unreachable', 'project embargo unreachable']);
  });

  it('drops only the project that gained a daily during the run', () => {
    seed([log('beta', 'c1'), log('beta', 'c2'), log('gamma', 'chore: solo')]);
    const injected = JSON.stringify(daily('beta', 'injected-during-run'));
    const CLAUDE_BIN = writeClaudeStub(dir, {
      output: 'lost the race',
      prelude: `jq '.entries = [${injected}] + .entries' "$UPDATES_FILE" > "$UPDATES_FILE.tmp" && mv "$UPDATES_FILE.tmp" "$UPDATES_FILE"`,
    });
    const r = run({ CLAUDE_BIN });
    expect(r.status).toBe(0);
    expect(dailies()).toHaveLength(2);
    expect(summaries()).toEqual({ beta: 'injected-during-run', gamma: 'chore: solo' });
  });
});

describe('mase-fi-daily-summary — a daily row of another day', () => {
  // Both checks for an existing summary, before grouping and under the lock, are per day.
  it('does not count as the summary of this one', () => {
    const before = { ...daily('alpha', 'an earlier day'), date: '2026-12-01' };
    seed([log('alpha', 'feat: now'), before]);
    expect(run().status).toBe(0);
    expect(dailies()).toEqual([expect.objectContaining({ date: TODAY, summary: 'feat: now' }), before]);
  });
});

describe('mase-fi-daily-summary — TODAY override', () => {
  it('summarizes the day TODAY names instead of the current one', () => {
    seed([log('alpha', 'feat: now'), log('alpha', 'feat: that night', '2026-12-01')]);
    const r = run({ TODAY: '2026-12-01' });
    expect(r.status).toBe(0);
    expect(dailies()).toEqual([{ date: '2026-12-01', category: 'daily', project: 'alpha', summary: 'feat: that night' }]);
  });

  it.each(FAR_TIMEZONES)('without it, takes the Helsinki day under host TZ %s', (TZ) => {
    seed([log('alpha', 'feat: now')]);
    expect(run({ TZ }).status).toBe(0);
    expect(dailies().map((e) => [e.date, e.summary])).toEqual([[TODAY, 'feat: now']]);
  });

  it.each(['yesterday', '2026-02-30', '2999-01-01'])('refuses TODAY=%s without touching the file', (bad) => {
    seed([log('alpha', 'feat: now')]);
    const before = readFileSync(file, 'utf8');
    const r = run({ TODAY: bad });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/TODAY must be/);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});

describe('mase-fi-daily-summary — claude retry', () => {
  it('recovers from one failed call without a degraded run', () => {
    seed([log('beta', 'c1'), log('beta', 'c2')]);
    const r = run({ CLAUDE_BIN: writeClaudeStub(dir, { output: 'shipped the thing', prelude: failFirst(1) }) });
    expect(summaries()).toEqual({ beta: 'shipped the thing' });
    expect(r.stdout).not.toMatch(/Degraded run/);
    expect(claudeCalls()).toBe(2);
  });

  it('gives up after the second failure', () => {
    seed([log('beta', 'c1'), log('beta', 'c2')]);
    const r = run({ CLAUDE_BIN: writeClaudeStub(dir, { output: 'too late', prelude: failFirst(2) }) });
    expect(dailies()).toEqual([]);
    expect(r.stdout).toMatch(/Degraded run: 1\/1/);
    expect(claudeCalls()).toBe(2);
  });

  // At its usage limit claude says so on stdout and exits non-zero.
  it('never posts what a failed call printed', () => {
    seed([log('beta', 'c1'), log('beta', 'c2')]);
    const r = run({ CLAUDE_BIN: writeClaudeStub(dir, { output: "You've hit your weekly limit", exitCode: 1 }) });
    expect(dailies()).toEqual([]);
    expect(r.stdout).toMatch(/Degraded run: 1\/1/);
  });
});
