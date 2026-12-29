import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { steps, hasEvidence } from '../scripts/build-plan.mjs';
import RequiredChecks, { required } from './required.js';

test('the local Verus check pins the production predicate and refuses CI even with an empty marker', () => {
  const digest = createHash('sha256').update(readFileSync('src/gate/admission.rs')).digest('hex');
  const driver = 'scripts/verify-admission.mjs';
  assert.ok(readFileSync(driver, 'utf8').includes("digest !== '" + digest + "'"));
  const attempt = spawnSync(process.execPath, [driver, process.execPath], {
    env: { ...process.env, CI: '' }, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(attempt.status, 1);
  assert.match(attempt.stderr, /Local use only/);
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
