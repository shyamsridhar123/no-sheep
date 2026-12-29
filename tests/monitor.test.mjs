import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { steps } from '../scripts/build-plan.mjs';

const program = process.platform === 'win32' ? 'codex.exe' : 'codex';
const roles = ['architecture', 'verification', 'release'];

// Run the copied script with synthetic Git blobs and no installed clients on PATH.
// Only substitute the executable; exercise real pipes, cwd, environment and exit status.
const driver = String.raw`
import cp from 'node:child_process';
import { existsSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
const spawn = cp.spawn;
cp.spawn = (exe, args, options) => {
  if (exe !== join(import.meta.dirname, '${program}')) throw Error('Unexpected client: ' + exe);
  return spawn(process.execPath, [join(import.meta.dirname, 'fake.mjs'), ...args], options);
};
cp.execFileSync = (cmd, [op, arg, ...flags]) => {
  if (cmd !== 'git') throw Error(cmd);
  if (op === 'rev-parse') return arg === 'HEAD' ? 'a'.repeat(40) : process.cwd();
  if (op === 'show' && arg.endsWith(':PILOT.md')) return 'EVALUATOR_ONLY\n## Release rubric · set before attempts\nFrozen criteria\n## More\nEVALUATOR_ONLY';
  if (op === 'ls-files' && arg === '-v' && flags.includes('-z')) {
    const flagged = process.env.FLAG === 'before' ||
      (process.env.FLAG === 'during' && existsSync(join(import.meta.dirname, 'release.json')));
    return 'H path\nS not a tag\nh neither\0' + (flagged ? 's' : 'H') + ' README.md\0';
  }
  if (op === 'status') return flags.includes('--untracked-files=normal') && flags.includes('--ignore-submodules=none') ? '' : 'unverified';
  if (op === 'ls-tree') return '100644 blob abc\tsrc/lib.rs\0' + '100644 blob def\ttests/fixture/private.rs\0';
  if (op === 'show' && arg.startsWith('a'.repeat(40) + ':')) return arg.endsWith(':README.md') ? 'Committed text\n' + 'x'.repeat(2001) : 'Source';
  throw Error(op);
};
syncBuiltinESMExports();
await import('./monitor.mjs');`;

const fake = String.raw`
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const input = readFileSync(0, 'utf8');
const role = input.match(/^You are the independent (architecture|verification|release) reviewer/)[1];
writeFileSync(join(import.meta.dirname, role + '.json'), JSON.stringify({
  args: process.argv.slice(2), cwd: process.cwd(), files: readdirSync('.'), envKeys: Object.keys(process.env), input,
}));
if (role === process.env.LEAVE) writeFileSync('client-file', 'keep');
if (role === process.env.FAIL) process.exitCode = 7;
console.log('COMPLETE\nREADME.md:1 No findings.');`;

function fixture(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'no-sheep monitor-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const cwd = join(root, 'checkout');
  const temp = join(root, 'tmp');
  mkdirSync(temp);
  mkdirSync(join(cwd, '.monitor'), { recursive: true });
  const revision = 'a'.repeat(40);
  const now = new Date().toISOString();
  const snapshot = JSON.stringify({ revision, clean: true, started: now, finished: now, status: 'passed',
    steps: steps.map(([name]) => ({ name, exit: 0 })) });
  writeFileSync(join(cwd, '.monitor/build.json'), snapshot);
  writeFileSync(join(cwd, '.monitor/private-packet'), 'PRIVATE_PAYLOAD');
  writeFileSync(join(cwd, 'README.md'), 'UNCOMMITTED_TEXT');
  writeFileSync(join(cwd, program), '');
  writeFileSync(join(root, program), '');
  writeFileSync(join(root, 'fake.mjs'), fake);
  writeFileSync(join(root, 'driver.mjs'), driver);
  for (const file of ['monitor.mjs', 'build-plan.mjs', 'checkout.mjs', 'entry.mjs']) {
    copyFileSync(new URL('../scripts/' + file, import.meta.url), join(root, file));
  }
  function run(extra = {}) {
    const env = { PATH: '.' + delimiter + root, TMP: temp, TEMP: temp, TMPDIR: temp,
      SystemRoot: process.env.SystemRoot, GIT_TRACE: cwd, Git_PRIVATE: 'PRIVATE_PAYLOAD', PWD: cwd, INIT_CWD: cwd, ...extra };
    const result = spawnSync(process.execPath, [join(root, 'driver.mjs')], { cwd, env, encoding: 'utf8', timeout: 15000 });
    assert.ifError(result.error);
    return result;
  }
  return { root, cwd, temp, revision, snapshot, run };
}

for (const fail of ['', 'verification']) {
  test(`advisory clients receive scoped stdin in separate, cleaned directories (${fail ? 'one client fails' : 'all pass'})`, t => {
    const { root, cwd, temp, revision, snapshot, run } = fixture(t);
    const result = run({ FAIL: fail });
    assert.equal(result.status, fail ? 1 : 0, result.stderr + result.stdout);
    const dirs = new Set();
    for (const role of roles) {
      const call = JSON.parse(readFileSync(join(root, `${role}.json`), 'utf8'));
      dirs.add(call.cwd);
      assert.equal(dirname(call.cwd), temp);
      assert.deepEqual(call.files, []);
      assert.deepEqual(call.envKeys.filter(key => /^git_/i.test(key)), []);
      assert.ok(!call.envKeys.includes('PWD') && !call.envKeys.includes('INIT_CWD'));
      assert.deepEqual(call.args, ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check',
        '--sandbox', 'read-only', '-c', 'approval_policy="never"', '-c', 'web_search="disabled"',
        '--disable', 'apps', '--disable', 'plugins', '--disable', 'memories', '--disable', 'multi_agent',
        '--disable', 'shell_tool', '--color', 'never', '-']);
      assert.ok(call.input.includes(snapshot));
      assert.match(call.input, /^ADR-005 supersedes only ADR-003’s release exception for experimental v0\.1\.0/m);
      assert.match(call.input, /#7 and #8 remain open for post-release research/);
      assert.doesNotMatch(call.input, /#7-#9 sign-offs|agent minutes can replace external reviews/);
      if (role === 'release') {
        assert.match(call.input, /all twelve Hold rows/);
        assert.match(call.input, /#9 after candidate review/);
        assert.match(call.input, /#12 after candidate review, #9 and #11/);
      }
      assert.match(call.input, /^Assess NS-501 through NS-516:/m);
      assert.match(call.input, /^ADR-004 permits local validation, not hosted protection\./m);
      assert.ok(call.input.includes('docs/adr/004-protected-pdd-enforcement.md:1 Source'));
      for (const path of ['docs/adr/005-experimental-release.md', 'docs/adr/006-verus-assess.md', 'scripts/release-gates.mjs',
        '.github/workflows/pages.yml', 'scripts/portable-files.mjs', 'src/content/docs/index.mdx',
        'integrations/vscode/package.json', 'integrations/vscode/README.md']) {
        assert.ok(call.input.includes(`${path}:1 Source`), path);
      }
      assert.ok(call.input.includes('scripts/entry.mjs:1 Source'));
      for (const path of ['examples/pdd.mjs', 'examples/windows-job.rs', 'scripts/build-windows-job.mjs',
        'tests/review/gate.rs', 'scripts/protect.mjs','scripts/supervise.mjs','tests/supervise.test.mjs', 'scripts/protected-git.mjs',
        'scripts/pr-proof.mjs', 'tests/pr-proof.test.mjs', 'tests/required-proof.mjs',
        'scripts/measure.mjs', 'tests/protect.test.mjs', 'tests/protected-git.test.mjs', 'tests/measure.test.mjs',
        'src/gate/demo.rs', 'src/gate/admission.rs', 'src/gate/policy.rs', 'scripts/verify-admission.mjs', 'scripts/package_editor.py',
        'integrations/vscode/extension.cjs', 'integrations/vscode/review.cjs', 'tests/editor.test.mjs']) {
        assert.equal(call.input.includes(`${path}:1 Source`), role !== 'release');
      }
      assert.ok(call.input.includes('README.md:1 Committed text\nREADME.md:2 [embedded data omitted]'));
      assert.equal(call.input.includes('src/lib.rs:1 Source'), role !== 'release');
      assert.equal(call.input.includes('docs/adr/003-experimental-agent-review.md:1 Source'), role !== 'verification');
      assert.equal(call.input.includes('PILOT.md:3 Frozen criteria'), role === 'release');
      assert.doesNotMatch(call.input, /EVALUATOR_ONLY|PRIVATE_PAYLOAD|UNCOMMITTED_TEXT|private\.rs/);
    }
    assert.equal(dirs.size, 3);
    assert.deepEqual(readdirSync(temp), []);
    const reports = join(cwd, '.monitor', revision);
    const dir = join(reports, readdirSync(reports)[0]);
    assert.equal(readFileSync(join(dir, 'build.json'), 'utf8'), snapshot);
    const report = readFileSync(join(dir, 'review.md'), 'utf8');
    assert.match(report, /Not release approval/);
    assert.equal(report.includes('verification · incomplete'), !!fail);
  });
}

test('a flagged index prevents client launch or invalidates reviews in progress', t => {
  const { root, cwd, revision, run } = fixture(t);
  const before = run({ FLAG: 'before' });
  assert.equal(before.status, 1, before.stdout);
  assert.match(before.stderr, /assume-unchanged|skip-worktree/);
  for (const role of roles) assert.ok(!existsSync(join(root, `${role}.json`)));
  const during = run({ FLAG: 'during' });
  assert.equal(during.status, 1, during.stdout);
  assert.match(during.stderr, /Stale, dirty or incomplete build/);
  assert.ok(existsSync(join(root, 'release.json')));
  assert.ok(!readdirSync(join(cwd, '.monitor', revision), { recursive: true }).some(file => file.endsWith('review.md')));
});

test('warns rather than deleting client-owned files during cleanup', t => {
  const { temp, run } = fixture(t);
  const result = run({ LEAVE: 'release' });
  assert.equal(result.status, 0, result.stderr);
  const entries = readdirSync(temp);
  assert.equal(entries.length, 1);
  const dir = join(temp, entries[0]);
  assert.ok(result.stderr.includes(dir));
  assert.equal(readFileSync(join(dir, 'client-file'), 'utf8'), 'keep');
});

test('refuses checkout-local clients, redirected temporary roots and CI before launch', t => {
  const { root, cwd, run } = fixture(t);
  const alias = join(root, 'alias');
  symlinkSync(cwd, alias, 'junction');
  for (const key of ['GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE']) {
    const result = run({ [key]: root });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(key));
    for (const role of roles) assert.ok(!existsSync(join(root, role + '.json')));
  }
  const markers = ['CI', 'GITHUB_ACTIONS', 'GITHUB_SHA', 'TF_BUILD', 'JENKINS_URL', 'GITLAB_CI', 'BUILDKITE', 'CIRCLECI'];
  for (const extra of [{ PATH: alias }, { TMP: alias, TEMP: alias, TMPDIR: alias }, ...markers.map(key => ({ [key]: '' }))]) {
    const result = run(extra);
    assert.equal(result.status, 1);
    assert.match(result.stdout + result.stderr, extra.PATH || extra.TEMP ? /outside this repository/ : /Local reviews only/);
    for (const role of roles) assert.ok(!existsSync(join(root, `${role}.json`)));
  }
});

test('refuses unexpected private fields in local evidence before launching a client', t => {
  const { cwd, root, snapshot, run } = fixture(t);
  for (const field of ['record','step']) {
    const build = JSON.parse(snapshot);
    (field === 'record' ? build : build.steps[0]).notes = 'PRIVATE_PAYLOAD';
    writeFileSync(join(cwd, '.monitor/build.json'), JSON.stringify(build));
    assert.notEqual(run().status, 0);
    for (const role of roles) assert.ok(!existsSync(join(root, `${role}.json`)));
  }
});

test('refuses a linked revision directory before writing or launching clients', t => {
  const { cwd, root, temp, revision, run } = fixture(t);
  symlinkSync(temp, join(cwd, '.monitor', revision), 'junction');
  const result = run();
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Expected unlinked evidence/);
  assert.deepEqual(readdirSync(temp), []);
  for (const role of roles) assert.ok(!existsSync(join(root, role + '.json')));
});
