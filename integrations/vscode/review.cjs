const { execFile } = require('node:child_process');
const { basename, isAbsolute } = require('node:path');
const { isDeepStrictEqual, promisify } = require('node:util');

const execute = promisify(execFile);
const statuses = {
  pending_review: 'Pending review · local questions are not findings',
  no_changes: 'No changes selected',
  ask: 'Ask · reviewer response',
  keep: 'Keep · reviewer response',
  no_findings: 'No findings · reviewer response',
  findings: 'Findings · reviewer response',
};

// Match the CLI's read-only Git boundary. No shell, lazy fetch, replacement
// objects, fsmonitor, model process or commands taken from review contents.
async function run(command, args, cwd, signal) {
  try {
    const { stdout } = await execute(command, args, {
      cwd, signal, encoding: 'buffer', maxBuffer: 8 * 1024 * 1024,
      timeout: 15_000, windowsHide: true,
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: '', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    });
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout);
    return args[0] === 'gate' ? { text, status: 'satisfied' } : text;
  } catch (error) {
    if (signal?.aborted) throw Error('Review cancelled.');
    if (args[0] === 'gate' && error.code === 3 && !error.killed && !error.signal && !error.stderr?.length) {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(error.stdout), status: 'blocked' };
    }
    // Only the optional suffix query may fall back on a legacy usage exit.
    if (error.code === 2 && args[0] === 'review' && args[1] === '--local-extensions') return null;
    if (error.code === 'ENOENT') throw Error('CLI or Git unavailable. Select a working local executable and start a new review.');
    throw Error('Evidence unavailable: command failed, timed out, or exceeded the 8 MiB UTF-8 output limit. Check the same selection in the CLI.');
  }
}

async function coverage({ selection: { cli, cwd }, packet: { files } }, signal) {
  const output = await run(cli, ['review', '--local-extensions'], cwd, signal);
  let suffixes;
  if (output === null) {
    const version = await run(cli, ['--version'], cwd, signal);
    if (!/^no-sheep (?:0\.1\.0(?:-dev)?|0\.2\.0-dev)$/.test(version.trim())) {
      return 'File eligibility unavailable.';
    }
    suffixes = ['.js', '.ts'];
  } else {
    const list = output.trim().split(/\r?\n/);
    if (list.length > 64 || list.some(ext => !/^\.[a-z0-9]+$/.test(ext))) {
      return 'File eligibility unavailable.';
    }
    suffixes = list;
  }
  const count = files.filter(path => suffixes.some(ext => path.endsWith(ext))).length;
  return count ? `${count} of ${files.length} eligible for local questions.`
    : `No eligible files (0 of ${files.length}).`;
}

function parse(text) {
  let value;
  try { value = JSON.parse(text); } catch { throw Error('The CLI did not return review JSON.'); }
  if (value?.version !== 1 || !Object.hasOwn(statuses, value.status) ||
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value.evidenceId) ||
      !['staged', 'base'].includes(value.scope)) throw Error('Unsupported CLI review format.');
  return value;
}

function flags(selection) {
  const native = file => typeof file === 'string' && isAbsolute(file) &&
    (process.platform !== 'win32' || (/^(?:[a-z]:[\\/]|[\\/]{2})/i.test(file) && /\.exe$/i.test(file)));
  if (!native(selection.cli) || !native(selection.git) || !isAbsolute(selection.cwd)) {
    throw Error('Select absolute paths to the native CLI and Git executables, and a local Git folder.');
  }
  const args = [selection.gate ? 'gate' : 'review'];
  if (selection.scope === 'staged') args.push('--staged');
  else if (selection.scope === 'base' && typeof selection.base === 'string' && selection.base.trim()) args.push('--base', selection.base);
  else throw Error('Choose an explicit staged or local base selection.');
  // Match Rust's White_Space definition; JavaScript trim also removes BOM but misses NEL.
  if (!selection.gate && selection.intent && /\P{White_Space}/u.test(selection.intent)) args.push('--intent', selection.intent);
  args.push('--json');
  return args;
}

async function readGate(selection, signal) {
  const args = flags(selection);
  const { pin, files } = selection.gate;
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(pin)) throw Error('Supply the original plan pin.');
  const options = new Map([['plan.json','--plan'], ['proof.json','--proof'],
    ['review.json','--result'], ['verification.json','--verification']]);
  for (const path of files) {
    const name = basename(path);
    if (!isAbsolute(path) || !options.has(name)) throw Error('Unexpected or duplicate gate file.');
    args.push(options.get(name), path);
    options.delete(name);
  }
  if (options.has('plan.json')) throw Error('Select plan.json and any matching evidence files together.');
  const { text, status } = await run(selection.cli, [...args, '--pin', pin], selection.cwd, signal);
  const report = JSON.parse(text);
  const bound = (file, id) => options.has(file) ? id === null :
    typeof id === 'string' && id.length === pin.length && /^[a-f0-9]+$/.test(id);
  if (report?.version !== 1 || report.planId !== pin || report.scope !== selection.scope ||
      !bound('proof.json', report.measurementId) || !bound('review.json', report.reviewId) ||
      !bound('verification.json', report.policy?.recordId) ||
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(report.evidenceId) ||
      report.status !== status || !Array.isArray(report.blockers) ||
      (status === 'blocked') !== Boolean(report.blockers.length) ||
      !report.blockers.every(item => typeof item?.code === 'string') ||
      ![1,2,3,4].includes(report.policy?.level) || !Array.isArray(report.policy.obligations) ||
      (report.policy.level === 4) !== Boolean(report.policy.obligations.length) ||
      !report.policy.obligations.every(o => typeof o?.id === 'string' &&
        ['proved','refuted','unproven'].includes(o.reported) &&
        (status !== 'satisfied' || o.reported === 'proved')) ||
      !['not_required','proved','refuted','unproven'].includes(report.policy.reported) ||
      !['missing','passed','failed'].includes(report.measurements) ||
      (status === 'satisfied' && (report.measurements !== 'passed' ||
        report.policy.reported !== (report.policy.level === 4 ? 'proved' : 'not_required')))) {
    throw Error('Inconsistent gate report. Use the development CLI and check the selection.');
  }
  return { selection, report };
}

async function readReview(selection, signal) {
  if (selection.gate) return readGate(selection, signal);
  const args = flags(selection);
  const invoke = async extra => parse(await run(selection.cli, [...args, ...extra], selection.cwd, signal));
  const packet = await invoke([]);
  if (!['pending_review', 'no_changes'].includes(packet.status) || !Array.isArray(packet.files) ||
      !packet.files.every(path => typeof path === 'string') || !Array.isArray(packet.questions) ||
      typeof packet.patch !== 'string') throw Error('Expected a local review packet from the CLI.');
  const report = selection.result ? await invoke(['--result', selection.result]) : packet;
  if (report.evidenceId !== packet.evidenceId ||
      (selection.result && !['ask', 'keep', 'no_findings', 'findings'].includes(report.status))) {
    throw Error('Review evidence changed. Start a new review.');
  }
  const locations = report.status === 'findings' ? report.findings : report === packet ? packet.questions : [];
  const paths = new Set(packet.files);
  if (!Array.isArray(locations) || !locations.every(item =>
    paths.has(item?.path) && Number.isSafeInteger(item.line) && item.line > 0 &&
    /^NS\d{2}$/.test(item.rule) && (report === packet || ['old', 'new'].includes(item.side)))) {
    throw Error('Unsupported CLI locations.');
  }
  return { selection: { ...selection }, packet, report, locations };
}

async function assertCurrent(review, signal) {
  const current = await readReview(review.selection, signal);
  if (!isDeepStrictEqual(current.packet, review.packet) || !isDeepStrictEqual(current.report, review.report)) {
    throw Error('Review evidence changed. Start a new review.');
  }
}

async function location(review, index, signal) {
  const item = Number.isSafeInteger(index) && review.locations[index];
  if (!item) throw Error('Choose a location from the current review.');
  await assertCurrent(review, signal);
  // Local questions cite the added side. Findings explicitly name old or new.
  const side = item.side ?? 'new';
  const revision = side === 'old' ? review.packet.from : review.packet.to;
  if (revision !== 'index' && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)) {
    throw Error('This location has no selected source revision.');
  }
  const { cli, git, cwd } = review.selection;
  // An explicit stage keeps a literal path such as 0:order.js out of Git's stage syntax.
  const [source, rule] = await Promise.all([
    run(git, ['--no-pager', '--no-optional-locks', '-c', 'core.fsmonitor=false', 'show',
      '--no-ext-diff', '--no-textconv', `${revision === 'index' ? ':0' : revision}:${item.path}`], cwd, signal),
    run(cli, ['explain', item.rule], cwd, signal),
  ]);
  // Recheck the mutable index/refs and local reply after the source read too.
  await assertCurrent(review, signal);
  if (/\r(?!\n)/.test(source)) {
    throw Error('Standalone CR line endings cannot be mapped to Git lines. Inspect the patch in the CLI.');
  }
  const lines = source.split('\n');
  if (item.line > lines.length || (item.line === lines.length && lines.at(-1) === '')) {
    throw Error('The selected source does not contain the reported line.');
  }
  return { source, rule, item, side, revision };
}

module.exports = { readReview, assertCurrent, location, statuses, coverage };
