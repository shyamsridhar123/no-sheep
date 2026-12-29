import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  appendFileSync, copyFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync,
  readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { prove } from '../examples/pdd.mjs';

const script = join(import.meta.dirname, '../scripts/protect.mjs');
const supervisor = join(import.meta.dirname, '../scripts/supervise.mjs');
const target = process.env.NO_SHEEP_VERIFY === '1'
  ? execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim() : '';
const binary = process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep';
const cliSource = join(import.meta.dirname, '../target', target, 'release', binary);
const compatible = { field: 'caption', keepV1: true };
const ciMarkers = ['CI', 'GITHUB_ACTIONS', 'GITHUB_SHA', 'TF_BUILD', 'JENKINS_URL', 'GITLAB_CI', 'BUILDKITE', 'CIRCLECI'];

// The same standalone reader measures both runs. Only the field mapping comes from Git.
function measure(files) {
  if (files.size !== 1) throw Error('PRIVATE unexpected selection');
  const { field, keepV1 } = JSON.parse(files.get('labels.json'));
  const read = row => row[keepV1 && row.version === 1 ? 'label' : field] ?? '';
  return { modern: read({ version: 2, caption: 'PRIVATE Recent' }), legacy: read({ version: 1, label: 'AB' }) };
}

function baseline(t, { field = 'label', requireReview, policy } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'no-sheep protect-')));
  t.after(() => {
    assert.equal(realpathSync(dir), dir);
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  const repo = join(dir, 'repo'), owner = join(dir, 'owner');
  mkdirSync(repo);
  mkdirSync(owner, { mode: 0o700 });
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:GIT_|GITHUB_)/i.test(key) && !ciMarkers.includes(key.toUpperCase())));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(dir, 'no-config'), GIT_ALLOW_PROTOCOL: '' });
  const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (path, text) => writeFileSync(join(repo, path), text);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Owner');
  git('config', 'user.email', 'owner@example.invalid');
  write('AGENTS.md', 'PRIVATE unchanged instructions\n');
  write('labels.json', JSON.stringify({ field }));
  git('add', '.');
  git('commit', '-qm', 'Read v1 labels');
  const base = git('rev-parse', 'HEAD');
  const cli = join(owner, binary), plan = join(owner, 'plan.json'), harness = join(owner, 'harness.mjs');
  copyFileSync(cliSource, cli);
  writeFileSync(harness, `export ${measure}\n`);
  writeFileSync(plan, JSON.stringify({
    version: 1, intent: 'PRIVATE: read v2 captions without dropping v1 labels.', requireReview, policy: policy?.(owner),
    precedent: 'labels.json', files: [{ path: 'labels.json', why: 'PRIVATE field mapping' }],
    checks: [
      { id: 'modern', before: '', expected: 'PRIVATE Recent' },
      { id: 'legacy', before: 'AB', expected: 'AB', counterexample: '' },
    ],
  }));

  function run(command, args, route, flags = []) {
    const program = command === 'supervise' ? [supervisor] : [script, command];
    const res = spawnSync(process.execPath, [...flags, ...program, repo, ...args], { cwd: dir, env, encoding: 'utf8' });
    assert.ifError(res.error);
    const reason = res.stdout.match(/"code"\s*:\s*"([a-z_]{1,40})"/)?.[1];
    assert.equal(res.status, route ? 3 : 0, `${command} exit status${reason ? ` (${reason})` : ''}`);
    assert.ok(!res.stderr, `${command} wrote to stderr`);
    if (command === 'freeze' && !route) {
      assert.ok(/^[0-9a-f]{64}(?:\r?\n)?$/.test(res.stdout), 'expected only a policy pin');
      assert.ok(existsSync(join(args[0], 'policy.json')));
      return res.stdout.trim();
    }
    assert.ok(!/PRIVATE|diff --git|[0-9a-f]{32}/.test(res.stdout), `${command} leaked private data`);
    let report;
    try { report = JSON.parse(res.stdout); } catch { assert.fail(`${command} did not return JSON`); }
    if (!route) {
      assert.deepEqual(report, { status: 'satisfied' });
      if (command === 'check') {
        // Only the scheduler observed the actual successful child exit and response.
        const file = join(owner, `${args.at(-1)}.job`);
        assert.ok(!existsSync(`${file}.completed`));
        renameSync(file, `${file}.completed`);
      }
      return;
    }
    const { blockers, ...summary } = report;
    assert.deepEqual(summary, { status: 'blocked', route });
    assert.ok(Array.isArray(blockers) && blockers.length === 1);
    assert.ok(typeof blockers[0].code === 'string' && blockers[0].code);
    assert.ok(Object.keys(blockers[0]).every(k => ['code', 'check', 'obligation', 'probe', 'path', 'line', 'side'].includes(k)),
      'expected only the obligation and location');
    return blockers[0];
  }
  const freeze = (store = owner, route) => run('freeze', [store, 'refs/heads/main'], route);
  return { dir, repo, owner, env, git, write, base, cli, plan, harness, run, freeze };
}

function fixture(t, options) {
  const f = baseline(t, options);
  const { repo, owner, env, git, base, cli, plan } = f;
  const localPin = execFileSync(cli, ['plan', plan], { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const local = result => prove({ cli, cwd: repo, env, plan, pin: localPin, scope: ['--base', base], result }, measure);
  const pin = f.freeze();
  git('switch', '-qc', 'proposed');
  function commit(config) {
    f.write('labels.json', JSON.stringify(config));
    git('commit', '-qam', 'Configure label reader');
  }
  commit(compatible);

  const scope = () => [owner, pin, base, git('rev-parse', 'HEAD')];
  const supervise = (route, flags) => f.run('supervise', scope(), route, flags);
  const completions = () => readdirSync(owner).filter(name => name.endsWith('.job.completed'));

  // Capture the requested identity once, even if a ref moves before confirmation.
  function job() {
    const id = randomBytes(16).toString('hex');
    const args = [...scope(), id];
    return {
      file: join(owner, `${id}.job`),
      completed: join(owner, `${id}.job.completed`),
      check: (route, flags) => f.run('check', args, route, flags),
      confirm: (route, flags) => f.run('confirm', args, route, flags),
    };
  }
  return { ...f, pin, local, commit, job, supervise, completions };
}

test('NS-513: formal results, replay and owner artifacts stay bound through confirmation', async t => {
  const store = (owner, data) => {
    const hash = createHash('sha256').update(data).digest('hex');
    writeFileSync(join(owner, 'proof-' + hash), data);
    return hash;
  };
  const { owner, job, local, supervise } = fixture(t, { policy: dir => ({ level: 4, obligations: [
    { id: 'reader', claim: 'PRIVATE legacy labels', contractSha256: store(dir, 'PRIVATE contract') },
    { id: 'PRIVATE-alt', claim: 'PRIVATE other claim', contractSha256: store(dir, 'PRIVATE other contract') },
  ] }) });
  const { planId, evidenceId } = await local();
  assert.equal(job().check('owner').code, 'missing_review');
  writeFileSync(join(owner, 'review.json'), JSON.stringify({ version: 1, evidenceId, outcome: 'no_findings',
    reviewedScope: 'PRIVATE both readers' }));
  assert.deepEqual(supervise('owner'), { code: 'formal_unproven', obligation: 0 });
  const artifactSha256 = store(owner, 'PRIVATE synthetic result');
  const replaySha256 = store(owner, 'PRIVATE synthetic replay');
  const verification = join(owner, 'verification.json');
  writeFileSync(verification, JSON.stringify({ version: 1, planId, evidenceId,
    results: [{ id: 'PRIVATE-alt', status: 'refuted', artifactSha256 }] }));
  assert.deepEqual(supervise('owner'), { code: 'formal_refuted', obligation: 1 });
  writeFileSync(verification, JSON.stringify({ version: 1, planId, evidenceId,
    results: ['reader','PRIVATE-alt'].map(id => ({ id, status: 'proved', artifactSha256, replaySha256 })) }));
  const contract = join(owner, 'proof-' + store(owner, 'PRIVATE contract'));
  for (const phase of ['check','supervise']) {
    const earlier = job();
    earlier.check();
    if (phase === 'check') rmSync(contract);
    else appendFileSync(contract, 'changed');
    if (phase === 'check') assert.equal(job().check('owner').code, 'invalid_input');
    else assert.equal(supervise('owner').code, 'changed_artifact');
    store(owner, 'PRIVATE contract');
    assert.equal(earlier.confirm('owner').code, 'superseded_job');
  }
  const current = job();
  current.check();
  current.confirm();
  appendFileSync(join(owner, 'proof-' + replaySha256), 'edited');
  assert.equal(current.confirm('owner').code, 'changed_artifact');
  store(owner, 'PRIVATE synthetic replay');
  appendFileSync(verification, '\n');
  assert.equal(current.confirm('owner').code, 'stale_job');
  rmSync(verification);
  assert.equal(current.confirm('owner').code, 'stale_job');
});

test('NS-513: match the local gate on committed v1 compatibility, surplus settings and regressions', async t => {
  const { repo, write, git, local, commit, job } = fixture(t);
  const staged = JSON.stringify({ field: 'caption' });
  write('labels.json', staged);
  git('add', 'labels.json');
  write('labels.json', 'PRIVATE not JSON');
  const needed = await local();
  assert.equal(needed.status, 'satisfied');
  assert.deepEqual(needed.probes, [{ kind: 'drop_key', file: 0, key: 'keepV1' }]);
  const accepted = job();
  accepted.check();
  write('labels.json', 'PRIVATE changed again');
  accepted.confirm();
  assert.equal(git('show', ':labels.json'), staged);
  assert.equal(readFileSync(join(repo, 'labels.json'), 'utf8'), 'PRIVATE changed again');

  // This setting shares the necessary edit's line; omitting the whole edit cannot expose it.
  commit({ ...compatible, PRIVATE_cache: false });
  const surplus = await local();
  assert.equal(surplus.status, 'blocked');
  const [{ code, probe }] = surplus.blockers;
  assert.equal(code, 'unjustified');
  assert.deepEqual(surplus.probes[probe], { kind: 'drop_key', file: 0, key: 'PRIVATE_cache' });
  assert.deepEqual(job().check('author'), { code, probe, path: 'labels.json' });

  for (const [config, code, check, index] of [
    [{ field: 'caption' }, 'regression', 'legacy', 1],
    [{ field: 'missing', keepV1: true }, 'unmet_check', 'modern', 0],
  ]) {
    commit(config);
    const report = await local();
    assert.equal(report.status, 'blocked');
    assert.deepEqual(report.blockers, [{ code, check }]);
    assert.deepEqual(job().check('author'), { code, check: index });
  }
  write('AGENTS.md', 'PRIVATE unrelated edit\n');
  commit(compatible);
  assert.equal((await local()).blockers[0].code, 'out_of_scope');
  assert.deepEqual(job().check('author'), { code: 'out_of_scope', path: 'AGENTS.md' });
});

test('NS-513: removing a redundant alias cannot round the ID it masks', t => {
  const { owner, write, git, plan, harness, freeze, run } = baseline(t);
  const before = '9007199254740992', expected = '9007199254740993';
  function commit(id, extra) {
    write('labels.json', `{"id":${id},"label":"AB"${extra}}`);
    git('commit', '-qam', 'Update label ID');
    return git('rev-parse', 'HEAD');
  }
  const base = commit(before, '');
  const spec = JSON.parse(readFileSync(plan));
  spec.checks = [{ id: 'id', before, expected }, { id: 'label', before: 'AB', expected: 'AB' }];
  writeFileSync(plan, JSON.stringify(spec));
  writeFileSync(harness, `export function measure(files) {
    const row = JSON.parse(files.get('labels.json'), (k, v, c) => k === 'id' ? BigInt(c.source) : v);
    return { id: row.alias ?? String(row.id), label: row.label };
  }`);
  const pin = freeze();
  git('switch', '-qc', 'proposed');
  const args = extra => [owner, pin, base, commit(expected, extra), randomBytes(16).toString('hex')];
  const surplus = args(`,"alias":"${expected}"`);
  assert.equal(run('check', surplus, 'author').code, 'unjustified');
  run('confirm', surplus, 'owner');
  run('check', args(''));
});

test('NS-513: an alias cannot mask a different nested value in a key-removal trial', t => {
  const { owner, write, git, harness, freeze, run } = baseline(t);
  function commit(mapping, extra = '') {
    write('labels.json', `{"mapping":{${mapping}},"label":"AB"${extra}}`);
    git('commit', '-qam', 'Configure first-match reader');
    return git('rev-parse', 'HEAD');
  }
  const base = commit('"title":""');
  // This consumer takes the first title, not the last as JSON.parse would.
  function measure(files) {
    const source = files.get('labels.json');
    const row = JSON.parse(source);
    return { modern: row.alias ?? source.match(/"title":"([^"]*)"/)[1], legacy: row.label };
  }
  writeFileSync(harness, `export ${measure}`);
  const pin = freeze();
  git('switch', '-qc', 'proposed');
  const mapping = '"title":"PRIVATE Recent","title":""';
  const head = commit(mapping, ',"alias":"PRIVATE Recent"');
  const blocked = run('supervise', [owner, pin, base, head], 'author');
  assert.deepEqual(blocked, { code: 'unjustified', probe: 0, path: 'labels.json' });
  run('supervise', [owner, pin, base, commit(mapping)]);
});

test('NS-513: the owner must resolve a wrong baseline before an author fixes the candidate', async t => {
  const { local, commit, job } = fixture(t, { field: 'missing' });
  commit({ field: 'missing', keepV1: true });
  const report = await local();
  assert.deepEqual(report.blockers, [
    { code: 'unmet_check', check: 'modern' }, { code: 'wrong_baseline', check: 'legacy' },
  ]);
  assert.deepEqual(job().check('owner'), { code: 'wrong_baseline', check: 1 });
});

test('NS-513: report a scope violation before requesting a mandatory review', t => {
  const { write, git, job } = fixture(t, { requireReview: true });
  write('AGENTS.md', 'PRIVATE unplanned change');
  git('commit', '-qam', 'Extra file');
  const issued = job();
  assert.deepEqual(issued.check('author'), { code: 'out_of_scope', path: 'AGENTS.md' });
  assert.ok(!existsSync(`${issued.file}.packet.json`));
});

test('NS-513: a question on an unplanned edit cannot request a withheld review packet', t => {
  const { owner, write, git, freeze, run } = baseline(t);
  write('sample.js', 'format(order);\n');
  git('add', 'sample.js');
  git('commit', '-qm', 'Unchanged call');
  const base = git('rev-parse', 'HEAD'), pin = freeze();
  git('switch', '-qc', 'proposed');
  write('sample.js', '// format(order);\nformat(order);\n');
  git('commit', '-qam', 'Out-of-scope NS09 comment');
  const job = randomBytes(16).toString('hex');
  const blocked = run('check', [owner, pin, base, git('rev-parse', 'HEAD'), job], 'author');
  assert.deepEqual(blocked, { code: 'out_of_scope', path: 'sample.js' });
  assert.ok(!existsSync(join(owner, `${job}.job.packet.json`)));
});

test('NS-513: refuse an owner or linked CLI inside the subject even on a clean baseline', t => {
  const { repo, owner, cli, git, freeze } = baseline(t);
  const inside = join(repo, 'owner');
  appendFileSync(join(repo, '.git/info/exclude'), '\n/owner/\n');
  cpSync(owner, inside, { recursive: true });
  assert.equal(git('status', '--porcelain'), '');
  freeze(inside, 'owner');
  assert.ok(!existsSync(join(inside, 'policy.json')));
  const alias = join(inside, `linked-${binary}`);
  linkSync(cli, alias);
  freeze(owner, 'owner');
  rmSync(alias);
  freeze();
});

test('NS-513: pin exact plan, harness and CLI bytes before any execution', t => {
  const { dir, env, cli, plan, harness, job } = fixture(t);
  for (const file of [plan, harness]) {
    const original = readFileSync(file);
    const issued = job();
    issued.check();
    appendFileSync(file, '\n'); // Same behavior, different owner input.
    issued.confirm('owner');
    job().check('owner');
    writeFileSync(file, original);
  }

  const issued = job();
  issued.check();
  const marker = join(dir, 'executed');
  const replacement = join(dir, binary);
  execFileSync('rustc', ['-', '-o', replacement], {
    cwd: dir, env: { ...env, MARKER: marker }, stdio: 'pipe',
    input: 'fn main() { std::fs::write(env!("MARKER"), b"ran").unwrap(); }',
  });
  copyFileSync(replacement, cli);
  job().check('owner');
  issued.confirm('owner');
  assert.ok(!existsSync(marker), 'modified CLI ran before rejection');
});

test('NS-513: a different commit with the same tree invalidates check and confirm at either tip', t => {
  const { git, job } = fixture(t);
  for (const branch of ['proposed', 'main']) {
    const passed = job(), stale = job();
    passed.check();
    if (branch === 'main') git('switch', '-q', 'main');
    git('commit', '-qm', 'Advance tip without changing files', '--allow-empty');
    if (branch === 'main') git('switch', '-q', 'proposed');
    passed.confirm('owner');
    stale.check('owner');
  }
});

test('NS-513: confirmation rejects missing, swapped, incomplete and altered passing jobs', t => {
  const { job } = fixture(t);
  const first = job();
  first.check();
  const receipt = readFileSync(first.completed, 'utf8');
  assert.ok(/^[0-9a-f]{64}:[0-9a-f]{64}\n$/.test(receipt), 'expected only private digests');
  first.check('owner'); // No second attempt under a reused ID.
  assert.equal(readFileSync(first.completed, 'utf8'), receipt);
  job().confirm('owner');
  const swapped = job();
  swapped.check();
  writeFileSync(swapped.completed, receipt);
  swapped.confirm('owner');
  writeFileSync(first.completed, receipt.slice(0, -8));
  first.confirm('owner');

  // Leave the identity intact but change the last digit of the measurement digest.
  const changed = job();
  changed.check();
  const record = readFileSync(changed.completed, 'utf8');
  writeFileSync(changed.completed, record.replace(/[0-9a-f](?=\s*$)/, digit => digit === '0' ? '1' : '0'));
  changed.confirm('owner');
});

test('NS-513: required review is absent, accepted, replaced by another valid decision, or removed', async t => {
  const { repo, owner, local, job, git } = fixture(t, { requireReview: true });
  git('config', 'core.abbrev', '12');
  const request = await local();
  assert.equal(request.blockers[0].code, 'missing_review');
  const pending = job();
  assert.deepEqual(pending.check('owner'), { code: 'missing_review' });
  const packet = JSON.parse(readFileSync(`${pending.file}.packet.json`));
  assert.notEqual(packet.evidenceId, request.evidenceId);
  assert.equal(packet.status, 'pending_review');
  assert.ok(packet.patch.includes('keepV1'));
  git('config', '--unset', 'core.abbrev');
  assert.equal(packet.evidenceId, (await local()).evidenceId);
  const review = join(owner, 'review.json');
  writeFileSync(review, JSON.stringify({
    version: 1, evidenceId: request.evidenceId, outcome: 'keep', behavior: 'PRIVATE stale config',
  }));
  job().check('owner');
  writeFileSync(review, JSON.stringify({
    version: 1, evidenceId: packet.evidenceId, outcome: 'ask', question: 'PRIVATE: is v1 still supported?',
  }));
  assert.deepEqual(job().check('owner'), { code: 'open_review' });
  const decide = reviewedScope => writeFileSync(review, JSON.stringify({
    version: 1, evidenceId: packet.evidenceId, outcome: 'no_findings', reviewedScope,
  }));
  decide('PRIVATE v1 and v2 reader');
  pending.confirm('owner');
  const accepted = job();
  accepted.check();
  accepted.confirm();

  const changed = job();
  changed.check();
  decide('PRIVATE revised scope for the same evidence');
  assert.equal((await local(review)).status, 'satisfied');
  changed.confirm('owner');
  const removed = job();
  removed.check();
  const delayed = duringConfirmation(repo, `fs.unlinkSync(${JSON.stringify(review)});`);
  assert.deepEqual(removed.confirm('owner', delayed), { code: 'changed_input' });
  assert.ok(!existsSync(review));
  removed.confirm('owner');
});

test('NS-514: a failed newer attempt supersedes an older job even if review bytes return', async t => {
  const { owner, local, job, supervise } = fixture(t, { requireReview: true });
  const review = join(owner, 'review.json');
  const decision = JSON.stringify({ version: 1, evidenceId: (await local()).evidenceId,
    outcome: 'no_findings', reviewedScope: 'PRIVATE: compatibility' });
  writeFileSync(review, decision);
  const previous = job();
  previous.check();
  previous.confirm();
  rmSync(review);
  assert.equal(job().check('owner').code, 'missing_review');
  writeFileSync(review, decision);
  assert.equal(previous.confirm('owner').code, 'superseded_job');
  const fresh = job();
  fresh.check();
  assert.equal(previous.confirm('owner').code, 'superseded_job');
  fresh.confirm();
  writeFileSync(review, 'x'.repeat(1024 * 1024 + 1));
  assert.equal(supervise('owner').code, 'invalid_input');
  writeFileSync(review, decision);
  assert.equal(fresh.confirm('owner').code, 'superseded_job');
});

// Inject faults from the trusted test process only, never via a runner option.
const preload = driver => ['--import', 'data:text/javascript,' + encodeURIComponent(driver)];
if (process.platform === 'win32') {
  test('NS-513: a different Windows job launcher invalidates the freeze before registration', t => {
    const { owner, supervise } = fixture(t);
    const active = join(owner, 'active-attempt');
    const previous = readFileSync(active);
    const changed = preload(`
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const read = fs.readFileSync;
      fs.readFileSync = (path, ...args) => {
        const bytes = read(path, ...args);
        if (String(path).endsWith('windows-job.exe')) bytes[0] ^= 1;
        return bytes;
      };
      syncBuiltinESMExports();`);
    assert.deepEqual(supervise('owner', changed), { code: 'changed_policy' });
    assert.deepEqual(readFileSync(active), previous);
  });
}

function duringTrial(fault, at = 1) {
  const driver = `
    import cp from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const spawn = cp.spawnSync;
    let count = 0;
    cp.spawnSync = (exe, args, opts) => {
      if (exe === process.execPath && ++count === ${at}) {
        ${fault}
      }
      return spawn(exe, args, opts);
    };
    syncBuiltinESMExports();`;
  return preload(driver);
}

function duringReceiptRead(fault) {
  return preload(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const read = fs.readFileSync;
    let count = 0;
    fs.readFileSync = (path, ...args) => {
      const bytes = read(path, ...args);
      if (String(path).includes('.job') && bytes.length) { ${fault} }
      return bytes;
    };
    syncBuiltinESMExports();`);
}

test('NS-513: a failed receipt read-back cannot leave a confirmable job', t => {
  const issued = fixture(t).job();
  issued.check('owner', duringReceiptRead(`throw Error('PRIVATE read failure')`));
  issued.confirm('owner');
});

test('NS-513: the controller deadline includes the final receipt validation', t => {
  const issued = fixture(t).job();
  issued.check();
  const delayed = duringReceiptRead(`if (++count === 3) performance.now = () => Number.MAX_SAFE_INTEGER;`);
  assert.equal(issued.confirm('owner', delayed).code, 'timeout');
});

test('NS-513: a job published after its deadline cannot pass confirmation', t => {
  const issued = fixture(t).job();
  const slowPublish = preload(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (to.endsWith('.job')) performance.now = () => Number.MAX_SAFE_INTEGER;
    };
    syncBuiltinESMExports();`);
  assert.equal(issued.check('owner', slowPublish).code, 'timeout');
  issued.confirm('owner');
});

test('NS-513: even an intact receipt cannot stand in for a completed check process', t => {
  const { owner, pin, base, repo, env, git, run } = fixture(t);
  const id = randomBytes(16).toString('hex');
  const args = [owner, pin, base, git('rev-parse', 'HEAD'), id];
  const interrupt = preload(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (to.endsWith('.job')) process.exit(7);
    };
    syncBuiltinESMExports();`);
  const child = spawnSync(process.execPath, [...interrupt, script, 'check', repo, ...args], { env });
  assert.equal(child.status, 7);
  assert.equal(child.stdout.length, 0);
  assert.equal(readFileSync(join(owner, `${id}.job`)).length, 130);
  assert.equal(run('confirm', args, 'owner').code, 'missing_job');
});

test('NS-513: confirmation checks both tips after validating the receipt', t => {
  const { repo, git, job } = fixture(t);
  const issued = job();
  issued.check();
  const next = git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'Same tree, new tip');
  for (const name of ['main', 'proposed']) {
    const ref = join(repo, '.git/refs/heads', name);
    const original = readFileSync(ref);
    const move = duringReceiptRead(`if (++count === 2) fs.writeFileSync(${JSON.stringify(ref)}, '${next}\\n');`);
    issued.confirm('owner', move);
    assert.equal(git('rev-parse', `refs/heads/${name}`), next);
    writeFileSync(ref, original);
  }
});

test('NS-513: contradicting a prior successful job is for the owner, even on the same revision', t => {
  const issued = fixture(t).job();
  issued.check();
  // Baseline and candidate still agree. Change only the actual reduction.
  for (const change of [{legacy: 'AB'}, {modern: ''}]) {
    const altered = duringTrial(`
      const run = spawn(exe, args, opts);
      const measured = Object.assign(JSON.parse(run.output[3]), ${JSON.stringify(change)});
      run.output[3] = Buffer.from(JSON.stringify(measured));
      return run;`, 3);
    assert.equal(issued.confirm('owner', altered).code, 'changed_evidence');
  }
});

test('NS-513: interruption, changed inputs and failed remeasurement cannot borrow a green job', t => {
  const { owner, job } = fixture(t);
  const inFlight = job();
  const change = file => duringTrial(`writeFileSync(${JSON.stringify(file)}, 'PRIVATE change');`);
  assert.equal(inFlight.check('owner', change(inFlight.file)).code, 'changed_job');
  inFlight.confirm('owner');
  const done = job();
  done.check();
  // Same head, policy and intact receipt; require a new successful measurement.
  const timeout = duringTrial(`return spawn(exe, ['-e', 'for (;;) {}'], {...opts, timeout: 200});`);
  assert.equal(done.confirm('owner', timeout).code, 'timeout');
  const failed = duringTrial(`const result = spawn(exe, args, opts); return { ...result, status: 7 };`);
  assert.equal(done.confirm('owner', failed).code, 'measurement_failed');
  assert.equal(done.confirm('owner', change(join(owner, 'review.json'))).code, 'changed_input');
});

test('NS-513: the author cannot supply measurements or enable the controller in CI', async t => {
  const { repo, owner, cli, git, run, env, commit, base, pin, plan, job, write } = fixture(t);
  commit({ field: 'caption' }); // lost v1
  const head = git('rev-parse', 'HEAD');
  // NS-512 cannot distinguish invented observations from measured behavior on its own.
  const localPin = JSON.parse(readFileSync(join(owner, 'policy.json'))).planId;
  const local = await prove({ cli, cwd: repo, env, scope: ['--base', base], plan, pin: localPin,
    onProof: proof => write('proof.json', JSON.stringify(proof)),
  }, files => ({ ...measure(files), legacy: 'AB' }));
  assert.equal(local.status, 'satisfied');
  const args = [owner, pin, base, head, randomBytes(16).toString('hex')];
  assert.equal(run('check', [...args, '--proof', 'proof.json'], 'owner').code, 'usage');
  assert.equal(job().check('author').code, 'regression');
  const active = join(owner, 'active-attempt');
  const previous = readFileSync(active);
  for (const marker of ciMarkers) {
    env[marker] = '';
    assert.equal(run('freeze', [owner, 'refs/heads/main'], 'owner').code, 'local_only', marker);
    assert.equal(run('check', args, 'owner').code, 'local_only', marker);
    assert.equal(run('confirm', args, 'owner').code, 'local_only', marker);
    delete env[marker];
  }
  assert.deepEqual(readFileSync(active), previous);
  assert.ok(!existsSync(join(owner, args.at(-1) + '.job')));
});

test('NS-513: a required comment needs a contextual keep and a measured alternative', t => {
  const { repo, env, git, write, owner, plan, cli, harness, freeze, run } = baseline(t);
  const path = 'sample.js', call = 'format(order);\n';
  write(path, call);
  git('add', path);
  git('commit', '-qm', 'Unchanged formatting call');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(plan, JSON.stringify({ version: 1, precedent: path, intent: 'Document the exact call.',
    files: [{ path, why: 'Extracted example' }], checks: [
      { id: 'docs', before: '', expected: call }, { id: 'statement', before: call, expected: call },
    ] }));
  writeFileSync(harness, `
    export function measure(files) {
      const text = files.get('sample.js');
      const start = text.indexOf('\\n') + 1;
      return text.startsWith('// ') ? { docs: text.slice(3, start), statement: text.slice(start) }
        : { docs: '', statement: text };
    }
    export function alternative({rule, line}, source) {
      if (rule !== 'NS09' || line !== 1) throw Error('PRIVATE');
      return source.slice(source.indexOf('\\n') + 1);
    }`);
  const pin = freeze();
  git('switch', '-qc', 'proposed');
  write(path, '// ' + call + call);
  git('commit', '-qam', 'Document the call');
  const scope = [owner, pin, base, git('rev-parse', 'HEAD')];
  const attempt = () => [...scope, randomBytes(16).toString('hex')];
  const question = run('check', attempt(), 'owner');
  assert.deepEqual(question, { code: 'unresolved_questions', path, line: 1 });
  const { evidenceId } = JSON.parse(execFileSync(cli,
    ['review', '--base', base, '--intent', 'Document the exact call.', '--json'], { cwd: repo, env, stdio: 'pipe' }));
  const decide = outcome => writeFileSync(join(owner, 'review.json'), JSON.stringify({version: 1, evidenceId, ...outcome}));
  decide({ outcome: 'no_findings', reviewedScope: 'PRIVATE generic review' });
  assert.deepEqual(run('check', attempt(), 'owner'), question);
  decide({ outcome: 'keep', behavior: 'PRIVATE the renderer extracts this example' });
  const accepted = attempt();
  run('check', accepted);
  run('confirm', accepted);
});

// Observe real controller exits in the parent, before the supervisor sees the result.
function phases(expected, afterExit = '', phase = 'check') {
  return preload(`
    import cp from 'node:child_process';
    import assert from 'node:assert/strict';
    import fs, { appendFileSync, writeFileSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const spawn = cp.spawn, seen = [], jobs = new Set();
    cp.spawn = (exe, args, opts) => {
      const child = spawn(exe, args, opts);
      if ((opts.argv0 ?? exe) === process.execPath && args[0] === ${JSON.stringify(script)}) child.once('close', status => {
        jobs.add(args.at(-1));
        seen.push([args[1], status]);
        if (args[1] === ${JSON.stringify(phase)}) {
          // A competing standalone check has its own lifetime and no supervisor control pipe.
          const check = id => cp.spawnSync(process.execPath, [args[0], 'check', ...args.slice(2, -1), id],
            { cwd: opts.cwd, env: opts.env, windowsHide: true });
          ${afterExit}
        }
      });
      return child;
    };
    syncBuiltinESMExports();
    process.on('exit', () => {
      assert.equal(jobs.size, 1);
      assert.deepEqual(seen, ${JSON.stringify(expected)});
    });`);
}

test('NS-514: each compatible run confirms its own completed job; surplus config goes to the author', t => {
  const { owner, supervise, completions, commit } = fixture(t);
  supervise(undefined, phases([['check', 0], ['confirm', 0]]));
  const saved = completions();
  assert.equal(saved.length, 1);
  const first = join(owner, saved[0]);
  const receipt = readFileSync(first);
  supervise();
  assert.equal(completions().length, 2);
  assert.ok(readFileSync(first).equals(receipt));
  commit({ ...compatible, PRIVATE_cache: false });
  assert.deepEqual(supervise('author'), { code: 'unjustified', probe: 0, path: 'labels.json' });
  assert.equal(completions().length, 2);
});

test('NS-514: the shared deadline and the outer watchdog stop children and remove only their views', async t => {
  const { dir, env, supervise, completions } = fixture(t);
  const scratch = join(dir, 'scratch');
  mkdirSync(scratch);
  mkdirSync(join(scratch, 'no-sheep-protected-sibling'));
  Object.assign(env, { TMPDIR: scratch, TMP: scratch, TEMP: scratch });
  const git = process.platform === 'win32' ? 'git.exe' : 'git';
  const path = Object.keys(env).find(k => k.toUpperCase() === 'PATH');
  const real = env[path].split(delimiter).filter(isAbsolute).map(p => join(p, git)).find(existsSync);
  // The stand-in runs as Git or, with no arguments, as a measurement worker.
  execFileSync('rustc', ['-', '-o', git], { cwd: dir, env: { ...env, REAL_GIT: real }, input: `
    use std::{env, fs, path::Path, process::{exit, Command}, thread, time::Duration};
    fn main() {
      let exe = env::current_exe().unwrap();
      let dir = exe.parent().unwrap();
      let stage = if env::args_os().len() == 1 { "trial" }
        else if Path::new("plan.json").exists() { "gate" } else { "selection" };
      if fs::read_to_string(dir.join("armed")).as_deref().ok() == Some(stage) {
        fs::write(dir.join("started"), b"1").unwrap();
        for _ in 0..600 {
          if dir.join("returned").exists() { break; }
          thread::sleep(Duration::from_millis(20));
        }
        fs::write(dir.join("survived"), b"1").unwrap();
        exit(1);
      }
      let status = Command::new(env!("REAL_GIT")).args(env::args_os().skip(1)).status().unwrap();
      exit(status.code().unwrap_or(1));
    }` });
  env[path] = dir + delimiter + env[path];
  const arm = stage => `writeFileSync(${JSON.stringify(join(dir, 'armed'))}, '${stage}');`;
  async function stall(flags, completedChecks) {
    const count = completions().length;
    const result = supervise('owner', flags);
    const left = readdirSync(scratch);
    writeFileSync(join(dir, 'returned'), '1');
    await wait(300);
    assert.deepEqual(result, { code: 'timeout' });
    assert.equal(completions().length, count + completedChecks);
    assert.ok(existsSync(join(dir, 'started')), 'the worker must be active');
    assert.ok(!existsSync(join(dir, 'survived')), 'worker continued after the supervisor returned');
    assert.deepEqual(left, ['no-sheep-protected-sibling']);
    for (const file of ['armed', 'started', 'returned']) rmSync(join(dir, file));
  }
  // Advance time after runCli checks the closing child's deadline. Leave about
  // nine seconds for confirmation so the controller reports its own timeout.
  await stall(phases([['check', 0], ['confirm', 3]],
    `${arm('gate')} queueMicrotask(() => { performance.now = () => 181_000; });`), 1);
  // Trigger the watchdog once the worker is ready, without shortening the controller clock.
  const trial = duringTrial(`return spawn(${JSON.stringify(join(dir, git))}, [], opts);`);
  for (const [action, stage] of [['confirm', 'gate'], ['check', 'selection'], ['check', 'trial']]) {
    await stall(preload(`
      import cp from 'node:child_process';
      import { existsSync, writeFileSync } from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const spawn = cp.spawn, timer = setTimeout;
      cp.spawn = (exe, args, opts) => {
        if ((opts.argv0 ?? exe) === process.execPath && args[1] === '${action}') {
          ${arm(stage)}
          args.unshift(...${JSON.stringify(stage === 'trial' ? trial : [])});
          globalThis.setTimeout = (cancel, ms) => {
            const ready = setInterval(() => {
              if (!existsSync(${JSON.stringify(join(dir, 'started'))})) return;
              clearInterval(ready);
              cancel();
            }, 20).unref();
            return timer(cancel, ms);
          };
        }
        return spawn(exe, args, opts);
      };
      syncBuiltinESMExports();`), action === 'check' ? 0 : 1);
  }
});

test('NS-514: do not start confirmation with only cleanup time left', t => {
  const { supervise, completions } = fixture(t);
  const late = phases([['check', 0]], 'queueMicrotask(() => { performance.now = () => 189_000; });');
  assert.deepEqual(supervise('owner', late), { code: 'timeout' });
  assert.equal(completions().length, 1);
});

test('NS-514: mandatory review must match through the final confirmation sample', t => {
  const { repo, owner, supervise, completions } = fixture(t, { requireReview: true });
  assert.deepEqual(supervise('owner', phases([['check', 3]])), { code: 'missing_review' });
  assert.equal(completions().length, 0);
  const packet = readdirSync(owner).find(name => name.endsWith('.job.packet.json'));
  const { evidenceId } = JSON.parse(readFileSync(join(owner, packet)));
  const review = join(owner, 'review.json');
  const decide = outcome => writeFileSync(review, JSON.stringify({ version: 1, evidenceId, ...outcome }));
  decide({ outcome: 'ask', question: 'PRIVATE: is v1 still supported?' });
  assert.deepEqual(supervise('owner'), { code: 'open_review' });
  decide({ outcome: 'no_findings', reviewedScope: 'PRIVATE v1 and v2' });
  // Still a valid decision for the same packet, but not the bytes checked.
  const changed = phases([['check', 0]], `appendFileSync(${JSON.stringify(review)}, '\\n');`);
  assert.deepEqual(supervise('owner', changed), { code: 'changed_input' });
  assert.equal(completions().length, 0);
  supervise();
  assert.equal(completions().length, 1);
  const withdraw = duringHeadRead(repo, `fs.unlinkSync(${JSON.stringify(review)});`);
  const delayed = phases([['check', 0], ['confirm', 0]], withdraw, 'confirm');
  assert.deepEqual(supervise('owner', delayed), { code: 'changed_input' });
  assert.ok(!existsSync(review));
  assert.equal(completions().length, 2); // successful checks, not two successful confirmations
});

test('NS-514: a new head with the same tree after check stops the owner before completion', t => {
  const { repo, git, supervise, completions } = fixture(t);
  const next = git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'Same tree, new tip');
  const ref = join(repo, '.git/refs/heads/proposed');
  supervise('owner', phases([['check', 0]], `writeFileSync(${JSON.stringify(ref)}, '${next}\\n');`));
  assert.equal(git('rev-parse', 'HEAD'), next);
  assert.equal(completions().length, 0);
});

test('NS-514: a delayed confirmation cannot overtake a newer registration on the same head', t => {
  const { owner, supervise, completions } = fixture(t);
  // Let a second real check finish before the first supervisor receives its confirmation.
  const newer = randomBytes(16).toString('hex');
  const delayed = phases([['check', 0], ['confirm', 0]], `assert.equal(check('${newer}').status, 0);`, 'confirm');
  assert.equal(supervise('owner', delayed).code, 'superseded_job');
  assert.equal(completions().length, 1); // past evidence, not a current pass
  assert.ok(existsSync(join(owner, `${newer}.job`)));
  const marker = join(owner, 'active-attempt');
  writeFileSync(marker, 'PRIVATE not a job');
  assert.equal(supervise('owner').code, 'invalid_job');
  assert.equal(readFileSync(marker, 'utf8'), 'PRIVATE not a job');
  rmSync(marker);
  supervise('owner');
  assert.ok(!existsSync(marker));
});

test('NS-514: a newer check supersedes an author obligation before delivery', t => {
  const { owner, supervise, commit, completions } = fixture(t);
  commit({ ...compatible, PRIVATE_cache: false });
  const newer = randomBytes(16).toString('hex');
  const delayed = phases([['check', 3]], `assert.equal(check('${newer}').status, 3);`);
  assert.deepEqual(supervise('owner', delayed), { code: 'superseded_job' });
  assert.ok(existsSync(join(owner, `${newer}.job`)));
  assert.equal(completions().length, 0);
});

test('NS-514: a review arriving after check or during the last tip read invalidates the request', t => {
  const { repo, owner, supervise, completions } = fixture(t, { requireReview: true });
  const review = join(owner, 'review.json');
  const decide = `writeFileSync(${JSON.stringify(review)}, 'PRIVATE decision');`;
  for (const arrival of [decide, duringHeadRead(repo, decide)]) {
    assert.deepEqual(supervise('owner', phases([['check', 3]], arrival)), { code: 'changed_input' });
    assert.ok(existsSync(review));
    rmSync(review);
  }
  assert.equal(completions().length, 0);
});

function duringHeadRead(repo, fault) {
  return `
    const readHead = fs.readFileSync;
    fs.readFileSync = (path, ...args) => {
      const bytes = readHead(path, ...args);
      if (path === ${JSON.stringify(join(realpathSync.native(repo), '.git/HEAD'))}) {
        ${fault}
      }
      return bytes;
    };
    syncBuiltinESMExports();`;
}

function duringConfirmation(repo, fault) {
  // Arm only after confirm has compared the new proof with its completed job.
  return duringReceiptRead(`if (++count === 2) { ${duringHeadRead(repo, fault)} }`);
}

test('NS-514: registration during the final tip sample supersedes a delayed pass', t => {
  const { repo, owner, pin, supervise } = fixture(t);
  const marker = join(owner, 'active-attempt');
  const next = `${pin}:${randomBytes(16).toString('hex')}\n`;
  const register = duringHeadRead(repo, `writeFileSync(${JSON.stringify(marker)}, ${JSON.stringify(next)});`);
  const delayed = phases([['check', 0], ['confirm', 0]], register, 'confirm');
  assert.equal(supervise('owner', delayed).code, 'superseded_job');
  assert.equal(readFileSync(marker, 'utf8'), next);
});

test('NS-513: a plan change during the final tip sample invalidates confirmation', t => {
  const { repo, plan, job } = fixture(t);
  const issued = job();
  issued.check();
  const delayed = duringConfirmation(repo, `fs.appendFileSync(${JSON.stringify(plan)}, '\\n');`);
  assert.deepEqual(issued.confirm('owner', delayed), { code: 'changed_input' });
  assert.ok(readFileSync(plan, 'utf8').endsWith('\n'));
});

test('NS-513: confirmation rejects a substituted receipt during the final tip sample', t => {
  const { repo, job } = fixture(t);
  const issued = job();
  issued.check();
  const original = readFileSync(issued.completed, 'utf8');
  const other = original.replace(/[0-9a-f](?=\n$)/, digit => digit === '0' ? '1' : '0');
  const delayed = duringConfirmation(repo,
    `fs.writeFileSync(${JSON.stringify(issued.completed)}, ${JSON.stringify(other)});`);
  assert.deepEqual(issued.confirm('owner', delayed), { code: 'changed_job' });
  assert.ok(readFileSync(issued.completed, 'utf8') === other && other !== original);
});

test('NS-514: the supervisor rejects a receipt removed during the final tip sample', t => {
  const { repo, owner, supervise, completions } = fixture(t);
  const delayed = phases([['check', 0], ['confirm', 0]], `
    const saved = ${JSON.stringify(owner)} + '/' + args.at(-1) + '.job.completed';
    ${duringHeadRead(repo, 'fs.unlinkSync(saved);')}`, 'confirm');
  assert.deepEqual(supervise('owner', delayed), { code: 'changed_job' });
  assert.equal(completions().length, 0);
});

for (const name of ['policy.json', 'harness.mjs']) {
  test(`NS-514: ${name} must still match after the final tip sample`, t => {
    const { repo, owner, supervise } = fixture(t);
    const file = join(owner, name);
    const original = readFileSync(file, 'utf8');
    const change = duringHeadRead(repo, `appendFileSync(${JSON.stringify(file)}, '\\n');`);
    const delayed = phases([['check', 0], ['confirm', 0]], change, 'confirm');
    assert.deepEqual(supervise('owner', delayed), { code: 'changed_input' });
    assert.equal(readFileSync(file, 'utf8'), original + '\n');
  });
}
