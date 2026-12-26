// Stand-in for the claude CLI (CLAUDE_BIN) in the script tests, and what it was called with
import { writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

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
  // Record argv (NUL-separated) and stdin so tests can assert flags like --tools "" and
  // the prompt; then emit canned output and exit. The live binary is never invoked.
  // `prelude` runs first so a test can mutate updates.json mid-run (in-lock
  // malformed-JSON / race-with-a-sibling-writer paths).
  const argvFile = join(dir, 'claude-argv');
  const stdinFile = join(dir, 'claude-stdin');
  const body = `#!/usr/bin/env bash
${prelude}
printf '%s\\0' "$@" > ${JSON.stringify(argvFile)}
cat > ${JSON.stringify(stdinFile)}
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

// The user message of the last call: `claude -p` without a prompt argument reads it here.
/**
 * @param {string} dir
 * @returns {string}
 */
export function readClaudeStdin(dir) {
  return readFileSync(join(dir, 'claude-stdin'), 'utf8');
}
