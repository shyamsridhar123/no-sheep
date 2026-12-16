import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { relative } from 'node:path';

// Evidence, tests and archives must all refer to the checkout we run from.
export function checkoutRoot() {
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) {
    if (key in process.env) throw Error(`Unset ${key} before checking this checkout`);
  }
  process.env.GIT_NO_REPLACE_OBJECTS = '1';
  const root = realpathSync.native(execFileSync('git', ['rev-parse', '--show-toplevel'], {encoding:'utf8'}).replace(/\r?\n$/, ''));
  if (relative(root, realpathSync.native('.'))) throw Error('Run from the worktree root');
  return root;
}

export function clean() {
  return execFileSync('git', ['status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none']).length === 0;
}
