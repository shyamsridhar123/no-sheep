import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const cli = join(import.meta.dirname, '../target/release', process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep');
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const env = { ...process.env, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' };
// Match the CLI's selection semantics, including case-insensitive Windows environment names.
for (const key of Object.keys(env)) {
  if (/^GIT_(DIFF_OPTS|ATTR_SOURCE|(?:LITERAL|GLOB|NOGLOB|ICASE)_PATHSPECS)$/i.test(key)) delete env[key];
}

function read(program, ...args) {
  const run = spawnSync(program, args, { env, maxBuffer: 16 * 1024 * 1024 });
  if (run.error || run.status !== 0) throw Error('Evidence unavailable');
  return utf8.decode(run.stdout);
}
const packet = (...args) => JSON.parse(read(cli, 'review', ...args, '--json'));
const git = (...args) => read('git', '--no-optional-locks', '-c', 'core.fsmonitor=false',
  '-c', 'diff.suppressBlankEmpty=false', ...args);
const oid = id => typeof id === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id);
const text = value => typeof value === 'string' && value.trim() !== '';
const unavailable = [
  '## No-Sheep PR review',
  '',
  '**Evidence unavailable — review is incomplete.**',
  '',
  'Next: obtain a fresh PR event and reproduce the check on its exact head with full history. Resolve the failing check before requesting review; unsupported changes need manual review.',
  '',
  'Advisory only — no reviewer decision or merge approval.',
].join('\n');

function eventBytes(path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('Invalid event');
  const bytes = readFileSync(path);
  if (bytes.length > 1024 * 1024) throw Error('Invalid event');
  return bytes;
}

// serde_json sorts object keys by UTF-8 bytes, including numeric-looking filenames.
function evidenceJson(value) {
  if (Array.isArray(value)) return '[' + value.map(evidenceJson).join(',') + ']';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const keys = Object.keys(value).map(key => Buffer.from(key)).sort(Buffer.compare);
  return '{' + keys.map(bytes => {
    const key = bytes.toString();
    return JSON.stringify(key) + ':' + evidenceJson(value[key]);
  }).join(',') + '}';
}

function context(files, head) {
  // Match Rust's literal, per-directory scope. Unrelated names need not be UTF-8.
  const candidates = new Set();
  const instructions = Object.fromEntries(files.map(file => {
    const paths = [];
    let dir = '';
    for (const part of file.split('/')) {
      paths.push(dir + 'AGENTS.md', dir + 'CLAUDE.md');
      dir += part + '/';
    }
    for (const path of paths) candidates.add(path);
    return [file, paths];
  }));
  const instructionBlobs = {};
  // Bound command lines on Windows, and never issue an unscoped ls-tree.
  function collect(specs) {
    for (const entry of git('ls-tree', '--full-tree', '-z', head, '--', ...specs).split('\0')) {
      const match = /^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/s.exec(entry);
      if (match && candidates.has(match[2])) instructionBlobs[match[2]] = match[1];
    }
  }
  let batch = [], bytes = 0;
  for (const path of candidates) {
    const spec = ':(top,literal)' + path;
    const size = Buffer.byteLength(spec) + 1;
    if (batch.length && bytes + size > 12 * 1024) {
      collect(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(spec);
    bytes += size;
  }
  if (batch.length) collect(batch);
  for (const file of files) instructions[file] = instructions[file].filter(path => Object.hasOwn(instructionBlobs, path));
  return { instructions, instructionBlobs };
}

function checkLocations(files, patch, questions) {
  if (!questions.length) return;
  const pending = new Map();
  for (const { path, line } of questions) {
    if (!pending.has(path)) pending.set(path, new Set());
    pending.get(path).add(line);
  }

  // With --no-renames, Git's NUL-delimited paths are in patch order, even for quoted headers.
  let file = 0, lines, line = 0;
  for (const [row] of patch.matchAll(/[^\n]+/g)) {
    if (row.startsWith('diff --git ')) {
      lines = pending.get(files[file++]);
      line = 0;
    } else if (row.startsWith('@@ ')) {
      line = Number(/^@@ -\d+(?:,\d+)? \+(\d+)/.exec(row)[1]);
    } else if (line && (row[0] === '+' || row[0] === ' ')) {
      if (row[0] === '+') lines?.delete(line);
      line++;
    }
  }
  if (file !== files.length || [...pending.values()].some(set => set.size)) throw Error('Invalid location');
}

function main() {
  const event = process.env.GITHUB_EVENT_PATH;
  if (!event || process.env.GITHUB_EVENT_NAME !== 'pull_request') throw Error('Expected pull_request');
  const originalEvent = eventBytes(event);
  const { number, pull_request: pr } = JSON.parse(utf8.decode(originalEvent));
  const base = pr.base.sha, head = pr.head.sha;
  if (!Number.isSafeInteger(number) || number <= 0 || !oid(base) || !oid(head) || base.length !== head.length) {
    throw Error('Invalid event');
  }

  const { pullRequest, ...review } = packet('--pr-event', event);
  if (pullRequest !== number || !isDeepStrictEqual(review, packet('--base', base))) throw Error('Packets differ');
  const { evidenceId, ...evidence } = review;
  const { files, questions, handoff, catalogId, from, patch, instructions, instructionBlobs, ...metadata } = evidence;
  if (!Array.isArray(files) || !Array.isArray(questions) || typeof patch !== 'string' ||
      ![from, evidenceId, catalogId].every(id => oid(id) && id.length === head.length) ||
      (files.length ? !text(handoff) : handoff !== null)) throw Error('Invalid packet');
  const status = files.length ? 'pending_review' : 'no_changes';
  if (!isDeepStrictEqual(metadata, { version: 1, scope: 'base', intent: null, indexFingerprint: null,
    baseTip: base, to: head, status })) {
    throw Error('Invalid metadata');
  }
  const paths = new Set(files);
  const catalogBytes = git('cat-file', 'blob', `${head}:anti-slop-catalog.json`);
  const catalog = JSON.parse(catalogBytes);
  const rules = new Set(catalog.framework.rules.map(r => r.id));
  const fields = ['precedent', 'question', 'cost', 'alternative', 'preserve', 'check'];
  if (!questions.every(q => rules.has(q.rule) && paths.has(q.path) && Number.isSafeInteger(q.line) && q.line > 0 &&
      fields.every(key => text(q[key])) && Object.keys(q).length === fields.length + 3)) throw Error('Invalid question');

  // A single full ID must account for the entire --all output, even on criss-cross histories.
  if (git('rev-parse', '--is-inside-work-tree', '--is-shallow-repository', 'HEAD', `${base}^{commit}`) !==
      `true\nfalse\n${head}\n${base}\n` || git('merge-base', '--all', base, head) !== `${from}\n`) throw Error('Invalid history');
  const diff = (...flags) => git(`--attr-source=${head}`, 'diff', ...flags, '--no-renames', '--no-relative', '--no-ext-diff',
    '--no-textconv', '--no-color', '--ignore-submodules=none', '--src-prefix=a/', '--dst-prefix=b/', from, head, '--');
  const names = diff('-z', '--name-only');
  if ((names && !names.endsWith('\0')) || !isDeepStrictEqual(files, names ? names.slice(0, -1).split('\0') : []) ||
      patch !== diff('--unified=3')) {
    throw Error('Invalid diff');
  }
  checkLocations(files, patch, questions);
  if (!isDeepStrictEqual({ instructions, instructionBlobs }, context(files, head))) {
    throw Error('Invalid instructions');
  }
  // The verified HEAD fixes the repository hash format. Neither PR label nor evidenceId is hashed.
  const blobId = data => createHash(head.length === 40 ? 'sha1' : 'sha256')
    .update(`blob ${Buffer.byteLength(data)}\0`).update(data).digest('hex');
  if (catalogId !== blobId(catalogBytes) || evidenceId !== blobId(evidenceJson(evidence))) throw Error('Invalid identity');
  // Recheck after the independent reads, before emitting a reusable summary.
  if (!eventBytes(event).equals(originalEvent) || git('rev-parse', 'HEAD') !== `${head}\n`) {
    throw Error('Selection changed');
  }
  const next = files.length ? [
    '**Next: provide intent and review locally.**',
    'On a full checkout at the head above, supply the request and behavior to preserve:',
    '',
    '```sh',
    'no-sheep review --base ' + base + ' --intent "<request and preserved behavior>"',
    '```',
    '',
    'Review the full patch even when no local questions were raised. Questions are prompts, not findings. Keep the packet private and return a decision with the same selection and intent plus `--result <file>`.',
  ].join('\n') : '**Next: confirm this is the intended comparison.** If changes are missing, select the correct base and head and rerun the check.';
  console.log([
    '## No-Sheep PR review',
    '',
    '**Advisory only — no reviewer decision or merge approval.**',
    '',
    files.length ? '**Pending review — intent needed.**' : '**No changes selected.**',
    '',
    `PR #${number}`,
    '',
    '| Revision | Commit |',
    '| --- | --- |',
    '| Base tip | `' + base + '` |',
    '| Reviewed from (merge base) | `' + from + '` |',
    '| Head | `' + head + '` |',
    '',
    `Changed files: **${files.length}** · Local questions: **${questions.length}**`,
    '',
    next,
    '',
    'This snapshot applies only to these revisions. Check that they still match the PR; rerun with a fresh event after either tip changes.',
  ].join('\n'));
}

// Neither child output nor JSON parse errors (which can quote source) belong in Actions logs.
try { main(); } catch {
  console.log(unavailable);
  console.error('PR evidence is unavailable, stale or incomplete. Reproduce on the exact PR head with full history.');
  process.exitCode = 1;
}
