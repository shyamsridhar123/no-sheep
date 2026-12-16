import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Verification pins Cargo's host even when build.target is configured. Standalone tests use a normal release build.
const target = process.env.NO_SHEEP_VERIFY === '1'
  ? execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim() : '';
const cli = join(import.meta.dirname, '../target', target, 'release', process.platform === 'win32' ? 'no-sheep.exe' : 'no-sheep');
const required = 'Show the formatted total and remember the order once on open, never on render.';

// Stage these functions verbatim and call them directly. Never execute a packet or response.
const silent = function onOpen(order, history) {};
function onOpen(order, history) {
  history.push(order.id);
}
function render(order, history) { return `$${order.total.toFixed(2)}`; }

for (const [client, instructions] of [['codex', 'AGENTS.md'], ['claude', 'CLAUDE.md']]) {
  test(`NS-506 simulated ${client} handoff (no client invoked)`, t => {
    const cwd = mkdtempSync(join(tmpdir(), 'no-sheep-workflow-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
    Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(cwd, '.git/no-global-config'), GIT_ALLOW_PROTOCOL: '' });
    function run(program, args, exit = 0) {
      const result = spawnSync(program, args, { cwd, env, encoding: 'utf8' });
      assert.ifError(result.error);
      assert.equal(result.status, exit, `${args.join(' ')}: ${result.stderr}`);
      return result.stdout;
    }
    const git = (...args) => run('git', args);
    const read = file => readFileSync(join(cwd, file));
    const write = (file, data) => writeFileSync(join(cwd, file), data);
    const original = Buffer.from('# User rules\r\nKeep totals visible.');
    git('init', '-b', 'main');
    git('config', 'user.name', 'Reviewer');
    git('config', 'user.email', 'review@example.invalid');
    write(instructions, original);
    write('order.mjs', `${silent}\nfunction render(order) { return order.total; }\n`);
    git('add', instructions, 'order.mjs');
    git('commit', '-m', 'Order view');
    run(cli, ['init']);

    function rehearse(open, expected, intent, decision) {
      run(cli, ['install', client, '--apply']);
      assert.match(read(instructions).toString(), /NO-SHEEP\.md/);
      const source = `${open}\n${render}\n`.replaceAll('\r\n', '\n');
      write('order.mjs', source);
      git('add', 'order.mjs');
      const index = read('.git/index');
      const patch = git('diff', '--cached');
      const args = ['review', '--staged', '--intent', intent, '--json'];
      const packet = JSON.parse(run(cli, args));
      assert.equal(packet.status, 'pending_review');
      assert.equal(packet.intent, intent);
      assert.deepEqual(packet.files, ['order.mjs']);
      assert.equal(packet.patch, patch);
      assert.match(packet.evidenceId, /\S/);
      const reply = JSON.stringify({ version: 1, evidenceId: packet.evidenceId, ...decision });
      const submit = [...args, '--result', 'response.json'];
      if (decision.outcome === 'findings') {
        write('response.json', reply.slice(0, -1));
        assert.equal(run(cli, submit, 1), '');
        assert.equal(JSON.parse(run(cli, args)).status, 'pending_review');
      }
      write('response.json', reply);
      assert.equal(JSON.parse(run(cli, submit)).status, decision.outcome);

      const order = { id: 42, total: 3.5 };
      const history = [];
      open(order, history);
      assert.deepEqual(history, expected);
      for (let i = 0; i < 2; i++) {
        assert.equal(render(order, history), '$3.50');
        assert.deepEqual(history, expected);
      }

      run(cli, ['uninstall', client, '--apply']);
      assert.deepEqual(read(instructions), original);
      assert.equal(read('order.mjs').toString(), source);
      assert.equal(git('diff', '--cached'), patch);
      assert.deepEqual(read('.git/index'), index);
    }

    rehearse(silent, [], 'Format the total without touching history.', {
      outcome: 'no_findings', reviewedScope: 'Order total and history on open and rerender.'
    });
    rehearse(onOpen, [42], required, { outcome: 'keep', behavior: 'Only opening records the order ID.' });
    git('commit', '-m', 'Remember opened orders');
    rehearse(silent, [], required, { outcome: 'findings', findings: [{
      path: 'order.mjs', line: 2, side: 'old', rule: 'NS01', requirement: required,
      precedent: 'onOpen recorded the ID before this deletion.', cost: 'Recent orders stay stale.',
      alternative: 'Restore the push in onOpen.', preserve: 'Keep render free of writes.',
      check: 'Open order 42 and render twice; expect history [42].'
    }] });
  });
}
