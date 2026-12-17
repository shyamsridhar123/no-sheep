import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative } from 'node:path';
import { prove } from '../examples/pdd.mjs';
import { selection } from '../scripts/protected-git.mjs';

const win = process.platform === 'win32';
const target = process.env.NO_SHEEP_VERIFY === '1'
  ? execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim() : '';
const exe = win ? 'no-sheep.exe' : 'no-sheep';
const release = join(import.meta.dirname, '../target', target, 'release', exe);
const timeout = 15_000;

function ambient(t, changes) {
  for (const [key, value] of Object.entries(changes)) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = value;
  }
}

function fixture(t, format = 'sha1') {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'no-sheep protected-')));
  t.after(() => {
    assert.equal(relative(root, realpathSync.native(root)), '');
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const repo = join(root, format === 'sha1' ? 'source' : `source${delimiter}data`), tmp = join(root, 'tmp');
  mkdirSync(repo);
  mkdirSync(tmp);
  ambient(t, { TMP: tmp, TEMP: tmp, TMPDIR: tmp });
  const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: join(root, 'absent'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: '' };
  const git = (...args) => execFileSync('git', args, {
    cwd: repo, env, stdio: 'pipe', encoding: 'utf8', timeout, killSignal: 'SIGKILL',
  }).trim();
  const write = (file, data) => writeFileSync(join(repo, file), data);
  git('init', '-q', '--template=', '-b', 'topic', `--object-format=${format}`);
  function commit(title) {
    write('display.txt', `${title}\nKeep\n`);
    git('add', 'display.txt');
    git('-c', 'user.name=Owner', '-c', 'user.email=owner@example.invalid', 'commit', '-qm', title);
    return git('rev-parse', 'HEAD');
  }
  const ref = format === 'sha1' ? 'refs/heads/main' : 'refs/remotes/origin/main';
  const base = commit('Old');
  git('update-ref', ref, base);
  return { root, repo, tmp, ref, base, git, write, commit };
}

function snapshots({ cwd }) {
  assert.deepEqual(readdirSync(cwd), ['.git']);
  const cli = join(cwd, exe);
  writeFileSync(cli, readFileSync(release), { flag: 'wx', mode: 0o700 });
  writeFileSync(join(cwd, 'plan.json'), JSON.stringify({
    version: 1, intent: 'Rename the title without changing the action.', precedent: 'display.txt',
    files: [{ path: 'display.txt', why: 'Title and action labels' }],
    checks: [{ id: 'title', before: 'Old', expected: 'New' }, { id: 'action', before: 'Keep', expected: 'Keep' }],
  }), { flag: 'wx', mode: 0o600 });
  return cli;
}

for (const format of ['sha1', 'sha256']) {
  test(`NS-513: freeze and prove ${format} commits without using the source checkout or config`, async t => {
    const { repo, tmp, ref, base, git, write, commit } = fixture(t, format);
    git('pack-refs', '--all');
    write('display.txt', 'unrelated staged edit');
    git('add', 'display.txt');
    const index = () => readFileSync(join(repo, '.git/index'));
    const staged = index();
    const frozen = selection(repo, ref, undefined, undefined, timeout);
    assert.deepEqual([frozen.base, frozen.head], [base, base]);
    const pin = execFileSync(snapshots(frozen), ['plan', 'plan.json'], {
      cwd: frozen.cwd, env: frozen.env, stdio: 'pipe', encoding: 'utf8', timeout, killSignal: 'SIGKILL',
    }).trim();
    assert.equal(pin.length, base.length);
    assert.deepEqual(index(), staged);
    frozen.verify();
    frozen.close();
    assert.deepEqual(readdirSync(tmp), []);

    const head = commit('New');
    if (format === 'sha256') git('update-ref', '--no-deref', 'HEAD', head);
    write('display.txt', 'not the candidate');
    write('.git/config', '[invalid local config\n');
    const original = index();
    ambient(t, { PATH: ['', '.', repo, process.env.PATH].join(delimiter), OWNER_SECRET: 'private',
      GIT_DIR: join(repo, '.git'), GIT_INDEX_FILE: join(repo, '.git/index'), GIT_CONFIG_COUNT: 'invalid',
      GIT_CONFIG_GLOBAL: join(repo, '.git/config'), GIT_ALLOW_PROTOCOL: 'https' });
    const view = selection(repo, ref, base, head, timeout);
    const { cwd, env } = view;
    for (const key of ['OWNER_SECRET', 'GIT_CONFIG_COUNT', 'GIT_DIR', 'GIT_INDEX_FILE']) assert.equal(env[key], undefined);
    assert.ok(env.PATH.split(delimiter).every(path => isAbsolute(path) && !path.startsWith(repo)));
    assert.equal(env.GIT_ALLOW_PROTOCOL, '');
    assert.equal(env.GIT_NO_LAZY_FETCH, '1');
    assert.equal(readFileSync(join(cwd, '.git/HEAD'), 'utf8'), `${head}\n`);
    assert.ok(!existsSync(join(cwd, '.git/index')));
    if (!win) assert.equal(statSync(cwd).mode & 0o077, 0);
    const cli = snapshots(view);
    writeFileSync(join(cwd, 'review.json'), '{}', { flag: 'wx', mode: 0o600 });
    const report = await prove({ cli, cwd, env, pin, plan: 'plan.json', scope: ['--base', base], timeoutMs: timeout }, files => {
      const [title, action] = files.get('display.txt').split('\n');
      return { title, action };
    });
    assert.deepEqual([report.status, report.from, report.to], ['satisfied', base, head]);
    assert.deepEqual(index(), original);
    assert.equal(readFileSync(join(repo, 'display.txt'), 'utf8'), 'not the candidate');
    view.verify();
    write('.git/HEAD', `${base}\n`);
    assert.throws(view.verify);
    assert.equal(readFileSync(join(cwd, '.git/HEAD'), 'utf8'), `${head}\n`);
    view.close();
    assert.deepEqual(readdirSync(tmp), []);
  });
}

test('NS-513: reject ambiguous selections, stale tips, incomplete history and a non-ancestor', t => {
  const { repo, tmp, ref, base, git, commit, write } = fixture(t);
  const head = commit('New');
  const select = (name, from, to) => selection(repo, name, from, to, timeout);
  for (const name of ['main', 'refs/tags/main', `${ref}^`, 'refs/heads/../heads/main']) {
    assert.throws(() => select(name, base, head));
  }
  for (const pair of [[base], [undefined, head], [base.slice(0, 12), head], [base, head.toUpperCase()],
    [base, base], [head, head], []]) assert.throws(() => select(ref, ...pair));
  const view = select(ref, base, head);
  git('update-ref', ref, head);
  assert.throws(view.verify);
  git('update-ref', '--no-deref', 'HEAD', base);
  assert.throws(() => select(ref, head, base));
  git('update-ref', ref, base);
  write('.git/shallow', `${base}\n`);
  assert.throws(() => select(ref), /full history/);
  view.close();
  assert.deepEqual(readdirSync(tmp), []);
});

test('NS-513: a matching tree is not a commit even though read-tree accepts it', t => {
  const { repo, tmp, ref, git, write } = fixture(t);
  const tree = git('rev-parse', 'HEAD^{tree}');
  write('.git/HEAD', tree + '\n');
  write('.git/' + ref, tree + '\n');
  assert.throws(() => selection(repo, ref, undefined, undefined, timeout));
  assert.deepEqual(readdirSync(tmp), []);
});

test('NS-513: re-read packed refs with one exact match and a 2 MiB byte limit', t => {
  const { repo, ref, base, git, write } = fixture(t);
  git('pack-refs', '--all');
  const records = `${base} ${ref}\n${base} refs/heads/topic\n`;
  const limit = 2 * 1024 * 1024;
  const packed = size => write('.git/packed-refs', '# pack-refs with:'.padEnd(size - records.length - 1) + '\n' + records);
  packed(limit);
  const view = selection(repo, ref, undefined, undefined, timeout);
  assert.equal(view.head, base);
  for (const size of [limit + 1, 4 * limit]) {
    packed(size);
    assert.throws(view.verify, /2 MiB/);
  }
  write('.git/packed-refs', records + `${base} ${ref}\n`);
  assert.throws(view.verify);
  view.close();
});

test('NS-513: verify shares the original deadline and expiry never prevents cleanup', t => {
  const { repo, tmp, ref } = fixture(t);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const freeze = ms => selection(repo, ref, undefined, undefined, ms);
  for (const ms of [0, NaN, 2 ** 31]) assert.throws(() => freeze(ms), RangeError);
  const view = freeze(timeout);
  now = timeout / 2;
  view.verify();
  now = timeout;
  assert.throws(view.verify, { code: 'ETIMEDOUT' });
  view.close();
  assert.deepEqual(readdirSync(tmp), []);
});

test('NS-513: use only trusted Git, not an alias into the checkout or a parent repository', t => {
  const { root, repo, tmp, ref, git, write } = fixture(t);
  git('init', '-q', '--template=', root);
  writeFileSync(join(root, '.git/config'), '[invalid parent config\n');
  const alias = join(root, 'alias');
  symlinkSync(repo, alias, win ? 'junction' : 'dir');
  write(win ? 'git.exe' : 'git', '');
  const path = process.env.PATH;
  ambient(t, { PATH: ['', '.', alias, repo].join(delimiter) });
  const freeze = dir => selection(dir, ref, undefined, undefined, timeout);
  assert.throws(() => freeze(repo), /trusted Git/);
  process.env.PATH += delimiter + path;
  assert.throws(() => freeze(alias));
  const local = relative(process.cwd(), repo);
  if (!isAbsolute(local)) assert.throws(() => freeze(local), /absolute/);
  const other = join(root, 'other');
  mkdirSync(other);
  writeFileSync(join(other, '.git'), 'gitdir: ' + join(repo, '.git'));
  assert.throws(() => freeze(other));
  const view = freeze(win ? repo.toUpperCase() : repo);
  assert.deepEqual(readdirSync(view.cwd), ['.git']);
  assert.ok(!existsSync(join(view.cwd, '.git/hooks')));
  for (const key of ['TMP', 'TEMP', 'TMPDIR']) {
    assert.equal(dirname(view.env[key]), dirname(view.cwd));
    assert.notEqual(view.env[key], view.cwd);
  }
  const native = realpathSync.native;
  const redirected = t.mock.method(realpathSync, 'native', dir => dir === dirname(view.cwd) ? repo : native(dir));
  assert.throws(view.close, /replaced/);
  redirected.mock.restore();
  assert.ok(existsSync(view.cwd));
  view.close();
  view.close();
  assert.deepEqual(readdirSync(tmp), []);
});
