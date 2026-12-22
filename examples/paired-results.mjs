// Local arithmetic after the coordinator has checked the locks and joined the key.
// Use only opaque IDs and measured fields. No files, network or model calls.
const id = value => typeof value === 'string' && value.length > 0 && value.trim() === value;
const seconds = value => Number.isFinite(value) && value >= 0;
const missingReview = review => review === null || review === undefined;
const phaseNames = ['planning', 'counterexample', 'simplification'];

// The observer supplies complete intervals in start order. Count overlaps once.
function activeSeconds(intervals, elapsed, zeroPhases = []) {
  if (!Array.isArray(intervals) || !Array.isArray(zeroPhases) || !seconds(elapsed)) return null;
  const phases = new Set();
  let lastStart = 0, covered = 0, total = 0;
  for (const interval of intervals) {
    if (!Array.isArray(interval) || interval.length !== 3) return null;
    const [phase, start, end] = interval;
    if (!phaseNames.includes(phase) ||
        !seconds(start) || !seconds(end) || start < lastStart || end <= start || end > elapsed) return null;
    phases.add(phase);
    total += Math.max(0, end - Math.max(covered, start));
    covered = Math.max(covered, end);
    lastStart = start;
  }
  for (const phase of zeroPhases) {
    if (!phaseNames.includes(phase) || phases.has(phase)) return null;
    phases.add(phase);
  }
  return phases.size === phaseNames.length ? total : null;
}

export function pairedResults(plan, rows) {
  if (!id(plan?.round) || !Array.isArray(plan.tasks) || plan.tasks.length !== 6 ||
      new Set(plan.tasks).size !== 6 || !Array.from(plan.tasks).every(id)) {
    throw Error('Expected one round with six distinct task IDs');
  }
  if (!Array.isArray(rows)) throw Error('Expected an array of paired records');
  const byTask = new Map();
  for (const row of rows) {
    if (row?.round !== plan.round) throw Error('Different comparison round');
    if (!plan.tasks.includes(row.task) || byTask.has(row.task)) throw Error('Unexpected or repeated task');
    byTask.set(row.task, row);
  }

  const packets = new Set(), reviewers = new Set();
  const failures = [], gaps = [];
  const problemCount = () => failures.length + gaps.length;
  function inspect(task, arm, record) {
    const fail = reason => failures.push({ task, arm, kind: 'failure', reason });
    const unknown = reason => gaps.push({ task, arm, kind: 'unknown', reason });
    function status(value, expected, failure, missing) {
      if (typeof value !== 'boolean') {
        unknown(missing);
        return null;
      }
      if (value !== expected) fail(failure);
      return value;
    }
    if (!record) {
      unknown('missing submission');
      return {
        complete: null, checksPassed: null, regression: null, unresolvedHarm: null, blinded: null,
        setupSeconds: null, elapsedSeconds: null, pddSeconds: null, reviewSeconds: [], verdicts: [],
      };
    }
    if (!id(record.packet) || packets.has(record.packet)) throw Error('Missing or repeated packet ID');
    packets.add(record.packet);
    const submission = {
      complete: status(record.complete, true, 'incomplete submission', 'unknown completion status'),
      checksPassed: status(record.checksPassed, true, 'failed checks', 'unknown check results'),
      regression: status(record.regression, false, 'regression', 'unknown regression status'),
      unresolvedHarm: status(record.unresolvedHarm, false, 'unresolved harm', 'unknown harm status'),
      blinded: status(record.blinded, true, 'broken blinding', 'unknown blinding status'),
    };

    const { setupSeconds, elapsedSeconds } = record;
    const pddSeconds = activeSeconds(record.intervals, elapsedSeconds, record.zeroPhases);
    if (!seconds(setupSeconds) || !seconds(elapsedSeconds) || !elapsedSeconds || pddSeconds === null) {
      unknown('incomplete timing');
    }
    if (seconds(elapsedSeconds) && elapsedSeconds > 1200) fail('exceeded budget');
    const reviews = Array.isArray(record.reviews) ? record.reviews : [];
    if (reviews.length !== 2 || missingReview(reviews[0]) || missingReview(reviews[1])) unknown('expected two reviews');
    const verdicts = [], reviewSeconds = [];
    for (const review of reviews) {
      if (missingReview(review)) {
        verdicts.push('unknown');
        reviewSeconds.push(null);
        continue;
      }
      if (review.packet !== record.packet) throw Error('Review cites another packet');
      if (!id(review.reviewer) || reviewers.has(review.reviewer)) throw Error('Missing or repeated reviewer ID');
      reviewers.add(review.reviewer);
      status(review.locked, true, 'unlocked review', 'unknown review lock status');
      const measured = seconds(review.seconds) && review.seconds > 0;
      if (!measured) unknown('missing review time');
      if (review.verdict === 'missed') fail('requirement missed');
      else if (review.verdict !== 'met') unknown('unknown requirement verdict');
      verdicts.push(['met', 'missed'].includes(review.verdict) ? review.verdict : 'unknown');
      reviewSeconds.push(measured ? review.seconds : null);
    }
    return { ...submission, setupSeconds: seconds(setupSeconds) ? setupSeconds : null,
      elapsedSeconds: seconds(elapsedSeconds) ? elapsedSeconds : null, pddSeconds, reviewSeconds, verdicts };
  }

  const counts = { win: 0, tie: 0, loss: 0, unknown: 0 };
  const pairs = plan.tasks.map(task => {
    const row = byTask.get(task);
    const prior = problemCount();
    const ordinary = inspect(task, 'ordinary', row?.ordinary);
    const guided = inspect(task, 'guided', row?.guided);
    // Only a supplied, adjudicated decision can count. Never infer a win from time.
    if (prior === problemCount() && !['win', 'tie', 'loss'].includes(row.decision)) {
      gaps.push({ task, arm: null, kind: 'unknown', reason: 'unknown comparison decision' });
    }
    const outcome = prior === problemCount() ? row.decision : 'unknown';
    counts[outcome]++;
    return { task, ordinary, guided, outcome };
  });
  return { problems: failures.concat(gaps), counts, pairs };
}
