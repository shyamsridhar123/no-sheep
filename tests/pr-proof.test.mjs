import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binding, preflight } from '../scripts/pr-proof.mjs';

test('the local Verus check pins the production predicate and refuses CI even with an empty marker', () => {
  const digest = createHash('sha256').update(readFileSync('src/gate/admission.rs')).digest('hex');
  const driver = 'scripts/verify-admission.mjs';
  assert.ok(readFileSync(driver, 'utf8').includes("digest !== '" + digest + "'"));
  const attempt = spawnSync(process.execPath, [driver, process.execPath], {
    env: { ...process.env, CI: '' }, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(attempt.status, 1);
  assert.match(attempt.stderr, /Local use only/);
});

const success = { status: 'completed', conclusion: 'success' };
const step = 'Check catalog, offline drift, production site and browser behavior';
const head = 'b'.repeat(40);
function fixture() {
  const owner = { pr: 57, baseRef: 'main', base: 'a'.repeat(40), head, policy: 'c'.repeat(64),
    job: 'd'.repeat(32), publisher: 7, reviewer: 17 };
  const repo = { id: 1498500765 };
  const proposal = { number: 57, state: 'open', draft: false, user: { id: 5 }, body: 'PRIVATE',
    base: { repo, ref: 'main', sha: owner.base }, head: { repo, sha: head } };
  const run = { ...success, id: 37, run_number: 3, run_attempt: 1, repository: repo, workflow_id: 456729570,
    pull_requests: [{ number: 57, base: proposal.base, head: proposal.head }],
    created_at: '2026-12-29T12:00:00Z', run_started_at: '2026-12-29T12:00:00Z',
    path: '.github/workflows/verify.yml', event: 'pull_request', head_sha: head,
    display_title: 'Verify PR 57 at base ' + owner.base };
  const runs = { total_count: 1, workflow_runs: [run] };
  const jobs = { total_count: 2, jobs: ['verify', 'verify-windows'].map((name, i) => ({
    ...success, name, run_id: 37, run_attempt: 1, head_sha: head,
    steps: [{ ...success, name: step + (i ? ' on Windows' : '') }, { name: 'diagnostics', conclusion: 'skipped' }],
  })) };
  const review = { id: 27, user: { id: 17, type: 'User' }, state: 'APPROVED', commit_id: head };
  const reviews = [review, { ...review, id: 28, state: 'COMMENTED' }];
  const suite = { ...success, id: 48, head_sha: head, app: { id: 7 }, repository: repo };
  const proof = { ...success, id: 47, name: 'No-Sheep PDD', head_sha: head, app: { id: 7 }, check_suite: { id: 48 },
    external_id: '1abcb3a68c6d79c6dd5084809fbe03e24907c1faf69399f5a9e38f0f022fa9ff' };
  const checks = { total_count: 1, check_runs: [proof] };
  const responses = new Map([
    ['pulls/57', proposal],
    ['actions/workflows/456729570/runs?event=pull_request&head_sha=' + head + '&per_page=100', runs],
    ['actions/runs/37/jobs?filter=latest&per_page=100', jobs],
    ['pulls/57/reviews?per_page=100', reviews],
    ['commits/' + head + '/check-runs?check_name=No-Sheep%20PDD&filter=latest&per_page=100', checks],
    ['check-suites/48', suite],
  ]);
  const current = () => Buffer.from(JSON.stringify(owner));
  const get = path => structuredClone(responses.get(path));
  const check = () => preflight(57, current, get);
  return { owner, proposal, run, runs, jobs, review, reviews, proof, checks, suite, responses, current, get, check };
}

test('NS-515: another PR sharing the head cannot hide this PR’s newest run', async () => {
  const f = fixture();
  const association = f.run.pull_requests[0];
  const newer = { ...f.run, id: 38, run_number: 4, run_started_at: '2026-12-29T12:01:00Z',
    pull_requests: [{ ...association, number: 570 }], display_title: 'Verify PR 570 at base ' + f.owner.base };
  f.runs.workflow_runs.unshift(newer);
  f.runs.total_count++;
  assert.equal((await f.check()).status, 'matched');
  newer.display_title = f.run.display_title;
  assert.equal((await f.check()).status, 'matched');
  for (const links of [[], [association, ...newer.pull_requests], undefined]) {
    newer.pull_requests = links;
    assert.equal((await f.check()).code, 'verification');
  }
  newer.pull_requests = [association];
  newer.display_title = 'Verify PR 570 at base ' + f.owner.base;
  assert.equal((await f.check()).code, 'verification');
  newer.display_title = 'Verify PR 57 at base ' + 'e'.repeat(40);
  assert.equal((await f.check()).code, 'verification');
  newer.display_title = f.run.display_title;
  newer.conclusion = 'failure';
  assert.equal((await f.check()).code, 'verification');
  newer.status = 'queued';
  assert.equal((await f.check()).code, 'pending');
});

test('NS-515: a later attempt of an older run supersedes success and ambiguous ordering blocks', async () => {
  const f = fixture();
  const retry = { ...f.run, id: 30, run_number: 2, run_attempt: 2, conclusion: 'failure',
    created_at: '2026-12-29T11:00:00Z', run_started_at: '2026-12-29T11:30:00Z' };
  f.runs.workflow_runs.push(retry);
  f.runs.total_count++;
  assert.equal((await f.check()).status, 'matched');
  for (const start of [undefined, null, 'invalid', retry.created_at, f.run.run_started_at, '2026-12-29T12:30:00Z']) {
    retry.run_started_at = start;
    assert.equal((await f.check()).code, 'verification', String(start));
  }
  retry.status = 'queued';
  assert.equal((await f.check()).code, 'pending');
});

test('NS-515: skipped fork packaging leaves both verification jobs and overall success mandatory', async () => {
  const f = fixture();
  f.proposal.head.repo = { id: 100 };
  f.jobs.jobs.push({ name: 'host-candidate', status: 'completed', conclusion: 'skipped' });
  f.jobs.total_count++;
  assert.equal((await preflight(57, () => null, f.get)).code, 'owner_required');
  assert.equal((await f.check()).status, 'matched');
  for (const target of [f.run, ...f.jobs.jobs.slice(0, 2)]) {
    target.conclusion = 'skipped';
    assert.equal((await f.check()).code, 'verification');
    target.conclusion = 'success';
  }
});

test('NS-515: require current verification, independent approval and a fresh publisher check', async () => {
  const f = fixture();
  const matched = await f.check();
  assert.deepEqual(matched, { status: 'matched', pr: 57, baseRef: 'main', base: f.owner.base, head,
    run: 37, attempt: 1, review: 27, check: 47, suite: 48 });
  assert.equal((await preflight(57, () => null, f.get)).code, 'owner_required');
  for (const change of [
    f => f.proposal.number++, f => f.proposal.base.repo.id++, f => f.proposal.draft = true,
    f => f.proposal.base.ref = 'other', f => f.proposal.base.sha = 'e'.repeat(40),
    f => f.proposal.head.sha = 'f'.repeat(40), f => f.owner.pr++, f => f.owner.policy = '0'.repeat(64),
    f => f.owner.job = '1'.repeat(32), f => f.owner.publisher++, f => f.owner.reviewer++, f => f.owner.withdrawn = true,
    f => f.proposal.user.id = 17, f => f.review.user.type = 'Bot', f => f.review.commit_id = f.owner.base,
    f => f.reviews.splice(0), f => f.review.id++, f => f.review.state = 'DISMISSED',
    f => f.reviews.push({ ...f.review, state: 'CHANGES_REQUESTED' }),
    f => f.run.workflow_id++, f => f.run.display_title = 'other', f => f.run.event = 'push',
    f => f.run.pull_requests[0].number++, f => f.run.pull_requests[0].base = { ...f.proposal.base, sha: head },
    f => f.run.pull_requests[0].head = { ...f.proposal.head, sha: f.owner.base },
    f => f.run.head_sha = f.owner.base, f => f.run.run_attempt++, f => f.jobs.jobs[1].run_id++,
    f => f.jobs.jobs[0].steps.shift(), f => f.jobs.jobs[0].steps.push(f.jobs.jobs[0].steps[0]),
    f => f.jobs.jobs[1].name = 'verify', f => f.jobs.total_count++, f => f.runs.total_count++,
    f => f.proof.app.id = 15368, f => f.proof.name = 'evidence', f => f.proof.head_sha = f.owner.base,
    f => f.proof.check_suite = null, f => f.suite.app.id++, f => f.suite.id++, f => f.suite.head_sha = f.owner.base,
    f => f.suite.repository = { id: 9 }, f => f.suite.status = 'queued',
    f => f.checks.check_runs.pop(), f => f.checks.check_runs.push(f.proof), f => f.proof.external_id = 'PRIVATE',
  ]) {
    const changed = fixture();
    change(changed);
    const result = await changed.check();
    assert.equal(result.status, 'blocked', String(change));
    assert.ok(result.next);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|[a-f0-9]{32}/);
  }
  for (const conclusion of ['neutral', 'skipped', 'timed_out', 'cancelled', 'failure', null]) {
    for (const target of [f.run, f.jobs.jobs[0], f.jobs.jobs[1].steps[0], f.proof, f.suite]) {
      target.conclusion = conclusion;
      assert.equal((await f.check()).status, 'blocked', conclusion);
      target.conclusion = 'success';
    }
  }
  f.runs.workflow_runs.push({ ...f.run, id: 38, run_number: 4, status: 'queued', run_started_at: '2026-12-29T12:01:00Z' });
  f.runs.total_count++;
  assert.equal((await f.check()).code, 'pending');
});

test('NS-515: resample both tips, review, check and owner registration before reporting a match', async () => {
  for (const update of [f => f.proposal.base.sha = 'e'.repeat(40), f => f.proposal.head.sha = 'f'.repeat(40),
    f => f.review.state = 'DISMISSED', f => f.proof.id++, f => f.owner.job = 'e'.repeat(32),
    f => f.run.conclusion = 'cancelled', f => f.suite.status = 'queued']) {
    const f = fixture();
    const result = await preflight(57, f.current, path => {
      const response = f.get(path);
      if (path.startsWith('check-suites/')) update(f);
      return response;
    });
    assert.equal(result.status, 'blocked', String(update));
  }
  const f = fixture();
  const outage = await preflight(57, f.current, path => {
    if (path.startsWith('commits/')) throw Error('PRIVATE');
    return f.get(path);
  });
  assert.equal(outage.code, 'unavailable');
  assert.doesNotMatch(JSON.stringify(outage), /PRIVATE/);
  // Recovery belongs to the scheduler. The previous publisher result must fail for the new job.
  f.owner.job = 'e'.repeat(32);
  assert.equal((await f.check()).code, 'proof');
  f.proof.external_id = binding(f.owner, f.review, f.run);
  assert.equal((await f.check()).status, 'matched');
});

test('NS-515: workflow identity and headless refusal stay explicit', () => {
  const workflow = readFileSync(new URL('../.github/workflows/verify.yml', import.meta.url), 'utf8');
  assert.ok(workflow.includes("format('Verify PR {0} at base {1}', github.event.number, github.event.pull_request.base.sha)"));
  for (const suffix of ['', ' on Windows']) assert.ok(workflow.includes('- name: ' + step + suffix + '\n'));
  for (const [args, code, exit] of [[[], 'usage', 2], [['1e1'], 'usage', 2], [['57', 'PRIVATE'], 'local_only', 3]]) {
    const result = spawnSync(process.execPath, ['scripts/pr-proof.mjs', ...args], {
      env: { ...process.env, CI: '' }, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.equal(result.status, exit);
    assert.equal(result.stderr, '');
    assert.equal(JSON.parse(result.stdout).code, code);
    assert.doesNotMatch(result.stdout, /PRIVATE/);
  }
});

test('NS-515: the offline CLI refuses paginated reviews, HTTP errors and untrusted owner files privately', t => {
  const root = mkdtempSync(join(tmpdir(), 'no-sheep pr proof-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const scripts = join(root, 'checkout', 'scripts');
  mkdirSync(scripts, { recursive: true });
  for (const name of ['entry.mjs', 'protect.mjs', 'pr-proof.mjs']) {
    copyFileSync(new URL('../scripts/' + name, import.meta.url), join(scripts, name));
  }
  // Exercise the actual file and HTTP adapters. Only fetch is replaced.
  writeFileSync(join(root, 'offline.mjs'), `
    import { readFileSync } from 'node:fs';
    const { replies, fault } = JSON.parse(readFileSync(0));
    globalThis.fetch = async (url, options) => {
      if (options.redirect !== 'error' || options.body || options.headers.authorization) throw Error('PRIVATE');
      const path = url.replace('https://api.github.com/repos/shyamsridhar123/no-sheep/', '');
      if (path.includes('/reviews?')) {
        if (fault === 'offline') throw Error('PRIVATE');
        if (fault === 'http') return Response.json(replies[path], { status: 403 });
        if (fault === 'partial') return Response.json(replies[path], { headers: { Link: '<PRIVATE>; rel="next"' } });
      }
      return Response.json(replies[path]);
    };
  `);
  const { current, responses } = fixture();
  const exact = current().toString().padEnd(4096);
  const owner = join(root, 'owner.json');
  function run(path, fault, expected = 'unavailable') {
    const result = spawnSync(process.execPath, ['--import', './offline.mjs', 'checkout/scripts/pr-proof.mjs', '57', path], {
      cwd: root, encoding: 'utf8', timeout: 10_000, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
      input: JSON.stringify({ replies: Object.fromEntries(responses), fault }),
    });
    assert.ifError(result.error);
    assert.equal(result.status, expected === 'matched' ? 0 : 3);
    assert.equal(result.stderr, '');
    assert.ok(!result.stdout.includes(root) && !/PRIVATE|c{64}|d{32}/.test(result.stdout));
    const report = JSON.parse(result.stdout);
    assert.equal(report.code ?? report.status, expected);
  }
  writeFileSync(owner, exact);
  run(owner, undefined, 'matched');
  for (const fault of ['partial', 'http', 'offline']) run(owner, fault);
  const inside = join(root, 'checkout', 'state.json');
  writeFileSync(inside, exact);
  run(inside);
  writeFileSync(owner, exact + ' ');
  run(owner);
  writeFileSync(owner, 'PRIVATE');
  run(owner);
  writeFileSync(owner, exact);
  linkSync(owner, join(root, 'copy.json'));
  run(owner);
});
