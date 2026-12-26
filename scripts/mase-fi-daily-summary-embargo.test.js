// Tests for mase-fi-daily-summary's feed-embargo gate: a project under an embargo, or
// one whose embargo cannot be checked, gets no daily entry and no summarizer call, and
// a project held back while the run summarizes gets no daily entry either.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { makeTempDir, cleanup, writeJson, readJson, runScript, todayHelsinki, writeHelmStub, readHelmCalls } from './test-helpers.js';
import { writeClaudeStub } from './claude-stub.js';

// Each run spawns the whole script (jq, curl, the compactor, the stubs): ~2s alone on
// the VPS, and past vitest's 5s default once the other script suites run beside it.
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
 */
const log = (project, text) => ({ date: TODAY, project, text, category: 'log' });
const dailies = () => readJson(file).entries.filter((e) => e.category === 'daily');
/** @param {Record<string, string>} [env] */
const run = (env = {}) =>
  runScript('mase-fi-daily-summary', [], {
    UPDATES_FILE: file,
    SHOWCASE_API: 'http://127.0.0.1:1/x',
    SHOWCASE_EXTRA: extraFile,
    ...env,
  });

beforeEach(() => {
  TODAY = todayHelsinki();
  dir = makeTempDir();
  file = join(dir, 'updates.json');
  extraFile = join(dir, 'extra.json');
  writeFileSync(extraFile, '[]');
});
afterEach(() => cleanup(dir));

describe('mase-fi-daily-summary — per-project feed embargo', () => {
  it('writes no daily entry for an embargoed project and still summarizes the rest', () => {
    seed([log('held-back', 'feat: a hidden thing'), log('alpha', 'feat(alpha): visible')]);
    const HELM_BIN = writeHelmStub(dir, { embargoed: ['held-back'] });
    const r = run({ HELM_BIN, CLAUDE_BIN: writeClaudeStub(dir, { output: 'unused' }) });
    expect(r.status).toBe(0);
    expect(dailies().map((e) => e.project)).toEqual(['alpha']);
    expect(r.stderr).toMatch(/feed embargo until 2099-01-01/);
    expect(readHelmCalls(HELM_BIN).sort()).toEqual([
      'project embargo alpha', // before its commits are read
      'project embargo alpha', // again before its row is written
      'project embargo held-back',
    ]);
  });

  it('never sends an embargoed project\'s commits to the summarizer', () => {
    seed([log('held-back', 'feat: one'), log('held-back', 'feat: two')]);
    const HELM_BIN = writeHelmStub(dir, { embargoed: ['held-back'] });
    const r = run({ HELM_BIN, CLAUDE_BIN: writeClaudeStub(dir, { output: 'a summary that must not exist' }) });
    expect(r.status).toBe(0);
    expect(dailies()).toEqual([]);
    expect(existsSync(join(dir, 'claude-argv'))).toBe(false);
  });

  it('checks an alias-stamped row against the project it belongs to', () => {
    writeJson(extraFile, [{ name: 'Solver', slug: 'my-solver', channel: 'solver', url: null, desc: '' }]);
    seed([log('solver', 'feat: a hidden thing')]);
    const HELM_BIN = writeHelmStub(dir, { embargoed: ['my-solver'] });
    run({ HELM_BIN });
    expect(dailies()).toEqual([]);
    expect(readHelmCalls(HELM_BIN)).toEqual(['project embargo my-solver']);
  });

  it('skips an embargo file with no valid date the same way', () => {
    seed([log('mistyped', 'feat: a thing')]);
    const HELM_BIN = writeHelmStub(dir, { indefinite: ['mistyped'] });
    const r = run({ HELM_BIN });
    expect(dailies()).toEqual([]);
    expect(r.stderr).toMatch(/indefinitely/);
  });

  it('skips a project whose embargo cannot be checked, and says how many', () => {
    seed([log('unreachable', 'feat: a thing'), log('alpha', 'feat(alpha): visible')]);
    const HELM_BIN = writeHelmStub(dir, { unknown: ['unreachable'] });
    const r = run({ HELM_BIN });
    expect(r.status).toBe(0);
    expect(dailies().map((e) => e.project)).toEqual(['alpha']);
    expect(r.stdout).toMatch(/1 project\(s\) skipped: feed embargo could not be checked/);
  });
});

// Summarizing takes minutes, so the gate is asked again under the lock, before the write.
describe('mase-fi-daily-summary — project held back during the run', () => {
  it('drops the rows of a project embargoed after the first check and keeps the rest', () => {
    seed([log('flipped', 'feat: one'), log('flipped', 'feat: two'), log('alpha', 'feat(alpha): visible')]);
    const HELM_BIN = writeHelmStub(dir, { embargoedLater: ['flipped'] });
    const r = run({ HELM_BIN, CLAUDE_BIN: writeClaudeStub(dir, { output: 'thread one\nthread two' }) });
    expect(r.status).toBe(0);
    expect(existsSync(join(dir, 'claude-argv'))).toBe(true); // it was clear when summarized
    expect(dailies().map((e) => e.project)).toEqual(['alpha']);
    expect(r.stderr).toMatch(/flipped: feed embargo until 2099-01-01/);
    expect(r.stdout).not.toMatch(/could not be checked/);
  });

  it('leaves the feed entries alone when every project was held back', () => {
    const rows = [log('flipped', 'feat: one')];
    seed(rows);
    const r = run({ HELM_BIN: writeHelmStub(dir, { embargoedLater: ['flipped'] }) });
    expect(r.status).toBe(0);
    expect(readJson(file).entries).toEqual(rows);
  });

  it('asks under the lock, so a later purge cannot run before the write', () => {
    seed([log('alpha', 'feat(alpha): visible')]);
    const UPDATES_LOCK = join(dir, 'updates.lock');
    const HELM_BIN = join(dir, 'lock-probe');
    writeFileSync(
      HELM_BIN,
      `#!/usr/bin/env bash\nflock -n ${JSON.stringify(UPDATES_LOCK)} true && echo free >> ${JSON.stringify(`${HELM_BIN}.lock`)} || echo held >> ${JSON.stringify(`${HELM_BIN}.lock`)}\n`,
      { mode: 0o755 },
    );
    run({ HELM_BIN, UPDATES_LOCK });
    expect(dailies()).toHaveLength(1);
    expect(readFileSync(`${HELM_BIN}.lock`, 'utf8')).toBe('free\nheld\n');
  });

  it('drops and alerts a project whose second check cannot be made', () => {
    seed([log('unreachable', 'feat: a thing'), log('alpha', 'feat(alpha): visible')]);
    const NOTIFY_CMD = join(dir, 'notify');
    writeFileSync(NOTIFY_CMD, `#!/usr/bin/env bash\necho "$2" >> ${JSON.stringify(`${NOTIFY_CMD}.log`)}\n`, { mode: 0o755 });
    const r = run({ NOTIFY_CMD, HELM_BIN: writeHelmStub(dir, { unknownLater: ['unreachable'] }) });
    expect(r.status).toBe(0);
    expect(dailies().map((e) => e.project)).toEqual(['alpha']);
    expect(readFileSync(`${NOTIFY_CMD}.log`, 'utf8')).toMatch(/1 project\(s\) got no daily entry — their feed embargo could not be checked/);
  });

  it('publishes each project under its own lock, so no writer waits for every check', () => {
    seed([log('alpha', 'feat(alpha): one'), log('beta', 'feat(beta): one')]);
    const HELM_BIN = join(dir, 'store-probe');
    writeFileSync(
      HELM_BIN,
      `#!/usr/bin/env bash\njq -c '[.entries[] | select(.category == "daily") | .project]' ${JSON.stringify(file)} >> ${JSON.stringify(`${HELM_BIN}.seen`)}\n`,
      { mode: 0o755 },
    );
    run({ HELM_BIN });
    // Two early checks, then one before each write: the second sees the first one's row.
    expect(readFileSync(`${HELM_BIN}.seen`, 'utf8')).toBe('[]\n[]\n[]\n["beta"]\n');
    expect(dailies().map((e) => e.project)).toEqual(['alpha', 'beta']);
  });
});
