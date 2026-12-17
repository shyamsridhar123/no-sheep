// Optional adapter for a trusted test process, not code to load from a proposed change.
// No-Sheep selects the blobs and decides the gate. Only the caller knows how to measure them.
import { execFileSync, spawnSync } from 'node:child_process';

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

export async function prove({ cli = 'no-sheep', cwd, env = process.env, plan, pin, scope, result }, measure, alternative) {
  const args = ['gate', ...scope, '--plan', plan, '--pin', pin, '--json'];
  if (result !== undefined) args.push('--result', result);
  function gate(proof) {
    const run = spawnSync(cli, proof ? [...args, '--proof', '-'] : args, {
      cwd, env, input: JSON.stringify(proof), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
    });
    if (run.error) throw run.error;
    if (![0, 3].includes(run.status)) throw Error(run.stderr || 'Gate failed');
    const report = JSON.parse(run.stdout);
    if (report.version !== 1 || report.planId !== pin ||
        report.status !== (run.status === 0 ? 'satisfied' : 'blocked')) throw Error('Unexpected gate response');
    return report;
  }
  const request = gate();
  if (request.blockers.some(b => b.code !== 'missing_proof')) return request;
  const { files, blobs, probes, planId, evidenceId } = request;
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  function read(oid) {
    if (oid === null) return null;
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)) throw Error('Invalid blob ID');
    return utf8.decode(execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', oid], {
      cwd, env: { ...env, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1' }, maxBuffer: 2 * 1024 * 1024,
    }));
  }
  const snapshot = side => new Map(files.map((path, i) => [path, read(blobs[i][side])]));
  const baseline = snapshot('before');
  const candidate = snapshot('after');
  const before = { ...await measure(new Map(baseline)) };
  const ids = Object.keys(before);
  if (!ids.length || ids.some(id => typeof before[id] !== 'string')) {
    throw Error('Expected named string observations on the baseline');
  }
  async function observe(variant) {
    const values = { ...await measure(variant) };
    if (Object.keys(values).length !== ids.length ||
        ids.some(id => !Object.hasOwn(values, id) || typeof values[id] !== 'string')) {
      throw Error('Expected the same named string observations for every trial');
    }
    return values;
  }
  const after = await observe(new Map(candidate));
  const observations = ids.map(id => ({ id, before: before[id], after: after[id] }));
  const reductions = [];
  const normalized = new Set();
  const omit = new Map();
  for (const [probe, task] of probes.entries()) {
    const smaller = new Map(candidate);
    if (task.kind === 'omit') {
      const path = files[task.file];
      if (!omit.has(path)) omit.set(path, omissions(baseline.get(path), candidate.get(path)));
      smaller.set(path, omit.get(path)(task));
    } else if (task.kind === 'drop_key') {
      // Probe semantic JSON only. If serialization changes observed behavior, stop.
      const path = files[task.file];
      const config = JSON.parse(candidate.get(path));
      if (!Object.hasOwn(config, task.key)) throw Error('Missing selected JSON key');
      if (!normalized.has(path)) {
        smaller.set(path, JSON.stringify(config));
        const control = await observe(new Map(smaller));
        if (ids.some(id => control[id] !== after[id])) throw Error('JSON normalization affected behavior');
        normalized.add(path);
      }
      delete config[task.key];
      smaller.set(path, JSON.stringify(config));
    } else if (task.kind === 'alternative' && alternative) {
      // Only a trusted callback can supply the specific smaller variant. Never eval a suggestion.
      const source = await alternative(task, candidate.get(task.path));
      if (typeof source !== 'string') throw Error('Expected alternative source text');
      smaller.set(task.path, source);
    } else continue; // missing reduction stays blocked
    const values = await observe(smaller);
    for (const check of ids) reductions.push({ probe, check, actual: values[check] });
  }
  return gate({ version: 1, planId, evidenceId, observations, reductions });
}
