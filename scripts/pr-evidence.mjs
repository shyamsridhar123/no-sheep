import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';

// Do not send child output or a failed assertion's diff to Actions logs.
const event = process.env.GITHUB_EVENT_PATH;
if (!event || process.env.GITHUB_EVENT_NAME !== 'pull_request') throw Error('Expected a pull_request event');
const {number, pull_request: pr} = JSON.parse(readFileSync(event, 'utf8'));
const cli = join(import.meta.dirname, '../target/release', process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep');
function packet(...args) {
  const run = spawnSync(cli, ['review', ...args, '--json'], {encoding:'utf8', maxBuffer:16 * 1024 * 1024});
  if (run.status !== 0) throw Error('Evidence unavailable. Reproduce on the exact PR head with full history.');
  try { return JSON.parse(run.stdout); } catch { throw Error('Incomplete review packet'); }
}
const {pullRequest, ...review} = packet('--pr-event', event);
if (pullRequest !== number || review.baseTip !== pr.base.sha || review.to !== pr.head.sha ||
    !review.evidenceId || !Array.isArray(review.files) || !Array.isArray(review.questions) ||
    review.status !== (review.files.length ? 'pending_review' : 'no_changes') ||
    !isDeepStrictEqual(review, packet('--base',pr.base.sha))) {
  throw Error('PR evidence is stale, incomplete or differs from local selection');
}
console.log(`PR #${number} ${review.baseTip} ... ${review.to}: ${review.files.length} files, ${review.questions.length} questions. ${review.status}; not approval.`);
