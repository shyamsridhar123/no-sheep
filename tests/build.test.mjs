import test from 'node:test';
import assert from 'node:assert/strict';
import { steps, hasEvidence } from '../scripts/build-plan.mjs';

test('advisory reviews require complete passes or an observed failing step', () => {
  const results = steps.map(([name]) => ({name, exit:0}));
  const build = {clean:true, finished:new Date(), status:'passed', steps:results};
  assert.ok(hasEvidence(build));
  assert.ok(!hasEvidence({...build, steps:[]}));
  assert.ok(!hasEvidence({...build, steps:results.filter(s => s.name !== 'Browser parity')}));
  assert.ok(!hasEvidence({...build, steps:results.toReversed()}));
  results.at(-1).exit=1;
  assert.ok(!hasEvidence(build));
  assert.ok(hasEvidence({...build,status:'failed'}));
});
