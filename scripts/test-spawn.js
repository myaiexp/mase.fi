// Time-limited process spawning for the script tests
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { vi } from 'vitest';

// Longer than any script run takes, the ones that wait out a hung stub included.
export const TIME_LIMIT_MS = 60_000;

// Applies to every suite that imports this file. vitest's 5 s default fails tests that
// spawn several scripts when the machine is loaded; above TIME_LIMIT_MS, a hang is
// reported by the spawn limit, which names the command.
vi.setConfig({ testTimeout: 2 * TIME_LIMIT_MS, hookTimeout: 2 * TIME_LIMIT_MS });

/**
 * @typedef {object} SpawnOpts
 * @property {NodeJS.ProcessEnv} [env]  Replaces the host env; omitted, the child inherits it.
 * @property {string} [input]
 * @property {number} [timeoutMs]
 *
 * @typedef {{ status: number | null, stdout: string, stderr: string }} SpawnResult
 */

/**
 * Run a command to completion, or kill it and throw once the limit passes. spawnSync
 * blocks the worker's event loop, so vitest's testTimeout cannot end a child that hangs.
 * @param {string} command
 * @param {string[]} [args]
 * @param {SpawnOpts} [opts]
 * @returns {SpawnResult}
 */
export function spawnBounded(command, args = [], { env, input, timeoutMs = TIME_LIMIT_MS } = {}) {
  /** @type {import('node:child_process').SpawnSyncOptionsWithStringEncoding & { detached: boolean }} */
  const options = {
    env,
    input,
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    // Its own process group, so the limit can also end what the command started:
    // the timeout signals the command alone, and a blocked flock would outlive it.
    // spawnSync honours this as spawn does, but @types/node lists it for spawn only.
    detached: true,
  };
  const r = spawnSync(command, args, options);
  if (/** @type {NodeJS.ErrnoException | undefined} */ (r.error)?.code === 'ETIMEDOUT') {
    killGroup(r.pid);
    throw new Error(`Still running after ${timeoutMs}ms, killed: ${[command, ...args].join(' ')}\nstderr:\n${r.stderr}`);
  }
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/** @param {number} pid */
function killGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch (e) {
    // ESRCH: the command had no children left, so its group is already gone.
    if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'ESRCH') throw e;
  }
}

/**
 * Run bash source under the same limit; `args` arrive as $1, $2, ….
 * @param {string} script
 * @param {string[]} [args]
 * @param {SpawnOpts} [opts]
 */
export function runBash(script, args = [], opts = {}) {
  return spawnBounded('bash', ['-c', script, '--', ...args], opts);
}
