import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, renameSync, rmSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';

if (process.platform !== 'win32') throw Error('Windows only');
const cwd = join(import.meta.dirname, '..');
const host = execFileSync('rustc', ['--print', 'host-tuple'], { cwd, encoding: 'utf8' }).trim();
execFileSync('cargo', ['build', '--locked', '--release', '--example', 'windows-job',
  '--target=host-tuple', '--target-dir=target'], { cwd, stdio: 'inherit' });

// Cargo hard-links its outputs. The controller pins an independent, unlinked file.
const target = join(cwd, 'target');
const temp = mkdtempSync(join(target, 'windows-job-'));
const name = 'windows-job.exe';
const staged = join(temp, name);
try {
  copyFileSync(join(target, host, 'release', 'examples', name), staged);
  renameSync(staged, join(target, name));
} finally {
  rmSync(staged, { force: true });
  rmdirSync(temp);
}
