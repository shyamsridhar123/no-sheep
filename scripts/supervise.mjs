// One owner invocation, one attempt. The checking child cannot attest to its own exit.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { linkSync, realpathSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { blocked, execute, frozenInputs, jobBinding, locations, read, receiptSize, remaining, requireCurrent } from './protect.mjs';
import { selection } from './protected-git.mjs';

const controller = join(import.meta.dirname, 'protect.mjs');
const success = Buffer.from('{"status":"satisfied"}\n');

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
  const { repo, owner } = locations(dir, store);
  const frozen = frozenInputs(repo, owner, pin, base);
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
    const result = outcome(spawnSync(process.execPath, [controller, action, repo, owner, pin, base, head, job], {
      cwd: import.meta.dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      maxBuffer: 8192, timeout: Math.min(95_000, remaining(deadline)), killSignal: 'SIGKILL',
    }));
    if (result.status !== 'satisfied') return result;
    const receipt = record(saved ? `${file}.completed` : file);
    if (saved && !receipt.equals(saved)) return blocked('changed_job');
    if (realpathSync.native(dir) !== repo || realpathSync.native(store) !== owner) return blocked('changed_input');
    frozenInputs(repo, owner, pin, base);
    // Compare against the actual decision read by the child after registration.
    if (!receipt.toString().startsWith(jobBinding(owner, job, pin, base, head) + ':')) return blocked('changed_input');
    view.verify();
    requireCurrent(owner, pin, job);
    remaining(deadline);
    return result;
  }
  const first = phase('check');
  if (first.status !== 'satisfied') return first;
  return phase('confirm', completed(file));
}

if (import.meta.main) await execute(supervise);
