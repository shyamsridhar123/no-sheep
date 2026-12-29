import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { steps, hasEvidence } from '../scripts/build-plan.mjs';
import RequiredChecks, { required } from './required.js';
import { requiredProof } from './required-proof.mjs';

test('the verification command requires each proof test exactly once in its own file', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep required-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }));
  const [, node, ...args] = steps.find(([name]) => name === 'Protected PDD (disposable fixtures)');
  const summary = join(cwd, 'summary');
  const env = { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary };
  delete env.NODE_TEST_CONTEXT;
  mkdirSync(join(cwd, 'tests'));
  copyFileSync('tests/required-proof.mjs', join(cwd, 'tests/required-proof.mjs'));
  const [file, name] = requiredProof[0];
  const normal = 'test(' + JSON.stringify(name) + ', () => {});';
  function exercise(first, omit) {
    writeFileSync(summary, '');
    for (const path of args.filter(arg => arg.endsWith('.test.mjs'))) {
      const body = requiredProof.slice(1).filter(([id]) => path === 'tests/' + id + '.test.mjs')
        .map(([, title]) => 'test(' + JSON.stringify(title) + ', () => {});');
      // A passing namesake elsewhere must never count.
      if (path === 'tests/measure.test.mjs') body.push(normal);
      if (path === 'tests/' + file + '.test.mjs') body.push(first);
      writeFileSync(join(cwd, path), ["import test from 'node:test';", ...body].join('\n'));
    }
    const result = spawnSync(node, args, { cwd, env: { ...env, OMIT: omit }, encoding: 'utf8', timeout: 20_000 });
    assert.ifError(result.error);
    return { ...result, summary: readFileSync(summary, 'utf8') };
  }
  const nested = normal.replace('() => {}', "t => t.test('inner', u => u.test('leaf', () => {}))");
  const ok = exercise(nested + "test('unrelated', t => t.test('other', { skip: true }, () => {}));");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.summary, /required PDD regression tests passed/);
  for (const variant of ['', normal + normal, normal.replace('test(', 'test.skip('),
    nested.replace("'leaf',", "'leaf', { skip: true },"),
    nested.replace('() => {}', "v => v.todo('')"),
    normal.replace('() => {}', "t => t.todo('')"), normal.replace('{}', "{ throw Error('failed') }")]) {
    const result = exercise(variant);
    assert.equal(result.status, 1, variant);
    assert.equal(JSON.parse(result.stderr).test, name);
    assert.ok(result.summary.includes(name));
  }
  // Keep the real stream, but simulate Node releases without ancestry metadata.
  copyFileSync(join(cwd, 'tests/required-proof.mjs'), join(cwd, 'tests/original.mjs'));
  writeFileSync(join(cwd, 'tests/required-proof.mjs'), `
    import report from './original.mjs';
    export default async function* filter(events) {
      async function* legacy() {
        for await (const event of events) {
          if (event.type === 'test:pass' && event.data.nesting === 1) delete event.data[process.env.OMIT];
          yield event;
        }
      }
      yield* report(legacy());
    }
  `);
  for (const field of ['entryFile', 'testId', 'parentId']) {
    const result = exercise(nested, field);
    assert.equal(result.status, 1, field);
    assert.equal(JSON.parse(result.stderr).code, 'proof_test_metadata');
    assert.match(result.summary, /Node 24\.21\.0/);
  }
});

test('a namesake cannot replace a required browser check', t => {
  const errors = t.mock.method(console, 'error', () => {});
  const pass = (file, title) => ({ title, location: { file: join(import.meta.dirname, file) },
    expectedStatus: 'passed', outcome: () => 'expected' });
  const tests = Object.entries(required).flatMap(([file, titles]) => titles.map(title => pass(file, title)));
  const title = 'site keyboard family 320';
  const others = tests.filter(test => test.title !== title);
  const keyboard = pass('site.spec.js', title);
  const unrelated = pass('nested/site.spec.js', title);
  const run = (...cases) => {
    const reporter = new RequiredChecks();
    reporter.onBegin({}, { allTests: () => [...others, ...cases] });
    return reporter.onEnd();
  };
  assert.equal(run(keyboard, unrelated), undefined);
  for (const cases of [[unrelated], [unrelated, { ...keyboard, outcome: () => 'skipped' }],
    [{ ...keyboard, expectedStatus: 'failed' }], [keyboard, keyboard]]) {
    assert.deepEqual(run(...cases), {status:'failed'});
    assert.equal(errors.mock.calls.at(-1).arguments[0], `Missing or unsuccessful checks: site.spec.js: ${title}`);
  }
});

test('advisory reviews require complete passes or an observed failing step', () => {
  const results = steps.map(([name]) => ({name, exit:0}));
  const build = {clean:true, started:'2026-12-16T10:00:00.000Z', finished:'2026-12-16T10:00:01.000Z', status:'passed', steps:results};
  assert.ok(hasEvidence(build));
  for (const bad of [{ms:-1}, {ms:'private'}, {exit:'1'}, {notes:'private'}]) {
    const failed = {...build,status:'failed',steps:[{...results[0],exit:1,...bad}]};
    assert.ok(!hasEvidence(failed));
  }
  for (const bad of [{clean:'false'}, {finished:'not a date'}, {started:null}, {started:build.finished, finished:build.started}]) {
    assert.ok(!hasEvidence({...build,...bad}));
  }
  assert.ok(!hasEvidence({...build, steps:[]}));
  assert.ok(!hasEvidence({...build, steps:results.filter(s => s.name !== 'Browser parity')}));
  assert.ok(!hasEvidence({...build, steps:results.filter(s => s.name !== 'Protected PDD (disposable fixtures)')}));
  assert.ok(!hasEvidence({...build, steps:results.toReversed()}));
  results.at(-1).exit=1;
  assert.ok(!hasEvidence(build));
  assert.ok(hasEvidence({...build,status:'failed'}));
});

test('the release build targets the same directory as the simulated workflow even with Cargo overrides', () => {
  const release = steps.find(([name]) => name === 'Catalog');
  assert.ok(release.includes('--target-dir=target'));
  assert.ok(release.includes('--target=host-tuple'));
});
