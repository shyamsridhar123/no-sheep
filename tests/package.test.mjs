import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { binaryDigest, bundleReadme, checkHost, treeEntry, verifyExtracted } from '../scripts/package.mjs';

const script = resolve('scripts/package.mjs');
const binary = process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep';
const portable = [
  'no-sheep-agent.md', 'anti-slop-catalog.json', 'anti-slop-field-guide.md', 'anti-slop-explorer.html',
  'antithesis-review.md', 'antithesis-inventory.json', 'pdd-kit-review.md', 'LICENSE',
];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function siblingLinks(markdown) {
  // An indexed call like `readers[key](row)` is code, not a link to a file named row.
  const text = markdown.replace(/`[^`\r\n]+`/g, '');
  return Array.from(text.matchAll(/\]\((?:\.\/)?([^:#\s)]+)(?:#[^)]*)?\)/g), match => match[1]);
}

test('inline code is not a sibling link; adjacent links and code labels still count', () => {
  assert.deepEqual(siblingLinks('`readers[key](row)` [guide](./guide.md#setup) [`CLI`](missing)'),
    ['guide.md', 'missing']);
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'no-sheep pack-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const cwd = join(dir, 'checkout');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_|^GITHUB_(SHA|ACTIONS)$/i.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(dir, 'no-config'), GIT_NO_REPLACE_OBJECTS: '1' });
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { env, encoding: 'utf8' }).trim();
  execFileSync('git', ['clone', '--quiet', '--local', '--no-hardlinks', '--no-checkout', '.', cwd], { env });
  // A clean working file need not have the bytes of the committed blob.
  mkdirSync(join(cwd, '.git/info'), { recursive: true });
  writeFileSync(join(cwd, '.git/info/attributes'), '*.md text eol=crlf\n');
  execFileSync('git', ['checkout', '--quiet', '--detach', revision], { cwd, env });
  const archive = join(cwd, 'target', 'candidates', `no-sheep-${process.platform}-${process.arch}-${revision}.tar.gz`);
  function pack(extra, failure, ...args) {
    const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env: { ...env, ...extra } });
    assert.ifError(result.error);
    assert.equal(result.status, failure ? 1 : 0, result.stderr);
    if (failure) assert.match(result.stderr, failure);
    return result.stdout.trim();
  }
  return { dir, cwd, env, revision, archive, pack };
}

test('refuses a different or missing event SHA and a dirty checkout without producing a candidate', t => {
  const { cwd, revision, archive, pack } = fixture(t);
  pack({}, /Usage/, '--sign-macos', 'abcd'.repeat(10));
  pack({}, /Usage/, '--bundle', '--sign-macos');
  pack({ GITHUB_ACTIONS: 'true', GITHUB_SHA: revision.slice(0, -1) }, /GITHUB_SHA/);
  pack({ GITHUB_ACTIONS: 'true' }, /GITHUB_SHA/);
  pack({ GIT_INDEX_FILE: join(cwd, '.git/index') }, /GIT_INDEX_FILE/);
  writeFileSync(join(cwd, 'no-sheep-agent.md'), 'local edits');
  pack({}, /clean|dirty/);
  assert.ok(!existsSync(archive));
});

test('rejects flagged inputs before building or copying a candidate', t => {
  const { dir, cwd, env, archive, pack } = fixture(t);
  const file = 'no-sheep-agent.md';
  execFileSync('git', ['update-index', '--assume-unchanged', '--', file], { cwd, env });
  pack({ RUSTC: join(dir, 'missing-rustc') }, /assume-unchanged/);
  execFileSync('git', ['update-index', '--no-assume-unchanged', '--', file], { cwd, env });

  // Change the original index during the extracted candidate's offline check.
  const hook = join(dir, 'flag.mjs');
  writeFileSync(hook, `
    import { execFileSync } from 'node:child_process';
    import { basename } from 'node:path';
    if (basename(process.cwd()) === 'extracted') {
      execFileSync('git', ['update-index', '--skip-worktree', '--', '${file}'], { cwd: ${JSON.stringify(cwd)} });
    }`);
  pack({ NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` }, /clean checkout/);
  assert.equal(execFileSync('git', ['ls-files', '-v', '--', file], { cwd, env, encoding: 'utf8' }).trim(), `S ${file}`);
  assert.ok(!existsSync(archive));
});

test('never overwrites an existing archive, even a broken one', t => {
  const { cwd, archive, pack } = fixture(t);
  mkdirSync(join(cwd, 'target', 'candidates'), { recursive: true });
  writeFileSync(archive, 'keep');
  pack({}, /exists|overwrite/);
  assert.equal(readFileSync(archive, 'utf8'), 'keep');
});

test('packages just HEAD blobs and a new locked host build; the extracted files work outside Git', t => {
  const { dir, cwd, env, revision, archive, pack } = fixture(t);
  const stale = join(cwd, 'target', 'release', binary);
  mkdirSync(join(cwd, 'target', 'release'), { recursive: true });
  writeFileSync(stale, 'unrelated build');
  writeFileSync(join(cwd, 'target', 'private.patch'), 'not part of the candidate');
  pack({ RUSTC: join(dir, 'missing-rustc') }, /missing-rustc/);
  assert.ok(!existsSync(archive));
  pack({ GITHUB_ACTIONS: 'true', GITHUB_SHA: revision, CARGO_TARGET_DIR: join(cwd, 'target') });
  assert.equal(readFileSync(stale, 'utf8'), 'unrelated build');
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd, env }).length, 0);
  const files = [...portable, binary].sort();
  const listing = execFileSync('tar', ['-tzf', relative(dir, archive)], { cwd: dir, encoding: 'utf8' });
  assert.deepEqual(listing.trim().split(/\r?\n/).sort(), [...files, 'manifest.json'].sort());
  const out = join(dir, 'outside');
  mkdirSync(out);
  execFileSync('tar', ['-xzf', relative(out, archive)], { cwd: out });
  const read = name => readFileSync(join(out, name));
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.kind, 'developer-candidate');
  assert.equal(manifest.revision, revision);
  assert.equal(manifest.platform, process.platform);
  assert.equal(manifest.arch, process.arch);
  const host = execFileSync('rustc', ['-vV'], { cwd, encoding: 'utf8' }).match(/^host: (\S+)/m)[1];
  assert.equal(manifest.host, host);
  const metadata = execFileSync('cargo', ['metadata', '--locked', '--no-deps', '--format-version=1'], { cwd });
  assert.equal(manifest.version, JSON.parse(metadata).packages[0].version);
  assert.deepEqual(manifest.build, { locked: true, profile: 'release', rebuilt: true, binary });
  assert.deepEqual(Object.keys(manifest.sha256).sort(), files);
  for (const name of files) assert.equal(manifest.sha256[name], digest(read(name)));
  assert.notDeepEqual(read('no-sheep-agent.md'), readFileSync(join(cwd, 'no-sheep-agent.md')));
  for (const name of portable) {
    const bytes = read(name);
    assert.deepEqual(bytes, execFileSync('git', ['show', `HEAD:${name}`], { cwd, env }));
    if (!name.endsWith('.md')) continue;
    // Check sibling links case-sensitively even on Windows, without fetching external sources.
    for (const file of siblingLinks(bytes.toString())) {
      assert.ok(portable.includes(file), `${name} links to missing ${file}`);
    }
  }
  for (const { report, inventory } of JSON.parse(read('anti-slop-catalog.json')).deepDives) {
    for (const file of [report, inventory].filter(Boolean)) assert.ok(portable.includes(file), file);
  }
  execFileSync(join(out, binary), ['check', 'anti-slop-catalog.json'], { cwd: out });
  execFileSync(process.execPath, [join(cwd, 'scripts/explorer.mjs'), '--check'], { cwd: out });
  assert.deepEqual(readdirSync(out).sort(), [...files, 'manifest.json'].sort());
  const guide = read('anti-slop-field-guide.md').toString();
  const setup = guide.split('<a id="client-setup"></a>')[1]?.split('<a id="prevent"></a>')[0];
  assert.ok(setup, 'Missing portable client setup');
  assert.match(setup, /Experimental — comparative effectiveness unverified\./);
  for (const command of ['--version', 'init', 'verify', 'install codex --apply', 'review --staged', 'uninstall codex --apply']) {
    assert.ok(setup.includes(`no-sheep ${command}`), command);
  }
  assert.match(setup, /Claude Code/);
  assert.match(setup, /pending_review/);

  // Use the extracted executable, never commands taken from Markdown or a client.
  const project = join(dir, 'project');
  execFileSync('git', ['init', '-q', project], { env });
  const cli = (...args) => execFileSync(join(out, binary), args, { cwd: project, env, encoding: 'utf8' });
  cli('init');
  cli('verify');
  assert.deepEqual(readFileSync(join(project, 'NO-SHEEP.md')), read('no-sheep-agent.md'));
  writeFileSync(join(project, 'order.txt'), '$3.50\n');
  execFileSync('git', ['add', 'order.txt'], { cwd: project, env });
  const index = join(project, '.git/index');
  const staged = readFileSync(index);
  for (const [client, file] of [['codex', 'AGENTS.md'], ['claude', 'CLAUDE.md']]) {
    const path = join(project, file);
    assert.match(cli('install', client), /Preview only/);
    assert.ok(!existsSync(path));
    cli('install', client, '--apply');
    assert.match(readFileSync(path, 'utf8'), /NO-SHEEP\.md/);
    const packet = JSON.parse(cli('review', '--staged', '--intent', 'Format totals without changing history', '--json'));
    assert.equal(packet.status, 'pending_review');
    assert.deepEqual(packet.files, ['order.txt']);
    assert.match(cli('uninstall', client), /Preview only/);
    assert.ok(existsSync(path));
    cli('uninstall', client, '--apply');
    assert.ok(!existsSync(path));
    assert.deepEqual(readFileSync(index), staged);
  }

  const verify = (expected = manifest) => verifyExtracted(out, expected, join(cwd, 'scripts/explorer.mjs'));
  // All file hashes still match if the manifest names a different version.
  const mislabeled = { ...manifest, version: '0.0.0-mismatch' };
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(mislabeled, null, 2) + '\n');
  assert.throws(() => verify(mislabeled), /CLI version/);
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  const explorer = 'anti-slop-explorer.html';
  const original = read(explorer);
  const staleHtml = original.toString().replace('id="research-data">{', 'id="research-data">{"stale":true,');
  writeFileSync(join(out, explorer), staleHtml);
  assert.throws(verify, /Hash mismatch: anti-slop-explorer/);
  // Even internally consistent hashes cannot make a stale offline view current.
  manifest.sha256[explorer] = digest(read(explorer));
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  assert.throws(verify, /is stale/);
  assert.equal(read(explorer).toString(), staleHtml);
  writeFileSync(join(out, binary), 'corruption');
  assert.throws(verify, /Hash mismatch: no-sheep/);
  writeFileSync(join(out, 'manifest.json'), JSON.stringify({ ...manifest, revision: 'other' }, null, 2) + '\n');
  assert.throws(verify, /manifest changed/);
});

test('macOS review builds require an Apple Silicon toolchain and carry a distribution warning', () => {
  const host = 'aarch64-apple-darwin';
  checkHost(host, 'darwin', 'arm64');
  for (const [rust, arch] of [[host, 'x64'], ['x86_64-apple-darwin', 'x64'],
    ['x86_64-apple-darwin', 'arm64'], ['aarch64-unknown-linux-gnu', 'arm64']]) {
    assert.throws(() => checkHost(rust, 'darwin', arch), /does not match/);
  }
  const notes = bundleReadme('.', { revision: 'a'.repeat(40), version: '0.2.0-dev', host });
  assert.match(notes, /Apple Silicon.*review only/);
  assert.doesNotMatch(notes, /Linux and Windows only/);
});

test('only an explicit local release build can sign; hash the verified bytes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'no-sheep signing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, binary);
  writeFileSync(path, 'unsigned');
  const built = { host: 'aarch64-apple-darwin', version: '0.2.0' };
  const cert = 'abcd'.repeat(10);
  const calls = [];
  function fake(cwd, cmd, ...args) {
    assert.equal(cwd, dir);
    assert.equal(cmd, '/usr/bin/codesign');
    assert.equal(args.at(-1), path);
    calls.push(args);
    if (args.includes('--sign')) writeFileSync(path, 'signed');
  }
  assert.equal(binaryDigest(dir, built, undefined, {}, fake), digest('unsigned'));
  for (const marker of ['CI', 'GITHUB_ACTIONS', 'GITHUB_SHA', 'TF_BUILD', 'JENKINS_URL', 'GITLAB_CI', 'BUILDKITE', 'CIRCLECI']) {
    assert.throws(() => binaryDigest(dir, built, cert, { [marker]: '' }, fake), /local/);
  }
  for (const identity of ['', '-', 'Developer ID', cert.slice(1), cert + 'f']) {
    assert.throws(() => binaryDigest(dir, built, identity, {}, fake), /fingerprint/);
  }
  for (const change of [{host: 'x86_64-apple-darwin'}, {version: '0.2.0-dev'}]) {
    assert.throws(() => binaryDigest(dir, {...built, ...change}, cert, {}, fake), /release/);
  }
  assert.deepEqual(calls, []);
  assert.equal(binaryDigest(dir, built, cert, {}, fake), digest('signed'));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], ['--force', '--sign', cert, '--options', 'runtime', '--timestamp', path]);
  const requirement = calls[1][2];
  assert.deepEqual(calls[1], ['--verify', '--strict', requirement, path]);
  assert.ok(requirement.startsWith('-R=anchor apple generic'));
  assert.ok(requirement.includes('certificate 1[field.1.2.840.113635.100.6.2.6] exists'));
  assert.ok(requirement.includes('certificate leaf[field.1.2.840.113635.100.6.1.13]'));
  assert.ok(requirement.includes(`certificate leaf = H"${cert}"`));
  if (process.platform === 'darwin') {
    // Parse the actual policy on macOS, without a key or a signing operation.
    execFileSync('/usr/bin/csreq', ['-r-', '-t'], { input: requirement.slice(3) });
  }
  for (const stop of ['--sign', '--verify']) {
    assert.throws(() => binaryDigest(dir, built, cert, {}, (_, cmd, ...args) => {
      if (args.includes(stop)) throw Error('codesign failed');
    }), /codesign failed/);
  }
});

test('bundle README distinguishes development and release versions regardless of HEAD', () => {
  const build = { revision: 'a'.repeat(40), host: 'x86_64-unknown-linux-gnu' };
  const intro = bundleReadme('.', { ...build, version: '0.2.0-dev' });
  for (const command of ['no-sheep demo', 'git diff --cached', 'no-sheep review --staged --intent']) {
    assert.ok(intro.includes(command), command);
  }
  const warning = 'Development build only.';
  assert.ok(bundleReadme('.', { ...build, version: '0.1.0-dev' }).includes(warning));
  const published = bundleReadme('.', { ...build, version: '0.1.0' });
  assert.ok(!published.includes(warning));
  assert.ok(!published.includes('no-sheep demo'));
  assert.ok(published.includes('no-sheep review --staged --intent'));
});

test('versioned local bundle: extracted CLI completes a manual handoff and rejects a stale reply', t => {
  const { dir, cwd, env, revision, archive, pack } = fixture(t);
  pack({}, /Usage/, '--bundle', '0.1.0'); // No caller-supplied version.
  pack({ GITHUB_ACTIONS: 'true', GITHUB_SHA: revision.slice(0, -1) }, /GITHUB_SHA/, '--bundle');
  const path = pack({ GITHUB_ACTIONS: 'true', GITHUB_SHA: revision }, null, '--bundle');
  assert.ok(!existsSync(archive));
  const version = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--no-deps', '--format-version=1'], { cwd })).packages[0].version;
  assert.equal(path, `target/bundles/no-sheep-${version}-${process.platform}-${process.arch}-${revision}.tar.gz`);
  const out = join(dir, 'unpacked');
  mkdirSync(out);
  execFileSync('tar', ['-xzf', relative(out, join(cwd, path))], { cwd: out });
  const read = file => readFileSync(join(out, file));
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.kind, 'local-bundle');
  assert.equal(manifest.revision, revision);
  assert.equal(manifest.version, version);
  const files = [...portable, binary, 'README.md'].sort();
  assert.deepEqual(Object.keys(manifest.sha256).sort(), files);
  assert.deepEqual(readdirSync(out).sort(), [...files, 'manifest.json'].sort());
  for (const file of files) assert.equal(digest(read(file)), manifest.sha256[file]);
  const start = read('README.md').toString();
  const setup = read('anti-slop-field-guide.md').toString().split('<a id="client-setup"></a>')[1].split('<a id="prevent"></a>')[0].trim();
  assert.ok(start.includes(setup));
  assert.ok(start.includes(`Built from \`${revision}\`.`));
  assert.equal(start.includes('Development build only.'), version.endsWith('-dev'));
  assert.ok(start.includes('archive SHA-256'));
  assert.doesNotMatch(start, /Not a published release/i);
  for (const value of [revision, version, manifest.host, 'Experimental — comparative effectiveness unverified.', '--result', 'uninstall codex --apply']) {
    assert.ok(start.includes(value), value);
  }
  for (const file of siblingLinks(start)) assert.ok(files.includes(file), file);
  pack({}, /overwrite/, '--bundle');
  const example = JSON.parse(setup.split('```json\n')[1].split('```')[0]);
  const reply = join(dir, 'private reply.json');
  const intent = 'Format totals without changing history';
  assert.ok(setup.includes(`--intent "${intent}" --json --result`));
  for (const [client, file] of [['codex', 'AGENTS.md'], ['claude', 'CLAUDE.md']]) {
    const project = join(dir, client);
    execFileSync('git', ['init', '-q', project], { env });
    const cli = (...args) => execFileSync(join(out, binary), args, { cwd: project, env, encoding: 'utf8', stdio:'pipe' });
    const original = Buffer.from('Keep user instructions.\r\n');
    const instructions = join(project, file);
    writeFileSync(instructions, original);
    cli('init');
    cli('verify');
    cli('install', client, '--apply');
    const order = join(project, 'order.ts');
    const source = 'showTotal(formatMoney(order.total))\nsaveRecentOrder(order.id)\n';
    writeFileSync(order, source);
    execFileSync('git', ['add', 'order.ts'], { cwd: project, env });
    const index = join(project, '.git/index');
    const staged = readFileSync(index);
    const args = ['review', '--staged', '--intent', intent, '--json'];
    const packet = JSON.parse(cli(...args));
    assert.equal(packet.status, 'pending_review');
    writeFileSync(reply, JSON.stringify({...example, evidenceId:packet.evidenceId}));
    const report = JSON.parse(cli(...args, '--result', reply));
    assert.equal(report.status, 'ask');
    assert.equal(report.question, example.question);
    assert.equal(report.evidenceId, packet.evidenceId);
    // A different request cannot borrow this reply, even for identical code.
    assert.throws(() => cli('review', '--staged', '--intent', 'Track opens', '--result', reply),
      e => e.status === 1 && !e.stdout && /stale review evidence/.test(e.stderr));
    const finding = {
      path:'order.ts', side:'new', line:2, rule:'NS01', requirement:intent,
      precedent:'Line 1 formats the total before any history update.', cost:'Writes on every render.',
      alternative:'Remove the second line.', preserve:'Keep the formatted total.', check:'Render twice; expect zero writes.',
    };
    writeFileSync(reply, JSON.stringify({version:1, evidenceId:packet.evidenceId, outcome:'findings', findings:[finding]}));
    const result = JSON.parse(cli(...args, '--result', reply));
    assert.equal(result.status, 'findings');
    assert.deepEqual(result.findings, [finding]);
    cli('uninstall', client, '--apply');
    assert.deepEqual(readFileSync(instructions), original);
    assert.deepEqual(readFileSync(index), staged);
    assert.equal(readFileSync(order, 'utf8'), source);
  }
  // An internally consistent checksum cannot make another build's instructions correct.
  writeFileSync(join(out, 'README.md'), start.replace(revision, 'other'));
  manifest.sha256['README.md'] = digest(read('README.md'));
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  assert.throws(() => verifyExtracted(out, manifest, join(cwd, 'scripts/explorer.mjs')), /Bundle README/);
});

test('ls-tree records preserve tabs in Rust paths and do not promote backup files to source', () => {
  const info = `100644 blob ${'a'.repeat(40)}`;
  assert.throws(() => treeEntry(info), /Invalid ls-tree/);
  for (const path of ['src/example\tmodule.rs', 'src/main.rs\tbackup', 'src/line\nbreak.rs']) {
    assert.deepEqual(treeEntry(`${info}\t${path}`), [info, path]);
  }
});
