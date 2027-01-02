// Tests for estimate-backfill-tokens.py: the content estimate, the claude -p
// extrapolation, and which failures may be reported as "estimate skipped".
// HOME is a temp dir (no credentials) and CLAUDE_BIN a stub, so nothing is spent.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import {
  SCRIPTS_DIR, makeTempDir, cleanup, writeJson, scriptEnv, runScript,
} from './test-helpers.js';
import { writeClaudeStub, readClaudeArgv, readClaudeStdin } from './claude-stub.js';
import { spawnBounded } from './test-spawn.js';

const SCRIPT = join(SCRIPTS_DIR, 'estimate-backfill-tokens.py');

/** @type {string} */
let dir;
/** @type {string} */
let file;

beforeEach(() => {
  dir = makeTempDir();
  file = join(dir, 'updates.json');
});
afterEach(() => cleanup(dir));

/**
 * `count` log entries for one project-day.
 * @param {string} project
 * @param {number} count
 */
const day = (project, count) =>
  Array.from({ length: count }, (_, i) => ({ date: '2026-01-01', project, text: `commit ${i}`, category: 'log' }));

/** @param {import('./test-helpers.js').Row[]} entries */
const seed = (entries) => writeJson(file, { entries, projects: [] });

/**
 * @param {string[]} pyArgs
 * @param {Record<string, string>} [env]
 */
function python(pyArgs, env = {}) {
  return spawnBounded('python3', ['-B', ...pyArgs], { env: scriptEnv({ UPDATES_FILE: file, HOME: dir, ...env }) });
}

/**
 * Run the script as the CLI does.
 * @param {string[]} [args]
 * @param {Record<string, string>} [env]
 */
const run = (args = [], env = {}) => python([SCRIPT, ...args], env);

/**
 * Load the script as module `m`, then run `code` — for stubbing the token API
 * and for calling one function directly.
 * @param {string} code
 */
const withModule = (code) =>
  python(['-c', `
import importlib.util, json, sys, urllib.error
spec = importlib.util.spec_from_file_location("m", ${JSON.stringify(SCRIPT)})
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
sys.argv = ["estimate", "--no-empirical"]
${code}
`]);

/** @param {Record<string, unknown>} usage */
const claudeReply = (usage, cost = 0) => JSON.stringify([
  // Other events come first, and carry usage of their own.
  'a stray string', { type: 'assistant', usage: { input_tokens: 999 } },
  { type: 'result', usage, total_cost_usd: cost },
]);

describe('estimate-backfill-tokens — population', () => {
  it('stops after the population line when no day has two commits', () => {
    seed(day('alpha', 1));
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('0 multi-commit project-days');
    expect(r.stdout).toContain('Nothing to estimate');
    expect(r.stdout).not.toContain('skipped');
    expect(r.stdout).not.toContain('Empirical');
  });

  it('counts the days whose logs have moved to the archive', () => {
    seed(day('alpha', 1));
    writeJson(join(dir, 'updates-archive.json'), { entries: day('beta', 2) });
    const r = run(['--no-empirical']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('1 multi-commit project-days, 2 commits total');
  });

  it('leaves daily and feature rows out', () => {
    const row = { date: '2026-01-01', project: 'alpha' };
    seed([...day('alpha', 2), { ...row, category: 'feature', text: 'f' }, { ...row, category: 'daily', summary: 's' }]);
    const r = run(['--no-empirical']);
    expect(r.stderr).toBe('');
    expect(r.stdout).toContain('1 multi-commit project-days, 2 commits total');
  });

  it('counts withheld commits from the private store, not their count rows in the feed', () => {
    seed([2, 3].map((count) => ({ date: '2026-01-01', project: 'closed', text: `${count} commits`, category: 'log', count })));
    writeJson(join(dir, 'commits.json'), { entries: day('closed', 2) });
    expect(run(['--no-empirical']).stdout).toContain('1 multi-commit project-days, 2 commits total');
  });

  it.each(['--sample', '--calib'])('refuses %s 0 as a usage error', (flag) => {
    seed(day('alpha', 3));
    const r = run([flag, '0']);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(flag);
    expect(r.stderr).not.toContain('Traceback');
  });
});

describe('estimate-backfill-tokens — content estimate', () => {
  it('scales the calibrated ratio over every day and adds the preamble per call', () => {
    seed([...day('alpha', 2), ...day('beta', 2)]);
    // 100 preamble tokens, then half a token per prompt character.
    const r = withModule(`
m.oauth_token = lambda: "t"
m.count_tokens = lambda text, token, system=None: 100 if text == "<commits>\\n</commits>" else 100 + len(text) / 2
e = m.estimate_content(m.load_days(), 1)
prompt = len(m.build_prompt(["commit 0", "commit 1"]))
print(json.dumps([e["preamble"], e["ratio"], e["sampled"], e["total_in"] == 2 * 100 + 2 * int(prompt / 2)]))
`);
    expect(r.stderr).toBe('');
    expect(JSON.parse(r.stdout)).toEqual([100, 0.5, 1, true]);
  });

  it('asks for the count of the prompt together with its system prompt', () => {
    const r = withModule(`
import io
def answer(req, timeout):
    print(json.dumps([req.full_url, json.loads(req.data)]))
    return io.BytesIO(b'{"input_tokens": 42}')
m.urllib.request.urlopen = answer
print(m.count_tokens("the prompt", "t", "the system prompt"))
`);
    expect(r.stderr).toBe('');
    const [request, count] = r.stdout.trim().split('\n').map((line) => JSON.parse(line));
    expect(request).toEqual(['https://api.anthropic.com/v1/messages/count_tokens', {
      model: 'claude-sonnet-5-6', messages: [{ role: 'user', content: 'the prompt' }], system: 'the system prompt',
    }]);
    expect(count).toBe(42);
  });

  it('prints one input cost, at the price of the model it names', () => {
    const r = withModule(`
m.print_content({"preamble": 100, "ratio": 0.5, "sampled": 1, "total_in": 3_000_000}, 2)
print(m.MODEL)
`);
    expect(r.stderr).toBe('');
    expect(r.stdout).toContain('raw-API input cost @ $2.00/1M: $6.00\n');
    expect(r.stdout).toContain('claude-sonnet-5-6');
  });

  it('reports missing credentials as a skipped estimate', () => {
    seed(day('alpha', 2));
    const r = run(['--no-empirical']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('content estimate skipped');
    expect(r.stdout).toContain('FileNotFoundError');
  });

  it('reports a credentials file without a token as a skipped estimate', () => {
    seed(day('alpha', 2));
    mkdirSync(join(dir, '.claude'));
    writeJson(join(dir, '.claude', '.credentials.json'), {});
    const r = run(['--no-empirical']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('content estimate skipped');
    expect(r.stdout).toContain('KeyError');
  });

  it('reports an unreachable token API as a skipped estimate', () => {
    seed(day('alpha', 2));
    const r = withModule(`
def refuse(req, timeout):
    raise urllib.error.URLError("no route")
m.oauth_token = lambda: "t"
m.urllib.request.urlopen = refuse
m.main()
`);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('content estimate skipped');
    expect(r.stdout).toContain('no route');
  });

  it.each(['ZeroDivisionError', 'KeyError'])('lets a %s in the arithmetic surface', (error) => {
    seed(day('alpha', 2));
    const r = withModule(`
def broken(days, per_bucket):
    raise ${error}("bug")
m.oauth_token = lambda: "t"
m.count_tokens = lambda text, token, system=None: 100
m.stratified = broken
m.main()
`);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(error);
    expect(r.stdout).not.toContain('skipped');
  });
});

describe('estimate-backfill-tokens — claude -p extrapolation', () => {
  it('weights each bucket average by its day count and leaves unsampled buckets out', () => {
    const r = withModule(`
days = [("d", "p", ["c"] * n) for n in (2, 3, 4, 5, 12)]
call = lambda n, cost: {"in": n, "cache_read": 0, "cache_write": 0, "out": 0, "cost": cost}
per_bucket = {i: [] for i in range(len(m.BUCKETS))}
per_bucket[0] = [call(10, 1.0), call(20, 3.0)]
per_bucket[1] = [call(7, 0.5)]
print(json.dumps(m.extrapolate(days, per_bucket)))
`);
    expect(r.stderr).toBe('');
    const [totals, covered] = JSON.parse(r.stdout);
    expect(totals).toMatchObject({ in: 15 * 3 + 7, cost: 2 * 3 + 0.5 });
    expect(covered).toBe(4);
  });

  it('prints the total for every day from a one-per-bucket sample', () => {
    seed([...day('alpha', 2), ...day('beta', 2), ...day('gamma', 5)]);
    const CLAUDE_BIN = writeClaudeStub(dir, {
      output: claudeReply({ input_tokens: 10, cache_read_input_tokens: 20, cache_creation_input_tokens: 30, output_tokens: 40 }, 0.5),
    });
    const r = run(['--sample', '1'], { CLAUDE_BIN });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('backfilling 3 days');
    expect(r.stdout).toMatch(/grand total tokens:\s+300 tok/);
    expect(r.stdout).toContain('estimated cost (API-equivalent): $1.50');
    expect(r.stdout).not.toContain('had a sampled bucket');
  });

  // The paid sample prices the pipeline's call only while both send the same one. The
  // prompts are compared too: each side fills MAX_LINES and joins the commits itself.
  it('calls claude with exactly the arguments and stdin the daily summary uses, plus JSON output', () => {
    seed(day('alpha', 2));
    const CLAUDE_BIN = writeClaudeStub(dir, { output: 'did the thing' });
    expect(run(['--sample', '1'], { CLAUDE_BIN }).status).toBe(0);
    const estimator = readClaudeArgv(dir);
    const prompt = readClaudeStdin(dir);
    rmSync(join(dir, 'claude-argv')); // so a summary run that never calls claude fails the read
    const summary = runScript('mase-fi-daily-summary', [], { UPDATES_FILE: file, TODAY: '2026-01-01', CLAUDE_BIN });
    expect(summary.status).toBe(0);

    const json = estimator.indexOf('--output-format');
    expect(estimator.splice(json, 2)).toEqual(['--output-format', 'json']);
    expect(estimator).toEqual(readClaudeArgv(dir));
    expect(prompt).toMatch(/^<commits>\n/);
    expect(prompt).toBe(readClaudeStdin(dir));
    expect(estimator.join('\n')).not.toContain('<commits>\n');
  });

  it('skips a call that times out and keeps the samples already paid for', () => {
    const r = withModule(`
import subprocess
real = subprocess.run
calls = []
def run(argv, **kw):
    calls.append(argv)
    if len(calls) == 2:
        raise subprocess.TimeoutExpired(argv, kw["timeout"])
    return subprocess.CompletedProcess(argv, 0, stdout=json.dumps([{"type": "result", "usage": {"input_tokens": 7}, "total_cost_usd": 0.5}]))
m.subprocess.run = run
days = [("2026-01-01", p, ["c"] * n) for p, n in (("alpha", 2), ("beta", 5), ("gamma", 10))]
per_bucket = m.sample_calls(days, 1)
print("kept", [len(per_bucket[i]) for i in range(3)])
`);
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/beta .*\(call failed — skipped\)/);
    expect(r.stdout).toContain('kept [1, 0, 1]');
  });

  it('says it cannot extrapolate when every call fails', () => {
    seed(day('alpha', 2));
    const r = run([], { CLAUDE_BIN: writeClaudeStub(dir, { exitCode: 1 }) });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('call failed — skipped');
    expect(r.stdout).toContain('No successful samples');
  });
});
