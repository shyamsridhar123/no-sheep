// One owner invocation, one attempt. The checking child cannot attest to its own exit.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { linkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from './entry.mjs';
import {
  blocked, execute, frozenInputs, hostMs, installation, isObligation, read, receiptSize, remaining, verifyAttempt,
} from './protect.mjs';
import { selection } from './protected-git.mjs';

const controller = join(import.meta.dirname, 'protect.mjs');
const success = Buffer.from('{"status":"satisfied"}\n');
const cleanupMs = 5_000;

// A parseable JSON object alone can hide duplicate fields or a second response.
export function outcome(child) {
  if (child.error?.code === 'ETIMEDOUT') return blocked('timeout');
  if (child.error || child.signal || child.stderr.length) return blocked('inconclusive');
  if (child.status === 0 && child.stdout.equals(success)) return { status: 'satisfied' };
  if (child.status === 3) {
    // Rebuild only the controller's public feedback, never replay raw child output.
    try {
      const response = JSON.parse(child.stdout);
      const { route, blockers: [item] } = response;
      const { code, check, probe, side, line, path } = item;
      const safe = blocked(code, { check, probe, side, line, path }, route);
      if (['author', 'owner'].includes(route) && typeof code === 'string' && /^[a-z_]{1,40}$/.test(code) &&
          [check, probe, line].every(n => n === undefined || (Number.isSafeInteger(n) && n >= 0)) &&
          [undefined, 'old', 'new'].includes(side) && (path === undefined ||
            (typeof path === 'string' && path.length <= 1024 && !/\p{C}|\p{Zl}|\p{Zp}/u.test(path))) &&
          child.stdout.equals(Buffer.from(JSON.stringify(safe) + '\n'))) return response;
    } catch { /* private diagnostics */ }
  }
  return blocked('inconclusive');
}

function record(path) {
  const bytes = read(path, receiptSize);
  if (bytes.length !== receiptSize || !/^[a-f0-9]{64}:[a-f0-9]{64}\n$/.test(bytes.toString('utf8'))) throw Error();
  return bytes;
}

export function completed(file) {
  const original = record(file);
  // Unlike rename, link refuses to replace a destination. An interrupted move
  // leaves two links, which the controller refuses to use as evidence.
  linkSync(file, `${file}.completed`);
  unlinkSync(file);
  return original;
}

function supervise([dir, store, pin, base, head, ...extra]) {
  if ('CI' in process.env || 'GITHUB_ACTIONS' in process.env) return blocked('local_only');
  if (!dir || !store || !head || extra.length || !/^[a-f0-9]{64}$/.test(pin)) return blocked('usage');
  const deadline = performance.now() + 190_000;
  const installed = installation(dir, store);
  const { repo, owner } = installed;
  const frozen = frozenInputs(installed, pin, base);
  const job = randomBytes(16).toString('hex');
  const file = join(owner, `${job}.job`);
  const env = { NODE_V8_COVERAGE: '' };
  for (const name of ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  // Keep a read-only tip verifier independent of the two controller processes.
  const view = selection(repo, frozen.baseRef, base, head, remaining(deadline));
  view.close();
  function phase(action, saved) {
    // Keep the cleanup window even when the overall budget shortens confirm.
    // The adapter must stop its own process tree before the controller closes the view.
    const timeout = Math.min(95_000, remaining(deadline));
    if (timeout <= cleanupMs) return blocked('timeout');
    env.NO_SHEEP_SUPERVISOR_END_MS = String(hostMs() + timeout - cleanupMs);
    const result = outcome(spawnSync(process.execPath, [controller, action, repo, owner, pin, base, head, job], {
      cwd: import.meta.dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      maxBuffer: 8192, timeout, killSignal: 'SIGTERM',
    }));
    const failed = result.status === 'blocked';
    if (failed && !isObligation(result)) return result;
    const path = saved ? `${file}.completed` : file;
    const bytes = failed ? read(path, 64) : record(path);
    if (saved && !bytes.equals(saved)) return blocked('changed_job');
    // Compare against the actual decision read by the child after registration.
    const [binding] = bytes.toString().split(':');
    verifyAttempt(installed, { job, pin, base, head, binding, receipt: { path, bytes } }, view.verify);
    remaining(deadline);
    return result;
  }
  const first = phase('check');
  if (first.status !== 'satisfied') return first;
  return phase('confirm', completed(file));
}

if (isMain(import.meta)) await execute(supervise);
