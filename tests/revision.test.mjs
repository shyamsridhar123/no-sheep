import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, linkSync, mkdtempSync, renameSync, symlinkSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const unusual = process.platform === 'win32' ? '-S café [input]' : '-S café\nS other\th input';

function verify(t, steps, { dirty = false, actions = false, untracked = false } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep verify-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_|^GITHUB_(SHA|ACTIONS)$/i.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.git/no-config') });
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  // Only the copied runner sees this plan; never invoke the real verification pipeline.
  for (const file of ['verify.mjs', 'checkout.mjs']) {
    copyFileSync(new URL('../scripts/' + file, import.meta.url), join(cwd, file));
  }
  writeFileSync(join(cwd, 'build-plan.mjs'), `export const steps = ${JSON.stringify(steps)};\n`);
  writeFileSync(join(cwd, '.gitignore'), '/.monitor/\n');
  writeFileSync(join(cwd, 'input'), 'original');
  writeFileSync(join(cwd, unusual), 'original');
  git('add', '.');
  const commit = (...args) => git('-c', 'user.name=Verifier', '-c', 'user.email=verify@example.invalid', 'commit', ...args);
  commit('-qm', 'Fixture');
  commit('--allow-empty', '-qm', 'Same tree, different revision');
  const revision = git('rev-parse', 'HEAD');
  git('config','status.showUntrackedFiles','no');
  if (untracked) writeFileSync(join(cwd, 'extra.rs'), 'new');
  if (dirty) writeFileSync(join(cwd, 'input'), 'local edit');
  if (actions) Object.assign(env, { GITHUB_ACTIONS: 'true', GITHUB_SHA: revision,
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'color.ui', GIT_CONFIG_VALUE_0: 'never' });
  const result = spawnSync(process.execPath, ['verify.mjs'], { cwd, env, encoding: 'utf8' });
  assert.ifError(result.error);
  const build = JSON.parse(readFileSync(join(cwd, '.monitor/build.json'), 'utf8'));
  assert.equal(build.revision, revision);
  assert.equal(build.clean, !dirty && !untracked);
  assert.ok(Number.isFinite(Date.parse(build.finished)));
  return { result, build, cwd, env };
}

const unchanged = ['Unchanged', 'git', 'status', '--porcelain'];
const switchHead = ['HEAD change', 'git', 'switch', '--detach', 'HEAD^'];
const restoreHead = ['Restore', 'git', 'switch', 'main'];
const changeInput = "require('node:fs').writeFileSync('input', 'changed')";
const edit = ['tracked edit', process.execPath, '-e', changeInput];
const restoreFile = ['Restore', 'git', 'restore', 'input'];

for (const flag of ['assume-unchanged', 'skip-worktree']) {
  test(`verification refuses a tracked edit hidden by ${flag} before running any steps`, t => {
    const { cwd, env, build } = verify(t, [unchanged]);
    const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' });
    git('update-index', `--${flag}`, '--', unusual);
    writeFileSync(join(cwd, unusual), 'hidden edit');
    assert.equal(git('status', '--porcelain'), '');
    const result = spawnSync(process.execPath, ['verify.mjs'], { cwd, env, encoding: 'utf8' });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, new RegExp(flag));
    assert.doesNotMatch(result.stdout, /Unchanged/);
    assert.deepEqual(JSON.parse(readFileSync(join(cwd, '.monitor/build.json'))), build);
    assert.equal(readFileSync(join(cwd, unusual), 'utf8'), 'hidden edit');
    assert.equal(git('status', '--porcelain'), '');
  });

  test(`setting ${flag} alone invalidates clean and dirty verification before the next step`, t => {
    const change = ['Flag', 'git', 'update-index', `--${flag}`, '--', unusual];
    for (const dirty of [false, true]) {
      const { result, build } = verify(t, [change, unchanged], { dirty, actions: !dirty });
      assert.equal(result.status, 1, result.stdout);
      assert.equal(build.status, 'invalidated');
      assert.deepEqual(build.steps.map(s => [s.name, s.exit]), [['Flag', 0]]);
    }
  });
}

for (const [change, restore] of [[switchHead, restoreHead], [edit, restoreFile]]) {
  test(`verification stops on a ${change[0]} before another successful step can restore the checkout`, t => {
    const { result, build } = verify(t, [unchanged, change, restore], { actions: true });
    assert.equal(result.status, 1, JSON.stringify(build));
    assert.match(result.stderr, /Checkout changed during verification/);
    assert.doesNotMatch(result.stdout, /Restore/);
    assert.equal(build.status, 'invalidated');
    assert.deepEqual(build.steps.map(s => [s.name, s.exit]), [['Unchanged', 0], [change[0], 0]]);
    assert.ok(build.steps.every(s => Number.isFinite(s.ms)));
  });
}

test('an unchanged event checkout passes every step', t => {
  const { result, build } = verify(t, [unchanged], { actions: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(build.status, 'passed');
  assert.deepEqual(build.steps.map(s => [s.name, s.exit]), [['Unchanged', 0]]);
});

test('dirty local verification can pass but still stops on a revision change', t => {
  const local = verify(t, [unchanged], { dirty: true });
  assert.equal(local.result.status, 0, local.result.stderr);
  assert.equal(local.build.status, 'passed');
  assert.match(local.result.stdout, /working tree only/);
  const drift = verify(t, [switchHead, restoreHead], { dirty: true });
  assert.equal(drift.result.status, 1, JSON.stringify(drift.build));
  assert.equal(drift.build.status, 'invalidated');
  assert.equal(drift.build.steps.length, 1);
});

test('a failed step on an unchanged checkout retains its exit and stops the plan', t => {
  const { result, build } = verify(t, [['Broken', process.execPath, '-e', 'process.exit(7)'], unchanged]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Broken failed/);
  assert.equal(build.status, 'failed');
  assert.deepEqual(build.steps.map(s => [s.name, s.exit]), [['Broken', 7]]);
});

test('drift at the final step invalidates evidence without dropping a failing exit', t => {
  const { result, build } = verify(t, [['Broken', process.execPath, '-e', changeInput + '; process.exit(7)']]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Checkout changed during verification/);
  assert.equal(build.status, 'invalidated');
  assert.deepEqual(build.steps.map(s => [s.name, s.exit]), [['Broken', 7]]);
});

test('a clean second checkout cannot lend its revision to a dirty build', t => {
  const local = verify(t, [unchanged], { dirty: true });
  const other = verify(t, [unchanged, unchanged]);
  assert.notEqual(local.build.revision, other.build.revision);
  const env = { ...local.env, GIT_DIR: join(other.cwd, '.git'), GIT_WORK_TREE: other.cwd,
    GITHUB_ACTIONS: 'true', GITHUB_SHA: other.build.revision };
  const run = spawnSync(process.execPath, ['verify.mjs'], { cwd: local.cwd, env, encoding: 'utf8' });
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stderr, /GIT_DIR|GIT_WORK_TREE/);
  assert.doesNotMatch(run.stdout, /Unchanged/);
  assert.deepEqual(JSON.parse(readFileSync(join(local.cwd, '.monitor/build.json'))), local.build);
});

test('Git display preferences cannot hide untracked build inputs', t => {
  const before = verify(t, [unchanged], { actions: true, untracked: true });
  assert.equal(before.build.status, 'failed');
  assert.equal(before.build.steps.length, 0);
  const write = ['New input', process.execPath, '-e', "require('node:fs').writeFileSync('extra.rs','new')"];
  const during = verify(t, [write, unchanged], { actions: true });
  assert.equal(during.build.status, 'invalidated');
  assert.equal(during.build.steps.length, 1);
});

for (const target of ['directory', 'file']) {
  test(`verification refuses a linked evidence ${target} without touching the original`, t => {
    const { cwd, env } = verify(t, [unchanged]);
    const dir = join(cwd, '.monitor');
    const file = join(dir, 'build.json');
    const original = join(cwd, '.git', 'saved');
    if (target === 'directory') {
      renameSync(dir, original);
      symlinkSync(original, dir, 'junction');
    } else {
      renameSync(file, original);
      linkSync(original, file);
    }
    const before = readFileSync(file);
    const result = spawnSync(process.execPath, ['verify.mjs'], { cwd, env, encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Expected unlinked evidence/);
    assert.deepEqual(readFileSync(file), before);
  });
}
