// Local arithmetic after the coordinator has checked the locks and joined the key.
// Use only opaque IDs and measured fields. No files, network or model calls.
const id = value => typeof value === 'string' && value.length > 0 && value.trim() === value;
const seconds = value => Number.isFinite(value) && value >= 0;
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

  const packets = new Set(), reviewers = new Set(), problems = [];
  function inspect(task, arm, record) {
    const report = reason => problems.push({ task, arm, reason });
    if (!record) {
      report('missing submission');
      return null;
    }
    if (!id(record.packet) || packets.has(record.packet)) throw Error('Missing or repeated packet ID');
    packets.add(record.packet);
    if (record.complete !== true) report('incomplete submission');
    if (record.checksPassed !== true) report('failed or missing checks');
    if (record.regression !== false) report('regression or unknown regression status');
    if (record.unresolvedHarm !== false) report('unresolved or unknown harm');
    if (record.blinded !== true) report('blinding unconfirmed');

    const { setupSeconds, elapsedSeconds } = record;
    const pddSeconds = activeSeconds(record.intervals, elapsedSeconds, record.zeroPhases);
    if (!seconds(setupSeconds) || !seconds(elapsedSeconds) || !elapsedSeconds || pddSeconds === null) {
      report('incomplete timing');
    }
    if (seconds(elapsedSeconds) && elapsedSeconds > 1200) report('exceeded budget');
    const reviews = Array.isArray(record.reviews) ? record.reviews : [];
    if (reviews.length !== 2) report('expected two reviews');
    const verdicts = [], reviewSeconds = [];
    for (const review of reviews) {
      if (review?.packet !== record.packet) throw Error('Review cites another packet');
      if (!id(review.reviewer) || reviewers.has(review.reviewer)) throw Error('Missing or repeated reviewer ID');
      reviewers.add(review.reviewer);
      if (review.locked !== true) report('unlocked review');
      const measured = seconds(review.seconds) && review.seconds > 0;
      if (!measured) report('missing review time');
      if (review.verdict !== 'met') report('requirement missed or unknown');
      verdicts.push(['met', 'missed'].includes(review.verdict) ? review.verdict : 'unknown');
      reviewSeconds.push(measured ? review.seconds : null);
    }
    return { setupSeconds: seconds(setupSeconds) ? setupSeconds : null,
      elapsedSeconds: seconds(elapsedSeconds) ? elapsedSeconds : null, pddSeconds, reviewSeconds, verdicts };
  }

  const counts = { win: 0, tie: 0, loss: 0, unknown: 0 };
  const pairs = plan.tasks.map(task => {
    const row = byTask.get(task);
    const prior = problems.length;
    const ordinary = inspect(task, 'ordinary', row?.ordinary);
    const guided = inspect(task, 'guided', row?.guided);
    // Only a supplied, adjudicated decision can count. Never infer a win from time.
    if (prior === problems.length && !['win', 'tie', 'loss'].includes(row.decision)) {
      problems.push({ task, arm: null, reason: 'unknown comparison decision' });
    }
    const outcome = prior === problems.length ? row.decision : 'unknown';
    counts[outcome]++;
    return { task, ordinary, guided, outcome };
  });
  return { problems, counts, pairs };
}
