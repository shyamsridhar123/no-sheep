// Optional adapter for a trusted test process, not code to load from a proposed change.
// No-Sheep selects the blobs and decides the gate. Only the caller knows how to measure them.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, parse, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

const MiB = 1024 * 1024;
const expired = () => Object.assign(Error('PDD proof timed out'), { code: 'ETIMEDOUT' });

// Only a drive with a separator or a UNC root fixes both the drive and directory.
function qualifiedRoot(root) {
  return root.length > 1 && isAbsolute(root);
}

// A semicolon inside a quoted directory is part of its name. Never search
// fragments of a relative or unterminated entry as separate directories.
function* windowsPathDirs(value) {
  let start = 0;
  for (let end = 0; end <= value.length; end++) {
    if (end < value.length && value[end] !== delimiter) continue;
    const first = value[start];
    const quoted = first === '"' || first === "'";
    if (quoted && (end === start + 1 || value[end - 1] !== first)) continue;
    const dir = quoted ? value.slice(start + 1, end - 1) : value.slice(start, end);
    if (qualifiedRoot(parse(dir).root)) yield dir;
    start = end + 1;
  }
}

// The Windows launcher needs an explicit application path. Never search a
// proposal's working directory for a bare command name.
function windowsExecutable(cli, cwd, env = process.env, checkTime) {
  const { root, ext: extension } = parse(cli);
  if (root && !qualifiedRoot(root)) {
    throw Object.assign(Error('Ambiguous Windows command path'), { code: 'EINVAL' });
  }
  // Batch files can turn literal arguments into shell commands.
  if (extension && extension.toLowerCase() !== '.exe') {
    throw Object.assign(Error('Timed Windows commands require an .exe target'), { code: 'EINVAL' });
  }
  const name = extension ? cli : cli + '.exe';
  let dirs;
  if (/[\\/]/.test(cli)) {
    dirs = [cwd ?? '.'];
  } else {
    // Node includes inherited enumerable keys and keeps the first spelling in lexical order.
    let pathKey;
    for (const key in env) {
      if (key.toUpperCase() === 'PATH' && (pathKey === undefined || key < pathKey)) pathKey = key;
    }
    dirs = pathKey === undefined ? [] : windowsPathDirs(env[pathKey] ?? '');
  }
  let denied;
  for (const dir of dirs) {
    const file = resolve(dir, name);
    checkTime();
    try {
      if (statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
    } catch (error) {
      checkTime();
      if (error.code !== 'EACCES' && error.code !== 'EPERM') throw error;
      denied ??= error;
    }
  }
  checkTime();
  if (denied) throw denied;
  throw Object.assign(Error('Missing executable'), { code: 'ENOENT' });
}

// Linux keeps orphaned zombies in the group until init or a subreaper
// collects them. A zombie leader can still have live threads.
function linuxMember(pid, pgid) {
  let stat;
  try { stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ESRCH') return;
    throw error;
  }
  // comm can include spaces and ')'. Fields 3, 5 and 20 follow it.
  const end = stat.lastIndexOf(')');
  const fields = stat.slice(end + 2).split(' ', 18);
  if (end < 0 || !stat.startsWith(`${pid} (`) || fields.length !== 18 || !/^\d+$/.test(fields[2])) {
    throw Error('Invalid process status');
  }
  if (Number(fields[2]) !== pgid) return 'other';
  return fields[0] === 'Z' && fields[17] === '1' ? 'zombie' : 'live';
}

function groupProbe(pgid) {
  let worker;
  return () => {
    process.kill(-pgid, 0); // ESRCH is the usual fast path on every POSIX host.
    if (process.platform !== 'linux') return true;
    try {
      // Avoid scanning every process on every poll while a worker is busy.
      if (worker && linuxMember(worker, pgid) === 'live') return true;
      const pids = new Set(readdirSync('/proc'));
      let zombie = false;
      for (const pid of pids) {
        if (!/^\d+$/.test(pid)) continue;
        const state = linuxMember(pid, pgid);
        if (state === 'live') {
          worker = pid;
          return true;
        }
        if (state === 'zombie') zombie = true;
        if (state === undefined) pids.delete(pid); // Recheck a vanished PID if it reappears.
      }
      if (!zombie || readlinkSync('/proc/self') !== String(process.pid)) return true;
      const mount = readFileSync('/proc/self/mounts', 'utf8').match(/^\S+ \/proc proc (\S+)/m);
      if (!mount || mount[1].includes('hidepid=')) return true;
      // A worker may have forked and exited since we listed the directory.
      return readdirSync('/proc').some(pid => /^\d+$/.test(pid) && !pids.has(pid));
    } catch {
      return true; // Incomplete inspection cannot establish completion.
    }
  };
}

// The leader can exit while a redirected worker is still in its group.
// Allow the controller to relay SIGTERM to its own gate before escalating.
async function stopGroup(child, signal, active) {
  const group = -child.pid;
  try {
    process.kill(group, signal);
    const start = process.hrtime.bigint();
    let forced = signal === 'SIGKILL';
    for (;;) {
      await wait(20);
      if (!active()) return;
      const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
      if (!forced && elapsed >= 500) {
        process.kill(group, 'SIGKILL');
        forced = true;
      }
      if (elapsed >= 2000) return;
    }
  } catch (error) {
    if (error.code !== 'ESRCH' && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
}

export function runCli(cli, args, options) {
  const { timeout } = options;
  return executeCli(cli, args, options, timeout === undefined ? undefined : performance.now() + timeout);
}

// Keep the original deadline across lookup, startup and worker cleanup.
function executeCli(cli, args, { cwd, env, input, maxBuffer, killSignal = 'SIGKILL' }, end) {
  if (end === undefined) return spawnSync(cli, args, { cwd, env, input, maxBuffer, windowsHide: true });
  const win = process.platform === 'win32';
  let cancel;
  return new Promise((resolve, reject) => {
    function checkTime() {
      if (performance.now() >= end) throw expired();
    }
    // Install before spawning: a supervised POSIX gate has its own group, so
    // the controller must relay the watchdog signal even during startup.
    cancel = () => stop(expired());
    if (!win && process.env.NO_SHEEP_SUPERVISOR_END_MS) process.once('SIGTERM', cancel);
    const argv0 = win && windowsExecutable(cli, cwd, env, checkTime);
    checkTime();
    const child = win
      ? spawn(join(import.meta.dirname, '../target/windows-job.exe'), args, {
          cwd, env, windowsHide: true, argv0, stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
        })
      : spawn(cli, args, { cwd, env, detached: true });
    const active = !win && child.pid && groupProbe(child.pid);
    let failure, cleanup, watchdog;
    const timer = setTimeout(cancel, Math.max(1, Math.ceil(end - performance.now())));
    function stop(error) {
      if (failure) return;
      failure = error;
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (!child.pid) return;
      if (!win) {
        cleanup = stopGroup(child, killSignal, active);
        return;
      }
      if (child.exitCode === null && child.signalCode === null) {
        // Closing the private pipe requests cleanup. If the launcher itself
        // stalls, closing its last job handle also terminates the tree.
        child.stdio[3].destroy();
        watchdog = setTimeout(() => child.kill('SIGKILL'), 2500);
      }
    }
    function collect(stream) {
      const chunks = [];
      let size = 0;
      stream?.on('error', stop).on('data', chunk => {
        if ((size += chunk.length) > maxBuffer) stop(Error('PDD CLI output exceeded its limit'));
        else chunks.push(chunk);
      });
      return chunks;
    }
    child.once('error', stop);
    child.stdio?.[3]?.on('error', stop);
    const out = collect(child.stdout), err = collect(child.stderr);
    child.once('close', async (status, signal) => {
      // Redirected workers can outlive both the leader and its pipes. Keep the
      // original timer armed until the group exits or cancellation starts.
      if (active) {
        while (!failure && performance.now() < end) {
          try { if (!active()) break; }
          catch (error) {
            if (error.code !== 'ESRCH') stop(error);
            break;
          }
          await wait(20);
        }
      }
      clearTimeout(timer);
      clearTimeout(watchdog);
      if (!failure && performance.now() >= end) cancel();
      if (cleanup) await cleanup;
      if (failure) reject(failure);
      else resolve({ status, signal, stdout: Buffer.concat(out), stderr: Buffer.concat(err) });
    });
    child.stdin?.on('error', stop).end(input);
  }).finally(() => process.off('SIGTERM', cancel));
}

function validProbe(task, files) {
  if (task.kind === 'alternative') {
    return files.includes(task.path) && Number.isSafeInteger(task.line) && task.line > 0 &&
      ['rule', 'precedent', 'question', 'cost', 'alternative', 'preserve', 'check']
        .every(key => typeof task[key] === 'string' && task[key]);
  }
  if (!Number.isInteger(task.file) || !files[task.file]) return false;
  if (task.kind === 'drop_key') return typeof task.key === 'string';
  return task.kind === 'omit' && [task.old, task.new].every(range => Number.isSafeInteger(range?.start) &&
    Number.isSafeInteger(range.end) && range.start >= 0 && range.end >= range.start);
}

// Git supplies edits in order. Walk each original string once instead of splitting
// both full files for every probe. A final line without LF still counts.
function cursor(text) {
  let line = 0, pos = 0;
  return end => {
    if (end < line) throw Error('Unordered edits');
    while (line < end) {
      if (pos >= text.length) throw Error('Edit outside selected blobs');
      const nl = text.indexOf('\n', pos);
      pos = nl < 0 ? text.length : nl + 1;
      line++;
    }
    return pos;
  };
}

function omissions(before, after) {
  if (before === null || after === null) return () => before; // whole-file addition/deletion
  const left = cursor(before), right = cursor(after);
  return ({ old, new: next }) => after.slice(0, right(next.start)) +
    before.slice(left(old.start), left(old.end)) + after.slice(right(next.end));
}

// Rust already checked JSON syntax and unique top-level names. Locate only the
// requested members; reserializing the rest can change a first-key-wins reader.
function keyOmissions(text, wanted) {
  const cuts = new Map();
  let depth = 0, comma, start, key;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const open = i;
      while (++i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++;
      }
      if (depth === 1 && key === undefined) {
        start = open;
        key = JSON.parse(text.slice(open, i + 1));
      }
    } else if (c === '{' || c === '[') depth++;
    else if (depth === 1 && (c === ',' || c === '}')) {
      if (wanted.has(key)) {
        // Drop the preceding comma, or the following separator for a first member.
        const end = comma === undefined && c === ',' ? text.indexOf('"', i + 1) : i;
        cuts.set(key, [comma ?? start, end]);
      }
      if (c === '}') break;
      comma = i;
      key = undefined;
    } else if (c === '}' || c === ']') depth--;
  }
  return name => {
    const cut = cuts.get(name);
    if (!cut) throw Error('Missing selected JSON key');
    return text.slice(0, cut[0]) + text.slice(cut[1]);
  };
}

export async function prove({
  cli = 'no-sheep', cwd, env = process.env, plan, pin, scope, result, verification, timeoutMs, onRequest, onProof, reviewPacket,
}, measure, alternative) {
  const timed = timeoutMs !== undefined;
  if (timed && (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2 ** 31 - 1)) {
    throw new RangeError('timeoutMs must be an integer from 1 to 2147483647');
  }
  const deadline = timed ? performance.now() + timeoutMs : undefined;
  function remaining() {
    if (!timed) return;
    const ms = Math.ceil(deadline - performance.now());
    if (ms <= 0) throw expired(); // A zero subprocess timeout disables the limit.
    return ms;
  }

  // A timer can stop waiting for an async trial, but cannot interrupt synchronous JS.
  async function trial(fn, ...args) {
    remaining();
    let value = fn(...args);
    if (timed && typeof value?.then === 'function') {
      let timer;
      try {
        value = await Promise.race([value, new Promise((_, reject) => {
          timer = setTimeout(() => reject(expired()), remaining());
        })]);
      } finally { clearTimeout(timer); }
    }
    remaining();
    return value;
  }

  function notify(callback, data) {
    remaining();
    const reply = callback(data);
    if (typeof reply?.then === 'function') {
      Promise.resolve(reply).catch(() => {});
      throw new TypeError('PDD observers must be synchronous');
    }
    remaining();
  }

  const args = ['gate', ...scope, '--plan', plan, '--pin', pin, '--json'];
  if (result !== undefined) args.push('--result', result);
  if (verification !== undefined) args.push('--verification', verification);
  const formal = item => item.code === 'formal_unproven' || item.code === 'formal_refuted';
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  async function gate(input, request) {
    const extra = input ? ['--proof', '-'] : reviewPacket === true && result === undefined ? ['--review-packet'] : [];
    const run = await executeCli(cli, [...args, ...extra], { cwd, env, input, maxBuffer: 8 * MiB }, deadline);
    if (run.error) throw run.error;
    if (run.signal || ![0, 3].includes(run.status)) throw Error(run.stderr?.toString() || 'Gate failed');
    const report = JSON.parse(utf8.decode(run.stdout));
    const { status, blockers } = report;
    if (report.version !== 1 || report.planId !== pin ||
        status !== (run.status === 0 ? 'satisfied' : 'blocked') ||
        !Array.isArray(blockers) || !blockers.every(b => typeof b?.code === 'string') ||
        (blockers.length === 0) !== (run.status === 0) ||
        (request ? blockers.some(b => b.code === 'missing_proof') : run.status !== 3)) {
      throw Error('Unexpected gate response');
    }
    // An older CLI has no measurement summary. All selection and formal fields stay fixed.
    const summary = {};
    if (request && Object.hasOwn(request, 'measurements')) {
      const expected = blockers.some(item => !formal(item)) ? 'failed' : 'passed';
      if (request.measurements !== 'missing' || report.measurements !== expected ||
          !isDeepStrictEqual(request.blockers.filter(formal), blockers.filter(formal))) {
        throw Error('Inconsistent PDD measurements');
      }
      summary.measurements = report.measurements;
    }
    if (request && Object.hasOwn(request, 'measurementId')) {
      if (request.measurementId !== null) throw Error('Unexpected measurements before submission');
      // As in pr-evidence, the selected repository determines the Git object format.
      summary.measurementId = createHash(pin.length === 40 ? 'sha1' : 'sha256')
        .update('blob ' + Buffer.byteLength(input) + '\0').update(input).digest('hex');
    }
    if (request && !isDeepStrictEqual(report, { ...request, status, blockers, ...summary })) {
      throw Error('PDD gate selection changed');
    }
    remaining();
    return report;
  }
  const request = await gate();
  const { files, blobs, probes, planId, evidenceId, from, to, baseTip, reviewStatus } = request;
  const staged = scope.includes('--staged');
  const oid = id => typeof id === 'string' && id.length === pin.length && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id);
  if (![planId, evidenceId, from].every(oid) || request.scope !== (staged ? 'staged' : 'base') ||
      (staged ? to !== 'index' || baseTip !== null : !oid(to) || !oid(baseTip)) ||
      ![files, blobs, probes].every(Array.isArray) || files.length !== blobs.length ||
      new Set(files).size !== files.length || files.some(path => typeof path !== 'string' || !path) ||
      probes.length > 64 || !probes.every(task => validProbe(task, files))) {
    throw Error('Unexpected gate response');
  }
  for (const { before, after } of blobs) {
    if (before === after || ![before, after].every(id => id === null || oid(id))) throw Error('Invalid blob ID');
  }
  // A failed or outstanding formal obligation must not hide a measured regression.
  // Keep the original blocker list intact for comparison and the caller's report.
  const ready = isDeepStrictEqual(request.blockers.filter(item => !formal(item)), [{ code: 'missing_proof' }]);
  if (ready && request.blockers.some(formal) &&
      (request.policy?.level !== 4 || request.measurements !== 'missing' || result === undefined)) {
    throw Error('Unexpected formal gate response');
  }
  const reviewOK = result === undefined ? reviewStatus === 'pending_review' : ['keep', 'no_findings'].includes(reviewStatus);
  if (ready && (!files.length || !reviewOK || (reviewStatus !== 'keep' && probes.some(p => p.kind === 'alternative')))) {
    throw Error('Unexpected gate response');
  }
  if (onRequest !== undefined) notify(onRequest, structuredClone(request));
  if (!ready) return request;

  let blobBudget = timed ? 8 * MiB : Infinity;
  function read(id) {
    if (id === null) return null;
    const data = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', id], {
      cwd, env: { ...env, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1' }, stdio: 'pipe',
      timeout: remaining(), killSignal: 'SIGKILL', maxBuffer: Math.min(2 * MiB, blobBudget + 1),
    });
    blobBudget -= data.length;
    if (blobBudget < 0) throw Error('Selected blobs exceed 8 MiB');
    return utf8.decode(data);
  }
  const snapshot = side => new Map(files.map((path, i) => [path, read(blobs[i][side])]));
  const baseline = snapshot('before');
  const candidate = snapshot('after');
  const before = { ...await trial(measure, new Map(baseline)) };
  const ids = Object.keys(before);
  if (!ids.length || ids.some(id => typeof before[id] !== 'string')) {
    throw Error('Expected named string observations on the baseline');
  }
  async function observe(variant) {
    const values = { ...await trial(measure, variant) };
    if (Object.keys(values).length !== ids.length ||
        ids.some(id => !Object.hasOwn(values, id) || typeof values[id] !== 'string')) {
      throw Error('Expected the same named string observations for every trial');
    }
    return values;
  }
  const after = await observe(new Map(candidate));
  const proof = { version: 1, planId, evidenceId, observations: [], reductions: [] };
  let proofBytes = timed ? Buffer.byteLength(JSON.stringify(proof)) : 0;
  function append(rows, row) {
    if (timed) {
      // Count encoded rows and separators, not the entire growing proof on every trial.
      if (Object.values(row).some(value => value.length > MiB - proofBytes)) throw Error('PDD proof exceeds 1 MiB');
      proofBytes += Buffer.byteLength(JSON.stringify(row)) + (rows.length ? 1 : 0);
      if (proofBytes > MiB) throw Error('PDD proof exceeds 1 MiB');
    }
    rows.push(row);
  }
  for (const id of ids) append(proof.observations, { id, before: before[id], after: after[id] });
  const drop = new Map();
  const omit = new Map();
  for (const [probe, task] of probes.entries()) {
    const smaller = new Map(candidate);
    if (task.kind === 'omit') {
      const path = files[task.file];
      if (!omit.has(path)) omit.set(path, omissions(baseline.get(path), candidate.get(path)));
      smaller.set(path, omit.get(path)(task));
    } else if (task.kind === 'drop_key') {
      const path = files[task.file];
      if (!drop.has(path)) {
        const keys = probes.filter(p => p.kind === 'drop_key' && p.file === task.file).map(p => p.key);
        drop.set(path, keyOmissions(candidate.get(path), new Set(keys)));
      }
      smaller.set(path, drop.get(path)(task.key));
    } else {
      if (!alternative) continue; // missing reduction stays blocked
      // Only a trusted callback can supply the specific smaller variant. Never eval a suggestion.
      const source = await trial(alternative, { ...task }, candidate.get(task.path));
      if (typeof source !== 'string') throw Error('Expected alternative source text');
      smaller.set(task.path, source);
    }
    const values = await observe(smaller);
    for (const check of ids) append(proof.reductions, { probe, check, actual: values[check] });
  }
  // The observer can hash the submitted proof, not rewrite it.
  const input = JSON.stringify(proof);
  if (timed && Buffer.byteLength(input) > MiB) throw Error('PDD proof exceeds 1 MiB');
  if (onProof !== undefined) notify(onProof, proof);
  return gate(input, request);
}
