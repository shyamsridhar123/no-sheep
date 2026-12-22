import { existsSync, realpathSync } from 'node:fs';

// Local-only operations refuse even empty markers. Absence cannot prove isolation.
export function inCI(env = process.env) {
  return ['CI', 'GITHUB_ACTIONS', 'GITHUB_SHA', 'TF_BUILD', 'JENKINS_URL', 'GITLAB_CI', 'BUILDKITE', 'CIRCLECI']
    .some(key => key in env);
}

// Node 24.0–24.1 lack import.meta.main. By default Node resolves symlinks in
// import.meta.filename but leaves the launch path in argv.
export function isMain({ main, filename }) {
  if (main !== undefined) return main;
  // In eval/print mode argv[1] is user data. A bare -p before -- or another
  // flag still allows Node to launch a file, so require a print expression.
  for (const [i, flag] of process.execArgv.entries()) {
    if (flag === '-e' || flag === '-pe' || flag === '--eval' || flag.startsWith('--eval=')) return false;
    const next = process.execArgv[i + 1];
    if ((flag === '-p' || flag === '--print' || flag.startsWith('--print=')) &&
        next !== undefined && !next.startsWith('-')) return false;
  }
  const entry = process.argv[1];
  return !!entry && (entry === filename || (existsSync(entry) && realpathSync(entry) === filename));
}
