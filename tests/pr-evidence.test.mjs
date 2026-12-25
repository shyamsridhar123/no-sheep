import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, openSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
import { readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
const spawn = cp.spawnSync;
const fixture = JSON.parse(readFileSync(0));
let changed = false;
cp.spawnSync = (cmd, args, options) => {
  if (cmd === 'git') {
    const result = spawn(cmd, args, options);
    if (!changed && fixture.drift && args.includes('ls-tree')) {
      changed = true;
      if (fixture.drift === 'head') {
        const moved = spawn('git', ['update-ref', 'HEAD', fixture.next], options);
        if (moved.status !== 0) throw Error('Fixture could not advance HEAD');
      } else {
        writeFileSync('event.json', JSON.stringify(fixture.nextEvent));
      }
    }
    return result;
  }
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
  const event = { number: 17, pull_request: { title: 'PRIVATE title', body: 'PRIVATE request',
    base: { sha: base }, head: { sha: head } } };
  function run(outputs, payload = event, summary) {
    write('event.json', JSON.stringify(payload));
    const input = JSON.stringify({ base: payload.pull_request?.base?.sha, ...outputs });
    // The workflow's > redirection replaces the file before the process starts.
    const fd = summary === undefined ? undefined : openSync(join(cwd, summary), 'w');
    let result;
    try {
      result = spawnSync(process.execPath, ['--import', './driver.mjs', script], {
        cwd, env, input, encoding: 'utf8', stdio: ['pipe', fd ?? 'pipe', 'pipe'],
      });
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    if (summary !== undefined) result.stdout = readFileSync(join(cwd, summary), 'utf8');
    assert.ifError(result.error);
    assert.ok(!/PRIVATE|order\.js|diff --git/.test(result.stdout + result.stderr), 'leaked packet data');
    return result;
  }
  function reject(label, data, payload) {
    const result = run(data, payload);
    assert.equal(result.status, 1, label);
    assert.match(result.stdout, /Evidence unavailable/, label);
    assert.doesNotMatch(result.stdout, /Pending review|No changes selected/, label);
    assert.ok(result.stderr.length > 0, label);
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
  assert.ok(result.stdout.includes(base) && result.stdout.includes(head));
  assert.match(result.stdout, /Changed files: \*\*2\*\*.*Local questions: \*\*1\*\*/);
  assert.match(result.stdout, /Pending review/);
  event.pull_request.base.sha = head;
  const empty = run();
  assert.equal(empty.status, 0);
  assert.ok(empty.stdout.includes(head) && !empty.stdout.includes(base));
  assert.match(empty.stdout, /Changed files: \*\*0\*\*.*Local questions: \*\*0\*\*/);
  assert.match(empty.stdout, /No changes selected/);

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

test('NS-712 gives distinct next actions for pending, zero-question and empty selections', t => {
  const { base, head, fork, event, run, write, git } = repo(t, 'sha256');
  const pending = run();
  assert.equal(pending.status, 0);
  assert.match(pending.stdout, /Pending review/);
  for (const id of [base, head, fork]) assert.ok(pending.stdout.includes(id));
  assert.ok(pending.stdout.includes('no-sheep review --base ' + base + ' --intent'));
  assert.match(pending.stdout, /--result/);
  assert.match(pending.stdout, /Local questions: \*\*1\*\*/);
  assert.match(pending.stdout, /fresh event/);

  write('src/order.js', 'save(order);\n');
  git('add', 'src/order.js');
  git('commit', '-qm', 'remove the commented call', '--', 'src/order.js');
  event.pull_request.head.sha = git('rev-parse', 'HEAD');
  const zero = run();
  assert.equal(zero.status, 0);
  assert.match(zero.stdout, /Pending review/);
  assert.match(zero.stdout, /Local questions: \*\*0\*\*/);
  assert.match(zero.stdout, /review the full patch/i);
  assert.doesNotMatch(zero.stdout, /No findings|No changes selected/);

  event.pull_request.base.sha = event.pull_request.head.sha;
  const empty = run();
  assert.equal(empty.status, 0);
  assert.match(empty.stdout, /No changes selected/);
  assert.match(empty.stdout, /confirm.*intended comparison/i);
  assert.doesNotMatch(empty.stdout, /no-sheep review --base|No findings/);
  assert.match(empty.stdout, /no reviewer decision or merge approval/i);
});

test('NS-712 rechecks both the event and HEAD after the final context read', async t => {
  for (const drift of ['event', 'head']) await t.test(drift, t => {
    const { run, git, event, base, head, cwd } = repo(t);
    const next = git('commit-tree', 'HEAD^{tree}', '-p', head, '-m', 'same tree, new head');
    const nextEvent = { ...event, pull_request: { base: { sha: head }, head: { sha: head } } };
    const result = run({ drift, next, nextEvent });
    if (drift === 'head') assert.equal(git('rev-parse', 'HEAD'), next);
    else assert.deepEqual(JSON.parse(readFileSync(join(cwd, 'event.json'))), nextEvent);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Evidence unavailable/);
    assert.doesNotMatch(result.stdout, /Pending review/);
    for (const id of [base, head, next]) assert.ok(!result.stdout.includes(id));
  });
});

test('NS-712 a failed rerun replaces the persisted summary and recovery binds a fresh head', t => {
  const { run, local, base, head, event, git, cwd } = repo(t);
  const summary = '.git/summary.md';
  const first = run(undefined, event, summary);
  assert.equal(first.status, 0);
  assert.match(first.stdout, /Pending review/);
  assert.equal(first.stdout, readFileSync(join(cwd, summary), 'utf8'));
  const packet = local(base);
  const next = git('commit-tree', 'HEAD^{tree}', '-p', head, '-m', 'new selection');
  git('update-ref', 'HEAD', next);
  const stale = run(outputs(packet), event, summary);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /Evidence unavailable/);
  assert.ok(!readFileSync(join(cwd, summary), 'utf8').includes(head));
  const failed = run({ local: '{PRIVATE', pr: '{PRIVATE' }, event, summary);
  assert.equal(failed.status, 1);
  assert.equal(failed.stdout, stale.stdout);
  event.pull_request.head.sha = next;
  const recovered = run(undefined, event, summary);
  assert.equal(recovered.status, 0);
  assert.ok(recovered.stdout.includes(next));
  assert.ok(!recovered.stdout.includes(head));
  assert.equal((recovered.stdout.match(/## No-Sheep PR review/g) ?? []).length, 1);
});

test('NS-712 event limits do not expose or grow the summary with private payload fields', t => {
  const { run, event } = repo(t);
  const before = run();
  assert.equal(before.status, 0);
  const padded = { ...event, private: '' };
  const limit = 1024 * 1024;
  const overhead = Buffer.byteLength(JSON.stringify(padded));
  padded.private = 'x'.repeat(limit - overhead);
  const exact = run(undefined, padded);
  assert.equal(exact.status, 0);
  assert.equal(exact.stdout, before.stdout);
  for (const size of [limit + 1, 4 * limit]) {
    padded.private = 'x'.repeat(size - overhead);
    const tooLarge = run(undefined, padded);
    assert.equal(tooLarge.status, 1);
    assert.match(tooLarge.stdout, /Evidence unavailable/);
    assert.ok(Buffer.byteLength(tooLarge.stdout) < 1024);
  }
});

test('NS-712 summary output keeps the existing fork and credential boundaries', () => {
  const workflow = readFileSync(join(root, '.github/workflows/pr-evidence.yml'), 'utf8');
  assert.match(workflow, /permissions:\s+contents: read/);
  assert.match(workflow, /if: github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /pull_request_target|pull-requests: write|checks: write/);
  const commands = workflow.split(/        run: \|\r?\n/)[1]
    .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  assert.deepEqual(commands, [
    ': > "$GITHUB_STEP_SUMMARY"',
    'cargo build --locked --release',
    'node scripts/pr-evidence.mjs > "$GITHUB_STEP_SUMMARY"',
  ]);
});
