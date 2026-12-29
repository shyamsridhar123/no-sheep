import { createHash } from 'node:crypto';
import test from 'node:test';
import { prove, runCli } from '../examples/pdd.mjs';
import { pairedResults } from '../examples/paired-results.mjs';
import assert from 'node:assert/strict';
import { ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs, { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

// Verification pins Cargo's host even when build.target is configured. Standalone tests use a normal release build.
const target = process.env.NO_SHEEP_VERIFY === '1'
  ? execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim() : '';
const cli = join(import.meta.dirname, '../target', target, 'release', process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep');
const required = 'Show the formatted total and remember the order once on open, never on render.';

function pairedFixture() {
  const plan = { round: 'fixture', tasks: ['a', 'b', 'c', 'd', 'e', 'f'] };
  const arm = packet => ({
    packet, complete: true, checksPassed: true, blinded: true, regression: false, unresolvedHarm: false,
    setupSeconds: 0, elapsedSeconds: 1200,
    intervals: [['planning', 0, 8], ['counterexample', 2, 4], ['counterexample', 5, 10], ['simplification', 1198, 1200]],
    reviews: [1, 2].map(i => ({ packet, reviewer: packet + i, verdict: 'met', seconds: 30, locked: true })),
  });
  const rows = plan.tasks.map(task => ({
    round: plan.round, task, ordinary: arm(task + 'o'), guided: arm(task + 'g'), decision: 'tie',
  }));
  rows[0].decision = 'win';
  rows[1].decision = 'loss';
  return { plan, rows };
}

test('NS-704: only an observed zero can complete a phase without intervals', () => {
  const { plan, rows } = pairedFixture();
  const arm = rows[0].ordinary;
  arm.intervals.pop();
  arm.zeroPhases = ['simplification'];
  const measured = pairedResults(plan, rows);
  assert.equal(measured.pairs[0].ordinary.pddSeconds, 10);
  assert.equal(measured.pairs[0].outcome, 'win');
  for (const zeroPhases of [undefined, null, 'simplification', ['other'],
    ['simplification', 'simplification'], ['simplification', 'planning']]) {
    arm.zeroPhases = zeroPhases;
    const result = pairedResults(plan, rows);
    assert.equal(result.pairs[0].ordinary.pddSeconds, null);
    assert.equal(result.pairs[0].outcome, 'unknown');
  }
  arm.intervals = [];
  arm.zeroPhases = ['planning', 'counterexample', 'simplification'];
  const inactive = pairedResults(plan, rows);
  assert.equal(inactive.pairs[0].ordinary.pddSeconds, 0);
  assert.deepEqual(inactive.problems, []);
});

test('NS-704: report observed failures first and preserve each arm’s status on excluded pairs', () => {
  const { plan, rows } = pairedFixture();
  delete rows[0].ordinary.regression;
  rows[1].guided.regression = true;
  rows[2].ordinary.reviews[0].verdict = 'unknown';
  rows[2].guided.reviews[0].verdict = 'missed';
  const { problems, counts, pairs } = pairedResults(plan, rows);
  assert.deepEqual(problems, [
    { task: 'b', arm: 'guided', kind: 'failure', reason: 'regression' },
    { task: 'c', arm: 'guided', kind: 'failure', reason: 'requirement missed' },
    { task: 'a', arm: 'ordinary', kind: 'unknown', reason: 'unknown regression status' },
    { task: 'c', arm: 'ordinary', kind: 'unknown', reason: 'unknown requirement verdict' },
  ]);
  assert.deepEqual(counts, { win: 0, tie: 3, loss: 0, unknown: 3 });
  assert.equal(pairs[0].ordinary.regression, null);
  assert.equal(pairs[1].ordinary.regression, false);
  assert.equal(pairs[1].guided.regression, true);
  assert.deepEqual(pairs[2].guided.verdicts, ['missed', 'met']);
});

test('NS-704: missing tasks and one-sided submissions keep both arms readable', () => {
  const { plan, rows } = pairedFixture();
  rows[1].ordinary = null;
  rows[1].guided.regression = true;
  delete rows[2].guided;
  const { pairs, problems, counts } = pairedResults(plan, rows.slice(1));
  const missing = {
    complete: null, checksPassed: null, regression: null, unresolvedHarm: null, blinded: null,
    setupSeconds: null, elapsedSeconds: null, pddSeconds: null, reviewSeconds: [], verdicts: [],
  };
  assert.deepEqual(pairs[0].ordinary, missing);
  assert.deepEqual(pairs[0].guided, missing);
  assert.deepEqual(pairs[1].ordinary, missing);
  assert.equal(pairs[1].guided.regression, true);
  assert.equal(pairs[2].ordinary.regression, false);
  assert.deepEqual(pairs[2].guided, missing);
  assert.deepEqual(counts, { win: 0, tie: 3, loss: 0, unknown: 3 });
  assert.deepEqual(problems.map(p => [p.task, p.arm, p.reason]), [
    ['b', 'guided', 'regression'],
    ['a', 'ordinary', 'missing submission'], ['a', 'guided', 'missing submission'],
    ['b', 'ordinary', 'missing submission'], ['c', 'guided', 'missing submission'],
  ]);
});

test('NS-704: missing review slots preserve the other verdict, timing and five unaffected pairs', () => {
  const { plan, rows } = pairedFixture();
  const full = pairedResults(plan, rows);
  const reviews = rows[0].guided.reviews;
  const missed = { ...reviews[1], verdict: 'missed', seconds: 42 };
  for (const slots of [[null, missed], [missed, undefined], [, missed]]) {
    rows[0].guided.reviews = slots;
    const { problems, counts, pairs } = pairedResults(plan, rows);
    assert.deepEqual(counts, { win: 0, tie: 4, loss: 1, unknown: 1 });
    assert.deepEqual(pairs.slice(1), full.pairs.slice(1));
    assert.equal(pairs[0].outcome, 'unknown');
    assert.deepEqual(pairs[0].guided.verdicts, slots[0] ? ['missed', 'unknown'] : ['unknown', 'missed']);
    assert.deepEqual(pairs[0].guided.reviewSeconds, slots[0] ? [42, null] : [null, 42]);
    assert.deepEqual(problems, [
      { task: 'a', arm: 'guided', kind: 'failure', reason: 'requirement missed' },
      { task: 'a', arm: 'guided', kind: 'unknown', reason: 'expected two reviews' },
    ]);
  }
  // A gap alone must exclude the pair, even if two actual reviews follow it.
  for (const slots of [[null, reviews[1]], Array(2), [null, ...reviews]]) {
    rows[0].guided.reviews = slots;
    assert.deepEqual(pairedResults(plan, rows).counts, { win: 0, tie: 4, loss: 1, unknown: 1 });
  }
  rows[0].guided.reviews = [null, rows[1].guided.reviews[0]];
  assert.throws(() => pairedResults(plan, rows), /another packet/);
  rows[0].guided.reviews = [null, { ...reviews[1], reviewer: rows[0].ordinary.reviews[0].reviewer }];
  assert.throws(() => pairedResults(plan, rows), /reviewer ID/);
});

test('NS-704: report each arm over 20 minutes but count the pair as unknown only once', () => {
  const { plan, rows } = pairedFixture();
  rows[0].ordinary.setupSeconds = 60; // Both arms use exactly 1,200 elapsed seconds.
  rows[1].guided.elapsedSeconds = 1201;
  rows[2].ordinary.elapsedSeconds = 1200.01;
  rows[2].guided.elapsedSeconds = 1201;
  const { problems, pairs, counts } = pairedResults(plan, rows);
  assert.deepEqual(problems, [
    { task: 'b', arm: 'guided', kind: 'failure', reason: 'exceeded budget' },
    { task: 'c', arm: 'ordinary', kind: 'failure', reason: 'exceeded budget' },
    { task: 'c', arm: 'guided', kind: 'failure', reason: 'exceeded budget' },
  ]);
  assert.deepEqual(pairs.slice(0, 3).map(pair => pair.outcome), ['win', 'unknown', 'unknown']);
  assert.deepEqual(counts, { win: 1, tie: 3, loss: 0, unknown: 2 });
});

test('NS-704: six synthetic pairs keep failures, dissent and missing measurements in the denominator', () => {
  const { plan, rows } = pairedFixture();
  const full = pairedResults(plan, rows);
  assert.deepEqual(full.counts, { win: 1, tie: 4, loss: 1, unknown: 0 });
  assert.deepEqual(full.problems, []);
  assert.equal(full.pairs[0].guided.pddSeconds, 12);
  assert.deepEqual(full.pairs[0].guided.reviewSeconds, [30, 30]);
  assert.deepEqual(pairedResults(plan, rows.toReversed()), full);
  const partial = pairedResults(plan, rows.slice(1));
  assert.equal(partial.counts.unknown, 1);
  assert.equal(partial.counts.win, 0);
  assert.equal(partial.pairs.length, 6);
  assert.deepEqual(pairedResults(plan, []).counts, { win: 0, tie: 0, loss: 0, unknown: 6 });

  for (const [field, value] of [['intervals', null], ['intervals', []],
    ['elapsedSeconds', 1199], ['intervals', rows[0].guided.intervals.slice(1)],
    ['setupSeconds', -1], ['complete', false], ['checksPassed', false], ['regression', true],
    ['unresolvedHarm', true], ['blinded', false], ['reviews', []]]) {
    const altered = structuredClone(rows);
    altered[0].guided[field] = value;
    const result = pairedResults(plan, altered);
    assert.equal(result.counts.win, 0, field);
    assert.deepEqual(result.problems.map(p => [p.task, p.arm]), [['a', 'guided']], field);
  }
  const dissent = structuredClone(rows);
  dissent[0].ordinary.reviews[1].verdict = 'missed';
  const disputed = pairedResults(plan, dissent);
  assert.equal(disputed.counts.unknown, 1);
  assert.deepEqual(disputed.pairs[0].ordinary.verdicts, ['met', 'missed']);
  for (const change of [{ locked: false }, { seconds: null }, { seconds: 0 }]) {
    const altered = structuredClone(rows);
    Object.assign(altered[0].guided.reviews[1], change);
    assert.equal(pairedResults(plan, altered).counts.unknown, 1);
  }
  const ambiguous = structuredClone(rows);
  ambiguous[0].decision = undefined;
  assert.equal(pairedResults(plan, ambiguous).counts.unknown, 1);
  assert.equal(pairedResults(plan, ambiguous).problems[0].reason, 'unknown comparison decision');
  ambiguous[0].guided.reviews[0].reviewer = rows[1].ordinary.reviews[0].reviewer;
  assert.throws(() => pairedResults(plan, ambiguous), /reviewer ID/);
  ambiguous[0].guided.reviews[0].packet = rows[1].ordinary.packet;
  assert.throws(() => pairedResults(plan, ambiguous), /another packet/);
  assert.deepEqual(pairedResults(plan, rows).counts, full.counts);
});

test('NS-704: do not pool rounds, replace a task or reuse a submission or review', () => {
  const plan = { round: 'fixture', tasks: ['a', 'b', 'c', 'd', 'e', 'f'] };
  const row = { round: plan.round, task: 'a', guided: { packet: 'one' } };
  assert.throws(() => pairedResults(plan, [row, row]), /task/);
  assert.throws(() => pairedResults(plan, [{ ...row, round: 'old' }]), /round/);
  assert.throws(() => pairedResults(plan, [{ ...row, task: 'extra' }]), /task/);
  assert.throws(() => pairedResults(plan, [row, { ...row, task: 'b' }]), /packet/);
  assert.throws(() => pairedResults({ ...plan, tasks: [...plan.tasks, 'g'] }, []), /six/);
  assert.throws(() => pairedResults({ ...plan, tasks: [...plan.tasks.slice(1), 'b'] }, []), /six/);
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep-workflow-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(cwd, '.git/no-global-config'), GIT_ALLOW_PROTOCOL: '' });
  function run(program, args, exit = 0, diagnostic) {
    const result = spawnSync(program, args, { cwd, env, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, exit, `${args.join(' ')}: ${result.stderr}`);
    if (diagnostic) assert.match(result.stderr, diagnostic);
    return result.stdout;
  }
  const git = (...args) => run('git', args);
  const read = file => readFileSync(join(cwd, file));
  const write = (file, data) => writeFileSync(join(cwd, file), data);
  git('init', '-b', 'main');
  git('config', 'user.name', 'Reviewer');
  git('config', 'user.email', 'review@example.invalid');
  return { cwd, env, run, git, read, write };
}

test('NS-511: every CLI explanation identifies its candidate and protected exception', t => {
  const {run} = fixture(t);
  const {framework} = JSON.parse(readFileSync('anti-slop-catalog.json', 'utf8'));
  for (const rule of framework.rules) {
    const text = run(cli, ['explain', rule.id]).replaceAll('\r\n', '\n');
    assert.ok(text.startsWith(`${rule.id} · ${rule.title} (candidate)\n`), rule.id);
    assert.ok(text.includes('Experimental — comparative effectiveness unverified.'), rule.id);
    for (const key of ['symptom', 'remediation', 'exception', 'automation']) {
      assert.ok(text.includes(rule[key]), `${rule.id} ${key}`);
    }
  }
});

// Stage these functions verbatim and call them directly. Never execute a packet or response.
const silent = function onOpen(order, history) {};
function onOpen(order, history) {
  history.push(order.id);
}
function render(order, history) { return `$${order.total.toFixed(2)}`; }

// Development simulations only. No publisher, reviewer, study or verifier is contacted.
test('P0 simulation NS-515: an old success cannot authorize a new job or a withdrawn review', () => {
  const current = { repo: 'fixture', pr: 1, base: 'a', head: 'b', policy: 'v1',
    job: 1, publisher: 'owner', reviewer: 'reader', decision: 'keep' };
  const receipt = () => ({ ...current, status: 'success' });
  let verified = true;
  const eligible = report => verified && report?.status === 'success' && current.decision === 'keep' &&
    current.reviewer !== 'author' && Object.entries(current).every(([key, value]) => report[key] === value);
  const first = receipt();
  assert.equal(eligible(first), true);
  verified = false;
  assert.equal(eligible(first), false);
  verified = true;
  assert.equal(eligible(undefined), false);
  for (const status of ['failed', 'skipped', 'timeout', 'unavailable']) {
    assert.equal(eligible({ ...first, status }), false);
  }
  for (const key of Object.keys(current)) {
    assert.equal(eligible({ ...first, [key]: 'different' }), false, key);
  }
  current.reviewer = 'author';
  assert.equal(eligible(receipt()), false);
  current.reviewer = 'reader';
  current.decision = 'withdrawn';
  assert.equal(eligible(first), false);
  assert.equal(eligible(receipt()), false);
  current.decision = 'keep';
  current.job++;
  assert.equal(eligible(first), false); // A delayed success after recovery.
  assert.equal(eligible(receipt()), true);
});

test('P0 simulation NS-516/702: distinguish the seven assessment controls at the CLI', t => {
  const { run, git, read, write } = fixture(t);
  const path = 'labels.json', plan = '.git/plan.json', proof = '.git/proof.json';
  write(path, '{"title":"Old"}');
  git('add', path);
  git('commit', '-m', 'Labels');
  const checks = [
    { id: 'title', before: 'Old', expected: 'New' },
    { id: 'count', before: '2', expected: '2', counterexample: '1' },
  ];
  function pin(requireReview) {
    write(plan, JSON.stringify({ version: 1, intent: 'Rename the title and preserve count.',
      precedent: path, files: [{ path, why: 'Labels' }], checks, requireReview }));
    return run(cli, ['plan', plan]).trim();
  }
  const plain = pin(false);
  const observations = checks.map(({ id, before, expected }) => ({ id, before, after: expected }));
  function stage(values, count, planId = plain) {
    write(path, JSON.stringify({ title: 'New', ...values }));
    git('add', path);
    const args = ['gate', '--staged', '--json', '--plan', plan, '--pin', planId];
    const report = JSON.parse(run(cli, args, 3));
    assert.equal(report.probes.length, count);
    return (delta, expected) => {
      write(proof, JSON.stringify({ version: 1, planId, evidenceId: report.evidenceId,
        observations, reductions: [], ...delta }));
      const submit = [...args, '--proof', proof];
      if (expected instanceof RegExp) return run(cli, submit, 1, expected);
      const result = JSON.parse(run(cli, submit, expected.length ? 3 : 0));
      assert.deepEqual(result.blockers, expected);
      assert.equal(result.status, expected.length ? 'blocked' : 'satisfied');
    };
  }
  const zero = stage({}, 0);
  zero({}, []);
  zero({ reductions: [{ probe: 0, check: 'count', actual: '1' }] }, /unknown reduction probe/);
  zero({ observations: observations.slice(0, 1) }, [{ code: 'missing_check', check: 'count' }]);
  const regression = { observations: [observations[0], { ...observations[1], after: '1' }] };
  const failure = { code: 'regression', check: 'count' };
  zero(regression, [failure]);

  const two = stage({ prefix: 'Order', suffix: 'items' }, 2);
  const reductions = [
    { probe: 0, check: 'title', actual: 'Old' }, { probe: 0, check: 'count', actual: '2' },
    { probe: 1, check: 'title', actual: 'New' }, { probe: 1, check: 'count', actual: '1' },
  ];
  two({ reductions: reductions.toReversed() }, []);
  two({ reductions: reductions.toSpliced(2, 1) }, [{ code: 'missing_reduction', probe: 1 }]);
  two({ reductions: reductions.with(1, { ...reductions[1], actual: '3' }) },
    [{ code: 'unexpected_reduction', probe: 0, check: 'count' }]);
  two({ reductions: reductions.with(3, { ...reductions[3], actual: '2' }) }, [{ code: 'unjustified', probe: 1 }]);

  git('restore', '--staged', path);
  const pending = stage({}, 0, pin(true));
  const index = read('.git/index');
  pending({}, [{ code: 'missing_review' }]);
  pending(regression, [{ code: 'missing_review' }, failure]);
  assert.deepEqual(read('.git/index'), index);
});

test('P0 simulation NS-701/703: correct a lost write and reject a cheaper but incorrect traversal', () => {
  const order = { id: 42, total: 3.5 };
  function violations(open) {
    const broken = [];
    for (const events of ['', 'r', 'o', 'orr', 'oor', 'orro']) {
      const history = [];
      for (const event of events) {
        if (event === 'o') open(order, history);
        else assert.equal(render(order, history), '$3.50');
      }
      const expected = [...events].filter(e => e === 'o').map(() => order.id);
      if (JSON.stringify(history) !== JSON.stringify(expected)) broken.push(events);
    }
    return broken;
  }
  assert.deepEqual(violations(silent), ['o', 'orr', 'oor', 'orro']);
  assert.deepEqual(violations(onOpen), []);

  // Only the value of the count is observed. Reusing a stateful result changes it.
  function countTwice(items, reuse, stateful = false) {
    let visits = 0, calls = 0;
    function count() {
      let total = stateful ? calls++ : 0;
      for (const item of items) {
        visits++;
        if (item === order.id) total++;
      }
      return total;
    }
    const first = count();
    return { values: [first, reuse ? first : count()], visits };
  }
  for (const items of [[], [42], [42, 7, 42, 9]]) {
    const n = items.length, expected = items.filter(id => id === 42).length;
    assert.deepEqual(countTwice(items, false), { values: [expected, expected], visits: 2 * n });
    assert.deepEqual(countTwice(items, true), { values: [expected, expected], visits: n });
  }
  assert.notDeepEqual(countTwice([42], false, true).values, countTwice([42], true, true).values);
});

test('P0 simulation NS-104/301/302/704: retain failures and effort across six fictional pairs', () => {
  const { plan, rows } = pairedFixture();
  for (const { ordinary } of rows) {
    ordinary.intervals = [['planning', 0, 8]];
    ordinary.zeroPhases = ['counterexample', 'simplification'];
  }
  rows[3].guided.regression = true;
  rows[3].guided.reviews[1].verdict = 'missed';
  rows[4].decision = 'win';
  rows[5].guided.reviews[1].seconds = null;
  const { problems, counts, pairs } = pairedResults(plan, rows.toReversed());
  assert.deepEqual(problems.map(p => [p.task, p.arm, p.kind, p.reason]), [
    ['d', 'guided', 'failure', 'regression'], ['d', 'guided', 'failure', 'requirement missed'],
    ['f', 'guided', 'unknown', 'missing review time'],
  ]);
  assert.deepEqual(counts, { win: 2, tie: 1, loss: 1, unknown: 2 });
  assert.deepEqual(pairs.map(p => p.outcome), ['win', 'loss', 'tie', 'unknown', 'win', 'unknown']);
  assert.deepEqual(pairs[3].guided.verdicts, ['met', 'missed']);
  assert.deepEqual(pairs[5].guided.reviewSeconds, [30, null]);
  for (const pair of pairs) assert.deepEqual([pair.ordinary.pddSeconds, pair.guided.pddSeconds], [8, 12]);
  const reviewTimes = pairs.flatMap(p => [...p.ordinary.reviewSeconds, ...p.guided.reviewSeconds]);
  assert.deepEqual(reviewTimes, [...Array(23).fill(30), null]);

  // Keep every rule in the fictional worksheet, including those without an opportunity.
  const guide = readFileSync('docs/release/0.2.0-quality.md', 'utf8');
  const rules = guide.split(/\r?\n/).filter(line => line.startsWith('| NS'))
    .map(line => line.split('|').slice(1, -1).map(value => value.trim()));
  const { framework } = JSON.parse(readFileSync('anti-slop-catalog.json', 'utf8'));
  assert.deepEqual(rules.map(([id]) => id), framework.rules.map(rule => rule.id));
  for (const [id, task, values, reason, decision] of rules) {
    assert.ok(reason && ['Keep', 'Revise', 'Defer'].includes(decision), id);
    if (task === '—') {
      assert.deepEqual([values, decision], ['—', 'Defer'], id);
      continue;
    }
    assert.ok(plan.tasks.includes(task), id);
    assert.match(values, /^1 \/ [01] \/ [01] \/ [01]$/, id);
    const [opportunities, useful, rejected, missed] = values.split(' / ').map(Number);
    assert.equal(useful + rejected + missed, opportunities, id);
    if (decision === 'Keep') {
      assert.equal(useful, 1, id);
      assert.notEqual(pairs.find(pair => pair.task === task).outcome, 'unknown', id);
    }
  }
});

for (const [client, instructions] of [['codex', 'AGENTS.md'], ['claude', 'CLAUDE.md']]) {
  test(`NS-506 simulated ${client} handoff (no client invoked)`, t => {
    const { run, git, read, write } = fixture(t);
    const original = Buffer.from('# User rules\r\nKeep totals visible.');
    write(instructions, original);
    write('order.mjs', `${silent}\nfunction render(order) { return order.total; }\n`);
    git('add', instructions, 'order.mjs');
    git('commit', '-m', 'Order view');
    run(cli, ['init']);

    function rehearse(open, expected, intent, decision) {
      run(cli, ['install', client, '--apply']);
      assert.match(read(instructions).toString(), /NO-SHEEP\.md/);
      const source = `${open}\n${render}\n`.replaceAll('\r\n', '\n');
      write('order.mjs', source);
      git('add', 'order.mjs');
      const index = read('.git/index');
      const patch = git('diff', '--cached');
      const args = ['review', '--staged', '--intent', intent, '--json'];
      const packet = JSON.parse(run(cli, args));
      assert.equal(packet.status, 'pending_review');
      assert.equal(packet.intent, intent);
      assert.deepEqual(packet.files, ['order.mjs']);
      assert.equal(packet.patch, patch);
      assert.match(packet.evidenceId, /\S/);
      const reply = JSON.stringify({ version: 1, evidenceId: packet.evidenceId, ...decision });
      const submit = [...args, '--result', 'response.json'];
      if (decision.outcome === 'findings') {
        write('response.json', reply.slice(0, -1));
        assert.equal(run(cli, submit, 1), '');
        assert.equal(JSON.parse(run(cli, args)).status, 'pending_review');
      }
      write('response.json', reply);
      assert.equal(JSON.parse(run(cli, submit)).status, decision.outcome);

      const order = { id: 42, total: 3.5 };
      const history = [];
      open(order, history);
      assert.deepEqual(history, expected);
      for (let i = 0; i < 2; i++) {
        assert.equal(render(order, history), '$3.50');
        assert.deepEqual(history, expected);
      }

      run(cli, ['uninstall', client, '--apply']);
      assert.deepEqual(read(instructions), original);
      assert.equal(read('order.mjs').toString(), source);
      assert.equal(git('diff', '--cached'), patch);
      assert.deepEqual(read('.git/index'), index);
    }

    rehearse(silent, [], 'Format the total without touching history.', {
      outcome: 'no_findings', reviewedScope: 'Order total and history on open and rerender.'
    });
    rehearse(onOpen, [42], required, { outcome: 'keep', behavior: 'Only opening records the order ID.' });
    git('commit', '-m', 'Remember opened orders');
    rehearse(silent, [], required, { outcome: 'findings', findings: [{
      path: 'order.mjs', line: 2, side: 'old', rule: 'NS01', requirement: required,
      precedent: 'onOpen recorded the ID before this deletion.', cost: 'Recent orders stay stale.',
      alternative: 'Restore the push in onOpen.', preserve: 'Keep render free of writes.',
      check: 'Open order 42 and render twice; expect history [42].'
    }] });
  });
}

// Here the trusted application consumes configuration, not executable code from the patch.
// The plan fixes the oracle. The harness measures actual behavior without seeing that oracle.
test('NS-512: prove both necessary edits, reject surplus work and protect order history', async t => {
  const { cwd, env, run, git, read, write } = fixture(t);
  const path = 'order display.json';
  const config = options => JSON.stringify({ digits: 1, remember: 'open', empty: '', locale: 'US', ...options }, null, 2);
  write(path, config({}));
  git('add', path);
  git('commit', '-m', 'Display contract');
  const plan = '.git/display-plan.json';
  write(plan, JSON.stringify({
    version: 1, intent: 'Display cents and an empty state without changing order history.',
    precedent: path, files: [{ path, why: 'Existing display configuration' }],
    checks: [
      { id: 'total', before: '$3.5', expected: '$3.50' },
      { id: 'empty', before: '', expected: 'No orders' },
      { id: 'history', before: '[42]', expected: '[42]' },
    ],
  }));
  const pin = run(cli, ['plan', plan]).trim();
  const options = { cli, cwd, env, plan, pin, scope: ['--staged'] };
  const trials = [];
  function measure(files) {
    const { digits, remember, empty } = JSON.parse(files.get(path));
    const history = [];
    if (remember === 'open') history.push(42);
    function display() {
      if (remember === 'render') history.push(42);
      return '$' + (3.5).toFixed(digits);
    }
    display();
    const observed = { total: display(), empty, history: JSON.stringify(history) };
    trials.push(observed);
    return observed;
  }
  const change = { digits: 2, empty: 'No orders' };
  function stage(extra) {
    write(path, config({ ...change, ...extra }));
    git('add', path);
    write(path, 'unstaged and not even JSON');
  }
  stage();
  const index = read('.git/index');
  const ok = await prove(options, measure);
  assert.equal(ok.status, 'satisfied');
  assert.deepEqual(trials.map(x => [x.total, x.empty]), [
    ['$3.5', ''], ['$3.50', 'No orders'], ['$3.5', 'No orders'], ['$3.50', ''],
  ]);
  assert.deepEqual(read('.git/index'), index);
  assert.equal(read(path).toString(), 'unstaged and not even JSON');
  stage({ futureCache: true });
  const surplus = await prove(options, measure);
  assert.equal(surplus.status, 'blocked');
  assert.equal(surplus.blockers[0].code, 'unjustified');
  assert.deepEqual(surplus.probes[surplus.blockers[0].probe], { kind: 'drop_key', file: 0, key: 'futureCache' });
  stage({ remember: 'render' });
  const regression = await prove(options, measure);
  assert.equal(regression.status, 'blocked');
  assert.deepEqual(regression.blockers[0], { code: 'regression', check: 'history' });
  await assert.rejects(prove(options, () => { throw Error('test interrupted'); }), /test interrupted/);
  await assert.rejects(prove(options, files => {
    const actual = measure(files);
    if (actual.total === '$3.50') stage({ digits: 3 });
    return actual;
  }), /stale PDD proof/);
});

for (const base of [null, '[]']) {
  test(`NS-512: challenge each key when replacing ${base ?? 'an absent file'} with an object`, async t => {
    const { cwd, env, run, git, write } = fixture(t);
    const path = 'labels.json', plan = '.git/labels-plan.json';
    write('defaults.txt', 'Orders');
    if (base !== null) write(path, base);
    git('add', '.');
    git('commit', '-m', 'Title defaults');
    write(plan, JSON.stringify({
      version: 1, intent: 'Rename the heading without changing the empty label.',
      precedent: 'defaults.txt', files: [{ path, why: 'Label overrides' }],
      checks: [
        { id: 'heading', before: 'Orders', expected: 'Recent' },
        { id: 'empty', before: 'None', expected: 'None' },
      ],
    }));
    const pin = run(cli, ['plan', plan]).trim();
    async function check(config) {
      write(path, JSON.stringify(config));
      git('add', path);
      return prove({ cli, cwd, env, plan, pin, scope: ['--staged'] }, files => {
        const { heading = 'Orders', empty = 'None' } = JSON.parse(files.get(path) ?? '{}');
        return { heading, empty };
      });
    }
    const surplus = await check({ heading: 'Recent', futureCache: false });
    assert.equal(surplus.status, 'blocked');
    assert.deepEqual(surplus.blockers, [{ code: 'unjustified', probe: 0 }]);
    assert.equal(surplus.probes[0].key, 'futureCache');
    const needed = await check({ heading: 'Recent' });
    assert.equal(needed.status, 'satisfied');
    assert.deepEqual(needed.probes, [{ kind: 'drop_key', file: 0, key: 'heading' }]);
  });
}

test('NS-512: first, middle and last JSON probes preserve the other members verbatim', async t => {
  const { cwd, env, run, git, write } = fixture(t);
  const path = 'options.json', plan = '.git/options-plan.json';
  const kept = String.raw`"rows" : [{"id":9007199254740993,"id":3e4},"},\"[,\\"], "2":-0`;
  const members = [String.raw`"\u0061": {"a":[1,2]}`, kept, '"":false', '"title":"New"', '"__proto__":null'];
  const source = list => ` {${list.join(',\n  ')}}\n`;
  write(path, source([kept, '"title":"Old"']));
  git('add', path);
  git('commit', '-qm', 'Display options');
  write(plan, JSON.stringify({ version: 1, precedent: path, intent: 'Retitle the rows.',
    files: [{ path, why: 'Display options' }], checks: [
      { id: 'title', before: 'Old', expected: 'New' }, { id: 'rows', before: '2', expected: '2' },
    ] }));
  const pin = run(cli, ['plan', plan]).trim();
  write(path, source(members));
  git('add', path);
  const seen = [];
  const report = await prove({ cli, cwd, env, plan, pin, scope: ['--staged'] }, files => {
    const raw = files.get(path);
    seen.push(raw);
    const { title, rows } = JSON.parse(raw);
    return { title, rows: String(rows.length) };
  });
  assert.deepEqual(report.probes.map(p => p.key), ['', '__proto__', 'a']);
  assert.deepEqual(seen.slice(2), [2, 4, 0].map(i => source(members.toSpliced(i, 1))));
});

test('NS-512: a required documentation example needs both a keep decision and an observed counterexample', async t => {
  const { cwd, env, run, git, write } = fixture(t);
  const path = 'sample.js';
  const plan = '.git/doc-plan.json';
  const result = '.git/keep.json';
  write(path, 'format(order);\n');
  git('add', path);
  git('commit', '-m', 'Order display');
  write(plan, JSON.stringify({
    version: 1, intent: 'Include the format example in extracted API documentation.',
    precedent: path, files: [{ path, why: 'API documentation reads examples here' }],
    checks: [
      { id: 'documentation', before: '', expected: 'format(order);' },
      { id: 'statement', before: 'format(order);', expected: 'format(order);' },
    ],
  }));
  const pin = run(cli, ['plan', plan]).trim();
  write(path, '// format(order);\nformat(order);\n');
  git('add', path);
  const options = { cli, cwd, env, plan, pin, scope: ['--staged'] };
  function measure(files) {
    const lines = files.get(path).trim().split('\n');
    const documentation = lines.filter(l => l.startsWith('// ')).map(l => l.slice(3)).join('\n');
    return { documentation, statement: lines.filter(l => !l.startsWith('// ')).join('\n') };
  }
  const request = await prove(options, () => assert.fail('do not run through an unresolved review'));
  assert.equal(request.status, 'blocked');
  assert.equal(request.blockers[0].code, 'unresolved_questions');
  write(result, JSON.stringify({ version: 1, evidenceId: request.evidenceId, outcome: 'keep',
    behavior: 'The doc generator consumes this exact sample comment.' }));
  const reviewed = { ...options, result };
  assert.equal((await prove(reviewed, measure)).blockers[0].code, 'missing_reduction');
  const report = await prove(reviewed, measure, ({ rule, line }, source) => {
    assert.equal(rule, 'NS09');
    assert.equal(line, 1);
    return source.slice(source.indexOf('\n') + 1);
  });
  assert.equal(report.status, 'satisfied');
  assert.equal(report.reviewStatus, 'keep');
});

test('NS-512: independent omissions preserve blank lines, CRLF and no final newline', async t => {
  const { cwd, env, run, git, write } = fixture(t);
  const path = 'labels.txt';
  const plan = '.git/labels.json';
  git('config', 'core.autocrlf', 'false');
  write(path, 'omit\r\n\r\nkept\r\nend');
  git('add', path);
  git('commit', '-m', 'Labels');
  write(plan, JSON.stringify({
    version: 1, intent: 'Replace the obsolete first label with a new last label.',
    precedent: path, files: [{ path, why: 'Labels source' }],
    checks: [
      { id: 'first', before: 'omit', expected: '' },
      { id: 'last', before: 'end', expected: 'new' },
      { id: 'middle', before: 'kept', expected: 'kept' },
    ],
  }));
  const pin = run(cli, ['plan', plan]).trim();
  write(path, '\r\nkept\r\nend\r\nnew');
  git('add', path);
  const variants = [];
  const report = await prove({ cli, cwd, env, plan, pin, scope: ['--staged'] }, files => {
    const lines = files.get(path).split('\r\n');
    variants.push(files.get(path));
    return { first: lines[0], last: lines.at(-1), middle: lines.find(l => l === 'kept') };
  });
  assert.equal(report.status, 'satisfied');
  assert.deepEqual(variants.slice(2), ['omit\r\n\r\nkept\r\nend\r\nnew', '\r\nkept\r\nend']);
});

test('NS-513: inspect the exact request before measuring and the generated proof before resubmission', async t => {
  const { cwd, env, run, git, write } = fixture(t);
  const path = 'title.txt', plan = '.git/plan.json', result = '.git/review.json';
  write(path, 'A');
  git('add', path);
  git('commit', '-m', 'Title');
  const base = git('rev-parse', 'HEAD').trim();
  write(plan, JSON.stringify({
    version: 1, intent: 'Change the title without changing its length.',
    precedent: path, files: [{ path, why: 'Title' }], checks: [
      { id: 'title', before: 'A', expected: 'B' }, { id: 'length', before: '1', expected: '1' },
    ],
  }));
  const pin = run(cli, ['plan', plan]).trim();
  write(path, 'B');
  git('add', path);
  git('commit', '-m', 'Rename');
  const head = git('rev-parse', 'HEAD').trim();
  const options = { cli, cwd, env, plan, pin, scope: ['--base', base], timeoutMs: 30_000 };
  const calls = [];
  function measure(files) {
    const title = files.get(path);
    calls.push(title);
    return { title, length: String(title.length) };
  }
  const report = await prove({ ...options, onRequest: r => calls.push(r), onProof: p => calls.push(p) }, measure);
  const [request] = calls;
  assert.deepEqual([request.from, request.baseTip, request.to], [base, base, head]);
  assert.deepEqual(request.blockers, [{ code: 'missing_proof' }]);
  assert.deepEqual(calls.slice(1), ['A', 'B', { version: 1, planId: pin, evidenceId: request.evidenceId,
    observations: [{ id: 'title', before: 'A', after: 'B' }, { id: 'length', before: '1', after: '1' }], reductions: [] }]);
  assert.equal(request.measurements, 'missing');
  assert.equal(request.measurementId, null);
  write('.git/measured.json', JSON.stringify(calls.at(-1)));
  const measurementId = git('hash-object', '--no-filters', '.git/measured.json').trim();
  assert.deepEqual(report, { ...request, status: 'satisfied', measurements: 'passed', measurementId, blockers: [] });

  if (process.platform === 'win32') {
    const tools = mkdtempSync(join(tmpdir(), 'no-sheep tools;quoted-'));
    t.after(() => rmSync(tools, { recursive: true, force: true, maxRetries: 3 }));
    copyFileSync(cli, join(tools, 'quoted-cli.exe'));
    const quoted = { ...options, cli: 'quoted-cli', env: { ...env, PATH: `"${tools}"${delimiter}${process.env.PATH}` } };
    assert.deepEqual(await prove(quoted, measure), report);
  }

  const stop = () => assert.fail('must not measure');
  await assert.rejects(prove({ ...options, onRequest() { throw Error('wrong head'); } }, stop), /wrong head/);
  await assert.rejects(prove({ ...options, cli: join(cwd, 'missing') }, stop), { code: 'ENOENT' });
  for (const timeoutMs of [0, -1, 1.5, '10', 2 ** 31]) {
    await assert.rejects(prove({ ...options, timeoutMs }, stop), /timeoutMs/);
  }
  await assert.rejects(prove({ ...options, timeoutMs: 1 }, stop), { code: 'ETIMEDOUT' });

  // A different valid decision can share the same evidence ID and still satisfy Rust.
  const review = decision => write(result, JSON.stringify({ version: 1, evidenceId: request.evidenceId, ...decision }));
  review({ outcome: 'keep', behavior: 'The title stays one character long.' });
  await assert.rejects(prove({ ...options, result, onProof() {
    review({ outcome: 'no_findings', reviewedScope: 'Title and length' });
  } }, measure), /selection changed/);

  // No single callback exhausts the deadline. The request and both measurements together do.
  let elapsed = 0;
  t.mock.method(performance, 'now', () => elapsed);
  await assert.rejects(prove({ ...options, onRequest() { elapsed += 10_000; }, onProof: stop }, files => {
    elapsed += 10_000;
    return measure(files);
  }), { code: 'ETIMEDOUT' });
  await assert.rejects(prove(options, () => {
    elapsed += options.timeoutMs - 1;
    return new Promise(() => {});
  }), { code: 'ETIMEDOUT' });
});

if (process.platform === 'win32') {
  const launcher = join(import.meta.dirname, '../target/windows-job.exe');

  function mockStat(t, inspect) {
    const probe = t.mock.method(fs, 'statSync', inspect);
    syncBuiltinESMExports();
    t.after(() => { probe.mock.restore(); syncBuiltinESMExports(); });
    return probe.mock;
  }

  test('NS-513: timed Windows lookup accepts quoted absolute entries and skips empty or relative ones', async t => {
    const { cwd, write } = fixture(t);
    write('node.exe', 'working directory decoy');
    const dir = dirname(process.execPath);
    const ignored = ['', '.', '.\\', '""', '"."', `"relative;${dir};part"`, ''].join(delimiter);
    const env = { SystemRoot: process.env.SystemRoot, Path: ignored };
    const run = () => runCli('node', ['-p', 'process.execPath'], { cwd, env, timeout: 5000, maxBuffer: 1024 });
    await assert.rejects(run(), { code: 'ENOENT' });
    env.Path = `"unterminated;${dir}`;
    await assert.rejects(run(), { code: 'ENOENT' });
    for (const entry of [dir, `"${dir}"`, `'${dir}'`]) {
      env.Path = ignored + delimiter + entry;
      const result = await run();
      assert.equal(result.status, 0);
      assert.equal(result.stdout.toString().trim(), process.execPath);
    }
  });

  test('NS-513: timed Windows lookup rejects commands and skips PATH entries with an implicit drive or directory', async t => {
    const { cwd } = fixture(t);
    const env = { SystemRoot: process.env.SystemRoot, Path: dirname(process.execPath) };
    const run = command => runCli(command, ['--version'], { cwd, env, timeout: 5000, maxBuffer: 1024 });
    copyFileSync(cli, join(cwd, 'tool.exe'));
    const relative = await run('.\\tool');
    assert.equal(relative.status, 0);
    assert.deepEqual(relative.stdout, execFileSync(cli, ['--version']));

    mockStat(t, () => assert.fail('must not probe a partial Windows path'));
    for (const name of ['C:node', 'd:bin\\node.exe', 'D:bin/node', '\\bin\\node', '/bin/node.exe']) {
      await assert.rejects(run(name), { code: 'EINVAL' });
    }
    env.Path = 'C:bin;"\\bin";/bin';
    await assert.rejects(run('node'), { code: 'ENOENT' });
  });

  test('NS-513: timed Windows lookup cannot probe again or launch once the original deadline expires', async t => {
    const { cwd } = fixture(t);
    const env = { SystemRoot: process.env.SystemRoot, Path: [cwd, dirname(process.execPath)].join(delimiter) };
    const run = command => runCli(command, [], { cwd, env, timeout: 5000, maxBuffer: 1024 });
    let elapsed = 0, finish;
    const stat = fs.statSync;
    const probe = mockStat(t, (file, options) => {
      elapsed = finish;
      return stat(file, options);
    });
    // Advance in quarter milliseconds to expose deadline rounding.
    t.mock.method(performance, 'now', () => {
      const now = elapsed;
      elapsed += 0.25;
      return now;
    });
    const launch = t.mock.method(ChildProcess.prototype, 'spawn', () => { throw Error('reached spawn'); });
    for (const [command, ms] of [['node', 5000], [process.execPath, 6000], [join(cwd, 'missing'), 5000]]) {
      elapsed = 0;
      finish = ms;
      probe.resetCalls();
      await assert.rejects(run(command), { code: 'ETIMEDOUT' });
      assert.equal(probe.callCount(), 1);
    }

    // Rounding up the remaining time would give the gate a later deadline.
    elapsed = 0;
    finish = 5000;
    const gate = { cli, cwd, env, scope: ['--staged'], plan: 'plan.json', pin: '0'.repeat(40), timeoutMs: 5000 };
    await assert.rejects(prove(gate, () => assert.fail('must not measure')), { code: 'ETIMEDOUT' });
    assert.equal(launch.mock.callCount(), 0);
    elapsed = 0;
    finish = 4999;
    await assert.rejects(run(process.execPath), /reached spawn/);
    assert.equal(launch.mock.callCount(), 1);
  });

  test('NS-513: timed Windows lookup uses the same PATH spelling as the child', async t => {
    const { cwd } = fixture(t);
    const nodeDir = dirname(process.execPath);
    const run = env => runCli('node', ['-p', 'process.env.PATH'], {
      cwd, env: Object.assign(env, { SystemRoot: process.env.SystemRoot }), timeout: 5000, maxBuffer: 1024,
    });
    for (const env of [
      { Path: cwd, PATH: nodeDir },
      { PATH: nodeDir, Path: cwd },
      Object.assign(Object.create({ PaTh: nodeDir }), { path: cwd }),
    ]) {
      const result = await run(env);
      assert.equal(result.status, 0);
      assert.equal(result.stdout.toString().trim(), nodeDir);
    }
    // A missing executable in the selected PATH must not revive another spelling.
    for (const PATH of [cwd, '', undefined]) {
      await assert.rejects(run({ Path: nodeDir, PATH }), { code: 'ENOENT' });
    }
  });

  test('NS-513: timed Windows lookup continues past access denials only', async t => {
    const { cwd } = fixture(t);
    const denied = join(cwd, 'denied'), restricted = join(cwd, 'restricted'), broken = join(cwd, 'broken');
    const faults = new Map([
      [join(denied, 'node.exe'), 'EACCES'], [join(restricted, 'node.exe'), 'EPERM'], [join(broken, 'node.exe'), 'EIO'],
    ]);
    const stat = fs.statSync;
    mockStat(t, (file, options) => {
      const code = faults.get(file);
      if (code) throw Object.assign(Error(code), { code, path: file });
      return stat(file, options);
    });

    const env = { SystemRoot: process.env.SystemRoot, Path: [denied, restricted, dirname(process.execPath)].join(delimiter) };
    const run = (command = 'node') => runCli(command, ['-p', 'process.execPath'], { cwd, env, timeout: 5000, maxBuffer: 1024 });
    const result = await run();
    assert.equal(result.status, 0);
    assert.equal(result.stdout.toString().trim(), process.execPath);
    await assert.rejects(run(join(restricted, 'node.exe')), { code: 'EPERM' });
    env.Path = [broken, dirname(process.execPath)].join(delimiter);
    await assert.rejects(run(), { code: 'EIO' });
    env.Path = [denied, restricted, join(cwd, 'missing')].join(delimiter);
    await assert.rejects(run(), { code: 'EACCES', path: join(denied, 'node.exe') });
  });

  test('NS-513: timed Windows lookup skips an extensionless shell shim', async t => {
    const { cwd } = fixture(t);
    const tools = mkdtempSync(join(tmpdir(), 'no-sheep-shim-'));
    t.after(() => rmSync(tools, { recursive: true, force: true, maxRetries: 3 }));
    const env = { SystemRoot: process.env.SystemRoot, Path: tools };
    const run = () => runCli('no-sheep', ['--version'], { cwd, env, timeout: 5000, maxBuffer: 1024 });
    writeFileSync(join(tools, 'no-sheep'), '#!/bin/sh\nexit 1\n');
    await assert.rejects(run(), { code: 'ENOENT' });

    const expected = { status: 0, signal: null, stdout: execFileSync(cli, ['--version']), stderr: Buffer.alloc(0) };
    env.Path = [tools, dirname(cli)].join(delimiter);
    assert.deepEqual(await run(), expected);
    copyFileSync(cli, join(tools, 'no-sheep.exe'));
    env.Path = tools;
    assert.deepEqual(await run(), expected);
  });

  test('NS-513: timed Windows calls reject other extensions before spawning', async t => {
    const { cwd, write } = fixture(t);
    const env = { SystemRoot: process.env.SystemRoot, Path: cwd };
    t.mock.method(ChildProcess.prototype, 'spawn', () => assert.fail('must not start the launcher'));
    for (const name of ['tool.bat', 'tool.CmD', 'tool.com', 'tool.ps1']) {
      write(name, '');
      write(name + '.exe', '');
      for (const target of [name, join(cwd, name)]) {
        await assert.rejects(runCli(target, [], { cwd, env, timeout: 5000, maxBuffer: 1024 }), { code: 'EINVAL' });
      }
    }
  });

  test('NS-513: the Windows launcher independently requires an exe target', async t => {
    const { cwd } = fixture(t);
    for (const [name, status] of [['trusted.ExE', 0], ['trusted.bin', 125]]) {
      const target = join(cwd, name);
      copyFileSync(cli, target);
      const child = spawn(launcher, ['--version'], {
        cwd, argv0: target, windowsHide: true, timeout: 5000, stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
      });
      assert.deepEqual(await once(child, 'close'), [status, null]);
    }
  });

  test('NS-513: Windows launcher diagnostics distinguish launch failures from child exit 125', async t => {
    const { cwd, env, write } = fixture(t);
    const options = { cwd, env, timeout: 5000, maxBuffer: 1024 };
    write('PRIVATE-invalid.exe', 'not a Windows executable');
    const invalid = join(cwd, 'PRIVATE-invalid.exe');
    const result = await runCli(invalid, ['PRIVATE-argument'], options);
    assert.equal(result.status, 125);
    assert.equal(result.stdout.length, 0);
    assert.match(result.stderr.toString(), /^Windows job launcher failed during process creation \(OS error \d+\)\r?\n$/);
    const gate = { cli: invalid, cwd, env, scope: ['--staged'], plan: 'PRIVATE-plan', pin: '0'.repeat(40), timeoutMs: 5000 };
    await assert.rejects(prove(gate, () => assert.fail('must not measure')), { message: result.stderr.toString() });

    const refused = await runCli(launcher, [], options);
    assert.equal(refused.status, 125);
    assert.equal(refused.stderr.toString().trim(), 'Windows job launcher failed during target validation');
    const child = await runCli(process.execPath, ['-e', 'process.exit(125)'], options);
    assert.equal(child.status, 125);
    assert.equal(child.stderr.length, 0);
  });

  test('NS-513: abrupt Windows launcher exit stops a detached worker', async t => {
    const { cwd } = fixture(t);
    // The worker keeps stdout open. A survivor writes again before the pipe closes.
    const worker = "process.stdout.write('ready'); setTimeout(() => process.stdout.write('survived'), 1500);";
    const leader = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(worker)}],
      { detached: true, windowsHide: true, stdio: ['ignore', 'inherit', 'ignore'] }).unref();`;
    const child = spawn(launcher, ['-e', leader], {
      cwd, argv0: process.execPath, windowsHide: true, timeout: 5000, stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output === 'ready') child.kill('SIGKILL');
    });
    assert.deepEqual(await once(child, 'close'), [null, 'SIGKILL']);
    assert.equal(output, 'ready');
  });
}

for (const stdout of ['inherit', 'ignore']) {
  test(`NS-513: wait for a finishing worker after leader exit (stdout: ${stdout})`, async t => {
    const { cwd, env, read } = fixture(t);
    const worker = `setTimeout(() => {
      require('node:fs').writeFileSync('finished', 'yes');
      process.stdout.write(' after');
    }, 150);`;
    const command = `
      process.stdout.write('before');
      require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(worker)}],
        { stdio: ['ignore', '${stdout}', 'ignore'], detached: process.platform === 'win32', windowsHide: true }).unref();`;
    const result = await runCli(process.execPath, ['-e', command], { cwd, env, timeout: 5000, maxBuffer: 1024 });
    assert.equal(result.status, 0);
    assert.equal(result.stdout.toString(), stdout === 'inherit' ? 'before after' : 'before');
    assert.equal(read('finished').toString(), 'yes');
  });
}

if (process.platform === 'linux') {
  test('NS-513: wait for live orphans but accept an unreaped zombie group', t => {
    const { cwd, env, read } = fixture(t);
    // Adopt both workers and leave them unreaped until the adapter returns,
    // even on hosts whose init normally collects orphans immediately.
    const subreaper = `
import ctypes, os, subprocess, sys
assert ctypes.CDLL(None).prctl(36, 1, 0, 0, 0) == 0  # PR_SET_CHILD_SUBREAPER
subprocess.run(sys.argv[1:], check=True)
for _ in range(2):
    pid, status = os.waitpid(-1, os.WNOHANG)
    assert pid > 0 and status == 0`;
    const leader = `
import os, time
for fd in (0, 1, 2):
    os.close(fd)
for delay in (0, 0.25):
    if os.fork() == 0:
        with open('/proc/self/comm', 'w') as name:
            name.write('worker ) Z 1 (')
        time.sleep(delay)
        if delay:
            with open('finished', 'w') as marker:
                marker.write('yes')
        os._exit(0)
os._exit(0)`;
    const driver = `
      import { runCli } from ${JSON.stringify(new URL('../examples/pdd.mjs', import.meta.url).href)};
      const result = await runCli('python3', ['-I', '-c', process.argv[1]], { timeout: 3000, maxBuffer: 1024 });
      if (result.status !== 0) throw Error('leader failed');`;
    execFileSync('python3', ['-I', '-c', subreaper, process.execPath, '--input-type=module', '-e', driver, leader],
      { cwd, env, timeout: 10_000 });
    assert.equal(read('finished').toString(), 'yes');
  });
}

test('NS-513: reject a late result even when all workers close before the timer runs', async t => {
  const { cwd, env } = fixture(t);
  const result = runCli(process.execPath, ['-e', 'process.stdout.write("done")'],
    { cwd, env, timeout: 5000, maxBuffer: 1024 });
  t.mock.method(performance, 'now', () => Number.MAX_SAFE_INTEGER);
  await assert.rejects(result, { code: 'ETIMEDOUT' });
});

for (const [killSignal, late] of [['SIGKILL', true], ['SIGTERM', true], ['SIGTERM', false]]) {
  test(`NS-513: stop redirected workers on ${late ? 'late' : 'early'} CLI close (${killSignal})`, async t => {
    const { cwd, env, write } = fixture(t);
    // On Windows avoid relying on Node's own child cleanup. On POSIX keep the group.
    const worker = `
      const fs = require('node:fs');
      process.on('SIGTERM', () => fs.writeFileSync('term', '1'));
      process.send('ready');
      const timer = setInterval(() => {
        if (!fs.existsSync('returned')) return;
        fs.writeFileSync('survived', '1');
        clearInterval(timer);
      }, 20);
      setTimeout(() => clearInterval(timer), 10000).unref();`;
    const command = `
      const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(worker)}],
        { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], detached: process.platform === 'win32', windowsHide: true });
      child.once('message', () => {
        require('node:fs').writeFileSync('started', '1');
        child.disconnect();
        child.unref();
      });`;
    const result = runCli(process.execPath, ['-e', command], { cwd, env, timeout: 1500, maxBuffer: 1024, killSignal });
    if (late) t.mock.method(performance, 'now', () => Number.MAX_SAFE_INTEGER);
    await assert.rejects(result, { code: 'ETIMEDOUT' });
    assert.ok(existsSync(join(cwd, 'started')));
    if (process.platform !== 'win32' && killSignal === 'SIGTERM') {
      assert.ok(existsSync(join(cwd, 'term')), 'allow the controller to relay cancellation before escalating');
    }
    write('returned', '1');
    await wait(300);
    assert.ok(!existsSync(join(cwd, 'survived')), 'worker continued after late close');
  });
}

test('NS-513: timed-out plan and gate commands stop the Git processes they started', async t => {
  const { cwd, write } = fixture(t);
  const tools = realpathSync.native(mkdtempSync(join(tmpdir(), 'no-sheep-slow-git-')));
  t.after(() => {
    assert.equal(realpathSync.native(tools), tools);
    rmSync(tools, { recursive: true, force: true, maxRetries: 3 });
  });
  // A trusted stand-in outside the fixture records whether it outlived the CLI.
  const git = join(tools, process.platform === 'win32' ? 'git.exe' : 'git');
  execFileSync('rustc', ['-', '-o', git], { cwd: tools, input: `
    fn main() {
      let exe = std::env::current_exe().unwrap();
      let dir = exe.parent().unwrap();
      let phase = std::env::var("PHASE").unwrap();
      std::fs::write(dir.join(format!("{phase}.started")), b"1").unwrap();
      let returned = dir.join(format!("{phase}.returned"));
      for _ in 0..600 {
        if returned.exists() { break; }
        std::thread::sleep(std::time::Duration::from_millis(20));
      }
      std::fs::write(dir.join(format!("{phase}.survived")), b"1").unwrap();
    }` });
  const plan = '.git/plan.json';
  write(plan, JSON.stringify({ version: 1, intent: 'Display a new title.', precedent: 'a',
    files: [{ path: 'a', why: 'Title' }], checks: [
      { id: 'title', before: 'A', expected: 'B' }, { id: 'length', before: '1', expected: '1' },
    ] }));
  const env = phase => ({ PATH: tools, SystemRoot: process.env.SystemRoot, PHASE: phase });
  const pin = '0'.repeat(40);
  const runs = {
    gate: prove({ cli, cwd, env: env('gate'), plan, pin, scope: ['--base', pin], timeoutMs: 1000 },
      () => assert.fail('timed-out selection must not measure')),
    plan: runCli(cli, ['plan', plan], { cwd, env: env('plan'), maxBuffer: 1024, timeout: 1000 }),
  };
  if (process.platform !== 'win32') {
    // The leader exits immediately. Only Git keeps its stdout pipe open.
    const exit = `require('node:child_process').spawn('git', [], { stdio: ['ignore', 'inherit', 'ignore'] }).unref();`;
    runs.exited = runCli(process.execPath, ['-e', exit], { cwd, env: env('exited'), maxBuffer: 1024, timeout: 1000 });
  }
  // Observe each return independently. The two cleanup paths can finish at different times.
  await Promise.all(Object.entries(runs).map(async ([phase, run]) => {
    await assert.rejects(run, { code: 'ETIMEDOUT' });
    writeFileSync(join(tools, `${phase}.returned`), '1');
  }));
  await wait(2200);
  for (const phase of Object.keys(runs)) {
    assert.ok(existsSync(join(tools, `${phase}.started`)), phase);
    assert.ok(!existsSync(join(tools, `${phase}.survived`)), `${phase}: Git continued after timeout`);
  }
});

test('NS-513: timed execution preserves arguments, binary streams and exit status', async t => {
  const { cwd, env } = fixture(t);
  const args = ['', 'a "quoted" word', 'café', 'trailing slash \\', 'a&b'];
  const input = Buffer.from([0, 13, 10, 255]);
  const command = `
    process.stderr.write(JSON.stringify(process.argv.slice(1)));
    process.stdin.pipe(process.stdout);
    process.exitCode = 3;`;
  const result = await runCli(process.execPath, ['-e', command, ...args],
    { cwd, env, input, timeout: 5000, maxBuffer: 1024 });
  assert.equal(result.status, 3);
  assert.equal(result.signal, null);
  assert.deepEqual(result.stdout, input);
  assert.deepEqual(JSON.parse(result.stderr), args);
});

test('NS-513: timed CLI capture never accepts truncated output', async t => {
  const { cwd, env } = fixture(t);
  const run = (pipe, size) => runCli(process.execPath,
    ['-e', `process.${pipe}.write(Buffer.alloc(${size}))`], { cwd, env, timeout: 5000, maxBuffer: 1024 });
  for (const pipe of ['stdout', 'stderr']) {
    const exact = await run(pipe, 1024);
    assert.equal(exact.status, 0);
    assert.deepEqual(exact[pipe], Buffer.alloc(1024));
    for (const size of [1025, 65536]) await assert.rejects(run(pipe, size), /output exceeded/);
  }
});

test('NS-513: timed trials bound both snapshots and stop before accumulating oversized reductions', async t => {
  const { cwd, env, run, git, write } = fixture(t);
  const plan = '.git/plan.json', paths = ['a.txt', 'b.txt', 'extra.txt'];
  // Two 2 MiB UTF-8 blobs on each side, with only the first line in the diff.
  function stage(title) {
    for (const path of paths.slice(0, 2)) write(path, `${title}\n1\n2\n3\n${'\u00e9'.repeat(1024 * 1024 - 4)}`);
    git('add', '.');
  }
  stage('A');
  git('commit', '-m', 'Titles');
  write(plan, JSON.stringify({
    version: 1, intent: 'Rename both titles without losing the last label.', precedent: paths[0],
    files: paths.map(path => ({ path, why: 'Label source' })), checks: [
      { id: 'a', before: 'A', expected: 'B' }, { id: 'b', before: 'A', expected: 'B' },
      { id: 'last', before: '\u00e9', expected: '\u00e9' },
    ],
  }));
  const pin = run(cli, ['plan', plan]).trim();
  const options = { cli, cwd, env, plan, pin, scope: ['--staged'] };
  const timed = { ...options, timeoutMs: 30_000 };
  const measure = files => ({ a: files.get('a.txt')[0], b: files.get('b.txt')[0], last: files.get('a.txt').at(-1) });
  stage('B');
  assert.equal((await prove(timed, measure)).status, 'satisfied');
  let trials = 0;
  await assert.rejects(prove(timed, files => {
    const values = measure(files);
    if (++trials > 2) values.last = '\0'.repeat(175_000); // Six bytes each in JSON.
    return values;
  }), /proof exceeds 1 MiB/);
  assert.equal(trials, 3);
  write('extra.txt', 'x');
  git('add', 'extra.txt');
  await assert.rejects(prove(timed, () => assert.fail('over budget')), /blobs exceed 8 MiB/);
  assert.deepEqual((await prove(options, measure)).blockers, [{ code: 'unjustified', probe: 2 }]);
});

test('external evidence follows selected bytes, not working files or a stale result', t => {
  const { cwd, env, run, git, write, read } = fixture(t);
  const adapter = join(import.meta.dirname, '../examples/check-evidence.mjs');
  const path = 'parser.rs';
  const before = 'fn allowed(x: u8) -> bool { x <= 32 }\n\nfn quote(x: u8) -> bool { x == 35 }\n';
  const spaceOnly = before.replace('<=', '<');
  const quoteOnly = before.replace('35', '34');
  const after = spaceOnly.replace('35', '34');
  write(path, before);
  git('add', path);
  git('commit', '-m', 'Baseline');
  const plan = '.git/plan.json';
  write(plan, JSON.stringify({ version: 1, intent: 'Exclude space, recognize quote and keep tab', precedent: path,
    files: [{ path, why: 'Predicate owner' }], checks: [
      { id: 'space', before: 'yes', expected: 'no' },
      { id: 'quote', before: 'no', expected: 'yes' },
      { id: 'tab', before: 'yes', expected: 'yes' },
    ] }));
  const decoy = process.platform === 'win32' ? 'git.exe' : 'git';
  const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH');
  const cleanPath = env[pathKey];
  function installDecoy() {
    write(decoy, 'not a Git executable');
    chmodSync(join(cwd, decoy), 0o755);
    env[pathKey] = ['.', '', cwd, cleanPath].join(delimiter);
    env.GIT_INDEX_FILE = join(cwd, 'unrelated.index');
  }
  function restore() {
    delete env.GIT_INDEX_FILE;
    env[pathKey] = cleanPath;
    rmSync(join(cwd, decoy));
  }
  const baselineIndex = read('.git/index');
  installDecoy();
  const pin = run(process.execPath, [adapter, '--plan', cli, plan]).trim();
  assert.deepEqual(read('.git/index'), baselineIndex);
  restore();
  assert.equal(pin, run(cli, ['plan', plan]).trim());
  const records = '.git/results.json';
  const args = [adapter, cli, plan, pin, records];
  // Reject invalid invocations before even opening the (as yet absent) records.
  const usage = /Usage: node check-evidence\.mjs ABSOLUTE_CLI PLAN PIN RECORDS/;
  run(process.execPath, args.with(1, './no-sheep'), 1, usage);
  run(process.execPath, [...args, 'extra'], 1, usage);
  run(process.execPath, args.slice(0, -1), 1, usage);
  const record = (source, space, quote) => ({ files: { [path]: createHash('sha256').update(source).digest('hex') },
    observations: { space, quote, tab: 'yes' } });
  const rows = [record(before, 'yes', 'no'), record(after, 'no', 'yes'),
    record(spaceOnly, 'no', 'no'), record(quoteOnly, 'yes', 'yes')];
  const json = JSON.stringify({ pin, rows });
  for (const ambiguous of [
    json.replace('{', '{"pin":"old",'),
    json.replace('"space":', '"sp\\u0061ce":"conflict","space":'),
    json.replace('"parser.rs":', '"parser.rs":null,"parser.rs":'),
  ]) {
    write(records, ambiguous);
    run(process.execPath, args, 1, /Duplicate evidence key/);
  }
  const sub = join(cwd, 'sub');
  mkdirSync(sub);
  const nested = spawnSync(process.execPath, [adapter, '--plan', join(cwd, path), join(cwd, plan)],
    { cwd: sub, env, encoding: 'utf8' });
  assert.equal(nested.status, 1);
  assert.match(nested.stderr, /Expected the repository root/);
  write(records, JSON.stringify({ pin, rows }));
  write(path, after);
  git('add', path);
  write(path, 'unstaged');
  const index = read('.git/index');
  installDecoy();
  try {
    run(process.execPath, args.with(1, join(cwd, decoy)), 1, /Expected a trusted CLI outside the repository/);
    assert.deepEqual(read('.git/index'), index);
    const preview = JSON.parse(run(process.execPath, [adapter, '--preview', cli, plan, pin], 3));
    assert.deepEqual(preview.files, [path]);
    assert.equal(preview.probes.length, 2);
    assert.deepEqual(read('.git/index'), index);
    const checked = JSON.parse(run(process.execPath, args));
    assert.equal(checked.status, 'satisfied');
    assert.ok(preview.evidenceId);
    assert.equal(checked.evidenceId, preview.evidenceId);
    assert.deepEqual(read('.git/index'), index);
  } finally {
    restore();
  }
  assert.equal(JSON.parse(run(process.execPath, args)).status, 'satisfied');
  assert.deepEqual(read('.git/index'), index);
  assert.equal(read(path).toString(), 'unstaged');
  // Each omission needs its own measurement, even when both endpoints are present.
  for (const index of [2, 3]) {
    write(records, JSON.stringify({ pin, rows: rows.filter((_, i) => i !== index) }));
    run(process.execPath, args, 1, /Missing measurements for selected snapshot/);
    const changed = structuredClone(rows);
    changed[index].observations = rows[1].observations;
    write(records, JSON.stringify({ pin, rows: changed }));
    assert.ok(JSON.parse(run(process.execPath, args, 3)).blockers.some(b => b.code === 'unjustified'));
  }
  for (const [bad, diagnostic] of [
    [{ pin, rows: rows.slice(0, 1) }, /Missing measurements for selected snapshot/],
    [{ pin, rows: [...rows, rows[1]] }, /Duplicate snapshot/],
    [{ pin: 'old', rows }, /Expected records for this plan pin/],
    [{ pin, rows: rows.with(1, record(after, false, 'yes')) }, /Invalid evidence row/],
  ]) {
    write(records, JSON.stringify(bad));
    run(process.execPath, args, 1, diagnostic);
  }
  write(records, JSON.stringify({ pin, rows: rows.with(1, record(after, 'yes', 'yes')) }));
  assert.equal(JSON.parse(run(process.execPath, args, 3)).status, 'blocked');
  write(records, JSON.stringify({ pin, rows }));
  write(path, after + '// changed after measurement\n');
  git('add', path);
  run(process.execPath, args, 1, /Missing measurements for selected snapshot/);
});

test('external evidence cannot replace a required replay with passing measurements', t => {
  const { run, git, write } = fixture(t);
  const adapter = join(import.meta.dirname, '../examples/check-evidence.mjs');
  const path = 'labels.txt', plan = '.git/plan.json', records = '.git/results.json';
  const hash = text => createHash('sha256').update(text).digest('hex');
  write(path, 'old\n');
  git('add', path);
  git('commit', '-m', 'Old label');
  write(plan, JSON.stringify({ version: 1, intent: 'Change label but preserve newline', precedent: path,
    files: [{ path, why: 'Display' }], checks: [
      { id: 'label', before: 'old', expected: 'new' }, { id: 'lf', before: 'yes', expected: 'yes' }],
    policy: { level: 4, obligations: [{ id: 'newline', claim: 'Preserve terminator', contractSha256: hash('contract') }] },
  }));
  const pin = run(cli, ['plan', plan]).trim();
  write(path, 'new\n');
  git('add', path);
  const { evidenceId } = JSON.parse(run(process.execPath, [adapter, '--preview', cli, plan, pin], 3));
  const rows = ['old','new'].map(label => ({
    files: { [path]: hash(label + '\n') }, observations: { label, lf: 'yes' },
  }));
  write(records, JSON.stringify({ pin, rows }));
  const args = [adapter, cli, plan, pin, records, '--result', '.git/review.json'];
  write('.git/review.json', JSON.stringify({ version: 1, evidenceId, outcome: 'no_findings', reviewedScope: 'labels' }));
  const missing = JSON.parse(run(process.execPath, args, 3));
  assert.equal(missing.reported, 'unproven');
  assert.equal(missing.measurements, 'passed');
  assert.deepEqual(missing.blockers, [{ code: 'formal_unproven', obligation: 'newline' }]);
  const broken = structuredClone(rows);
  broken[1].observations.lf = 'no';
  write(records, JSON.stringify({ pin, rows: broken }));
  const regression = JSON.parse(run(process.execPath, args, 3));
  assert.equal(regression.measurements, 'failed');
  assert.deepEqual(regression.blockers, [{ code: 'regression', check: 'lf' }, ...missing.blockers]);
  write(records, JSON.stringify({ pin, rows }));
  const record = { version: 1, planId: pin, evidenceId, results: [
    { id: 'newline', status: 'proved', artifactSha256: hash('synthetic proof'), replaySha256: hash('synthetic replay') },
  ] };
  const complete = [...args, '--verification', '.git/verification.json'];
  write('.git/verification.json', JSON.stringify({ ...record, results: [
    { id: 'newline', status: 'refuted', artifactSha256: hash('synthetic counterexample') },
  ] }));
  const refuted = JSON.parse(run(process.execPath, complete, 3));
  assert.equal(refuted.measurements, 'passed');
  assert.deepEqual(refuted.blockers, [{ code: 'formal_refuted', obligation: 'newline' }]);
  write('.git/verification.json', JSON.stringify(record));
  const report = JSON.parse(run(process.execPath, complete));
  assert.equal(report.status, 'satisfied');
  assert.equal(report.measurements, 'passed');
  assert.equal(report.reported, 'proved');
  run(process.execPath, [...complete, '--verification', '.git/verification.json'], 1, /Usage/);
  // Change the original handoff during the first blob read. The frozen input
  // must be used by both calls, and the changed original must prevent output.
  write('replace.mjs', `
    import cp from 'node:child_process';
    import fs from 'node:fs';
    import { resolve } from 'node:path';
    import { syncBuiltinESMExports } from 'node:module';
    const file = resolve('.git/review.json'), exec = cp.execFileSync;
    cp.execFileSync = (exe, argv, options) => {
      if (argv.includes('cat-file')) {
        const reply = JSON.parse(fs.readFileSync(file));
        fs.writeFileSync(file, JSON.stringify({ ...reply, reviewedScope: 'changed' }));
      }
      return exec(exe, argv, options);
    };
    syncBuiltinESMExports();
  `);
  assert.equal(run(process.execPath, ['--import', './replace.mjs', ...complete], 1, /Changed handoff/), '');
});

test('external evidence distinguishes absent paths from empty files across a replacement', t => {
  const { run, git, write } = fixture(t);
  const old = 'old.txt', next = 'new.txt';
  write(old, 'old');
  git('add', old);
  git('commit', '-m', 'Original file');
  const plan = '.git/plan.json', records = '.git/results.json';
  write(plan, JSON.stringify({ version: 1, intent: 'Replace the old label', precedent: old,
    files: [{ path: old, why: 'Retire old label' }, { path: next, why: 'Provide replacement' }],
    checks: [
      { id: 'old', before: 'present', expected: 'absent' },
      { id: 'new', before: 'absent', expected: 'present' },
      { id: 'encoding', before: 'ascii', expected: 'ascii' },
    ] }));
  const pin = run(cli, ['plan', plan]).trim();
  git('rm', old);
  write(next, 'new');
  git('add', next);
  const args = [join(import.meta.dirname, '../examples/check-evidence.mjs'), cli, plan, pin, records];
  const hash = text => createHash('sha256').update(text).digest('hex');
  const row = (hasOld, hasNew) => ({
    files: { [old]: hasOld ? hash('old') : null, [next]: hasNew ? hash('new') : null },
    observations: { old: hasOld ? 'present' : 'absent', new: hasNew ? 'present' : 'absent', encoding: 'ascii' },
  });
  const rows = [row(true, false), row(false, true), row(true, true), row(false, false)];
  write(records, JSON.stringify({ pin, rows }));
  assert.equal(JSON.parse(run(process.execPath, args)).status, 'satisfied');
  for (const [files, diagnostic] of [
    [{ [old]: hash(''), [next]: hash('new') }, /Missing measurements for selected snapshot/],
    [{ [next]: hash('new') }, /Missing measurements for selected snapshot/],
    [{ [old]: null, [next]: 'not-a-digest' }, /Invalid evidence row/],
  ]) {
    write(records, JSON.stringify({ pin, rows: rows.with(1, { ...rows[1], files }) }));
    run(process.execPath, args, 1, diagnostic);
  }
});
