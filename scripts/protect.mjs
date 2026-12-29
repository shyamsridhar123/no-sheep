// Repository controller, installed OUTSIDE the proposed repository. The scheduler, not
// the author, supplies the owner pin, current tips and fresh job ID. See CONTRIBUTING.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inCI, isMain } from './entry.mjs';

const binary = process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = value => hash(JSON.stringify(value));
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const create = { flag: 'wx', mode: 0o600 };
export const receiptSize = 64 + 1 + 64 + 1; // input digest : evidence digest LF
// The two processes have different performance.now() origins. Account for
// startup on the host's monotonic clock and never extend a controller's limit.
export const hostMs = () => Number(process.hrtime.bigint() / 1_000_000n);
const cutoff = Number(process.env.NO_SHEEP_SUPERVISOR_END_MS ?? Infinity);
const deadline = performance.now() + Math.min(90_000, cutoff - hostMs());
class Refusal extends Error {}
function requireThat(ok, code) {
  if (!ok) throw new Refusal(code);
}
export function remaining(end = deadline) {
  const ms = Math.floor(end - performance.now());
  requireThat(ms > 0, 'timeout');
  return ms;
}

function outside(root, path) {
  const rel = relative(root, realpathSync.native(path));
  requireThat(isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`), 'untrusted_location');
}

export function read(file, limit = 1024 * 1024, optional = false) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat && optional) return null;
  requireThat(stat?.isFile() && stat.nlink === 1 && stat.size <= limit, 'invalid_input');
  const bytes = readFileSync(file);
  requireThat(bytes.length === stat.size, 'changed_input');
  return bytes;
}

// Only owner files named by content, never a path or command supplied by a result.
// These bytes are opaque. Authenticity and independent replay are owner duties.
function artifact(owner, id) {
  requireThat(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id), 'invalid_artifact');
  const bytes = read(join(owner, 'proof-' + id));
  requireThat(bytes.length > 0 && hash(bytes) === id, 'changed_artifact');
}

function contracts(owner, plan) {
  const policy = JSON.parse(utf8.decode(plan)).policy;
  if (policy?.level !== 4) return;
  requireThat(Array.isArray(policy.obligations) && policy.obligations.length <= 16, 'invalid_plan');
  for (const row of policy.obligations) artifact(owner, row.contractSha256);
}

// Retain the original policy pin separately. Hash the whole installed controller,
// not just the harness or the catalog embedded in the CLI. Never load a branch copy.
function inputs(repo, owner) {
  const tools = [
    './protect.mjs', './protected-git.mjs', './measure.mjs', '../examples/pdd.mjs', './supervise.mjs', './entry.mjs',
    ...(process.platform === 'win32' ? ['../target/windows-job.exe'] : []),
  ].map(name => {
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

export function blocked(code, location = {}, route = 'owner') {
  return { status: 'blocked', route, blockers: [{ code, ...location }] };
}

const requests = ['missing_proof', 'missing_review', 'unresolved_questions', 'formal_unproven', 'formal_refuted'];

// Owner refusals such as a timeout or unreadable input aren't gate obligations.
export function isObligation({ route, blockers: [item] }) {
  return route === 'author' || item.check !== undefined || item.probe !== undefined ||
    requests.includes(item.code) || item.code === 'open_review' || item.code === 'no_changes';
}

// Do not forward plan values, source snippets, JSON keys, review prose or diagnostics.
// Surface an owner contradiction before asking an agent to change a patch.
function feedback({ blockers, files, probes }, plan, review) {
  const actionable = b => ['out_of_scope', 'unmet_check', 'regression', 'unjustified'].includes(b.code) ||
    (b.code === 'open_review' && b.outcome === 'findings');
  // The gate withholds probes and review packets until the author fixes scope.
  const b = blockers.find(item => !requests.includes(item.code) && !actionable(item)) ??
    blockers.find(item => !['missing_proof', 'formal_unproven'].includes(item.code)) ??
    blockers.find(item => item.code === 'formal_unproven') ?? blockers[0];
  const location = {};
  if (b.obligation !== undefined) {
    const index = JSON.parse(plan).policy.obligations.findIndex(o => o.id === b.obligation);
    requireThat(index >= 0 && index < 16, 'invalid_obligation');
    location.obligation = index;
  }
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
  const response = blocked(b.code, location, actionable(b) ? 'author' : 'owner');
  requireThat(isObligation(response), 'inconclusive');
  return response;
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
async function evaluate(repo, policy, head, bundle, review, verification) {
  const { selection } = await import('./protected-git.mjs');
  const view = selection(repo, policy.baseRef, policy.base, head, remaining());
  try {
    const cli = join(view.cwd, binary), plan = join(view.cwd, 'plan.json');
    writeFileSync(cli, bundle.cli, { ...create, mode: 0o700 });
    writeFileSync(plan, bundle.plan, create);
    if (head === undefined) {
      const { runCli } = await import('../examples/pdd.mjs');
      const run = await runCli(cli, ['plan', plan], { cwd: view.cwd, env: view.env, maxBuffer: 1024, timeout: remaining() });
      requireThat(run.status === 0 && !run.signal && !run.stderr.length, 'invalid_plan');
      const planId = utf8.decode(run.stdout).trim();
      requireThat(/^[a-f0-9]+$/.test(planId) && planId.length === view.base.length, 'invalid_plan');
      return { bytes: JSON.stringify({ ...policy, base: view.base, planId }) + '\n', verify: view.verify };
    }
    const paths = { cli, plan };
    if (verification) {
      paths.verification = join(view.cwd, 'verification.json');
      writeFileSync(paths.verification, verification, create);
    }
    if (review) {
      paths.result = join(view.cwd, 'review.json');
      writeFileSync(paths.result, review, create);
    }
    const result = await measure(view, paths, bundle, policy.planId, review);
    return { ...result, verify: view.verify };
  } finally { view.close(); }
}

export function installation(dir, store) {
  const repo = realpathSync.native(dir), owner = realpathSync.native(store);
  requireThat(lstatSync(store).isDirectory(), 'untrusted_location');
  outside(repo, owner);
  outside(owner, repo);
  outside(repo, process.execPath);
  outside(repo, tmpdir());
  const bundle = inputs(repo, owner);
  const identity = digest(bundle.identity);
  function unchanged() {
    requireThat(realpathSync.native(dir) === repo && realpathSync.native(store) === owner &&
      digest(inputs(repo, owner).identity) === identity, 'changed_input');
    contracts(owner, bundle.plan);
  }
  return { repo, owner, bundle, unchanged };
}

const policyFor = (repo, bundle, baseRef) => ({ version: 1, repository: hash(repo), ...bundle.identity, baseRef });
const readReview = owner => read(join(owner, 'review.json'), 1024 * 1024, true);
function readVerification(owner) {
  const record = read(join(owner, 'verification.json'), 1024 * 1024, true);
  if (record) {
    const { results } = JSON.parse(utf8.decode(record));
    requireThat(Array.isArray(results) && results.length <= 16, 'invalid_verification');
    for (const row of results) {
      if (row.status === 'proved' || row.status === 'refuted') artifact(owner, row.artifactSha256);
      if (row.status === 'proved') artifact(owner, row.replaySha256);
    }
  }
  return record;
}

// One private owner directory is one decision stream. Order by registration,
// not by when measurements finish. Older receipts stay private for audit only.
function activeAttempt(owner, pin) {
  const bytes = read(join(owner, 'active-attempt'), 64 + 1 + 32 + 1);
  const match = /^([a-f0-9]{64}):(-|[a-f0-9]{32})\n$/.exec(utf8.decode(bytes));
  requireThat(match?.[1] === pin, 'invalid_job');
  return match[2];
}

function requireCurrent(owner, pin, job) {
  requireThat(activeAttempt(owner, pin) === job, 'superseded_job');
}

export function frozenInputs({ repo, owner, bundle }, pin, base) {
  const bytes = read(join(owner, 'policy.json'));
  requireThat(hash(bytes) === pin, 'changed_policy');
  const { baseRef, planId } = JSON.parse(bytes);
  const frozen = { ...policyFor(repo, bundle, baseRef), base, planId };
  requireThat(bytes.equals(Buffer.from(JSON.stringify(frozen) + '\n')), 'changed_policy');
  return frozen;
}

function jobBinding(job, pin, base, head, review, verification) {
  return digest([job, pin, base, head, review && hash(review), verification && hash(verification)]);
}

// The policy pin covers the original installation, not the current files. Sample
// both around the live refs in each process, then check registration last.
export function verifyAttempt({ owner, unchanged }, { job, pin, base, head, binding, receipt }, verifyTips) {
  function checkInputs() {
    unchanged();
    requireThat(hash(read(join(owner, 'policy.json'))) === pin &&
      jobBinding(job, pin, base, head, readReview(owner), readVerification(owner)) === binding, 'changed_input');
  }
  checkInputs();
  verifyTips();
  checkInputs();
  // A blocked measurement has no passing receipt. A success needs the same bytes
  // we read before sampling, not just an active registration for that job.
  if (receipt) requireThat(read(receipt.path, receiptSize, true)?.equals(receipt.bytes), 'changed_job');
  requireCurrent(owner, pin, job);
}

async function main([op, dir, store, refOrPin, base, head, job, ...extra]) {
  const freeze = op === 'freeze';
  requireThat(!inCI(), 'local_only');
  requireThat(dir && store && refOrPin && (freeze ? base === undefined :
    (op === 'check' || op === 'confirm') && !extra.length && /^[a-f0-9]{64}$/.test(refOrPin) &&
    base && head && /^[a-f0-9]{32}$/.test(job)), 'usage');
  remaining();
  const installed = installation(dir, store);
  const { repo, owner, bundle } = installed;
  const manifest = join(owner, 'policy.json');
  if (freeze) {
    const policy = policyFor(repo, bundle, refOrPin);
    const { bytes, verify } = await evaluate(repo, policy, undefined, bundle);
    installed.unchanged();
    verify();
    installed.unchanged();
    remaining();
    const pin = hash(bytes);
    writeFileSync(join(owner, 'active-attempt'), `${pin}:-\n`, create);
    writeFileSync(manifest, bytes, create);
    remaining();
    return pin;
  }

  const frozen = frozenInputs(installed, refOrPin, base);
  // Only the supervising process can observe check's final exit and response.
  // An interrupted check may leave a complete digest, never a completed job.
  const provisional = join(owner, `${job}.job`);
  const completed = `${provisional}.completed`;
  if (op === 'check') {
    requireThat(!lstatSync(completed, { throwIfNoEntry: false }), 'reused_job');
    activeAttempt(owner, refOrPin); // Never replace an unrecognized or linked file.
    writeFileSync(provisional, '', create);
    const next = join(owner, `${job}.registering`);
    writeFileSync(next, `${refOrPin}:${job}\n`, create);
    renameSync(next, join(owner, 'active-attempt'));
  }

  // Check external evidence only after registration. A failed newer attempt
  // supersedes the old receipt even if missing bytes are restored later.
  contracts(owner, bundle.plan);
  const review = readReview(owner);
  const verification = readVerification(owner);
  const binding = jobBinding(job, refOrPin, base, head, review, verification);
  let previous;
  if (op === 'confirm') {
    previous = read(completed, receiptSize, true);
    requireThat(previous?.length === receiptSize, 'missing_job');
    requireThat(utf8.decode(previous).startsWith(`${binding}:`), 'stale_job');
    requireCurrent(owner, refOrPin, job);
  }

  const result = await evaluate(repo, frozen, head, bundle, review, verification);
  function verify(receipt) {
    verifyAttempt(installed, { job, pin: refOrPin, base, head, binding, receipt }, result.verify);
    remaining();
  }
  if (result.failure && op === 'confirm') {
    verify();
    return blocked('changed_evidence');
  }

  // A blocked check binds its feedback to the sampled review, but has no
  // evidence digest and can never be promoted to a passing receipt.
  const bytes = Buffer.from(result.failure ? binding : `${binding}:${result.evidenceId}\n`);
  if (op === 'confirm') {
    requireThat(previous.equals(bytes) && read(completed, receiptSize).equals(previous), 'changed_evidence');
    verify({ path: completed, bytes });
  } else {
    const pending = `${provisional}.pending`;
    writeFileSync(pending, bytes, create);
    requireThat(read(pending, receiptSize).equals(bytes) && !read(provisional).length, 'changed_job');
    verify({ path: pending, bytes });
    if (result.packet) writeFileSync(`${provisional}.packet.json`, JSON.stringify(result.packet), create);
    renameSync(pending, provisional);
    requireThat(read(provisional, receiptSize).equals(bytes), 'changed_job');
    verify({ path: provisional, bytes });
  }
  return result.failure ?? { status: 'satisfied' };
}

// Fail closed, including on child diagnostics and JSON errors which can contain source.
export async function execute(command) {
  let result;
  try { result = await command(process.argv.slice(2)); }
  catch (error) {
    result = blocked(error instanceof Refusal ? error.message :
      error?.code === 'ETIMEDOUT' ? 'timeout' : error?.code === 'measurement_failed' ? 'measurement_failed' : 'inconclusive');
  }
  if (result.status === 'blocked') process.exitCode = 3;
  console.log(typeof result === 'string' ? result : JSON.stringify(result));
}

if (isMain(import.meta)) await execute(main);
