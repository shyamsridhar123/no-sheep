import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';

test('drift fails without repair; refresh escapes literals and reaches a fixed point', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep-'));
  t.after(()=>rmSync(cwd,{recursive:true}));
  const file = 'anti-slop-explorer.html';
  copyFileSync(file,join(cwd,file));
  const read = ()=>readFileSync(join(cwd,file),'utf8');
  const run = mode=>spawnSync(process.execPath,[resolve('scripts/explorer.mjs'),mode],{cwd,encoding:'utf8'});
  const before = read();
  const catalog = JSON.parse(readFileSync('anti-slop-catalog.json','utf8'));
  const example = 'Keep </script> & $& <Button> {value}';
  catalog.framework.rules[0].exception=example;
  writeFileSync(join(cwd,'anti-slop-catalog.json'),JSON.stringify(catalog));
  const stale = run('--check');
  assert.equal(stale.status,1);
  assert.match(stale.stderr,/stale/);
  assert.equal(read(),before);
  assert.equal(run('--write').status,0);
  const updated=read();
  assert.equal(JSON.parse(updated.split('id="research-data">')[1].split('</script>')[0]).framework.rules[0].exception,example);
  assert.equal(run('--write').status,0);
  assert.equal(read(),updated);
  assert.equal(run('--check').status,0);
});

test('NS-511 provisional worksheet covers each catalog candidate once, without promoting it', () => {
  const read = path => readFileSync(path, 'utf8');
  const ids = JSON.parse(read('anti-slop-catalog.json')).framework.rules.map(rule => rule.id);
  const guide = read('anti-slop-field-guide.md');
  const worksheet = read('docs/release/0.1.0-readiness.md');
  const rows = worksheet.split(/\r?\n/).filter(line => line.startsWith('| [NS'));
  const listed = rows.map(row => {
    const [, label, evidence, counterexample, status] = row.split('|').map(cell => cell.trim());
    const id = label.match(/^\[(NS\d+) /)?.[1];
    assert.ok(id && label.endsWith(`](../../anti-slop-field-guide.md#${id.toLowerCase()})`), label);
    assert.ok(guide.includes(`<a id="${id.toLowerCase()}"></a>`), id);
    assert.ok(evidence && counterexample, id);
    // Replace this guard alongside the evidence-backed #8 decision, never on build success.
    assert.equal(status, 'Hold', id);
    return id;
  });
  assert.deepEqual(listed.sort(), ids.sort());
});

test('Pages requires the ten specific release gates, not ten checked lines', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'no-sheep gates-'));
  t.after(() => rmSync(cwd, { recursive: true }));
  const file = join(cwd, 'CHANGELOG.md');
  function check(text, status) {
    writeFileSync(file, text);
    const run = spawnSync(process.execPath, [resolve('scripts/release-gates.mjs')], { cwd, encoding: 'utf8' });
    assert.ifError(run.error);
    assert.equal(run.status, status, run.stderr);
    assert.equal(readFileSync(file, 'utf8'), text);
    return run.stdout + run.stderr;
  }
  const complete = readFileSync('CHANGELOG.md', 'utf8').replaceAll('\r\n', '\n').replaceAll('- [ ] ', '- [x] ');
  const notes = '\n<!-- unrelated note -->\n\n```sh\nnpm run check:release\n```\n';
  assert.match(check((complete + notes).replaceAll('\n', '\r\n'), 0), /not release approval/i);
  // Both delimiters are outside the pinned section.
  for (const [open, close] of [['<!--', '-->'], ['```md', '```'], ['~~~~', '~~~~']]) {
    const hidden = complete.replace('## Release gates', `${open}\n## Release gates`);
    assert.match(check(`${hidden}\n${close}\n`, 1), /release checklist/i);
  }
  const held = check(complete.replace('- [x] #7:', '- [ ] #7:'), 1);
  assert.match(held, /1 of 10 release gates open/);
  assert.match(held, /- \[ \] #7:/);
  const owner = complete.match(/^- \[x\] Release owner:.*$/m)[0];
  const pilot = complete.match(/^- \[x\] #7:.*$/m)[0];
  for (const changed of ['', pilot, '- [x] Release owner: build passed.', `${owner}\n${pilot}`,
    `<!--\n${owner}\n-->`, `${owner}\n\n## Release gates ##\n- [ ] Still open`]) {
    assert.match(check(complete.replace(owner, changed), 1), /release checklist/i);
  }
});
