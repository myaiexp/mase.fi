// Shared harness for the content-pipeline script tests.
// Runs the REAL scripts against a throwaway updates.json fixture via their env
// overrides (UPDATES_FILE / SHOWCASE_API / PRIVATE_API / BACKUP_DIR / PURGE_BIN /
// SHOWCASE_EXTRA / CLAUDE_BIN / HELM_BIN / NOTIFY_CMD), so the
// tests exercise the actual jq programs end-to-end (golden-file style) rather
// than reimplementing them.
import process from 'node:process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnBounded } from './test-spawn.js';

export const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));

// Archives a writer must refuse: a torn in-place cp, an interrupted truncate, or a
// hand edit. Read as {entries:[]}, each would be overwritten and its history lost.
/** @type {ReadonlyArray<readonly [label: string, content: string]>} */
export const BAD_ARCHIVES = [
  ['torn JSON', '{"entries":[{"date":"2025-01-01","category":"log","te'],
  ['a 0-byte file', ''],
  ['an object with no entries array', '{"rows":[]}'],
  ['a bare array', '[]'],
];

/** @returns {string} */
export function makeTempDir() {
  return mkdtempSync(join(tmpdir(), 'mase-fi-scripts-'));
}

/** @type {string[]} */
const lockedDirs = [];

// Make a directory unwritable until cleanup, which could not remove its files otherwise.
/** @param {string} dir */
export function lockDir(dir) {
  chmodSync(dir, 0o555);
  lockedDirs.push(dir);
}

// A file no writer can replace: replace_file's sibling rename needs a writable dir, and
// its in-place cp a writable file.
/** @param {string} file */
export function lockFile(file) {
  chmodSync(file, 0o444);
  lockDir(dirname(file));
}

/** @param {string} dir */
export function cleanup(dir) {
  for (const locked of lockedDirs.splice(0)) {
    if (existsSync(locked)) chmodSync(locked, 0o755);
  }
  rmSync(dir, { recursive: true, force: true });
}

/**
 * @param {string} file
 * @param {unknown} obj
 */
export function writeJson(file, obj) {
  writeFileSync(file, JSON.stringify(obj, null, 2));
}

/**
 * @typedef {Record<string, unknown>} Row  One entry/project row of an updates fixture.
 * @typedef {{ entries: Row[], projects: Row[], stats?: Row, [key: string]: unknown }} UpdatesDoc
 */

/**
 * Parsed fixture contents; the tests know the shape.
 * @param {string} file
 * @returns {UpdatesDoc}
 */
export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

// Every script default below is a live resource on the VPS these suites run on.
// Only the calling test may set them: a value inherited from the host env is
// dropped, and an omitted one falls back to a hermetic stand-in. ARCHIVE_FILE is
// dropped rather than defaulted so the script derives it beside UPDATES_FILE.
const UNREACHABLE = 'http://127.0.0.1:1/';
/** @type {Record<string, () => string | undefined>} */
const hermeticDefaults = {
  // The live /tmp/mase-updates-json.lock: a concurrent deploy would wait on us, and we on it.
  UPDATES_LOCK: () => join(tmpdir(), `mase-fi-test-${process.pid}.lock`),
  // The writers ask helm about feed embargoes; the stub answers "clear" for every name.
  HELM_BIN: () => writeHelmStub(tmpdir(), { name: `mase-fi-test-helm-${process.pid}` }),
  CLAUDE_BIN: () => writeFailingStub(tmpdir(), `mase-fi-test-claude-${process.pid}`),
  SHOWCASE_API: () => UNREACHABLE,
  PRIVATE_API: () => UNREACHABLE,
  BACKUP_DIR: () => join(tmpdir(), `mase-fi-test-${process.pid}-purge-backups`),
  // The repo's real alias list: its names would resolve in tests that never asked for them.
  SHOWCASE_EXTRA: () => writeNoExtras(tmpdir(), `mase-fi-test-extra-${process.pid}.json`),
  PURGE_BIN: () => writeOkStub(tmpdir(), `mase-fi-test-purge-${process.pid}`),
  WITHHOLD_BIN: () => writeOkStub(tmpdir(), `mase-fi-test-withhold-${process.pid}`),
  // Beside UPDATES_FILE unless the test says otherwise, like ARCHIVE_FILE.
  COMMITS_FILE: () => undefined,
  // notify_send spawns this instead of mase-notify; the stand-in delivers nothing.
  NOTIFY_CMD: () => writeOkStub(tmpdir(), `mase-fi-test-notify-${process.pid}`),
  ARCHIVE_FILE: () => undefined,
  // Picks the day the writers summarize and compact; dropped so they compute it.
  TODAY: () => undefined,
  // Set on anything a systemd timer started; it makes the daily summary a catch-up run.
  TRIGGER_UNIT: () => undefined,
};

// The env a pipeline script runs under: host env, Helsinki TZ, the caller's
// overrides, and hermeticDefaults for whatever live resource the caller left out.
/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {NodeJS.ProcessEnv}
 */
export function scriptEnv(env = {}) {
  // Pin Helsinki unless the caller overrides TZ, so a spawned script never
  // inherits a hostile host TZ (e.g. `TZ=Pacific/Kiritimati vitest`). Only an
  // explicit per-call env.TZ wins over the pin. mase-fi-update,
  // mase-fi-daily-summary, and mase-fi-compact-updates also force Helsinki on
  // their own date calls. The pin applies to this child environment only: it
  // does not set the vitest process TZ, so fixtures or helpers that call
  // `new Date()` in-process still follow the host TZ.
  /** @type {NodeJS.ProcessEnv} */
  const merged = { ...process.env, TZ: 'Europe/Helsinki', ...env };
  for (const [key, fallback] of Object.entries(hermeticDefaults)) {
    if (key in env) continue;
    const value = fallback();
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  return merged;
}

// Run a pipeline script under bash with env overrides. Returns { status, stdout,
// stderr } for both success and non-zero exits so tests can assert on the refusal
// paths (malformed JSON, bad category, lock busy). Throws when the script outlives
// spawnBounded's time limit, and on harness misuse: a call without its own
// UPDATES_FILE, whose script default is the live store.
/**
 * @param {string} name
 * @param {string[]} [args]
 * @param {Record<string, string | undefined>} [env]
 * @param {{ timeoutMs?: number }} [opts]
 */
export function runScript(name, args = [], env = {}, { timeoutMs } = {}) {
  if (!env.UPDATES_FILE) {
    throw new Error('runScript: UPDATES_FILE must be set — the script default is the live /var/lib/mase-fi/updates.json');
  }
  return spawnBounded('bash', [join(SCRIPTS_DIR, name), ...args], { env: scriptEnv(env), timeoutMs });
}

// An executable that prints to stderr and exits 1 — the default for a CLI a test
// did not stub, so an unplanned call fails loudly instead of reaching the real one.
/**
 * @param {string} dir
 * @param {string} name
 * @returns {string}
 */
function writeFailingStub(dir, name) {
  const path = join(dir, name);
  writeFileSync(path, `#!/usr/bin/env bash\necho "${name}: unstubbed call from a test" >&2\nexit 1\n`);
  chmodSync(path, 0o755);
  return path;
}

/**
 * @param {string} dir
 * @param {string} name
 * @returns {string}
 */
function writeOkStub(dir, name) {
  const path = join(dir, name);
  writeFileSync(path, '#!/usr/bin/env bash\nexit 0\n');
  chmodSync(path, 0o755);
  return path;
}

/**
 * @param {string} dir
 * @param {string} name
 * @returns {string}
 */
function writeNoExtras(dir, name) {
  const path = join(dir, name);
  writeFileSync(path, '[]\n');
  return path;
}

// The exact date string the scripts use for "today" (each writer forces
// `TZ="Europe/Helsinki" date +%Y-%m-%d`; runScript pins the same TZ so a
// fixture seeded before spawn cannot drift). Shell out so there is zero chance
// of TZ drift between the fixture and the script.
/** @returns {string} */
export function todayHelsinki() {
  const r = spawnBounded('date', ['+%Y-%m-%d'], { env: { ...process.env, TZ: 'Europe/Helsinki' } });
  return r.stdout.trim();
}

// Write an executable stub standing in for `claude -p` (CLAUDE_BIN). `output` is
// printed verbatim to stdout; a non-zero `exitCode` simulates a failed/timed-out
// call so the daily-summary fallback path can be exercised.
/**
 * @param {string} dir
 * @param {{ output?: string, exitCode?: number, prelude?: string }} [opts]
 * @returns {string}
 */
export function writeClaudeStub(dir, { output = '', exitCode = 0, prelude = '' } = {}) {
  const path = join(dir, 'claude-stub');
  // Record argv (NUL-separated) so tests can assert flags like --tools ""; then
  // emit canned output and exit. The live binary is never invoked.
  // `prelude` runs first so a test can mutate updates.json mid-run (in-lock
  // malformed-JSON / race-with-a-sibling-writer paths).
  const argvFile = join(dir, 'claude-argv');
  const body = `#!/usr/bin/env bash
${prelude}
printf '%s\\0' "$@" > ${JSON.stringify(argvFile)}
cat <<'STUB_EOF'
${output}
STUB_EOF
exit ${exitCode}
`;
  writeFileSync(path, body);
  chmodSync(path, 0o755);
  return path;
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
export function readClaudeArgv(dir) {
  return readFileSync(join(dir, 'claude-argv'), 'utf8').split('\0');
}

// Write an executable stub standing in for the helm CLI (HELM_BIN), which the writers
// call as `helm project embargo <project>`. Projects named in `embargoed` get exit 3 with
// a dated refusal, in `indefinite` exit 3 with the no-valid-date refusal, in `unknown`
// exit 1 (helm could not answer), in `hanging` a 30s sleep in a child process (a helm
// that accepted the call and never answered); every other project is clear (exit 0).
// `embargoedLater` and `unknownLater` name projects that are clear on the first call and
// answer like their namesake from the second one on.
// `helm project repo-public <project>` answers from lists of its own: `notPublic` gets
// exit 3, `repoUnknown` exit 1 and `repoHanging` the 30s sleep; every other project's
// repo is public (exit 0).
// Each call's argv is appended to `<stub>.calls`, read back with readHelmCalls.
/**
 * @param {string} dir
 * @param {{ notPublic?: string[], repoUnknown?: string[], repoHanging?: string[], embargoed?: string[], indefinite?: string[], unknown?: string[], hanging?: string[], embargoedLater?: string[], unknownLater?: string[], name?: string }} [opts]
 * @returns {string}
 */
export function writeHelmStub(
  dir,
  {
    embargoed = [], indefinite = [], unknown = [], hanging = [],
    notPublic = [], repoUnknown = [], repoHanging = [],
    embargoedLater = [], unknownLater = [],
    name = 'helm-stub',
  } = {},
) {
  const path = join(dir, name);
  /** @type {(names: string[], body: string) => string} */
  const arm = (names, body) => (names.length ? `  ${names.join('|')}) ${body} ;;\n` : '');
  const calls = JSON.stringify(`${path}.calls`);
  const refuse = 'echo "$3: feed embargo until 2099-01-01 (/srv/$3/.embargo)"; exit 3';
  const cannotTell = `echo "Error: cannot determine $3's feed embargo — helm is unreachable" >&2; exit 1`;
  const body = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> ${calls}
if [[ "\${2:-}" == repo-public ]]; then
case "\${3:-}" in
${arm(notPublic, 'exit 3')}${arm(repoUnknown, 'exit 1')}${arm(repoHanging, 'sleep 30; exit 0')}esac
exit 0
fi
case "\${3:-}" in
${arm(embargoed, refuse)}${arm(
    indefinite,
    'echo "$3: feed embargo, indefinitely — /srv/$3/.embargo has no YYYY-MM-DD date on its first non-comment line"; exit 3',
  )}${arm(unknown, cannotTell)}${arm(hanging, 'sleep 30; exit 0')}esac
if [[ "$(grep -cxF -- "$*" ${calls})" -gt 1 ]]; then
case "\${3:-}" in
${arm(embargoedLater, refuse)}${arm(unknownLater, cannotTell)}esac
fi
echo "$3: no feed embargo"
`;
  writeFileSync(path, body);
  chmodSync(path, 0o755);
  return path;
}

/**
 * @param {string} stubPath
 * @returns {string[]}
 */
export function readHelmCalls(stubPath) {
  const calls = `${stubPath}.calls`;
  return existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean) : [];
}
