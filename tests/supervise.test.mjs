import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMain } from '../scripts/entry.mjs';
import { completed, outcome } from '../scripts/supervise.mjs';

const pass = { status: 0, signal: null, stdout: Buffer.from('{"status":"satisfied"}\n'), stderr: Buffer.alloc(0) };
const fail = { status: 'blocked', route: 'author', blockers: [{ code: 'unjustified', probe: 1, path: 'labels.json' }] };

test('NS-514: only exact output and a clean exit can complete a phase', () => {
  assert.deepEqual(outcome(pass), { status: 'satisfied' });
  assert.deepEqual(outcome({ ...pass, error: { code: 'ETIMEDOUT' } }),
    { status: 'blocked', route: 'owner', blockers: [{ code: 'timeout' }] });
  const blocked = { status: 3, stdout: Buffer.from(JSON.stringify(fail) + '\n') };
  assert.deepEqual(outcome({ ...pass, ...blocked }), fail);
  for (const change of [{ status: 1 }, { status: 3 }, { signal: 'SIGTERM' }, { error: Error('PRIVATE') },
    { stderr: Buffer.from('PRIVATE') }, { stdout: blocked.stdout },
    { ...blocked, stdout: Buffer.from(JSON.stringify({ ...fail, other: 'PRIVATE' })) },
    ...['', '{', '{}', '{"status":"satisfied"}', '{"status":"satisfied","other":true}\n',
      '{"status":"blocked","status":"satisfied"}\n', pass.stdout + 'extra\n'].map(s => ({ stdout: Buffer.from(s) }))]) {
    const result = outcome({ ...pass, ...change });
    assert.deepEqual(result, { status: 'blocked', route: 'owner', blockers: [{ code: 'inconclusive' }] });
  }
});

test('NS-514: formal obligation indices must be integers from 0 through 15', () => {
  const invalid = { status: 'blocked', route: 'owner', blockers: [{ code: 'inconclusive' }] };
  for (const code of ['formal_unproven', 'formal_refuted']) {
    for (const obligation of [0, 15, 16, -1, 1.5, '0', null, false]) {
      const report = { status: 'blocked', route: 'owner', blockers: [{ code, obligation }] };
      const stdout = Buffer.from(JSON.stringify(report) + '\n');
      const expected = obligation === 0 || obligation === 15 ? report : invalid;
      assert.deepEqual(outcome({ ...pass, status: 3, stdout }), expected, JSON.stringify({ code, obligation }));
    }
  }
});

test('NS-514: completion never replaces an existing job or accepts malformed or linked records', t => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'no-sheep-receipt-')));
  t.after(() => {
    assert.equal(realpathSync.native(dir), dir);
    rmSync(dir, { recursive: true, force: true });
  });
  const file = join(dir, 'test.job'), saved = `${file}.completed`;
  const bytes = `${'a'.repeat(64)}:${'b'.repeat(64)}\n`;
  assert.throws(() => completed(file));
  for (const invalid of ['', bytes.slice(0, 64), bytes.slice(0, -1), 'x'.repeat(130), bytes + 'x', bytes.repeat(64)]) {
    writeFileSync(file, invalid);
    assert.throws(() => completed(file));
    assert.deepEqual(readdirSync(dir), ['test.job']);
  }
  writeFileSync(file, bytes);
  const alias = join(dir, 'alias');
  linkSync(file, alias);
  assert.throws(() => completed(file));
  rmSync(alias);
  completed(file);
  assert.deepEqual(readdirSync(dir), ['test.job.completed']);
  writeFileSync(file, bytes.replace('a', 'f'));
  assert.throws(() => completed(file));
  assert.equal(readFileSync(saved, 'utf8'), bytes);
});

test('NS-514: distinguish commands from imports even without import.meta.main', t => {
  const { filename } = import.meta;
  assert.equal(isMain({ filename }), true);
  assert.equal(isMain({ filename: join(import.meta.dirname, '../scripts/protect.mjs') }), false);
  assert.equal(isMain({ filename, main: false }), false);

  // The first argument to an expression can be the exact path being imported.
  const original = process.execArgv;
  t.after(() => { process.execArgv = original; });
  const expr = 'import(process.argv[1])';
  for (const flags of [['-e', expr], ['--eval', expr], ['--eval=' + expr], ['-pe', expr],
    ['-p', expr], ['--print', expr], ['--print=true', expr]]) {
    process.execArgv = ['--no-warnings', ...flags];
    assert.equal(isMain({ filename }), false, flags[0]);
    assert.equal(isMain({ filename, main: true }), true);
  }
  // Both `node -p -- file.mjs` and a flag-looking option value can launch a file.
  for (const flags of [['-p'], ['--print', '--no-warnings'], ['--title=--eval']]) {
    process.execArgv = flags;
    assert.equal(isMain({ filename }), true, flags.join(' '));
  }
});

test('NS-514: CI markers and extra arguments cannot start a local scheduler', () => {
  const script = join(import.meta.dirname, '../scripts/supervise.mjs');
  function expectBlocked(markers, argumentCount, code) {
    const env = { PATH: process.env.PATH, ...markers };
    const result = spawnSync(process.execPath, [script, ...Array(argumentCount).fill('PRIVATE')], { env, encoding: 'utf8' });
    assert.equal(result.status, 3);
    assert.equal(result.stderr, '');
    assert.deepEqual(JSON.parse(result.stdout), { status: 'blocked', route: 'owner', blockers: [{ code }] },
      JSON.stringify(markers));
  }
  for (const marker of ['CI', 'GITHUB_ACTIONS', 'GITHUB_SHA', 'TF_BUILD', 'JENKINS_URL', 'GITLAB_CI', 'BUILDKITE', 'CIRCLECI']) {
    expectBlocked({ [marker]: '' }, 5, 'local_only');
    expectBlocked({ [marker]: '1' }, 5, 'local_only');
  }
  expectBlocked({}, 6, 'usage');
});
