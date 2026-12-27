// Tests for mase-fi-daily-summary's temporary directories: where claude runs, and that
// nothing of a run stays behind
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join, dirname } from 'node:path';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { makeTempDir, cleanup, writeJson, readJson, runScript, todayHelsinki } from './test-helpers.js';
import { writeClaudeStub, readClaudeStdin } from './claude-stub.js';

/** @type {string} */
let dir;
/** @type {string} */
let tmp;
/** @type {string} */
let file;

beforeEach(() => {
  dir = makeTempDir();
  tmp = join(dir, 'tmp');
  mkdirSync(tmp);
  file = join(dir, 'updates.json');
  const date = todayHelsinki();
  writeJson(file, { projects: [], entries: [{ date, project: 'closed', text: '2 commits', category: 'log', count: 2 }] });
  writeJson(join(dir, 'commits.json'), {
    entries: ['feat: one', 'fix: two'].map((text) => ({ date, project: 'closed', text, category: 'log' })),
  });
});
afterEach(() => cleanup(dir));

/** @param {string} prelude Runs in the claude stub, before its reply. */
const run = (prelude) => runScript('mase-fi-daily-summary', [], {
  UPDATES_FILE: file, TMPDIR: tmp, CLAUDE_BIN: writeClaudeStub(dir, { output: 'reworked the import', prelude }),
});

describe('mase-fi-daily-summary — temporary directories', () => {
  // A CLAUDE.md in claude's working directory would become part of the prompt.
  it('runs claude in an empty directory of its own', () => {
    const cwd = join(dir, 'cwd');
    const listing = join(dir, 'listing');
    expect(run(`pwd > '${cwd}'; ls -A > '${listing}'`).status).toBe(0);
    expect(dirname(readFileSync(cwd, 'utf8').trim())).toBe(tmp);
    expect(readFileSync(listing, 'utf8')).toBe('');
  });

  // They hold the day's commit subjects, the withheld ones included.
  it('leaves none behind after a finished run', () => {
    expect(run('').status).toBe(0);
    expect(readClaudeStdin(dir)).toContain('feat: one');
    expect(readJson(file).entries[0].summary).toBe('reworked the import');
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('leaves none behind when the run aborts after it read the subjects', () => {
    expect(run(`printf '{ torn' > '${file}'`).status).not.toBe(0);
    expect(readClaudeStdin(dir)).toContain('feat: one');
    expect(readdirSync(tmp)).toEqual([]);
  });
});
