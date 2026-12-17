import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { trial } from '../scripts/measure.mjs';

const MiB = 1024 * 1024;
const files = text => new Map([['sample.js', text]]);
const question = { kind: 'alternative', path: 'sample.js', rule: 'NS09', line: 1, alternative: 'throw Error()' };
const valid = `export const measure = () => ({ label: 'AB' });`;
const failed = { message: 'Measurement failed', code: 'measurement_failed' };
const reject = (source, data = new Map(), q) => assert.throws(() => trial(source, data, q), failed);

test('NS-513: each owner trial gets fresh data, including exact source text, empty strings and deletions', () => {
  const blob = '\uFEFFthrow Error("not a module to load");\r\n// café 🐑';
  const data = files(blob).set('gone', null).set('empty', '');
  const source = `
    let calls = 0;
    export async function measure(files) {
      if (!(files instanceof Map) || files.get('gone') !== null) throw Error();
      const results = { ['__proto__']: files.get('sample.js'), blank: files.get('empty'), calls: String(++calls) };
      files.clear();
      return results;
    }`;
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(trial(source, data), { ['__proto__']: blob, blank: '', calls: '1' });
    assert.equal(data.size, 3);
  }
});

test('NS-513: only the owner supplies a question-specific alternative; empty is not missing', () => {
  const source = valid + `
    export async function alternative(q, text) {
      if (q.constructor !== Object || q.line !== 1 || q.rule !== 'NS09') throw Error();
      return text.slice(text.indexOf('\\n') + 1);
    }`;
  const data = files('// call();\r\n\uFEFFcall();\r\n').set('other', 'unrelated');
  assert.equal(trial(source, data, question, 5_000), '\uFEFFcall();\r\n');
  assert.equal(trial(source, files('// only\n'), question), '');
  reject(valid, data, question);
  reject(source, new Map(), question);
  reject('export const alternative = () => null;', data, question);
  reject('export const alternative = () => "\\ud800";', data, question);
});

test('NS-513: no host globals, code generation, file imports or other dependency loading', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep-dependency-'));
  const file = join(cwd, 'helper.mjs');
  writeFileSync(file, valid);
  t.after(() => { unlinkSync(file); rmdirSync(cwd); });
  const absent = `export const measure = () => ({ extra:
    ['process', 'require', 'Buffer', 'console', 'fetch', 'WebSocket'].filter(k => k in globalThis).join() });`;
  assert.deepEqual(trial(absent, new Map()), { extra: '' });
  for (const name of ['node:fs', 'node:child_process', pathToFileURL(file).href]) {
    reject(`import ${JSON.stringify(name)};` + valid);
  }
  reject(`await import('data:text/javascript,export default 1');` + valid);
  reject(`Function('return 1')();` + valid);
});

test('NS-513: reject incomplete or lossy observations before serializing them', () => {
  reject('export default () => ({});');
  for (const result of ['null', '{}', `['AB']`, `{ ' ': 'AB' }`, `Object.create({ id: 'AB' })`,
    `{ id: 'AB', failed: undefined }`, `{ id: 42 }`, `{ id: 'AB', [Symbol()]: 'missing' }`,
    `{ id: '\\ud800' }`, `{ toJSON() { return { id: 'AB' } } }`]) {
    reject(`export const measure = () => (${result});`);
  }
  reject(`export const measure = () => { console.log('noise'); return { id: 'AB' }; };`);
  reject(`export const measure = () => { Promise.reject(Error('late')); return { id: 'AB' }; };`);
});

test('NS-513: no zero or unbounded deadlines; stop both loops and unsettled promises', () => {
  for (const timeout of [0, -1, 0.5, 5_001, Infinity]) {
    assert.throws(() => trial(valid, new Map(), undefined, timeout), failed);
  }
  assert.throws(() => trial('export function measure() { for (;;) {} }', new Map(), undefined, 300),
    { code: 'ETIMEDOUT', message: failed.message });
  reject('export const measure = () => new Promise(() => {});');
});

test('NS-513: bound UTF-8 bytes, preserving exact limits rather than truncating', () => {
  const source = (valid + '//').padEnd(MiB - 2) + 'é';
  const maxBlob = 'é'.repeat(MiB);
  assert.deepEqual(trial(source, files(maxBlob)), { label: 'AB' });
  reject(source + '!', files(''));
  reject(valid, files(maxBlob + '!'));
  reject(valid, files(undefined));
  const batch = new Map([['a', maxBlob], ['b', maxBlob], ['c', maxBlob], ['d', '']]);
  const spare = 8 * MiB - Buffer.byteLength(JSON.stringify({ source: valid, files: [...batch] }));
  batch.set('d', 'x'.repeat(spare));
  assert.deepEqual(trial(valid, batch), { label: 'AB' });
  batch.set('d', 'x'.repeat(spare + 1));
  reject(valid, batch);
  reject(valid, files('\0'.repeat(2 * MiB))); // Escapes alone can exhaust the wire budget.
  const echo = `export const measure = f => ({x:f.get('sample.js')});`;
  const boundary = 'é'.repeat((MiB - 8) / 2); // {"x":""} adds eight bytes.
  assert.ok(trial(echo, files(boundary)).x === boundary);
  reject(echo, files(boundary + '!'));
  const trim = `export const alternative = (q, text) => text.slice(1);`;
  assert.ok(trial(trim, files(maxBlob), question) === maxBlob.slice(1));
  reject(`export const alternative = () => 'x'.repeat(${2 * MiB + 1});`, files('x'), question);
});

test('NS-513: real child exits and diagnostics override valid evidence and never reach the caller', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep-privacy-'));
  t.after(() => rmdirSync(cwd));
  // As in pr-evidence.test.mjs, instrument the launch in a disposable process.
  // Inject faults outside the owner realm, which has no process or console.
  const driver = `
    import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import { existsSync, readdirSync } from 'node:fs';
    import assert from 'node:assert/strict';
    const { trial } = await import(process.argv[1]);
    process.env.NODE_OPTIONS = '--import=data:text/javascript,throw%20Error()';
    const spawn = cp.spawnSync;
    let fault, run, cwd;
    cp.spawnSync = (exe, args, options) => {
      cwd = options.cwd;
      assert.notEqual(cwd, process.cwd());
      assert.deepEqual(readdirSync(cwd), []);
      assert.ok(!args.join().includes('PRIVATE') && args.includes('--max-old-space-size=128'));
      const guard = 'if (process.env.SECRET || ["fs.read", "fs.write", "child", "worker"].some(s => process.permission.has(s))) throw Error();';
      run = spawn(exe, ['--import', 'data:text/javascript,' + encodeURIComponent(guard + fault), ...args], options);
      return run;
    };
    syncBuiltinESMExports();
    for (fault of ['process.exitCode=9', 'process.stdout.write(" ")', 'process.stderr.write("PRIVATE")', 'process.exit(0)']) {
      run = undefined;
      assert.throws(() => trial("export const measure = () => ({ id: 'PRIVATE' })", new Map()), ${JSON.stringify(failed)});
      assert.equal(run.status, fault === 'process.exitCode=9' ? 9 : 0);
      assert.equal(run.output[3].toString(), fault === 'process.exit(0)' ? '' : '{"id":"PRIVATE"}');
      assert.ok(!existsSync(cwd));
    }
    for (const stream of ['stdout', 'stderr']) {
      fault = 'process.' + stream + '.write("!".repeat(3 * 1024 * 1024))';
      assert.throws(() => trial(${JSON.stringify(valid)}, new Map()), ${JSON.stringify(failed)});
      assert.equal(run.error?.code, 'ENOBUFS');
    }
    fault = '';
    assert.throws(() => trial("throw Error('PRIVATE')", new Map()), ${JSON.stringify(failed)});`;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', driver,
    new URL('../scripts/measure.mjs', import.meta.url).href], {
    cwd, env: { SECRET: 'PRIVATE', NODE_V8_COVERAGE: '' }, timeout: 15_000, encoding: 'utf8', windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0);
  assert.equal(result.stdout + result.stderr, '');
});
