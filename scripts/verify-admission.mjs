// Local developer check of the actual, dependency-free admission function.
// This does not issue an owner receipt or establish the correctness of assess().
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { inCI } from './entry.mjs';

const [verus, ...extra] = process.argv.slice(2);
if (inCI() || !verus || extra.length || !isAbsolute(verus) ||
    (process.platform === 'win32' && !/\.exe$/i.test(verus))) {
  throw Error('Local use only: node scripts/verify-admission.mjs ABSOLUTE_TRUSTED_VERUS');
}
const source = readFileSync(new URL('../src/gate/admission.rs', import.meta.url));
// Review the whole input including specifications and mutation sites on every change.
const digest = createHash('sha256').update(source).digest('hex');
if (digest !== '050318bebcf5b298a97a23a5b1481af475e13d763c472ae10488625f6e0a8073') {
  throw Error('Unreviewed admission source. Check its body, contract and controls before updating the pin.');
}
const body = source.toString().replace(/^(\s*)\/\/% /gm, '$1').replace('-> bool', '-> (allowed: bool)');
const controls = [
  ['ignore blockers', 'blocked || ', ''],
  ['skip review', 'level >= 3 && !reviewed', 'level > 3 && !reviewed'],
  ['unknown level', '1..=4', '1..=5'],
  ['vacuous proof', '(level == 4) != (required > 0) || ', ''],
  ['missing results', ' || results.len() != required', ''],
  ['accept unproved', 'if results[i] != 1 {\n            return false;', 'if results[i] != 1 {\n            return true;'],
  ['reject everything', '\n    true\n', '\n    false\n'],
];
const dir = mkdtempSync(join(realpathSync(tmpdir()), 'no-sheep-verus-'));
function verify(input, name) {
  writeFileSync(join(dir, 'policy.rs'), 'use vstd::prelude::*;\nverus! {\n' + input + '\n}\n');
  const run = spawnSync(verus, ['--crate-type', 'lib', '--output-json', '--rlimit', '10', 'policy.rs'],
    { cwd: dir, timeout: 60_000, encoding: 'utf8', windowsHide: true });
  if (run.error || run.signal || run.status === null) throw Error('Verifier unavailable or interrupted');
  const report = JSON.parse(run.stdout);
  const result = report['verification-results'];
  if (report.verus?.commit !== 'aef82eda71838deef4a8cd0260fda6c9504be9b9' ||
      result?.['is-verifying-entire-crate'] !== true || result['encountered-vir-error'] !== false ||
      !Object.hasOwn(report['func-details'], 'policy::permits')) throw Error('Unexpected verifier or scope');
  if (!name) {
    if (run.status !== 0 || result.success !== true || result['encountered-error'] !== false ||
        result.verified !== 2 || result.errors !== 0) throw Error('Admission contract unproven');
  } else if (run.status === 0 || result.success !== false || result.errors !== 1 ||
             !/^error: postcondition not satisfied\r?$/m.test(run.stderr)) {
    throw Error('Control did not fail at the contract: ' + name);
  }
}
try {
  verify(body);
  for (const [name, before, after] of controls) {
    if (body.split(before).length !== 2) throw Error('Missing or ambiguous control: ' + name);
    verify(body.replace(before, after), name);
  }
  console.log(JSON.stringify({ component: 'gate::admission::permits', sha256: digest, verified: true, controls: controls.length }));
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
