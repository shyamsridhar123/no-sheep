const node = process.execPath;
export const steps = [
  ['Rust format', 'cargo','fmt','--check'],
  ['Rust lints', 'cargo','clippy','--locked','--all-targets','--','-D','warnings'],
  ['Rust tests', 'cargo','test','--locked'],
  ['Catalog', 'cargo','run','--locked','--release','--target=host-tuple','--target-dir=target','--','check','anti-slop-catalog.json'],
  ...(process.platform === 'win32' ? [['Windows job launcher',node,'scripts/build-windows-job.mjs']] : []),
  ['Developer workflow (simulated)',node,'--test','tests/workflow.test.mjs','tests/editor.test.mjs'],
  ['Protected PDD (disposable fixtures)',node,'--test',
    '--test-reporter=spec','--test-reporter-destination=stdout',
    '--test-reporter=./tests/required-proof.mjs','--test-reporter-destination=stderr',
    'tests/protected-git.test.mjs','tests/measure.test.mjs','tests/protect.test.mjs','tests/supervise.test.mjs','tests/pr-proof.test.mjs'],
  ['Offline drift',node,'scripts/explorer.mjs','--check'],
  ['Refresh and evidence invariants',node,'--test','tests/drift.test.mjs','tests/build.test.mjs','tests/revision.test.mjs','tests/monitor.test.mjs','tests/pr-evidence.test.mjs'],
  ['Static docs',node,process.env.npm_execpath,'run','build'],
  ['Browser parity',node,process.env.npm_execpath,'run','test:browser'],
];

export function hasEvidence(build) {
  if (build?.clean !== true || !Array.isArray(build.steps)) return false;
  // Never forward free-form local annotations to advisory clients.
  if (Object.keys(build).some(k => !['revision','clean','started','finished','status','steps'].includes(k))) return false;
  for (const time of [build.started, build.finished]) {
    if (typeof time !== 'string' || !Number.isFinite(Date.parse(time)) || new Date(time).toISOString() !== time) return false;
  }
  if (Date.parse(build.started) > Date.parse(build.finished)) return false;
  const count = build.steps.length;
  if (count === 0 || count > steps.length) return false;
  if (!build.steps.every((step,i) => step?.name === steps[i][0] &&
      Object.keys(step).every(k => ['name','exit','ms'].includes(k)) &&
      (step.ms === undefined || (Number.isSafeInteger(step.ms) && step.ms >= 0)) &&
      (step.exit === null || Number.isInteger(step.exit)))) return false;
  if (build.status === 'passed') return count === steps.length && build.steps.every(s => s.exit === 0);
  return build.status === 'failed' && build.steps.slice(0,-1).every(s => s.exit === 0)
    && (build.steps.at(-1).exit === null || build.steps.at(-1).exit > 0);
}
