// Run from the target repository. Only the owner supplies the CLI, plan, pin and records.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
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

// Both CLI invocations must read the same reply and verifier record, even with
// an older CLI that only returns a reviewer outcome. Recheck before publishing.
function handoff(path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('Expected a regular handoff file up to 1 MiB');
  const bytes = readFileSync(path);
  if (bytes.length !== stat.size) throw Error('Changed handoff');
  return bytes;
}

try {
  const args = process.argv.slice(2);
  const mode = ['--plan', '--preview'].includes(args[0]) ? args.shift() : 'check';
  const [cli, plan, pin, records] = args;
  const count = { '--plan': 2, '--preview': 3, check: 4 };
  const usage = 'Usage: node check-evidence.mjs ABSOLUTE_CLI PLAN PIN RECORDS [--result FILE] [--verification FILE] | --plan ABSOLUTE_CLI PLAN | --preview ABSOLUTE_CLI PLAN PIN';
  const extra = {};
  if (mode === 'check') {
    for (let i = count.check; i < args.length; i += 2) {
      const key = args[i] === '--result' ? 'result' : args[i] === '--verification' ? 'verification' : null;
      if (!key || Object.hasOwn(extra, key) || !args[i + 1] || args[i + 1].startsWith('--')) throw Error(usage);
      extra[key] = resolve(args[i + 1]);
    }
  }
  if (args.length !== count[mode] + 2 * Object.keys(extra).length || !isAbsolute(cli) || args.some(arg => !arg)) throw Error(usage);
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
      const frozen = Object.entries(extra).map(([key, path]) => {
        const bytes = handoff(path);
        options[key] = join(work.root, key + '.json');
        writeFileSync(options[key], bytes, { flag: 'wx', mode: 0o600 });
        return { path, bytes };
      });
      const report = await prove(options, measure);
      for (const { path, bytes } of frozen) {
        if (!handoff(path).equals(bytes)) throw Error('Changed handoff');
      }
      console.log(JSON.stringify({ status: report.status, evidenceId: report.evidenceId, blockers: report.blockers,
        measurements: report.measurements, level: report.policy?.level, reported: report.policy?.reported }));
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
