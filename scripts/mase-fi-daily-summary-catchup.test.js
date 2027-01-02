// Tests for which day mase-fi-daily-summary picks when its timer starts it late: a run
// missed while the VPS was down fires at the next boot, usually on a later day.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { makeTempDir, cleanup, writeJson, readJson, runScript } from './test-helpers.js';

const TIMER = { TRIGGER_UNIT: 'mase-fi-daily-summary.timer' };

/** @type {string} */
let dir;
/** @type {string} */
let file;

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
});
afterEach(() => cleanup(dir));

/** @param {string} date @param {string} text */
const log = (date, text) => ({ date, project: 'alpha', text, category: 'log' });
/** @param {string} date @param {string} summary */
const daily = (date, summary) => ({ date, project: 'alpha', summary, category: 'daily' });
const dailies = () => readJson(file).entries
  .filter((e) => e.category === 'daily').map((e) => [e.date, e.summary]);

/**
 * Run the script with the clock at `now`, Helsinki time. The `date` stub changes only
 * calls that ask for the current time; one that names a day with -d is passed through.
 * @param {string} now YYYY-MM-DD HH:MM
 * @param {import('./test-helpers.js').Row[]} entries
 * @param {Record<string, string>} [env]
 */
function runAt(now, entries, env = {}) {
  writeJson(file, { entries, projects: [] });
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'date'), `#!/usr/bin/env bash
for arg; do [[ "$arg" == -d* ]] && exec /usr/bin/date "$@"; done
exec /usr/bin/date -d 'TZ="Europe/Helsinki" ${now}' "$@"
`);
  chmodSync(join(bin, 'date'), 0o755);
  return runScript('mase-fi-daily-summary', [], { UPDATES_FILE: file, PATH: `${bin}:${process.env.PATH}`, ...env });
}

describe('mase-fi-daily-summary — started by its timer', () => {
  it('at 23:55 summarizes the current day', () => {
    const r = runAt('2026-12-10 23:55', [log('2026-12-10', 'feat: today'), log('2026-12-09', 'feat: before')], TIMER);
    expect(r.status).toBe(0);
    expect(dailies()).toEqual([['2026-12-10', 'feat: today']]);
  });

  it('earlier in the day summarizes the missed day and leaves the new one for 23:55', () => {
    const r = runAt('2026-12-10 06:10', [log('2026-12-10', 'feat: this morning'), log('2026-12-09', 'feat: missed')], TIMER);
    expect(r.status).toBe(0);
    expect(dailies()).toEqual([['2026-12-09', 'feat: missed']]);
    expect(r.stdout).toMatch(/catch-up run.*2026-12-09/i);
  });

  it('after an outage of several days goes back to the last day that has logs', () => {
    runAt('2026-12-10 06:10', [log('2026-12-07', 'feat: before the outage'), log('2026-12-06', 'feat: older')], TIMER);
    expect(dailies()).toEqual([['2026-12-07', 'feat: before the outage']]);
  });

  it('takes that day from the logs, not from a later row of another kind', () => {
    const feature = { date: '2026-12-09', project: 'alpha', text: 'posted by hand', category: 'feature' };
    runAt('2026-12-10 06:10', [feature, log('2026-12-07', 'feat: last commit')], TIMER);
    expect(dailies()).toEqual([['2026-12-07', 'feat: last commit']]);
  });

  // The store is read for the day before the alert on a failed run is in place.
  it('still alerts when the store cannot be read', () => {
    const alert = join(dir, 'alert');
    const notify = join(dir, 'notify');
    writeFileSync(notify, `#!/usr/bin/env bash\nprintf '%s' "$1" > '${alert}'\n`);
    chmodSync(notify, 0o755);
    const torn = join(dir, 'torn.json');
    writeFileSync(torn, '{"entries":[');
    expect(runAt('2026-12-10 06:10', [], { ...TIMER, UPDATES_FILE: torn, NOTIFY_CMD: notify }).status).not.toBe(0);
    expect(readFileSync(alert, 'utf8')).toMatch(/^mase\.fi daily-summary FAILED/);
    expect(readFileSync(torn, 'utf8')).toBe('{"entries":[');
  });

  it('adds nothing when that day has its summaries', () => {
    const r = runAt('2026-12-10 06:10', [
      log('2026-12-10', 'feat: this morning'), daily('2026-12-09', 'done'), log('2026-12-09', 'feat: x'),
    ], TIMER);
    expect(r.status).toBe(0);
    expect(dailies()).toEqual([['2026-12-09', 'done']]);
  });

  it('with no earlier log leaves the current day for 23:55', () => {
    const r = runAt('2026-12-10 06:10', [log('2026-12-10', 'feat: this morning')], TIMER);
    expect(r.status).toBe(0);
    expect(dailies()).toEqual([]);
  });

  it('compacts against the missed day, not the day it runs on', () => {
    // 90 days before 2026-12-09; counted from the 10th, this log would be archived.
    const edge = log('2026-09-10', 'feat: edge');
    const r = runAt('2026-12-10 06:10', [log('2026-12-09', 'feat: missed'), edge, log('2026-09-09', 'feat: aged')], TIMER);
    expect(r.status).toBe(0);
    expect(readJson(file).entries).toContainEqual(edge);
    expect(readJson(join(dir, 'updates-archive.json')).entries.map((e) => e.text)).toEqual(['feat: aged']);
  });

  it('still takes the day TODAY names', () => {
    runAt('2026-12-10 06:10', [log('2026-12-09', 'feat: y'), log('2026-12-01', 'feat: named')], { ...TIMER, TODAY: '2026-12-01' });
    expect(dailies()).toEqual([['2026-12-01', 'feat: named']]);
  });
});

describe('mase-fi-daily-summary — started by hand', () => {
  it('summarizes the current day whatever the time', () => {
    runAt('2026-12-10 06:10', [log('2026-12-10', 'feat: this morning'), log('2026-12-09', 'feat: before')]);
    expect(dailies()).toEqual([['2026-12-10', 'feat: this morning']]);
  });
});
