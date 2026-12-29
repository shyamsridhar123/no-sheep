const vscode = require('vscode');
const { randomUUID } = require('node:crypto');
const { readReview, assertCurrent, location, statuses, coverage } = require('./review.cjs');

const scheme = 'no-sheep-review';
const display = text => JSON.stringify(text).slice(1, -1)
  .replace(/[\u202a-\u202e\u2066-\u2069]/g, c => '\\u' + c.charCodeAt(0).toString(16));
let clearActive;

function activate(context) {
  // VS Code can retain closed virtual documents across extension reloads.
  const sessionId = randomUUID();
  let generation = 0, review, controller, nodes = [], busy = false;
  let navigation = Promise.resolve();
  const documents = new Map();
  const changed = new vscode.EventEmitter();
  const tree = vscode.window.createTreeView('noSheep.reviewView', {
    treeDataProvider: { onDidChangeTreeData: changed.event, getChildren: () => nodes,
      getTreeItem: node => node, getParent: () => undefined },
  });
  function snapshotTabs(uri) {
    return vscode.window.tabGroups.all.flatMap(group => group.tabs)
      .filter(tab => [tab.input?.uri, tab.input?.original, tab.input?.modified].some(input =>
        input?.scheme === scheme && (!uri || input.toString() === uri.toString())));
  }
  async function clear() {
    generation++;
    controller?.abort();
    review = undefined;
    nodes = [];
    tree.message = 'No review loaded. Run No-Sheep: Review Change Locally.';
    tree.description = '';
    changed.fire();
    const tabs = snapshotTabs();
    documents.clear();
    await vscode.commands.executeCommand('setContext', 'noSheep.hasReview', false);
    if (tabs.length) await vscode.window.tabGroups.close(tabs, true);
  }
  clearActive = clear;

  function node(label, kind, index) {
    const item = new vscode.TreeItem(label);
    if (kind) item.command = { command: 'noSheep.open', title: 'Open review snapshot', arguments: [generation, kind, index] };
    return item;
  }

  async function show(name, text, column, line) {
    // This provider returns text only; no source path is opened for editing.
    const token = generation;
    const uri = vscode.Uri.from({ scheme, path: `/${sessionId}/${token}/${name}` });
    documents.set(uri.toString(), text);
    const document = await vscode.workspace.openTextDocument(uri);
    if (token !== generation) return;
    await vscode.window.showTextDocument(document, { viewColumn: column, preview: false,
      selection: line === undefined ? undefined : new vscode.Range(line - 1, 0, line - 1, 0) });
    if (token !== generation) {
      const tabs = snapshotTabs(uri);
      if (tabs.length) await vscode.window.tabGroups.close(tabs, true);
      documents.delete(uri.toString());
    }
  }

  async function failed(error, token) {
    if (token !== generation) return;
    await clear();
    void vscode.window.showErrorMessage(`No-Sheep: ${error.message}`);
  }

  async function start() {
    if (busy) return;
    busy = true;
    const token = generation + 1;
    try {
      await clear();
      if (token !== generation) return;
      controller = new AbortController();
      if (!vscode.workspace.isTrusted) throw Error('Trust this local workspace before running the CLI.');
      const folders = vscode.workspace.workspaceFolders ?? [];
      const folder = folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick();
      if (token !== generation || !folder) return;
      if (folder.uri.scheme !== 'file') throw Error('Open a local Git folder for this prototype.');
      const binaries = await vscode.window.showOpenDialog({ title: 'Select the trusted no-sheep executable',
        canSelectMany: false, canSelectFiles: true, canSelectFolders: false, openLabel: 'Use CLI' });
      if (token !== generation || !binaries?.length) return;
      const git = await vscode.window.showOpenDialog({ title: 'Select the trusted Git executable',
        canSelectMany: false, canSelectFiles: true, canSelectFolders: false, openLabel: 'Use Git' });
      if (token !== generation || !git?.length) return;
      const choice = await vscode.window.showQuickPick([
        { label: 'Staged change', scope: 'staged' },
        { label: 'Committed change against a local base', scope: 'base' },
        { label: 'Check a staged proof plan', scope: 'staged', gate: true },
        { label: 'Check a committed proof plan against a local base', scope: 'base', gate: true },
      ], { title: 'Choose the exact review scope' });
      if (token !== generation || !choice) return;
      const base = choice.scope === 'base' ? await vscode.window.showInputBox({
        prompt: 'Local base ref or full commit ID (no fetch)',
        validateInput: value => value.trim() ? undefined : 'Enter a local base.',
      }) : undefined;
      if (token !== generation || (choice.scope === 'base' && base === undefined)) return;
      if (choice.gate) {
        const pin = await vscode.window.showInputBox({ prompt: 'Original owner-held plan pin' });
        if (token !== generation || !pin) return;
        const files = await vscode.window.showOpenDialog({
          title: 'Select plan.json with optional proof.json, review.json and verification.json',
          canSelectMany: true, canSelectFiles: true, canSelectFolders: false, filters: { JSON: ['json'] },
        });
        if (token !== generation || !files?.length) return;
        if (files.some(file => file.scheme !== 'file')) throw Error('Select local evidence files.');
        const loaded = await readReview({ cli: binaries[0].fsPath, git: git[0].fsPath, cwd: folder.uri.fsPath,
          scope: choice.scope, base, gate: { pin, files: files.map(file => file.fsPath) } }, controller.signal);
        if (token !== generation) return;
        review = loaded;
        const { policy, status, blockers, measurements } = review.report;
        tree.description = 'Local snapshot · not approval';
        tree.message = `PDD L${policy.level} · ${status} · measurements ${measurements} · formal report ${policy.reported}`;
        nodes = [node('Proof report and smaller variants', 'gate'),
          ...blockers.map(b => node('Blocked · ' + display(b.code), 'gate')),
          ...policy.obligations.map(o => node(display(o.id) + ' · ' + display(o.reported), 'gate'))];
        changed.fire();
        await vscode.commands.executeCommand('setContext', 'noSheep.hasReview', true);
        if (token === generation) await tree.reveal(nodes[0], { focus: true });
        return;
      }
      const intent = await vscode.window.showInputBox({ prompt: 'What should change and what must stay the same? Leave blank when intent is unknown.' });
      if (token !== generation || intent === undefined) return;
      const mode = await vscode.window.showQuickPick(['Local questions (no reviewer)', 'Validate a local reviewer result'],
        { title: 'Read evidence locally' });
      if (token !== generation || !mode) return;
      let result;
      if (mode === 'Validate a local reviewer result') {
        const files = await vscode.window.showOpenDialog({ title: 'Select the reviewer reply JSON', canSelectMany: false,
          canSelectFiles: true, canSelectFolders: false, filters: { JSON: ['json'] } });
        if (token !== generation || !files?.length) return;
        result = files[0].fsPath;
      }
      if (token !== generation) return;
      const loaded = await readReview({ cli: binaries[0].fsPath, git: git[0].fsPath, cwd: folder.uri.fsPath,
        scope: choice.scope, base, intent, result }, controller.signal);
      if (token !== generation) return;
      const eligibility = loaded.report.status === 'pending_review'
        ? await coverage(loaded, controller.signal) : '';
      if (token !== generation) return;
      review = loaded;
      tree.message = statuses[review.report.status];
      if (review.report.status === 'no_changes') {
        tree.message += choice.scope === 'staged'
          ? '. Check git status --short and git diff for unstaged edits.'
          : '. Check the selected base and committed HEAD.';
      } else if (review.report.status === 'pending_review') {
        tree.message += `. ${eligibility} `;
        tree.message += !review.packet.intent
          ? 'What must change for the caller? Repeat with the request.'
          : review.locations.length
            ? 'Open a question to inspect the selected line and rule.'
            : 'Open the selected patch and check one caller against the request.';
      }
      tree.description = 'Snapshot · not approval';
      nodes = [node('Review JSON (snapshot)', 'evidence'), node('Selected patch (snapshot)', 'patch'),
        ...review.locations.map((item, index) => node(`${item.rule} · ${display(item.path)}:${item.line} (${item.side ?? 'new'})`, 'location', index))];
      changed.fire();
      await vscode.commands.executeCommand('setContext', 'noSheep.hasReview', true);
      await tree.reveal(nodes[0], { focus: true });
    } catch (error) { await failed(error, token); }
    finally { busy = false; }
  }

  async function open(token, kind, index) {
    if (token !== generation || !review) return;
    const current = review, signal = controller.signal;
    try {
      if (current.selection.gate) {
        await assertCurrent(current, signal);
        if (token === generation) await show('gate.json', JSON.stringify(current.report, null, 2), vscode.ViewColumn.One);
      } else if (kind === 'location') {
        const snapshot = await location(current, index, signal);
        if (token !== generation) return;
        await show(`location-${index}-evidence.json`, JSON.stringify({ status: current.report.status,
          evidenceId: current.packet.evidenceId, scope: current.packet.scope,
          revision: snapshot.revision, side: snapshot.side, location: snapshot.item, ruleExplanation: snapshot.rule }, null, 2), vscode.ViewColumn.Two);
        if (token !== generation) return;
        await show(`snapshot-${snapshot.side}/${snapshot.item.path}`, snapshot.source, vscode.ViewColumn.One, snapshot.item.line);
      } else if (kind === 'evidence' || kind === 'patch') {
        await assertCurrent(current, signal);
        if (token !== generation) return;
        const text = kind === 'patch' ? current.packet.patch : JSON.stringify({ packet: current.packet,
          ...(current.report !== current.packet ? { reviewerResult: current.report } : {}) }, null, 2);
        await show(kind === 'patch' ? 'selected.patch' : 'review.json', text, vscode.ViewColumn.One);
      }
    } catch (error) { await failed(error, token); }
  }

  context.subscriptions.push(tree, changed,
    vscode.workspace.registerTextDocumentContentProvider(scheme, {
      provideTextDocumentContent: uri => documents.get(uri.toString()) ?? 'Review cleared. Start a new local review.',
    }),
    vscode.workspace.onDidCloseTextDocument(document => documents.delete(document.uri.toString())),
    vscode.commands.registerCommand('noSheep.review', start),
    vscode.commands.registerCommand('noSheep.clear', clear),
    vscode.commands.registerCommand('noSheep.open', (...args) => {
      const next = navigation.then(() => open(...args));
      navigation = next.catch(() => {});
      return next;
    }));
}

module.exports = { activate, deactivate: () => clearActive?.() };
