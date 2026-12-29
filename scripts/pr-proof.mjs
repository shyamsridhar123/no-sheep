// Read-only NS-515 preflight. Never run a controller, post a check or merge.
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { inCI, isMain } from './entry.mjs';
import { read } from './protect.mjs';

const repo = 'shyamsridhar123/no-sheep';
const repositoryId = 1498500765;
const workflowId = 456729570;
const actionsApp = 15368;
const positive = n => Number.isSafeInteger(n) && n > 0;
const hex = (s, length) => typeof s === 'string' && s.length === length && /^[a-f0-9]+$/.test(s);
const passed = item => item?.status === 'completed' && item.conclusion === 'success';
const complete = (list, items) => Array.isArray(items) && items.length === list.total_count && items.length <= 100;
const block = (code, next) => ({ status: 'blocked', code, next });

// Only the dedicated publisher can attest to a confirmed job. The digest binds
// that job to this review and verification attempt without publishing private IDs.
export function binding({ pr, baseRef, base, head, policy, job, publisher, reviewer }, review, run) {
  return createHash('sha256').update(JSON.stringify([
    'no-sheep/pdd/v1', repositoryId, pr, baseRef, base, head, policy, job, publisher, reviewer,
    review.id, workflowId, run.id, run.run_attempt,
  ])).digest('hex');
}

async function sample(pr, owner, get) {
  const proposal = await get('pulls/' + pr);
  const { base, head, user } = proposal;
  if (proposal.number !== pr || proposal.state !== 'open' || proposal.draft !== false ||
      base?.repo?.id !== repositoryId || !positive(user?.id) || !base.ref ||
      !hex(base.sha, 40) || !hex(head?.sha, 40) || base.sha === head.sha) {
    return block('proposal', 'Select an open, ready PR with distinct base and head commits.');
  }
  const selection = { pr, baseRef: base.ref, base: base.sha, head: head.sha };
  if (owner && (Object.keys(owner).length !== 8 || Object.entries(selection).some(([k, v]) => owner[k] !== v) ||
      !hex(owner.policy, 64) || !hex(owner.job, 32) || !positive(owner.publisher) ||
      owner.publisher === actionsApp || !positive(owner.reviewer) || owner.reviewer === user.id)) {
    return block('owner_state', 'Have the owner refresh the independent assignment and active job for these tips.');
  }

  const runs = await get('actions/workflows/' + workflowId + '/runs?event=pull_request&head_sha=' + head.sha + '&per_page=100');
  // A head may be shared across PRs. Exclude only identifiable other PRs.
  // A newer run with a stale base or unknown title must still block this PR.
  const verify = block('verification', 'Complete a full Verify candidate run for the current PR base and head.');
  if (!complete(runs, runs.workflow_runs) || !runs.workflow_runs.every(r => positive(r.run_number))) return verify;
  const [run, prior] = runs.workflow_runs.filter(candidate => {
    const match = /^Verify PR ([1-9][0-9]*) at base [a-f0-9]{40}$/.exec(candidate.display_title);
    return !match || match[1] === String(pr);
  }).sort((a, b) => b.run_number - a.run_number);
  if (!run || run.run_number === prior?.run_number || !positive(run.id) || !positive(run.run_attempt) ||
      run.repository?.id !== repositoryId || run.workflow_id !== workflowId || run.event !== 'pull_request' ||
      run.path !== '.github/workflows/verify.yml' || run.head_sha !== head.sha ||
      run.display_title !== 'Verify PR ' + pr + ' at base ' + base.sha) return verify;
  if (run.status !== 'completed') {
    return { ...block('pending', 'Wait for Verify candidate to finish.'), run: run.id };
  }
  if (!passed(run)) return { ...verify, run: run.id };
  const jobs = await get('actions/runs/' + run.id + '/jobs?filter=latest&per_page=100');
  // Forks skip packaging. The overall workflow and both verification jobs must pass.
  if (!complete(jobs, jobs.jobs)) return verify;
  for (const name of ['verify', 'verify-windows']) {
    const matches = jobs.jobs.filter(job => job.name === name);
    const job = matches[0];
    if (matches.length !== 1 || !passed(job) || job.run_id !== run.id || job.run_attempt !== run.run_attempt ||
        job.head_sha !== head.sha || !Array.isArray(job.steps)) return verify;
    const steps = job.steps.filter(step => step.name === 'Check catalog, offline drift, production site and browser behavior' +
      (name === 'verify' ? '' : ' on Windows'));
    if (steps.length !== 1 || !passed(steps[0])) return verify;
  }
  if (!owner) return { ...block('owner_required', 'Verification passed. The owner must check review and proof.'),
    ...selection, run: run.id, attempt: run.run_attempt };

  // GitHub returns reviews chronologically. A later dismissal or request for
  // changes invalidates approval. A comment alone is not a new decision.
  const reviews = await get('pulls/' + pr + '/reviews?per_page=100');
  const review = reviews.findLast(r => r.user?.id === owner.reviewer && r.state !== 'COMMENTED');
  if (!positive(review?.id) || review.user.type !== 'User' || review.state !== 'APPROVED' ||
      review.commit_id !== head.sha) {
    return block('review', 'Obtain approval of this head from the assigned independent maintainer.');
  }
  const checks = await get('commits/' + head.sha + '/check-runs?check_name=No-Sheep%20PDD&filter=latest&per_page=100');
  const proof = checks.check_runs?.[0];
  if (!complete(checks, checks.check_runs) || checks.total_count !== 1 || !passed(proof) ||
      proof.name !== 'No-Sheep PDD' || !positive(proof.id) || proof.head_sha !== head.sha ||
      proof.app?.id !== owner.publisher || proof.external_id !== binding(owner, review, run)) {
    return block('proof', 'Require a fresh confirmed check from the assigned proof publisher.');
  }
  return { status: 'matched', ...selection, run: run.id, attempt: run.run_attempt, review: review.id, check: proof.id };
}

export async function preflight(pr, current, get) {
  try {
    const before = current();
    const owner = before && JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(before));
    if (before && !owner) throw Error();
    const first = await sample(pr, owner, get);
    if (first.status === 'blocked') return first;
    const last = await sample(pr, owner, get);
    if (last.status === 'blocked') return last;
    if (JSON.stringify(first) !== JSON.stringify(last) || !before.equals(current())) {
      return block('changed', 'Recheck the current PR and owner assignment.');
    }
    return last;
  } catch {
    return block('unavailable', 'Check owner inputs and GitHub availability before retrying.');
  }
}

async function main([number, file, ...extra]) {
  const pr = Number(number);
  if (extra.length || file === '' || !positive(pr) || String(pr) !== number) {
    return block('usage', 'Use node scripts/pr-proof.mjs PR [OWNER_STATE].');
  }
  if (file && inCI()) return block('local_only', 'Keep private state on the owner host outside CI.');
  function current() {
    if (!file) return null;
    // Expand Windows short names on both sides before checking containment.
    const root = realpathSync.native(resolve(import.meta.dirname, '..'));
    const rel = relative(root, realpathSync.native(file));
    if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) throw Error();
    return read(file, 4096);
  }
  const signal = AbortSignal.timeout(20_000);
  return preflight(pr, current, async path => {
    const reply = await fetch('https://api.github.com/repos/' + repo + '/' + path, {
      signal, redirect: 'error', cache: 'no-store', headers: { accept: 'application/vnd.github+json' },
    });
    if (!reply.ok || reply.headers.has('link')) throw Error();
    return reply.json();
  });
}

if (isMain(import.meta)) {
  const result = await main(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (result.status !== 'matched') process.exitCode = result.code === 'usage' ? 2 : 3;
}
