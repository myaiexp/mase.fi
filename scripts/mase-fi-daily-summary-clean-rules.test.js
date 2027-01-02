// One row per clean_lines() drop rule, called directly from daily-summary-generate.sh.
// Each noise line matches exactly one rule, so losing any one rule fails a case; the
// coverage floor cannot see bash or awk. Whole-script runs of the same filter, with the
// list-marker and truncation steps, live in mase-fi-daily-summary-clean.test.js.
import process from 'node:process';
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { SCRIPTS_DIR } from './test-helpers.js';
import { runBash } from './test-spawn.js';

/**
 * What clean_lines prints for `reply`.
 * @param {string} reply
 */
function clean(reply) {
  const r = runBash('set -e; source "$1"; clean_lines', [join(SCRIPTS_DIR, 'daily-summary-generate.sh')], {
    input: reply,
    env: { ...process.env, MAX_LINES: '5' },
  });
  // A broken source or awk program also prints nothing, which would pass every drop row.
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  return r.stdout;
}

describe('clean_lines drops', () => {
  it.each([
    ['preamble: here is', 'Here is the changelog for today'],
    ['preamble: here are', 'Here are the highlights'],
    ['preamble: these', 'These cover the parser rewrite'],
    ['preamble: output', 'Output: parser rewrite'],
    ['preamble: summary', 'Summary: parser rewrite'],
    ['preamble: changes', 'Changes: parser rewrite'],
    ['preamble: note', 'Note: the parser was rewritten'],
    ['a character count', '42 characters'],
    ['a character count with a remark', '42 characters, under the limit'],
    ['a trailing-colon lead-in', 'the highlights:'],
    ['a line count, spelled out', 'two lines, as asked'],
    ['a line count, in digits', '3 lines'],
    ['a line count with a remark', "1 line — this is a single project's work"],
    ['commits as the subject', 'the commits show parser work'],
    ["today's log", "today's git log covers the parser"],
    ["today's commits", "today's commits cover the parser"],
    ["today's work", "today's work covers the parser"],
    ['let me', 'let me write the changelog'],
    ['one per project', 'emitting one per project'],
    ['from a single day', 'parser work from a single day'],
    ['appear to be', 'they appear to be refactors'],
    ['distinct threads', 'three distinct threads'],
    ['looking at', 'Looking at the parser history'],
    ['no diffs', 'two items, no diffs shown'],
    ['going by messages', 'going by the commit messages, a cleanup day'],
    ['based on the commits', 'based on the commits, a cleanup day'],
    ['no commits', 'no commits to summarize'],
    ['no work', 'no work to report'],
    ['no git', 'no git history found'],
    ['no changes', 'no changes worth listing'],
    ['no commit, singular', 'no commit messages were given'],
    ['no actual', 'no actual content was given'],
    ['in your message', 'nothing usable in your message'],
    ['first-person refusal', 'I need the list first'],
    ['could you paste', 'could you paste the list'],
    ['can you provide', 'can you provide the list'],
    ['could you share', 'could you share the list'],
    ['can you clarify', 'can you clarify the format'],
    ['please', 'please send the list'],
    ['wait', 'wait, that is wrong'],
    ['working directory', 'the working directory is empty'],
    ['the user supplied', 'the user supplied two messages'],
    ['the user provided', 'the user only provided two messages'],
    ['the user gave', 'the user gave two messages'],
  ])('%s', (_rule, line) => {
    expect(clean(`${line}\n`)).toBe('');
  });
});

describe('clean_lines unwraps', () => {
  it.each([
    ['a dash', '- parser rewrite'],
    ['an asterisk', '* parser rewrite'],
    ['a bullet', '• parser rewrite'],
    ['an em dash', '— parser rewrite'],
    ['a number with a dot', '2. parser rewrite'],
    ['a number with a parenthesis', '2) parser rewrite'],
    ['double quotes', '"parser rewrite"'],
    ['backticks', '`parser rewrite`'],
    ['single quotes', "'parser rewrite'"],
  ])('%s', (_wrapper, line) => {
    expect(clean(`${line}\n`)).toBe('parser rewrite\n');
  });
});

describe('clean_lines keeps', () => {
  // Lines that contain a rule's words outside the shape it drops; published, but for the last ones.
  it.each([
    'docs: note that game modules live under games/',
    'cards snapshot/compare dev scripts for cross-gallery changes',
    'unified iteration-log contract shared by --summary and the dashboard',
    'hooks now report over-cap lines left by shell writes in the same turn',
    "backburn pages kept past midnight open today's daily, only ranked retries count; broad refactors",
    'rate-limit wait logged as one info line on stop; Shelly units restart once per deploy',
    'fix capture with no start level (now refused) and remove the unclearable DC milestone cost override',
    'docs note that commit subjects reach the public feed',
    'collector now retries transient upstream failures within a single run',
    'for you feed reads nexus posts by whole thread instead of cutting mid-thread',
    // Not published: longer words that only start like one a rule names.
    'release check: no committed secrets in the bundle',
    'no workarounds left in the audio bus',
    "today's workout opens from the home screen",
    '12 characters rebalanced for the arena',
    '40 lines of dead css removed',
    // A list marker is followed by a space.
    '3.5x faster feed search',
    '-webkit prefixes removed from the sheet',
  ])('%s', (line) => {
    expect(clean(`${line}\n`)).toBe(`${line}\n`);
  });
});
