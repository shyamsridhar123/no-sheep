import { checkoutRoot, clean } from './checkout.mjs';
import { inCI, isMain } from './entry.mjs';
import { brief, catalog, guide, portable } from './portable-files.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const binary = process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep';
const standard = [...portable, binary];
const payload = kind => kind === 'local-bundle' ? [...standard, 'README.md'] : standard;
const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { maxBuffer: 16 * 1024 * 1024 });
const run = (cwd, cmd, ...args) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: 'pipe' });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const serialize = manifest => JSON.stringify(manifest, null, 2) + '\n';

function checkCheckout(revision) {
  if (git('rev-parse', 'HEAD').toString().trim() !== revision || !clean()) {
    throw Error('Expected a clean checkout at the original revision');
  }
}

export function treeEntry(entry) {
  const tab = entry.indexOf('\t');
  if (tab < 1 || tab === entry.length - 1) throw Error('Invalid ls-tree record');
  return [entry.slice(0, tab), entry.slice(tab + 1)];
}

// Build from committed bytes, not checkout filters, ignored files or a pre-existing Cargo target.
function snapshot(root, revision) {
  const inputs = [...portable, 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml',
    'package.json', 'scripts/explorer.mjs', 'src/filter.js'];
  const sha256 = {};
  const tree = git('ls-tree', '-rz', revision, '--', ...inputs, 'src', 'build.rs');
  for (const entry of new TextDecoder('utf-8', {fatal:true}).decode(tree).split('\0').filter(Boolean)) {
    const [info, name] = treeEntry(entry);
    if (!inputs.includes(name) && !name.endsWith('.rs')) continue;
    const [mode, , oid] = info.split(' ');
    if (!mode.startsWith('100')) throw Error(`Expected regular file: ${name}`);
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    const bytes = git('cat-file', 'blob', oid);
    writeFileSync(path, bytes, { flag: 'wx' });
    if (portable.includes(name)) sha256[name] = hash(bytes);
  }
  for (const name of inputs) if (!lstatSync(join(root, name)).size) throw Error(`Empty ${name}`);
  return sha256;
}

export function bundleReadme(root, { version, revision, host }) {
  const source = readFileSync(join(root, guide), 'utf8');
  const setup = source.match(/<a id="client-setup"><\/a>([\s\S]*?)<a id="prevent"><\/a>/)?.[1].trim();
  if (!setup?.includes('Experimental — comparative effectiveness unverified.') || !setup.includes('--result')) {
    throw Error('Missing experimental setup or review handoff');
  }
  const scope = host === 'aarch64-apple-darwin'
    ? 'Apple Silicon macOS build for review only. Not cleared for distribution.'
    : 'Linux and Windows only.';
  return `# No-Sheep ${version} · ${host}

Built from \`${revision}\`.${version.endsWith('-dev') ? ' Development build only.' : ''}

## Release notes

**Experimental — comparative effectiveness unverified.** ${scope}
The staged review now shows how to return a decision with \`--result\`. It never applies a proposed edit.

Use the [agent brief](${brief}) on its own, or use Git and the bundled CLI for a staged review.
No Rust, Node or account is required for local review. The CLI checks evidence, not reviewer judgment.
Verify the revision and archive SHA-256 against a trusted source before running the CLI. The included manifest is not a signature.

## First review

Put the verified executable on PATH. Try \`no-sheep --version\` and \`no-sheep demo\` outside Git.
The demo measures built-in examples only. For a real change, inspect \`git diff --cached\` first.
Then run \`no-sheep review --staged --intent "Format totals without changing history"\` with your request.
No files staged? Check \`git status --short\`. A pending review still needs a caller check, even with zero questions.

[Field guide and examples](${guide}) · [Rule catalog](${catalog}) · [Offline explorer](anti-slop-explorer.html)

Keep these files together for offline use. The research notes and inventory are optional background.

${setup}
`;
}

export function checkHost(host, platform, arch) {
  if (platform === 'darwin') {
    if (arch === 'arm64' && host === 'aarch64-apple-darwin') return;
  } else {
    const cpu = { x64: 'x86_64', arm64: 'aarch64' }[arch];
    const os = { win32: 'windows', linux: 'linux' }[platform];
    if (cpu && os && host?.startsWith(`${cpu}-`) && host.split('-').includes(os)) return;
  }
  throw Error(`Rust host ${host} does not match ${platform}-${arch}`);
}

function build(root, pkg) {
  const host = run(root, 'rustc', '-vV').match(/^host: (\S+)/m)?.[1];
  checkHost(host, process.platform, process.arch);
  const target = join(root, 'target');
  // Cargo can cache intermediate build state separately from --target-dir.
  process.env.CARGO_BUILD_BUILD_DIR = target;
  const messages = run(root, 'cargo', 'build', '--locked', '--release', '--bin', 'no-sheep',
    '--target', host, '--target-dir', target, '--message-format=json-render-diagnostics');
  const path = join(target, host, 'release', binary);
  const artifact = messages.trim().split(/\r?\n/).map(line => JSON.parse(line)).find(m =>
    m.reason === 'compiler-artifact' && m.package_id === pkg.id && m.executable === path);
  if (artifact?.fresh !== false || !lstatSync(path).isFile()) throw Error('Missing fresh host build');
  copyFileSync(path, join(root, binary), constants.COPYFILE_EXCL);
  return { host, version: pkg.version, build: { locked: true, profile: 'release', rebuilt: true, binary } };
}

// Signing changes the executable. Only digest the bytes that passed the owner's policy.
export function binaryDigest(root, { host, version }, cert, env = process.env, invoke = run) {
  const path = join(root, binary);
  if (cert !== undefined) {
    if (inCI(env)) {
      throw Error('Signing is local to the release owner, never CI');
    }
    if (host !== 'aarch64-apple-darwin' || !/^\d+\.\d+\.\d+$/.test(version)) {
      throw Error('Signing requires a native Apple Silicon release version');
    }
    if (!/^[a-f0-9]{40}$/i.test(cert)) throw Error('Expected a Developer ID Application certificate fingerprint');
    const requirement = 'anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists ' +
      `and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf = H"${cert}"`;
    invoke(root, '/usr/bin/codesign', '--force', '--sign', cert, '--options', 'runtime', '--timestamp', path);
    invoke(root, '/usr/bin/codesign', '--verify', '--strict', `-R=${requirement}`, path);
  }
  return hash(readFileSync(path));
}

export function verifyExtracted(out, manifest, checker) {
  const files = payload(manifest.kind);
  const names = [...files, 'manifest.json'];
  if (readdirSync(out).length !== names.length || !names.every(name => lstatSync(join(out, name)).isFile())) {
    throw Error('Unexpected candidate contents');
  }
  if (readFileSync(join(out, 'manifest.json'), 'utf8') !== serialize(manifest)) {
    throw Error('Candidate manifest changed');
  }
  for (const name of files) {
    if (hash(readFileSync(join(out, name))) !== manifest.sha256[name]) throw Error(`Hash mismatch: ${name}`);
  }
  if (manifest.kind === 'local-bundle' && readFileSync(join(out, 'README.md'), 'utf8') !== bundleReadme(out, manifest)) {
    throw Error('Bundle README does not match the build and guide');
  }
  run(out, process.execPath, checker, '--check');
  const cli = join(out, binary);
  if (run(out, cli, '--version').trimEnd() !== `no-sheep ${manifest.version}`) {
    throw Error('Bundled CLI version does not match manifest');
  }
  run(out, cli, 'check', catalog);
  const { framework } = JSON.parse(readFileSync(join(out, catalog)));
  const rule = framework.rules.find(r => r.id === 'NS04');
  if (!run(out, cli, 'explain', 'NS04').includes(`Exception: ${rule.exception}`)) throw Error('Wrong bundled rule');
  if (!readFileSync(join(out, brief), 'utf8').includes('Proof-Driven Development') ||
      !readFileSync(join(out, guide), 'utf8').includes('id="examples"')) throw Error('Missing PDD brief or examples');
}

function main() {
  const args = process.argv.slice(2);
  const bundle = args[0] === '--bundle';
  const signing = bundle && args.length === 3 && args[1] === '--sign-macos';
  if (args.length && !(bundle && args.length === 1) && !signing) {
    throw Error('Usage: node scripts/package.mjs [--bundle [--sign-macos CERT_FINGERPRINT]]');
  }
  if (signing && (process.platform !== 'darwin' || process.arch !== 'arm64')) {
    throw Error('Signing requires native Apple Silicon');
  }
  checkoutRoot();
  const revision = git('rev-parse', 'HEAD').toString().trim();
  if ((process.env.GITHUB_ACTIONS || process.env.GITHUB_SHA !== undefined) && process.env.GITHUB_SHA !== revision) {
    throw Error('Checkout revision does not match GITHUB_SHA');
  }
  checkCheckout(revision);
  const { platform, arch } = process;
  const kind = bundle ? 'local-bundle' : 'developer-candidate';
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'no-sheep-candidate-'));
  try {
    const sha256 = snapshot(root, revision);
    const checker = join(root, 'scripts/explorer.mjs');
    run(root, process.execPath, checker, '--check');
    const metadata = run(root, 'cargo', 'metadata', '--locked', '--no-deps', '--format-version=1');
    const pkg = JSON.parse(metadata).packages.find(p => p.name === 'no-sheep');
    const prefix = bundle ? `bundles/no-sheep-${pkg.version}` : 'candidates/no-sheep';
    const output = `target/${prefix}-${platform}-${arch}-${revision}.tar.gz`;
    git('check-ignore', '-q', output);
    if (existsSync(output)) throw Error(`Refusing to overwrite ${output}`);
    const built = build(root, pkg);
    sha256[binary] = binaryDigest(root, built, args[2]);
    const manifest = { kind, revision, platform, arch, ...built, sha256 };
    if (bundle) {
      const readme = bundleReadme(root, manifest);
      writeFileSync(join(root, 'README.md'), readme, { flag: 'wx' });
      sha256['README.md'] = hash(readme);
    }
    writeFileSync(join(root, 'manifest.json'), serialize(manifest));
    run(root, 'tar', '-czf', 'candidate.tar.gz', 'manifest.json', ...payload(kind));
    const out = join(root, 'extracted');
    mkdirSync(out);
    run(out, 'tar', '-xzf', '../candidate.tar.gz');
    verifyExtracted(out, manifest, checker);
    checkCheckout(revision);
    for (const dir of ['target', dirname(output)]) {
      mkdirSync(dir, { recursive: true });
      if (!lstatSync(dir).isDirectory()) throw Error('Expected real output directories');
    }
    copyFileSync(join(root, 'candidate.tar.gz'), output, constants.COPYFILE_EXCL);
    console.log(output);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

if (isMain(import.meta)) {
  try { main(); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
