// Run from the target repository. Only the owner supplies the CLI, plan, pin and records.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { prove } from './pdd.mjs';

try {
  const [cli, plan, pin, records, ...extra] = process.argv.slice(2);
  if (!cli || !isAbsolute(cli) || !records || extra.length) {
    throw Error('Usage: node check-evidence.mjs ABSOLUTE_CLI PLAN PIN RECORDS');
  }
  const data = JSON.parse(readFileSync(records, 'utf8'));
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
  const report = await prove({ cli, cwd: process.cwd(), plan, pin, scope: ['--staged'] }, files => {
    const snapshot = Object.fromEntries([...files].map(([path, text]) =>
      [path, text === null ? null : createHash('sha256').update(text).digest('hex')]));
    const row = lookup.get(key(snapshot));
    if (!row) throw Error('Missing measurements for selected snapshot: ' + key(snapshot));
    return row;
  });
  console.log(JSON.stringify({ status: report.status, evidenceId: report.evidenceId, blockers: report.blockers }));
  if (report.status !== 'satisfied') process.exitCode = 3;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
