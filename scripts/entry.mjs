import { existsSync, realpathSync } from 'node:fs';

// Node 24.0–24.1 lack import.meta.main. By default Node resolves symlinks in
// import.meta.filename but leaves the launch path in argv.
export function isMain({ main, filename }) {
  if (main !== undefined) return main;
  const entry = process.argv[1];
  return !!entry && (entry === filename || (existsSync(entry) && realpathSync(entry) === filename));
}
