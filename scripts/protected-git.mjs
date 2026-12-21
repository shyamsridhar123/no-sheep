import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, sep } from 'node:path';

const limit = 2 * 1024 * 1024;
const win = process.platform === 'win32';
const absolute = path => win ? /^[a-z]:[\\/]/i.test(path) : isAbsolute(path);
const oid = id => typeof id === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id);
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const entry = path => lstatSync(path, { throwIfNoEntry: false });

export function outside(repo, path) {
  const rel = relative(repo, path);
  return isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`);
}

// The owner supplies a trusted PATH. Give the CLI and adapter just Git's directory.
export function trustedGit(repo) {
  const program = win ? 'git.exe' : 'git';
  const safe = path => absolute(path) && outside(repo, path);
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!safe(dir) || !statSync(join(dir, program), { throwIfNoEntry: false })?.isFile()) continue;
    // Validate the link target too, but keep the name both callers look up.
    const bin = realpathSync.native(dir);
    const exe = join(bin, program);
    if (safe(bin) && !bin.includes(delimiter) && safe(realpathSync.native(exe))) return exe;
  }
  throw Error('Expected a trusted Git installation outside the repository');
}

// Even rev-parse would load the source's local config. Read only files-backend refs.
function metadata(path) {
  const stat = entry(path);
  if (!stat) return;
  if (!stat.isFile() || stat.nlink !== 1 || relative(path, realpathSync.native(path))) {
    throw Error('Expected unlinked Git metadata');
  }
  if (stat.size > limit) throw Error('Git metadata exceeds 2 MiB');
  const bytes = readFileSync(path);
  if (bytes.length !== stat.size) throw Error('Git metadata changed');
  return utf8.decode(bytes).replace(/\r?\n$/, '');
}

function tips(dir, baseRef, checkRef) {
  if (!['', 'objects', 'refs'].every(name => entry(join(dir, name))?.isDirectory()) ||
      ['commondir', 'reftable', 'shallow', 'objects/info/alternates'].some(name => entry(join(dir, name)))) {
    throw Error('Expected a standalone .git directory with full history');
  }
  let packed;
  function resolve(name) {
    checkRef(name);
    const loose = metadata(join(dir, name));
    if (loose !== undefined) return loose; // A loose ref supersedes its last packed value.
    packed ??= (metadata(join(dir, 'packed-refs')) ?? '').split(/\r?\n/);
    const suffix = ` ${name}`;
    const matches = packed.filter(line => line.endsWith(suffix));
    if (matches.length !== 1) throw Error('Missing or ambiguous Git ref');
    return matches[0].slice(0, -suffix.length);
  }
  const base = resolve(baseRef);
  let head = metadata(join(dir, 'HEAD'));
  if (head?.startsWith('ref: ')) {
    const branch = head.slice(5);
    head = branch === baseRef ? base : resolve(branch);
  }
  if (!oid(base) || !oid(head) || base.length !== head.length) throw Error('Expected full commit IDs');
  return { base, head };
}

// The supervisor can reclaim a stopped controller's views and trial directories
// using the same ownership check as a single Git selection.
export function scratch(repo) {
  const temp = realpathSync.native(tmpdir());
  if (!outside(repo, temp) || /[\r\n]/.test(repo)) {
    throw Error('Expected a separate temporary directory and literal Git path');
  }
  const root = mkdtempSync(join(temp, 'no-sheep-protected-'));
  const owned = lstatSync(root);
  let closed = false;
  function close() {
    if (closed) return;
    const current = lstatSync(root);
    if (relative(root, realpathSync.native(root)) || current.dev !== owned.dev || current.ino !== owned.ino) {
      throw Error('Refusing to remove a replaced temporary directory');
    }
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    closed = true;
  }
  return { root, close, get closed() { return closed; } };
}

export function selection(repo, baseRef, base, head, timeoutMs) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2 ** 31 - 1) {
    throw new RangeError('timeoutMs must be an integer from 1 to 2147483647');
  }
  const deadline = performance.now() + timeoutMs;
  function remaining() {
    const ms = Math.ceil(deadline - performance.now());
    if (ms <= 0) throw Object.assign(Error('Git selection timed out'), { code: 'ETIMEDOUT' });
    return ms;
  }
  const freeze = base === undefined && head === undefined;
  if (!freeze && (!oid(base) || !oid(head) || base.length !== head.length)) throw Error('Expected full commit IDs');
  if (typeof repo !== 'string' || !absolute(repo) || !lstatSync(repo).isDirectory()) {
    throw Error('Expected an absolute worktree root');
  }
  repo = realpathSync.native(repo);
  const exe = trustedGit(repo);
  const work = scratch(repo);
  const { root, close } = work;
  const cwd = join(root, 'view'), tmp = join(root, 'tmp');
  try {
    // The staged diff used by plan needs scratch space outside the worktree.
    mkdirSync(cwd, { mode: 0o700 });
    mkdirSync(tmp, { mode: 0o700 });
    const env = {
      PATH: dirname(exe), HOME: tmp, TMP: tmp, TEMP: tmp, TMPDIR: tmp,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(tmp, 'no-config'), GIT_ATTR_NOSYSTEM: '1',
      GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1',
    };
    if (win) env.SystemRoot = process.env.SystemRoot;
    function git(...args) {
      // Pin discovery even for check-ref-format before the view has been initialized.
      const run = spawnSync(exe, ['--git-dir=.git', ...args], {
        cwd, env, timeout: remaining(), killSignal: 'SIGKILL', maxBuffer: limit,
        windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      });
      if (run.error) throw run.error;
      if (run.status !== 0) throw Error(`Git ${args[0]} failed`);
      return run.stdout.toString();
    }
    const checked = new Set();
    function checkRef(name) {
      if (checked.has(name)) return;
      // The controller samples tips again after cleanup. Never launch a command
      // then; an unfamiliar symbolic HEAD requires a new selection.
      if (work.closed) throw Error('Git HEAD ref changed');
      if (typeof name !== 'string' || !/^refs\/(heads|remotes)\//.test(name)) {
        throw Error('Expected a qualified base or HEAD ref');
      }
      git('check-ref-format', name);
      checked.add(name);
    }
    const dir = join(repo, '.git');
    function verify() {
      remaining();
      const actual = tips(dir, baseRef, checkRef);
      if (freeze && base === undefined) base = head = actual.base;
      if (actual.base !== base || actual.head !== head) throw Error('Git revisions do not match');
      remaining();
    }
    verify();
    git('init', '-q', '--template=', `--object-format=${head.length === 40 ? 'sha1' : 'sha256'}`);
    // One literal path per line, even when the path contains the PATH delimiter.
    writeFileSync(join(cwd, '.git/objects/info/alternates'), join(dir, 'objects') + '\n', { flag: 'wx' });
    writeFileSync(join(cwd, '.git/HEAD'), `${head}\n`);
    if (git('rev-parse', 'HEAD^{commit}', `${base}^{commit}`) !== `${head}\n${base}\n`) throw Error('Expected commits');
    if (freeze) git('read-tree', head);
    else git('merge-base', '--is-ancestor', base, head);
    verify();
    return { cwd, env, base, head, verify, close };
  } catch (error) {
    close();
    throw error;
  }
}
