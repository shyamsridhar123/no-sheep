import test from 'node:test';
import assert from 'node:assert/strict';
import { steps, hasEvidence } from '../scripts/build-plan.mjs';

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
