import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Match the test and its source, as for the required browser checks. Node also
// emits test:pass for skipped and TODO tests, even with an empty reason.
export const requiredProof = [
  ['protect', 'NS-513: match the local gate on committed v1 compatibility, surplus settings and regressions'],
  ['protect', 'NS-513: formal results, replay and owner artifacts stay bound through confirmation'],
  ['protect', 'NS-513: pin exact plan, harness and CLI bytes before any execution'],
  ['protect', 'NS-513: a different commit with the same tree invalidates check and confirm at either tip'],
  ['protect', 'NS-514: a failed newer attempt supersedes an older job even if review bytes return'],
  ['protect', 'NS-514: mandatory review must match through the final confirmation sample'],
  ['protect', 'NS-514: a delayed confirmation cannot overtake a newer registration on the same head'],
  ['supervise', 'NS-514: only exact output and a clean exit can complete a phase'],
  ['pr-proof', 'the local Verus check pins the production predicate and refuses CI even with an empty marker'],
  ['pr-proof', 'NS-515: require current verification, independent approval and a fresh publisher check'],
  ['pr-proof', 'NS-515: resample both tips, review, check and owner registration before reporting a match'],
  ['pr-proof', 'NS-515: another PR sharing the head cannot hide this PR’s newest run'],
  ['pr-proof', 'NS-515: a later attempt of an older run supersedes success and ambiguous ordering blocks'],
  ['pr-proof', 'NS-515: skipped fork packaging leaves both verification jobs and overall success mandatory'],
  ['pr-proof', 'NS-515: the offline CLI refuses paginated reviews, HTTP errors and untrusted owner files privately'],
];

export default async function* proofReporter(events) {
  const results = new Map();
  const incomplete = new Set();
  let unsupported = false;
  for await (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const test = data.nesting === 0 && requiredProof.find(([file, name]) => name === data.name &&
      data.file === resolve('tests', file + '.test.mjs'));
    // An empty, unrelated file can emit a top-level file event without IDs.
    if (data.nesting === 0 && !test) continue;
    if (!Number.isSafeInteger(data.nesting) || data.nesting < 0 ||
        typeof data.entryFile !== 'string' || !data.entryFile ||
        !Number.isSafeInteger(data.testId) || data.testId <= 0 ||
        !Number.isSafeInteger(data.parentId) || (test ? data.parentId !== 0 : data.parentId <= 0)) {
      unsupported = true;
      continue;
    }
    // Descendants finish first. Test IDs are local to the entry file, even
    // when a subtest is defined in a shared helper.
    const key = id => data.entryFile + '\0' + id;
    const passed = !incomplete.delete(key(data.testId)) && type === 'test:pass' &&
      !Object.hasOwn(data, 'skip') && !Object.hasOwn(data, 'todo');
    if (data.nesting > 0) {
      if (!passed) incomplete.add(key(data.parentId));
      continue;
    }
    results.set(test, !results.has(test) && passed && data.details?.type === 'test' && data.entryFile === data.file);
  }
  const missing = requiredProof.find(test => !results.get(test));
  const { GITHUB_ACTIONS, GITHUB_STEP_SUMMARY } = process.env;
  let failure;
  if (unsupported) {
    failure = { code: 'proof_test_metadata', next: 'Use Node 24.21.0 as in CI. Test ancestry metadata is incomplete.' };
  } else if (missing) {
    const [file, name] = missing;
    failure = { code: 'required_proof_test', path: 'tests/' + file + '.test.mjs',
      test: name, next: 'Restore this test and make it pass exactly once without skip or TODO.' };
  }
  if (GITHUB_ACTIONS === 'true' && GITHUB_STEP_SUMMARY) {
    const summary = failure?.test ? 'Restore and pass `' + failure.path + '` — ' + failure.test :
      failure?.next ?? 'All ' + requiredProof.length + ' required PDD regression tests passed. Independent PR proof remains unconfirmed.';
    appendFileSync(GITHUB_STEP_SUMMARY, '### Proof checks\n\n' + summary + '\n');
  }
  if (failure) {
    process.exitCode = 1;
    yield JSON.stringify({ status: 'blocked', ...failure }) + '\n';
  }
}
