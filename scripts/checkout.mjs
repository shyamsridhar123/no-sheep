import { execFileSync } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { relative } from 'node:path';

// Status may omit skip-worktree (S) and assume-unchanged (lowercase) entries.
// Only NUL separates records: even a newline followed by a tag can be a filename.
export function hasHiddenEntries() {
  const entries = execFileSync('git', ['ls-files', '-v', '-z'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return /(?:^|\0)[a-zS] /.test(entries);
}

// Evidence, tests and archives must all refer to the checkout we run from.
export function checkoutRoot() {
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) {
    if (key in process.env) throw Error(`Unset ${key} before checking this checkout`);
  }
  process.env.GIT_NO_REPLACE_OBJECTS = '1';
  const root = realpathSync.native(execFileSync('git', ['rev-parse', '--show-toplevel'], {encoding:'utf8'}).replace(/\r?\n$/, ''));
  if (relative(root, realpathSync.native('.'))) throw Error('Run from the worktree root');
  if (hasHiddenEntries()) throw Error('Use a full checkout without assume-unchanged or skip-worktree flags');
  return root;
}

export function clean() {
  return execFileSync('git', ['status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none']).length === 0 &&
    !hasHiddenEntries();
}

// Never follow pre-existing links when saving local evidence in a trusted checkout.
export function checkDirectory(dir) {
  if (!lstatSync(dir).isDirectory()) throw Error('Expected unlinked evidence directory');
}

export function evidenceFile() {
  checkDirectory('.monitor');
  const file = '.monitor/build.json';
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (entry && (!entry.isFile() || entry.nlink !== 1)) throw Error('Expected unlinked evidence file');
  return file;
}
