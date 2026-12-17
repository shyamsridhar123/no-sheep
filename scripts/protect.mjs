// Repository controller, installed OUTSIDE the proposed repository. The scheduler, not
// the author, supplies the owner pin, current tips and fresh job ID. See CONTRIBUTING.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const binary = process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = value => hash(JSON.stringify(value));
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const create = { flag: 'wx', mode: 0o600 };
const receiptSize = 64 + 1 + 64 + 1; // input digest : evidence digest LF
const deadline = performance.now() + 90_000;
class Refusal extends Error {}
function requireThat(ok, code) {
  if (!ok) throw new Refusal(code);
}
function remaining() {
  const ms = Math.floor(deadline - performance.now());
  requireThat(ms > 0, 'timeout');
  return ms;
}

function outside(root, path) {
  const rel = relative(root, realpathSync.native(path));
  requireThat(isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`), 'untrusted_location');
}

function read(file, limit = 1024 * 1024, optional = false) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat && optional) return null;
  requireThat(stat?.isFile() && stat.nlink === 1 && stat.size <= limit, 'invalid_input');
  const bytes = readFileSync(file);
  requireThat(bytes.length === stat.size, 'changed_input');
  return bytes;
}

// Retain the original policy pin separately. Hash the whole installed controller,
// not just the harness or the catalog embedded in the CLI. Never load a branch copy.
function inputs(repo, owner) {
  const tools = ['./protect.mjs', './protected-git.mjs', './measure.mjs', '../examples/pdd.mjs'].map(name => {
    const path = fileURLToPath(new URL(name, import.meta.url));
    outside(repo, path);
    return hash(read(path));
  });
  const cli = read(join(owner, binary), 32 * 1024 * 1024);
  const plan = read(join(owner, 'plan.json'));
  const harness = read(join(owner, 'harness.mjs'));
  const identity = { node: process.version, platform: process.platform, arch: process.arch,
    tools, cli: hash(cli), plan: hash(plan), harness: hash(harness) };
  return { cli, plan, source: utf8.decode(harness), identity };
}

function blocked(code, location = {}, route = 'owner') {
  return { status: 'blocked', route, blockers: [{ code, ...location }] };
}

// Do not forward plan values, source snippets, JSON keys, review prose or diagnostics.
// Surface an owner contradiction before asking an agent to change a patch.
function feedback({ blockers, files, probes }, plan, review) {
  const actionable = b => ['out_of_scope', 'unmet_check', 'regression', 'unjustified'].includes(b.code) ||
    (b.code === 'open_review' && b.outcome === 'findings');
  const b = blockers.find(item => !['missing_proof', 'missing_review'].includes(item.code) &&
    !actionable(item)) ?? blockers[0];
  const location = {};
  if (b.check !== undefined) location.check = JSON.parse(plan).checks.findIndex(c => c.id === b.check);
  if (b.probe !== undefined) location.probe = b.probe;
  const task = b.code === 'unresolved_questions' ? probes.find(t => t.kind === 'alternative') : probes[b.probe];
  let path = b.path ?? task?.path ?? files[task?.file];
  if (task?.kind === 'omit') {
    const side = task.new.start === task.new.end ? 'old' : 'new';
    location.side = side;
    location.line = task[side].start + 1;
  } else if (task?.line) location.line = task.line;
  if (b.code === 'open_review' && b.outcome === 'findings') {
    const first = JSON.parse(review).findings[0];
    path = first.path;
    location.side = first.side;
    location.line = first.line;
  }
  if (path && path.length <= 1024 && !/\p{C}|\p{Zl}|\p{Zp}/u.test(path)) location.path = path;
  return blocked(b.code, location, actionable(b) ? 'author' : 'owner');
}

async function measure(view, paths, bundle, planId, review) {
  const { prove } = await import('../examples/pdd.mjs');
  const { trial } = await import('./measure.mjs');
  const { base, head, cwd, env } = view;
  const run = (files, question) => trial(bundle.source, files, question, Math.min(5_000, remaining()));
  const alternatives = [];
  let proofId;
  const report = await prove({ ...paths, cwd, env, scope: ['--base', base], pin: planId, timeoutMs: remaining(),
    reviewPacket: true,
    onRequest(request) {
      requireThat(request.status === 'blocked' && request.blockers.length > 0 && request.scope === 'base' &&
        request.baseTip === base && request.from === base && request.to === head, 'wrong_selection');
    },
    onProof(proof) { proofId = digest(proof); },
  }, files => run(files), async (question, source) => {
    const smaller = await run(new Map([[question.path, source]]), question);
    requireThat(typeof smaller === 'string' && smaller.isWellFormed() &&
      Buffer.byteLength(smaller) < Buffer.byteLength(source), 'missing_reduction');
    alternatives.push(hash(smaller));
    return smaller;
  });
  if (report.status === 'blocked') {
    const failure = feedback(report, bundle.plan, review);
    const packet = report.reviewPacket;
    if (packet) requireThat(packet.status === 'pending_review' && packet.evidenceId === report.evidenceId &&
      packet.from === base && packet.to === head && packet.baseTip === base && !review, 'wrong_selection');
    return { failure, packet };
  }
  requireThat(proofId && report.status === 'satisfied' && report.blockers.length === 0 &&
    report.baseTip === base && report.from === base && report.to === head, 'incomplete_evidence');
  return { evidenceId: digest([report, proofId, alternatives]) };
}

// Freeze and measurement use the same isolated Git view. Launch the exact bytes
// inspected above, never executables or configuration from the proposed checkout.
async function evaluate(repo, policy, head, bundle, review) {
  const { selection } = await import('./protected-git.mjs');
  const view = selection(repo, policy.baseRef, policy.base, head, remaining());
  try {
    const cli = join(view.cwd, binary), plan = join(view.cwd, 'plan.json');
    writeFileSync(cli, bundle.cli, { ...create, mode: 0o700 });
    writeFileSync(plan, bundle.plan, create);
    if (head === undefined) {
      const planId = execFileSync(cli, ['plan', plan], { cwd: view.cwd, env: view.env, stdio: 'pipe',
        windowsHide: true, maxBuffer: 1024, timeout: remaining(), killSignal: 'SIGKILL', encoding: 'utf8' }).trim();
      requireThat(/^[a-f0-9]+$/.test(planId) && planId.length === view.base.length, 'invalid_plan');
      return { bytes: JSON.stringify({ ...policy, base: view.base, planId }) + '\n', verify: view.verify };
    }
    const paths = { cli, plan };
    if (review) {
      paths.result = join(view.cwd, 'review.json');
      writeFileSync(paths.result, review, create);
    }
    const result = await measure(view, paths, bundle, policy.planId, review);
    return { ...result, verify: view.verify };
  } finally { view.close(); }
}

async function main([op, dir, store, refOrPin, base, head, job, ...extra]) {
  const freeze = op === 'freeze';
  requireThat(!('CI' in process.env || 'GITHUB_ACTIONS' in process.env), 'local_only');
  requireThat(dir && store && refOrPin && (freeze ? base === undefined :
    (op === 'check' || op === 'confirm') && !extra.length && /^[a-f0-9]{64}$/.test(refOrPin) &&
    base && head && /^[a-f0-9]{32}$/.test(job)), 'usage');
  const repo = realpathSync.native(dir), owner = realpathSync.native(store);
  requireThat(lstatSync(store).isDirectory(), 'untrusted_location');
  outside(repo, owner);
  outside(owner, repo);
  outside(repo, process.execPath);
  outside(repo, tmpdir());

  const bundle = inputs(repo, owner);
  const manifest = join(owner, 'policy.json');
  const policy = { version: 1, repository: hash(repo), ...bundle.identity };
  const unchanged = () => {
    requireThat(realpathSync.native(dir) === repo && realpathSync.native(store) === owner &&
      digest(inputs(repo, owner).identity) === digest(bundle.identity), 'changed_input');
    remaining();
  };
  if (freeze) {
    const { bytes, verify } = await evaluate(repo, { ...policy, baseRef: refOrPin }, undefined, bundle);
    unchanged();
    verify();
    writeFileSync(manifest, bytes, create);
    remaining();
    return hash(bytes);
  }

  const bytes = read(manifest);
  requireThat(hash(bytes) === refOrPin, 'changed_policy');
  const { baseRef, planId } = JSON.parse(bytes);
  const frozen = { ...policy, baseRef, base, planId };
  requireThat(bytes.equals(Buffer.from(JSON.stringify(frozen) + '\n')), 'changed_policy');
  const readReview = () => read(join(owner, 'review.json'), 1024 * 1024, true);
  const review = readReview();
  const reviewId = review && hash(review);
  const binding = digest([job, refOrPin, base, head, reviewId]);
  const receipt = join(owner, `${job}.job`);
  // A receipt commits to inputs and measured evidence. It never replaces a run.
  let previous;
  if (op === 'confirm') {
    const record = read(receipt, receiptSize, true);
    requireThat(record?.length === receiptSize, 'missing_job');
    previous = utf8.decode(record);
    requireThat(previous.startsWith(`${binding}:`), 'stale_job');
  } else writeFileSync(receipt, '', create); // exclusively reserve this attempt

  const result = await evaluate(repo, frozen, head, bundle, review);
  function verify() {
    const current = readReview();
    requireThat((current && hash(current)) === reviewId && hash(read(manifest)) === refOrPin, 'changed_input');
    unchanged();
    result.verify(); // sample both live refs last, not just the private Git view
  }
  if (result.failure) {
    verify();
    if (op === 'confirm') return blocked('changed_evidence');
    if (result.packet) writeFileSync(`${receipt}.packet.json`, JSON.stringify(result.packet), create);
    return result.failure;
  }

  const evidence = `${binding}:${result.evidenceId}\n`;
  if (op === 'confirm') {
    requireThat(previous === evidence && utf8.decode(read(receipt, receiptSize)) === previous, 'changed_evidence');
    verify();
  } else {
    // A failed write, close or read-back must never publish a confirmable job.
    const pending = `${receipt}.pending`;
    writeFileSync(pending, evidence, create);
    requireThat(utf8.decode(read(pending, receiptSize)) === evidence && !read(receipt).length, 'changed_job');
    verify();
    renameSync(pending, receipt);
    try {
      requireThat(utf8.decode(read(receipt, receiptSize)) === evidence, 'changed_job');
      verify();
    } catch (error) {
      renameSync(receipt, pending); // quarantine a late or invalidated publication
      throw error;
    }
  }
  return { status: 'satisfied' };
}

// Fail closed, including on child diagnostics and JSON errors which can contain source.
try {
  const result = await main(process.argv.slice(2));
  console.log(typeof result === 'string' ? result : JSON.stringify(result));
  if (result.status === 'blocked') process.exitCode = 3;
} catch (error) {
  console.log(JSON.stringify(blocked(error instanceof Refusal ? error.message :
    error?.code === 'ETIMEDOUT' ? 'timeout' : error?.code === 'measurement_failed' ? 'measurement_failed' : 'inconclusive')));
  process.exitCode = 3;
}
