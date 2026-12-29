import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import cp from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Module, { createRequire } from 'node:module';
import { promisify } from 'node:util';

const require = createRequire(import.meta.url);
const adapter = require('../integrations/vscode/review.cjs');
const target = process.env.NO_SHEEP_VERIFY === '1'
  ? execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim() : '';
const cli = join(import.meta.dirname, '..', 'target', target, 'release', process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep');
const gitExecutable = execFileSync(process.platform === 'win32'
  ? join(process.env.SystemRoot, 'System32', 'where.exe') : 'which', ['git'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0];
const intent = 'Display the order without changing history';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep-editor-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, '.git/no-config'), GIT_ALLOW_PROTOCOL: '' });
  // Both the fixture and adapter use an isolated, trusted Git configuration.
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^GIT_/i.test(key)));
  for (const key of Object.keys(previous)) delete process.env[key];
  Object.assign(process.env, Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith('GIT_'))));
  t.after(() => {
    for (const key of Object.keys(process.env).filter(key => /^GIT_/i.test(key))) delete process.env[key];
    Object.assign(process.env, previous);
  });
  const git = (...args) => execFileSync(gitExecutable, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
  const write = (path, text) => writeFileSync(join(cwd, path), text);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Editor fixture');
  git('config', 'user.email', 'editor@example.invalid');
  git('config', 'core.autocrlf', 'false');
  mkdirSync(join(cwd, 'ui'));
  const path = 'ui/order é #1.js';
  const before = 'function show(order) {\n  display(order);\n  record(order);\n}\n';
  const after = 'function show(order) {\n  // display(order);\n  display(order);\n}\n';
  write(path, before);
  git('add', '.');
  git('commit', '-qm', 'before');
  const base = git('rev-parse', 'HEAD').trim();
  write(path, after);
  git('add', path);
  const selection = { cwd, cli, git: gitExecutable, scope: 'staged', intent };
  const packet = () => JSON.parse(execFileSync(cli, ['review', '--staged', '--intent', intent, '--json'], { cwd, env }));
  const reply = (p, body) => {
    const result = join(cwd, 'reply.json');
    write('reply.json', JSON.stringify({ version: 1, evidenceId: p.evidenceId, ...body }));
    return { ...selection, result };
  };
  const state = () => ({ status: git('status', '--porcelain=v1'), index: readFileSync(join(cwd, '.git/index')), source: readFileSync(join(cwd, path)) });
  return { cwd, path, before, after, base, env, git, write, selection, packet, reply, state };
}

test('NS-713 maps the exact CLI question and evidence to the index despite an edited worktree', async t => {
  const f = fixture(t);
  f.write(f.path, '// wrong first line\n// wrong second line\n');
  const before = f.state();
  const direct = f.packet();
  const review = await adapter.readReview({ ...f.selection, cwd: join(f.cwd, 'ui') });
  assert.deepEqual(review.packet, direct);
  assert.deepEqual(review.locations, direct.questions);
  const index = review.locations.findIndex(item => item.rule === 'NS09');
  assert.notEqual(index, -1);
  const snapshot = await adapter.location(review, index);
  assert.equal(snapshot.source, f.after);
  assert.equal(snapshot.source, f.git('show', ':' + f.path));
  assert.equal(snapshot.item.line, 2);
  assert.equal(snapshot.side, 'new');
  assert.equal(snapshot.rule, execFileSync(cli, ['explain', 'NS09'], { cwd: f.cwd, encoding: 'utf8' }));
  assert.deepEqual(f.state(), before);
});

test('NS-713 navigates a deleted file on the old side of the validated reviewer finding', async t => {
  const f = fixture(t);
  f.git('rm', '-f', f.path);
  f.git('commit', '-qm', 'delete');
  const selection = { ...f.selection, scope: 'base', base: f.base };
  const packet = (await adapter.readReview(selection)).packet;
  const finding = { path: f.path, side: 'old', line: 3, rule: 'NS01', requirement: 'Keep history',
    precedent: 'Previous handler', cost: 'Lost history', alternative: 'Restore the write',
    preserve: 'Once per open', check: 'Open twice', observed: 'Fixture review only' };
  const result = f.reply(packet, { outcome: 'findings', findings: [finding] }).result;
  const review = await adapter.readReview({ ...selection, result });
  assert.deepEqual(review.locations, [finding]);
  const snapshot = await adapter.location(review, 0);
  assert.equal(snapshot.source, f.before);
  assert.equal(snapshot.revision, f.base);
  assert.equal(snapshot.side, 'old');
  assert.equal(snapshot.item.line, 3);
});

test('NS-713 paths beginning with 0: do not select another index file', {
  skip: process.platform === 'win32' ? 'Git rejects colon filenames on Windows; exercised on Linux' : false,
}, async t => {
  const f = fixture(t);
  const other = 'function wrong() {\n  wrongSource();\n}\n';
  f.write('order.js', other);
  f.git('add', 'order.js');
  f.git('commit', '-qm', 'other file');
  const path = '0:order.js';
  f.write(path, f.after);
  f.git('add', '--', path);
  // Independent counterexample: the previous spelling silently reads a different file.
  assert.equal(f.git('show', ':' + path), other);
  assert.equal(f.git('show', ':0:' + path), f.after);
  const finding = { path, side: 'new', line: 2, rule: 'NS01', requirement: 'Display only',
    precedent: 'The selected caller', cost: 'Caller behavior', alternative: 'Keep display',
    preserve: 'Selected result', check: 'Check the caller' };
  const review = await adapter.readReview(f.reply(f.packet(), { outcome: 'findings', findings: [finding] }));
  const snapshot = await adapter.location(review, 0);
  assert.equal(snapshot.item.path, path);
  assert.equal(snapshot.source, f.after);
});

test('NS-713 source snapshots preserve a UTF-8 BOM, CRLF and the first changed line', async t => {
  const f = fixture(t);
  const text = '\ufeff' + f.after.replaceAll('\n', '\r\n');
  f.write(f.path, text);
  f.git('add', f.path);
  const packet = f.packet();
  const finding = { path: f.path, side: 'new', line: 1, rule: 'NS01', requirement: 'Display only',
    precedent: 'Previous display', cost: 'Caller contract', alternative: 'Keep display',
    preserve: 'Order total', check: 'Check the caller' };
  const review = await adapter.readReview(f.reply(packet, { outcome: 'findings', findings: [finding] }));
  const snapshot = await adapter.location(review, 0);
  assert.equal(snapshot.source, text);
  assert.equal(snapshot.item.line, 1);
});

test('NS-713 refuses standalone CR rather than navigating a different editor line', async t => {
  const f = fixture(t);
  const text = 'function pre() {}\r' + f.after;
  f.write(f.path, text);
  f.git('add', f.path);
  const finding = { path: f.path, side: 'new', line: 2, rule: 'NS01', requirement: 'Display only',
    precedent: 'Previous display', cost: 'Caller contract', alternative: 'Keep display',
    preserve: 'Order total', check: 'Check the caller' };
  const review = await adapter.readReview(f.reply(f.packet(), { outcome: 'findings', findings: [finding] }));
  assert.equal(review.report.status, 'findings');
  await assert.rejects(adapter.location(review, 0), /Standalone CR line endings/);
});

test('NS-713 distinguishes each validated outcome, an empty selection and pending zero-question evidence', async t => {
  const f = fixture(t);
  const packet = f.packet();
  for (const body of [
    { outcome: 'ask', question: 'Does opening record history?' },
    { outcome: 'keep', behavior: 'Records one open' },
    { outcome: 'no_findings', reviewedScope: 'Both callers and their contract' },
  ]) {
    const review = await adapter.readReview(f.reply(packet, body));
    assert.equal(review.report.status, body.outcome);
    assert.equal(review.packet.evidenceId, packet.evidenceId);
    assert.deepEqual(review.locations, []);
    assert.match(adapter.statuses[review.report.status], /reviewer response/);
  }
  f.write(f.path, 'const total = 2;\n');
  f.git('add', f.path);
  const pending = await adapter.readReview(f.selection);
  assert.equal(pending.report.status, 'pending_review');
  assert.deepEqual(pending.locations, []);
  f.git('reset', '-q', 'HEAD', '--', f.path);
  const empty = await adapter.readReview(f.selection);
  assert.equal(empty.report.status, 'no_changes');
  assert.deepEqual(empty.locations, []);
});

test('NS-713 invalidates changed selections and changed reviewer replies before navigation', async t => {
  const f = fixture(t);
  const pending = await adapter.readReview(f.selection);
  f.write(f.path, 'changed\n');
  f.git('add', f.path);
  await assert.rejects(adapter.location(pending, 0), /evidence changed/);
  const packet = f.packet();
  const options = f.reply(packet, { outcome: 'keep', behavior: 'Keep the supported call' });
  const review = await adapter.readReview(options);
  f.reply(packet, { outcome: 'ask', question: 'What does the caller require?' });
  await assert.rejects(adapter.assertCurrent(review), /evidence changed/);
  f.write('reply.json', '{"outcome":"findings"}');
  await assert.rejects(adapter.readReview(options), /Evidence unavailable/);
});

test('NS-713 rechecks the index after reading source, and refs even for committed snapshots', async t => {
  const f = fixture(t);
  const original = cp.execFile;
  const execute = promisify(cp.execFile);
  let drift = false;
  let changed = 0;
  const intercepted = (...args) => original(...args);
  intercepted[promisify.custom] = async (command, args, options) => {
    const result = await execute(command, args, options);
    if (drift && command === gitExecutable && args.includes('show')) {
      drift = false;
      changed++;
      f.write(f.path, 'new index\n');
      f.git('add', f.path);
    }
    return result;
  };
  cp.execFile = intercepted;
  t.after(() => { cp.execFile = original; });
  const modulePath = require.resolve('../integrations/vscode/review.cjs');
  delete require.cache[modulePath];
  const hooked = require(modulePath);
  const review = await hooked.readReview(f.selection);
  drift = true;
  await assert.rejects(hooked.location(review, 0), /evidence changed/);
  assert.equal(changed, 1);
  f.git('commit', '-qm', 'selected');
  const base = await adapter.readReview({ ...f.selection, scope: 'base', base: f.base });
  f.git('commit', '--allow-empty', '-qm', 'move HEAD');
  await assert.rejects(adapter.assertCurrent(base), /evidence changed/);
  delete require.cache[modulePath];
});

test('NS-713 missing CLI, failure, malformed JSON and interrupted processes never yield review evidence', async t => {
  const f = fixture(t);
  for (const invalid of [{ cli: 'no-sheep' }, { git: 'git' }, { git: undefined },
    ...(process.platform === 'win32' ? [{ git: '\\bin\\git.exe' }, { git: 'C:git.exe' }, { git: join(f.cwd, 'git.cmd') }] : [])]) {
    await assert.rejects(adapter.readReview({ ...f.selection, ...invalid }), /absolute paths/);
  }
  await assert.rejects(adapter.readReview({ ...f.selection, cli: join(f.cwd, 'absent.exe') }), /unavailable/);
  // A deliberately selected Node executable is a CLI double, not code named by a packet.
  const selection = { ...f.selection, cli: process.execPath };
  for (const [code, message] of [
    ['process.exit(1)', /Evidence unavailable/],
    ['process.stdout.write("not JSON")', /did not return review JSON/],
    ['process.stdout.write("{}")', /Unsupported CLI/],
    ['process.stdout.write(Buffer.from([255]))', /UTF-8/],
  ]) {
    f.write('review', code);
    await assert.rejects(adapter.readReview(selection), message);
  }
  f.write('review', 'setTimeout(() => {}, 60000)');
  const controller = new AbortController();
  const pending = adapter.readReview(selection, controller.signal);
  controller.abort();
  await assert.rejects(pending, /cancelled/);
});

test('NS-713 accepts exactly 8 MiB of CLI JSON and rejects the next byte and a much larger output', async t => {
  const f = fixture(t);
  const packet = { ...f.packet(), padding: '' };
  const length = Buffer.byteLength(JSON.stringify(packet));
  for (const size of [8 * 1024 * 1024, 8 * 1024 * 1024 + 1, 16 * 1024 * 1024]) {
    f.write('review', `const packet = ${JSON.stringify(packet)}; packet.padding = 'x'.repeat(${size - length}); process.stdout.write(JSON.stringify(packet));`);
    const run = adapter.readReview({ ...f.selection, cli: process.execPath });
    if (size === 8 * 1024 * 1024) assert.equal((await run).packet.padding.length, size - length);
    else await assert.rejects(run, /output limit/);
  }
});

function editor(t, f, reviewAdapter) {
  const commands = new Map(), contexts = new Map(), providers = new Map(), closeListeners = new Set();
  const host = { tabs: [], opened: [], errors: [], dialogs: [[{ fsPath: cli }]], choices: [0, 0], inputs: [intent], subscriptions: [] };
  class Uri {
    static from(parts) { return Object.assign(new Uri(), parts); }
    toString() { return this.scheme + ':' + encodeURI(this.path); }
  }
  const disposable = fn => ({ dispose: fn ?? (() => {}) });
  const vscode = {
    Uri, ViewColumn: { One: 1, Two: 2 },
    Range: class { constructor(line) { this.start = { line }; } },
    TreeItem: class { constructor(label) { this.label = label; } },
    EventEmitter: class { event = () => disposable(); fire() {} dispose() {} },
    workspace: {
      isTrusted: true, workspaceFolders: [{ uri: { scheme: 'file', fsPath: f.cwd } }],
      registerTextDocumentContentProvider: (scheme, provider) => { providers.set(scheme, provider); return disposable(() => providers.delete(scheme)); },
      onDidCloseTextDocument: fn => { closeListeners.add(fn); return disposable(() => closeListeners.delete(fn)); },
      openTextDocument: async uri => ({ uri, text: providers.get(uri.scheme).provideTextDocumentContent(uri) }),
    },
    commands: {
      registerCommand: (id, fn) => { commands.set(id, fn); return disposable(() => commands.delete(id)); },
      executeCommand: async (id, ...args) => id === 'setContext' ? contexts.set(...args) : commands.get(id)?.(...args),
    },
    window: {
      createTreeView: (id, options) => { host.view = { ...options, reveal: async () => {}, dispose() {} }; return host.view; },
      showOpenDialog: async options => options.title === 'Select the trusted Git executable'
        ? [{ fsPath: gitExecutable }] : host.dialogs.shift(),
      showQuickPick: async items => items[host.choices.shift()],
      showInputBox: async () => host.inputs.shift(),
      showErrorMessage: async message => host.errors.push(message),
      showTextDocument: async (document, options) => { host.opened.push({ document, options }); host.tabs.push({ input: { uri: document.uri } }); },
      tabGroups: {
        get all() { return [{ tabs: host.tabs }]; },
        close: async tabs => { for (const tab of tabs) {
          host.tabs = host.tabs.filter(t => t !== tab);
          for (const uri of [tab.input.uri, tab.input.original, tab.input.modified].filter(Boolean)) {
            closeListeners.forEach(fn => fn({ uri }));
          }
        } },
      },
    },
  };
  const original = Module._load;
  t.mock.method(Module, '_load', function (id, ...args) {
    if (id === 'vscode') return vscode;
    if (id === './review.cjs' && reviewAdapter) return reviewAdapter;
    return original.call(this, id, ...args);
  });
  const path = require.resolve('../integrations/vscode/extension.cjs');
  delete require.cache[path];
  const extension = require(path);
  extension.activate(host);
  const remove = async () => { await extension.deactivate(); host.subscriptions.forEach(item => item.dispose()); delete require.cache[path]; };
  t.after(remove);
  const run = (id, ...args) => vscode.commands.executeCommand(id, ...args);
  const nodes = () => host.view.treeDataProvider.getChildren();
  const open = node => run(node.command.command, ...node.command.arguments);
  return { host, vscode, commands, contexts, providers, run, nodes, open, remove };
}

test('proof plan view separates measurements from formal outcomes and refuses stale selection', async t => {
  const f = fixture(t), ui = editor(t, f);
  f.git('reset', '--quiet', 'HEAD', '--', f.path);
  const plan = join(f.cwd, '.git', 'plan.json');
  writeFileSync(plan, JSON.stringify({ version: 1, intent, precedent: f.path,
    files: [{ path: f.path, why: 'Display order' }],
    checks: [{ id: 'total', before: '3.5', expected: '3.50' }, { id: 'writes', before: '0', expected: '0' }],
    policy: { level: 4, obligations: [{ id: 'history', claim: 'No writes', contractSha256: 'a'.repeat(64) }] },
  }));
  const pin = execFileSync(cli, ['plan', plan], { cwd: f.cwd, env: f.env, encoding: 'utf8' }).trim();
  f.git('add', '--', f.path);
  const before = f.state();
  ui.host.choices = [2];
  ui.host.inputs = [pin];
  ui.host.dialogs.push([{ scheme: 'file', fsPath: plan }]);
  await ui.run('noSheep.review');
  assert.deepEqual(ui.host.errors, []);
  assert.match(ui.host.view.message, /PDD L4 · blocked · measurements missing · formal report unproven/);
  assert.ok(ui.nodes().some(n => n.label === 'history · unproven'));
  await ui.open(ui.nodes()[0]);
  const request = JSON.parse(ui.host.opened.at(-1).document.text);
  assert.equal(request.planId, pin);
  const reviewFile = join(f.cwd, '.git', 'review.json');
  const gate = { pin, files: [plan, reviewFile] };
  function decide(reviewedScope) {
    writeFileSync(reviewFile, JSON.stringify({ version: 1, outcome: 'no_findings',
      evidenceId: request.evidenceId, reviewedScope }));
  }
  decide('First scope');
  const first = await adapter.readReview({ ...f.selection, gate });
  await adapter.assertCurrent(first);
  decide('Different scope, same outcome');
  const next = await adapter.readReview({ ...f.selection, gate });
  assert.equal(next.report.reviewStatus, first.report.reviewStatus);
  assert.notEqual(next.report.reviewId, first.report.reviewId);
  await assert.rejects(adapter.assertCurrent(first), /changed/);
  const proofFile = join(f.cwd, '.git', 'proof.json');
  const measured = { ...f.selection, gate: { pin, files: [plan, proofFile] } };
  function observe(after) {
    writeFileSync(proofFile, JSON.stringify({ version: 1, planId: pin, evidenceId: request.evidenceId,
      observations: [{ id: 'writes', before: '0', after }], reductions: [] }));
  }
  observe('1');
  const one = await adapter.readReview(measured);
  await adapter.assertCurrent(one);
  observe('2');
  const two = await adapter.readReview(measured);
  assert.deepEqual(two.report.blockers, one.report.blockers);
  assert.notEqual(two.report.measurementId, one.report.measurementId);
  await assert.rejects(adapter.assertCurrent(one), /changed/);
  assert.deepEqual(f.state(), before);
  f.git('reset', '--quiet', 'HEAD', '--', f.path);
  await ui.open(ui.nodes()[0]);
  assert.equal(ui.nodes().length, 0);
  assert.equal(ui.host.tabs.length, 0);
  assert.match(ui.host.errors.at(-1), /changed/);
});

test('NS-715 eligibility uses the selected CLI without changing the review packet', async t => {
  const f = fixture(t);
  const packet = { files: ['bill.mjs', 'bill.cjs', 'a.ts', 'b.js', 'notes.md'] };
  assert.match(await adapter.coverage({ selection: f.selection, packet }), /4 of 5/);
  const selection = { ...f.selection, cli: process.execPath };
  f.write('review', 'console.log(".js")');
  assert.match(await adapter.coverage({ selection, packet }), /1 of 5/);
  f.write('review', 'console.log("unexpected output")');
  assert.match(await adapter.coverage({ selection, packet }), /unavailable/);
  f.write('review', 'process.exit(2)');
  assert.match(await adapter.coverage({ selection, packet }), /unavailable/);
  f.write('review', 'process.exit(1)');
  await assert.rejects(adapter.coverage({ selection, packet }), /Evidence unavailable/);
});

test('NS-715 editor gives separate next steps for an empty or quiet staged patch', async t => {
  const f = fixture(t), ui = editor(t, f);
  f.git('restore', '--staged', f.path);
  await ui.run('noSheep.review');
  assert.match(ui.host.view.message, /No changes selected.*git status/);
  f.write(f.path, f.before.replace('display(order)', 'display(format(order))'));
  f.git('add', f.path);
  ui.host.dialogs.push([{ fsPath: cli }]);
  ui.host.choices.push(0, 0);
  ui.host.inputs.push(intent);
  await ui.run('noSheep.review');
  assert.match(ui.host.view.message, /Pending review.*check one caller/);
  assert.match(ui.host.view.message, /1 of 1/);
  f.git('restore', '--staged', f.path);
  f.write('notes.md', 'Callers expect cents.\n');
  f.git('add', 'notes.md');
  for (const expected of [/No eligible files.*0 of 1/, /1 of 2/]) {
    ui.host.dialogs.push([{ fsPath: cli }]);
    ui.host.choices.push(0, 0);
    ui.host.inputs.push(intent);
    await ui.run('noSheep.review');
    assert.match(ui.host.view.message, expected);
    assert.match(ui.host.view.message, /Pending review/);
    f.git('add', f.path);
  }
});

test('NS-713 editor opens the CLI coordinate, raw evidence and rule in read-only snapshots, then removes all registrations', async t => {
  const f = fixture(t), ui = editor(t, f);
  const before = f.state();
  assert.equal(ui.nodes().length, 0);
  await ui.run('noSheep.review');
  assert.match(ui.host.view.message, /Pending review/);
  assert.match(ui.host.view.description, /not approval/);
  await ui.open(ui.nodes()[0]);
  const json = JSON.parse(ui.host.opened.at(-1).document.text);
  assert.deepEqual(json.packet, f.packet());
  const node = ui.nodes().find(item => item.label.startsWith('NS09'));
  await ui.open(node);
  const [detail, source] = ui.host.opened.slice(-2);
  assert.deepEqual(JSON.parse(detail.document.text).location, json.packet.questions.find(q => q.rule === 'NS09'));
  assert.equal(source.document.text, f.after);
  assert.equal(source.options.selection.start.line, 1);
  assert.equal(source.document.uri.scheme, 'no-sheep-review');
  assert.ok(ui.host.tabs.length > 0);
  await ui.remove();
  assert.equal(ui.host.tabs.length, 0);
  assert.equal(ui.commands.size, 0);
  assert.equal(ui.providers.size, 0);
  assert.equal(ui.contexts.get('noSheep.hasReview'), false);
  assert.match(ui.host.view.message, /No review loaded/);
  assert.deepEqual(f.state(), before);
});

test('NS-713 a new activation cannot reuse a cached snapshot URI from a previous editor session', async t => {
  const f = fixture(t), first = editor(t, f);
  await first.run('noSheep.review');
  await first.open(first.nodes()[0]);
  const uri = first.host.opened[0].document.uri.toString();
  await first.remove();
  const second = editor(t, f);
  await second.run('noSheep.review');
  await second.open(second.nodes()[0]);
  assert.notEqual(second.host.opened[0].document.uri.toString(), uri);
});

test('NS-713 failed refresh and changed index clear old evidence instead of leaving a usable green view', async t => {
  const f = fixture(t), ui = editor(t, f);
  await ui.run('noSheep.review');
  await ui.open(ui.nodes()[0]);
  f.write(f.path, 'different\n');
  f.git('add', f.path);
  await ui.open(ui.nodes()[2]);
  assert.match(ui.host.errors.at(-1), /evidence changed/);
  assert.equal(ui.nodes().length, 0);
  assert.equal(ui.host.tabs.length, 0);
  ui.host.dialogs = [[{ fsPath: join(f.cwd, 'absent.exe') }]];
  ui.host.choices = [0, 0];
  ui.host.inputs = [intent];
  await ui.run('noSheep.review');
  assert.match(ui.host.errors.at(-1), /unavailable/);
  assert.equal(ui.contexts.get('noSheep.hasReview'), false);
});

test('NS-713 clearing during an asynchronous editor open cannot resurrect a removed view', async t => {
  const f = fixture(t), ui = editor(t, f);
  await ui.run('noSheep.review');
  const original = ui.vscode.workspace.openTextDocument;
  let resume;
  const entered = new Promise(resolve => {
    ui.vscode.workspace.openTextDocument = async uri => {
      resolve();
      await new Promise(done => { resume = done; });
      return original(uri);
    };
  });
  const opening = ui.open(ui.nodes()[0]);
  await entered;
  await ui.run('noSheep.clear');
  resume();
  await opening;
  assert.equal(ui.host.opened.length, 0);
  assert.equal(ui.contexts.get('noSheep.hasReview'), false);
});

test('NS-713 clearing while an editor is being shown closes the late snapshot too', async t => {
  const f = fixture(t), ui = editor(t, f);
  await ui.run('noSheep.review');
  const original = ui.vscode.window.showTextDocument;
  let resume;
  const entered = new Promise(resolve => {
    ui.vscode.window.showTextDocument = async (...args) => {
      resolve();
      await new Promise(done => { resume = done; });
      return original(...args);
    };
  });
  const opening = ui.open(ui.nodes()[0]);
  await entered;
  await ui.run('noSheep.clear');
  resume();
  await opening;
  assert.equal(ui.host.tabs.length, 0);
  assert.equal(ui.contexts.get('noSheep.hasReview'), false);
});

test('NS-713 cancellation and an untrusted workspace do not start a review', async t => {
  const f = fixture(t), ui = editor(t, f);
  ui.host.dialogs = [];
  await ui.run('noSheep.review');
  assert.equal(ui.nodes().length, 0);
  assert.equal(ui.host.errors.length, 0);
  ui.vscode.workspace.isTrusted = false;
  await ui.run('noSheep.review');
  assert.match(ui.host.errors.at(-1), /Trust this local workspace/);
  assert.equal(ui.nodes().length, 0);
});

test('NS-713 clearing closes either side of snapshot diff tabs and preserves unrelated tabs', async t => {
  const f = fixture(t), ui = editor(t, f);
  await ui.run('noSheep.review');
  await ui.open(ui.nodes()[0]);
  const snapshot = ui.host.opened[0].document.uri;
  const local = ui.vscode.Uri.from({ scheme: 'file', path: f.path });
  const unrelated = [{ input: { uri: local } }, { input: { original: local, modified: local } }];
  ui.host.tabs.push(...unrelated, { input: { original: snapshot, modified: local } },
    { input: { original: local, modified: snapshot } });
  await ui.run('noSheep.clear');
  assert.deepEqual(ui.host.tabs, unrelated);
  assert.equal(ui.contexts.get('noSheep.hasReview'), false);
});

test('NS-713 an undismissed error notification does not block a fresh review', async t => {
  const f = fixture(t), ui = editor(t, f);
  ui.host.dialogs = [[{ fsPath: join(f.cwd, 'absent.exe') }]];
  const dismissed = Promise.withResolvers(), notified = Promise.withResolvers();
  ui.vscode.window.showErrorMessage = message => {
    ui.host.errors.push(message);
    notified.resolve();
    return dismissed.promise;
  };
  const failed = ui.run('noSheep.review');
  try {
    await notified.promise;
    await new Promise(setImmediate);
    assert.match(ui.host.errors.at(-1), /unavailable/);
    ui.host.dialogs = [[{ fsPath: cli }]];
    ui.host.choices = [0, 0];
    ui.host.inputs = [intent];
    await ui.run('noSheep.review');
    assert.ok(ui.nodes().length > 0, 'retry must work while the earlier notification is still open');
  } finally {
    dismissed.resolve();
    await failed;
  }
});

test('NS-713 clearing during startup cleanup prevents the cancelled review from loading', async t => {
  const f = fixture(t), ui = editor(t, f);
  await ui.run('noSheep.review');
  await ui.open(ui.nodes()[0]);
  ui.host.dialogs = [[{ fsPath: cli }]];
  ui.host.choices = [0, 0];
  ui.host.inputs = [intent];
  const paused = Promise.withResolvers(), entered = Promise.withResolvers();
  const close = ui.vscode.window.tabGroups.close;
  let first = true;
  ui.vscode.window.tabGroups.close = async tabs => {
    if (first) {
      first = false;
      entered.resolve();
      await paused.promise;
    }
    return close(tabs);
  };
  const starting = ui.run('noSheep.review');
  try {
    await entered.promise;
    await ui.run('noSheep.clear');
  } finally { paused.resolve(); }
  await starting;
  assert.equal(ui.nodes().length, 0);
  assert.equal(ui.host.tabs.length, 0);
  assert.equal(ui.contexts.get('noSheep.hasReview'), false);
  assert.equal(ui.host.dialogs.length, 1, 'cancelled startup must not ask for a CLI');
});

test('NS-713 a rejected startup cleanup does not disable subsequent reviews', async t => {
  const f = fixture(t), ui = editor(t, f);
  const execute = ui.vscode.commands.executeCommand;
  let reject = true;
  ui.vscode.commands.executeCommand = async (id, ...args) => {
    if (id === 'setContext' && reject) {
      reject = false;
      throw Error('Fixture cleanup failed');
    }
    return execute(id, ...args);
  };
  await ui.run('noSheep.review').catch(() => {});
  await ui.run('noSheep.review');
  assert.ok(ui.nodes().length > 0, 'cleanup failure must release the busy state');
  assert.match(ui.host.errors.at(-1), /Fixture cleanup failed/);
});

test('NS-713 overlapping location navigation keeps each source with its own evidence', async t => {
  const f = fixture(t);
  f.write('ui/second.js', f.before.replaceAll('order', 'second'));
  f.git('add', 'ui/second.js');
  f.git('commit', '-qm', 'second baseline', '--', 'ui/second.js');
  f.write('ui/second.js', f.after.replaceAll('order', 'second'));
  f.git('add', 'ui/second.js');
  const review = await adapter.readReview(f.selection);
  const indexes = review.locations.flatMap((item, index) => item.rule === 'NS09' ? [index] : []);
  assert.equal(indexes.length, 2);
  const snapshots = new Map(await Promise.all(indexes.map(async index => [index, await adapter.location(review, index)])));
  // Keep the real CLI snapshots; remove process timing from this editor scheduling check.
  const ui = editor(t, f, { ...adapter, location: async (_, index) => snapshots.get(index) });
  await ui.run('noSheep.review');
  const nodes = ui.nodes().filter(item => item.label.startsWith('NS09'));
  const paused = Promise.withResolvers(), entered = Promise.withResolvers();
  const show = ui.vscode.window.showTextDocument;
  const firstPath = snapshots.get(indexes[0]).item.path;
  ui.vscode.window.showTextDocument = async (document, options) => {
    if (document.uri.path.endsWith('/' + firstPath)) {
      entered.resolve();
      await paused.promise;
    }
    return show(document, options);
  };
  const first = ui.open(nodes[0]);
  await entered.promise;
  const second = ui.open(nodes[1]);
  await new Promise(setImmediate);
  paused.resolve();
  await Promise.all([first, second]);
  assert.equal(ui.host.opened.length, 4);
  for (let i = 0; i < 4; i += 2) {
    const [evidence, source] = ui.host.opened.slice(i, i + 2);
    const detail = JSON.parse(evidence.document.text);
    assert.ok(source.document.uri.path.endsWith('/' + detail.location.path));
    assert.equal(source.options.selection.start.line, detail.location.line - 1);
  }
});

test('NS-713 source lookup never launches a workspace Git decoy on Windows', {
  skip: process.platform !== 'win32' ? 'Windows searches the child working directory before PATH' : false,
}, async t => {
  const f = fixture(t);
  const version = execFileSync(cli, ['--version'], { encoding: 'utf8' });
  for (const name of ['git.exe', 'git.com']) {
    const decoy = join(f.cwd, name);
    // A renamed copy of the trusted CLI demonstrates lookup without running project code.
    copyFileSync(cli, decoy);
    try {
      assert.equal(execFileSync('git', ['--version'], { cwd: f.cwd, env: f.env, encoding: 'utf8' }), version);
      const review = await adapter.readReview(f.selection);
      const index = review.locations.findIndex(item => item.rule === 'NS09');
      const snapshot = await adapter.location(review, index);
      assert.equal(snapshot.source, f.after);
    } finally { rmSync(decoy); }
  }
});

test('NS-713 blank intent is unknown while every nonblank request keeps its original bytes', async t => {
  const f = fixture(t);
  const direct = request => JSON.parse(execFileSync(cli, ['review', '--staged',
    ...(request === undefined ? [] : ['--intent', request]), '--json'], { cwd: f.cwd, env: f.env }));
  for (const request of ['', ' \t ', '\u0085\u00a0']) {
    assert.deepEqual((await adapter.readReview({ ...f.selection, intent: request })).packet, direct());
  }
  for (const request of ['  Display the order  ', '\ufeff']) {
    const packet = direct(request);
    assert.deepEqual((await adapter.readReview({ ...f.selection, intent: request })).packet, packet);
    const selection = { ...f.reply(packet, { outcome: 'keep', behavior: 'Keep display' }), intent: request };
    assert.equal((await adapter.readReview(selection)).report.status, 'keep');
  }
});

test('NS-713 clearing a pending startup dialog stops later prompts and permits a fresh review', async t => {
  const f = fixture(t);
  for (const selectedPrompt of ['workspace', 'Select the trusted no-sheep executable',
    'Select the trusted Git executable', 'Choose the exact review scope', 'Local base ref or full commit ID (no fetch)',
    'What should change and what must stay the same? Leave blank when intent is unknown.',
    'Read evidence locally', 'Select the reviewer reply JSON']) {
    await t.test(selectedPrompt, { timeout: 30_000 }, async t => {
      const ui = editor(t, f);
      ui.vscode.workspace.workspaceFolders.push({ uri: { scheme: 'file', fsPath: join(f.cwd, 'ui') } });
      ui.vscode.window.showWorkspaceFolderPick = async () => ui.vscode.workspace.workspaceFolders[0];
      ui.host.dialogs = [[{ fsPath: cli }], [{ fsPath: join(f.cwd, 'reply.json') }]];
      ui.host.choices = [1, 1];
      ui.host.inputs = [f.base, intent];
      const entered = Promise.withResolvers(), resume = Promise.withResolvers();
      const later = [];
      let cleared = false;
      for (const name of ['showWorkspaceFolderPick', 'showOpenDialog', 'showQuickPick', 'showInputBox']) {
        const original = ui.vscode.window[name];
        ui.vscode.window[name] = async (...args) => {
          const label = name === 'showWorkspaceFolderPick' ? 'workspace'
            : name === 'showQuickPick' ? args[1].title : args[0].title ?? args[0].prompt;
          if (cleared) { later.push(label); return; }
          const answer = await original(...args);
          if (label === selectedPrompt) { entered.resolve(); await resume.promise; }
          return answer;
        };
      }
      const starting = ui.run('noSheep.review');
      await entered.promise;
      await ui.run('noSheep.clear');
      cleared = true;
      resume.resolve();
      await starting;
      assert.deepEqual(later, []);
      assert.equal(ui.nodes().length, 0);
      cleared = false;
      ui.host.dialogs = [[{ fsPath: cli }]];
      ui.host.choices = [0, 0];
      ui.host.inputs = [intent];
      await ui.run('noSheep.review');
      assert.ok(ui.nodes().length > 0);
    });
  }
});
