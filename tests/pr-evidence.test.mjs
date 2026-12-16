import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const script = join(root, 'scripts/pr-evidence.mjs');
const target = process.env.NO_SHEEP_VERIFY === '1'
  ? execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim() : '';
const cli = join(root, 'target', target, 'release', process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep');

// Intercept only the two review calls. The independent Git commands always run for real.
const driver = `
import cp from 'node:child_process';
import { readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
const spawn = cp.spawnSync;
const fixture = JSON.parse(readFileSync(0));
cp.spawnSync = (cmd, args, options) => {
  if (cmd === 'git') return spawn(cmd, args, options);
  const pr = isDeepStrictEqual(args, ['review', '--pr-event', 'event.json', '--json']);
  if (!pr && !isDeepStrictEqual(args, ['review', '--base', fixture.base, '--json'])) throw Error('Unexpected command');
  if (!fixture.local) return spawn(${JSON.stringify(cli)}, args, options);
  return {status: fixture.exit ?? 0, stdout: Buffer.from(pr ? fixture.pr : fixture.local), stderr: Buffer.from('PRIVATE')};
};
syncBuiltinESMExports();
`;

function repo(t, format = 'sha1', differentCatalog = false) {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep pr-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: '',
    GIT_CONFIG_GLOBAL: join(cwd, '.git/no-config'), GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: 'event.json' });
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (file, text) => writeFileSync(join(cwd, file), text);
  git('init', '-q', '-b', 'main', '--object-format=' + format);
  git('config', 'user.name', 'Reviewer');
  git('config', 'user.email', 'review@example.invalid');
  mkdirSync(join(cwd, 'src'));
  const catalog = readFileSync(join(root, 'anti-slop-catalog.json'));
  write('anti-slop-catalog.json', differentCatalog ? Buffer.concat([catalog, Buffer.from(' ')]) : catalog);
  write('AGENTS.md', 'PRIVATE instructions\n');
  write('src/CLAUDE.md', 'module\n');
  write('src/order.js', 'save(order);\n');
  const old = process.platform === 'win32' ? 'old file' : 'old\nfile\t';
  write(old, 'before\n');
  git('add', '.');
  git('commit', '-qm', 'shared');
  const fork = git('rev-parse', 'HEAD');
  git('branch', 'topic');
  write('upstream', 'base only\n');
  git('add', '.');
  git('commit', '-qm', 'upstream');
  const base = git('rev-parse', 'HEAD');
  git('switch', 'topic');
  git('rm', old);
  write('src/order.js', '// save(order);\nsave(order);\n// PRIVATE\n');
  git('commit', '-qam', 'topic');
  const head = git('rev-parse', 'HEAD');
  write('AGENTS.md', 'dirty\n');
  write('src/order.js', 'dirty\n');
  git('add', '.');
  if (differentCatalog) write('anti-slop-catalog.json', catalog);
  write('driver.mjs', driver);
  const event = { number: 17, pull_request: { base: { sha: base }, head: { sha: head } } };
  function run(outputs, payload = event) {
    write('event.json', JSON.stringify(payload));
    const input = JSON.stringify({ base: payload.pull_request?.base?.sha, ...outputs });
    const result = spawnSync(process.execPath, ['--import', './driver.mjs', script], { cwd, env, input, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.ok(!/PRIVATE|order\.js|diff --git/.test(result.stdout + result.stderr), 'leaked packet data');
    return result;
  }
  function reject(label, data, payload) {
    const result = run(data, payload);
    assert.equal(result.status, 1, label);
    assert.ok(!result.stdout && result.stderr.length > 0, label);
  }
  function local(sha) {
    const result = spawnSync(cli, ['review', '--base', sha, '--json'], { cwd, env });
    assert.equal(result.status, 0, 'expected local packet');
    try { return JSON.parse(result.stdout); } catch { assert.fail('malformed local packet'); }
  }
  // Edited fixtures use nonnumeric BMP keys. Sort added fields, then let Git hash the bytes.
  function rehash({ evidenceId, ...body }) {
    const input = JSON.stringify(body, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v);
    const id = execFileSync('git', ['hash-object', '--stdin'], { cwd, env, input, encoding: 'utf8' }).trim();
    return { ...body, evidenceId: id };
  }
  return { git, write, base, fork, head, event, run, reject, local, rehash, cwd, env };
}

function outputs(local, pr = { ...local, pullRequest: 17 }) {
  return { local: JSON.stringify(local), pr: JSON.stringify(pr) };
}

test('NS-507 accepts real PR and base packets at a fork, not the dirty index or upstream tip', t => {
  const { base, head, run, event, git, local, reject, rehash } = repo(t, 'sha256');
  const result = run();
  assert.equal(result.status, 0);
  assert.equal(result.stdout, `PR #17 ${base} ... ${head}: 2 files, 1 questions. pending_review; not approval.\n`);
  event.pull_request.base.sha = head;
  const empty = run();
  assert.equal(empty.status, 0);
  assert.equal(empty.stdout, `PR #17 ${head} ... ${head}: 0 files, 0 questions. no_changes; not approval.\n`);

  // Make even Git's default choice look plausible: only --all exposes the second base.
  const merge = (a, b) => git('commit-tree', 'HEAD^{tree}', '-p', a, '-p', b, '-m', 'merge');
  const left = merge(base, head), right = merge(head, base);
  git('switch', '--detach', right);
  assert.equal(git('merge-base', '--all', left, right).split('\n').length, 2);
  const chosen = local(git('merge-base', left, right));
  reject('ambiguous merge base', outputs(rehash({ ...chosen, baseTip: left })),
    { number: 17, pull_request: { base: { sha: left }, head: { sha: right } } });
});

test('NS-507 accepts real evidence with numeric and Unicode path keys in Rust order', t => {
  const { write, git, event, run } = repo(t);
  const names = ['10', '2', '\ue000', '\u{10000}'];
  for (const name of names) write(name, 'text\n');
  git('add', ...names);
  git('commit', '-qm', 'path ordering', '--', ...names);
  event.pull_request.head.sha = git('rev-parse', 'HEAD');
  assert.equal(run().status, 0);
});

test('NS-507 rejects plausible but incorrect IDs shared by both packets', async t => {
  const { base, head, local, rehash, reject } = repo(t);
  const packet = local(base);
  assert.equal(rehash(packet).evidenceId, packet.evidenceId);
  await t.test('wrong evidence ID', () => reject('evidence', outputs({ ...packet, evidenceId: head })));
  await t.test('wrong catalog ID with matching evidence ID', () =>
    reject('catalog', outputs(rehash({ ...packet, catalogId: head }))));
});

test('NS-507 requires additions at the claimed path and line in matching packets', async t => {
  const { base, git, write, event, local, run, reject, rehash } = repo(t);
  const path = 'src/caf\u00e9 file.js';
  write(path, '++ PRIVATE');
  git('add', path);
  git('commit', '-qm', 'quoted path', '--', path);
  event.pull_request.head.sha = git('rev-parse', 'HEAD');
  const packet = local(base);
  assert.ok(packet.patch.includes('diff --git "a/src/'));
  const [question] = packet.questions;
  const at = change => outputs(rehash({ ...packet, questions: [question, { ...question, ...change }] }));
  assert.equal(run(at({ path, line: 1 })).status, 0); // +++ inside a hunk is content.
  for (const [label, change] of [
    ['out of range', { line: 4 }],
    ['unchanged', { line: 2 }],
    ['deleted-only', { path: packet.files[0], line: 1 }],
  ]) await t.test(label, () => reject(label, at(change)));
});

test('NS-507 checks matching packets independently and keeps failures private', t => {
  const { local, git, write, base, fork, head, run, reject, event, rehash } = repo(t);
  const packet = local(base);
  assert.equal(packet.questions.length, 1);
  const good = outputs(packet);
  assert.equal(run(good).status, 0);
  for (const field of Object.keys(packet)) {
    const incomplete = { ...packet };
    delete incomplete[field];
    reject('missing ' + field, outputs(field === 'evidenceId' ? incomplete : rehash(incomplete)));
  }
  reject('invalid evidenceId', outputs({ ...packet, evidenceId: true }));
  for (const changes of [
    { from: base }, { baseTip: fork }, { to: base }, { patch: packet.patch.slice(0, -1) },
    { patch: packet.patch.replace('PRIVATE', 'altered') },
    { files: ['src/order.js'], instructions: { 'src/order.js': packet.instructions['src/order.js'] } },
    { instructions: { ...packet.instructions, 'src/order.js': ['AGENTS.md'] },
      instructionBlobs: { 'AGENTS.md': packet.instructionBlobs['AGENTS.md'] } },
    { instructionBlobs: { ...packet.instructionBlobs, 'AGENTS.md': head } },
    { instructions: { ...packet.instructions, 'src/order.js': ['src/CLAUDE.md', 'AGENTS.md'] } },
    { files: [], patch: '', instructions: {}, instructionBlobs: {}, questions: [], handoff: null, status: 'no_changes' },
    { catalogId: 'short' }, { status: 'keep' }, { version: 2 }, { scope: 'staged' },
    { intent: 'guessed' }, { indexFingerprint: base }, { handoff: ' ' }, { questions: [null] },
    ...[{ rule: 'NS99' }, { line: 0 }, { path: 'upstream' }, { check: '' }, { observed: 'passed' }]
      .map(change => ({ questions: [{ ...packet.questions[0], ...change }] })),
  ]) reject('invalid ' + Object.keys(changes).join(', '), outputs(rehash({ ...packet, ...changes })));
  reject('failed command', { ...good, exit: 1 });
  reject('malformed PR output', { ...good, pr: '{PRIVATE' });
  reject('non-object PR output', { ...good, pr: 'null' });
  reject('malformed local output', { ...good, local: '{PRIVATE' });
  reject('missing PR label', outputs(packet, packet));
  reject('wrong PR number', outputs(packet, { ...packet, pullRequest: 18 }));
  reject('local differs', { ...good, local: JSON.stringify(rehash({ ...packet, questions: [] })) });
  reject('malformed event', good, { number: 'PRIVATE' });
  reject('unsafe event number', outputs(packet, { ...packet, pullRequest: 'PRIVATE' }), { ...event, number: 'PRIVATE' });
  git('commit', '-qm', 'advance checkout');
  reject('stale checkout', good);
  git('switch', '--detach', head);
  assert.equal(run(good).status, 0);
  write('.git/shallow', fork + '\n');
  reject('shallow even with a known merge base', good);
});

test('NS-507 ignores an unrelated non-UTF-8 path in a committed tree', t => {
  const { git, cwd, env, run, local } = repo(t);
  // Git accepts paths outside UTF-8 even on hosts that cannot check them out.
  // Put one in a shared tree, never in the index or on disk.
  const unrelated = Buffer.concat([
    Buffer.from(`100644 blob ${git('rev-parse','HEAD:AGENTS.md')}\tother-`), Buffer.from([0xff,0]),
  ]);
  const tree = (...extra) => {
    const input = Buffer.concat([execFileSync('git', ['ls-tree','-z','HEAD'], {cwd,env}), unrelated, ...extra]);
    return execFileSync('git', ['mktree','-z'], {cwd,env,input,encoding:'utf8'}).trim();
  };
  const base = git('commit-tree', tree(), '-m', 'fixture');
  const addition = Buffer.from(`100644 blob ${git('rev-parse','HEAD:AGENTS.md')}\tnew.txt\0`);
  const head = git('commit-tree', tree(addition), '-p', base, '-m', 'add text');
  git('update-ref', 'HEAD', head);
  assert.deepEqual(local(base).files, ['new.txt']);
  assert.equal(run(undefined, {number:17,pull_request:{base:{sha:base},head:{sha:head}}}).status, 0);
});

test('NS-507 rejects a working catalog and CLI that agree but differ from the reviewed commit', t => {
  const { run } = repo(t, 'sha1', true);
  assert.equal(run().status, 1);
});

test('NS-507 uses the same literal instruction paths under inherited Git pathspec settings', t => {
  const { env, run } = repo(t);
  const clean = run();
  assert.equal(clean.status, 0);
  for (const key of ['GIT_LITERAL_PATHSPECS','GIT_GLOB_PATHSPECS','GIT_NOGLOB_PATHSPECS','GIT_ICASE_PATHSPECS']) {
    env[key] = '1';
    const result = run();
    delete env[key];
    assert.equal(result.status, 0, key);
    assert.equal(result.stdout, clean.stdout);
  }
});
