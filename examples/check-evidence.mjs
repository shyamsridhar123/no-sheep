// Run from the target repository. Only the owner supplies the CLI, plan, pin and records.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { outside, scratch, trustedGit } from '../scripts/protected-git.mjs';
import { prove } from './pdd.mjs';

function measurements(records, pin) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(records));
  const data = JSON.parse(text);
  // Syntax is already validated. Consume whole strings (including escaped quotes)
  // so braces in values cannot affect object scope. Decode keys before comparing.
  const objects = [];
  for (const [token, keyMarker] of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (keyMarker) {
      const name = JSON.parse(token.slice(0, -keyMarker.length));
      const keys = objects.at(-1);
      if (keys.has(name)) throw Error('Duplicate evidence key');
      keys.add(name);
    }
  }
  if (data.pin !== pin || !Array.isArray(data.rows)) throw Error('Expected records for this plan pin');
  const lookup = new Map();
  // Include names and absence: an empty file is not a deletion.
  const key = files => JSON.stringify(Object.entries(files).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  for (const { files, observations } of data.rows) {
    if (!files || !observations || typeof files !== 'object' || typeof observations !== 'object' ||
        Array.isArray(files) || Array.isArray(observations) ||
        !Object.values(files).every(x => x === null || (typeof x === 'string' && /^[a-f0-9]{64}$/.test(x))) ||
        !Object.values(observations).every(x => typeof x === 'string')) throw Error('Invalid evidence row');
    const id = key(files);
    if (lookup.has(id)) throw Error('Duplicate snapshot');
    lookup.set(id, observations);
  }
  return files => {
    const snapshot = Object.fromEntries([...files].map(([path, text]) =>
      [path, text === null ? null : createHash('sha256').update(text).digest('hex')]));
    const row = lookup.get(key(snapshot));
    if (!row) throw Error('Missing measurements for selected snapshot: ' + key(snapshot));
    return row;
  };
}

try {
  const args = process.argv.slice(2);
  const mode = ['--plan', '--preview'].includes(args[0]) ? args.shift() : 'check';
  const [cli, plan, pin, records] = args;
  const count = { '--plan': 2, '--preview': 3, check: 4 };
  if (args.length !== count[mode] || !isAbsolute(cli) || args.some(arg => !arg)) {
    throw Error('Usage: node check-evidence.mjs ABSOLUTE_CLI PLAN PIN RECORDS | --plan ABSOLUTE_CLI PLAN | --preview ABSOLUTE_CLI PLAN PIN');
  }
  const repo = realpathSync.native(process.cwd());
  const metadata = lstatSync(join(repo, '.git'), { throwIfNoEntry: false });
  if (!metadata?.isDirectory() && !metadata?.isFile()) throw Error('Expected the repository root');
  const measure = mode === 'check' ? measurements(records, pin) : null;
  const executable = realpathSync.native(cli);
  if (!outside(repo, executable)) throw Error('Expected a trusted CLI outside the repository');
  const git = trustedGit(repo);
  const work = scratch(repo);
  try {
    const cwd = join(work.root, 'view');
    mkdirSync(cwd);
    const env = {
      PATH: dirname(git), HOME: work.root, TMP: work.root, TEMP: work.root, TMPDIR: work.root,
      GIT_DIR: join(repo, '.git'), GIT_WORK_TREE: cwd, GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(work.root, 'no-config'), GIT_ATTR_NOSYSTEM: '1',
      GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0',
    };
    if (process.platform === 'win32') env.SystemRoot = process.env.SystemRoot;
    const options = { cli: executable, cwd, env, plan: resolve(plan), pin, scope: ['--staged'] };
    // Windows may search the parent's current directory even with an explicit child cwd.
    process.chdir(cwd);
    if (measure) {
      const report = await prove(options, measure);
      console.log(JSON.stringify({ status: report.status, evidenceId: report.evidenceId, blockers: report.blockers }));
      if (report.status !== 'satisfied') process.exitCode = 3;
    } else {
      const command = mode === '--plan' ? ['plan', options.plan]
        : ['gate', '--staged', '--plan', options.plan, '--pin', pin, '--json'];
      const result = spawnSync(executable, command, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
    }
  } finally {
    process.chdir(repo);
    work.close();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
