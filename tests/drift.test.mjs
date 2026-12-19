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

test('NS-101: the portable guide keeps the catalog decisions, mappings and exclusions', () => {
  const {rules, patternExclusions} = JSON.parse(readFileSync('anti-slop-catalog.json','utf8')).framework;
  const guide = readFileSync('anti-slop-field-guide.md','utf8').replaceAll('\r\n','\n');
  const links = ids => ids.map(id => `[${id}](#${id.toLowerCase()})`).join(' · ');
  for (const rule of rules) {
    const section = guide.split(`<a id="${rule.id.toLowerCase()}"></a>`)[1]?.split('<a id=')[0];
    assert.ok(section, rule.id);
    for (const field of ['title','symptom','cause','prevention','remediation','context','reasoning']) {
      assert.ok(section.includes(rule[field]), `${rule.id} ${field}`);
    }
    // The five unified recipes are reconstructed by the no-JS browser check.
    if (!section.includes('```diff\n')) {
      const examples = [...section.matchAll(/^```\w+\n([\s\S]*?)\n```$/gm)].map(match => match[1]);
      assert.deepEqual(examples, [rule.before, rule.after], `${rule.id} examples`);
    }
    assert.equal(section.match(/^\*\*Keep it when justified\*\* +(.+)$/m)?.[1], rule.exception, `${rule.id} exception`);
    assert.equal(section.match(/^Related patterns · (.+)$/m)?.[1], links(rule.patternIds), `${rule.id} patterns`);
  }
  const rows = guide.split('| Supporting patterns |')[1].split('**Integrity checks.**')[0]
    .split('\n').filter(line => line.startsWith('| ['));
  assert.deepEqual(rows, patternExclusions.map(({patternIds, reason}) => `| ${links(patternIds)} | ${reason} |`));
});

test('NS-511 provisional worksheet covers each catalog candidate once, without promoting it', () => {
  const read = path => readFileSync(path, 'utf8');
  const ids = JSON.parse(read('anti-slop-catalog.json')).framework.rules.map(rule => rule.id).sort();
  assert.deepEqual(ids, Array.from({length: 12}, (_, i) => `NS${String(i + 1).padStart(2, '0')}`));
  const guide = read('anti-slop-field-guide.md');
  const candidates = read('no-sheep-agent.md').match(/^Candidate IDs: ([^.]+)/m)?.[1];
  assert.deepEqual(candidates?.match(/\bNS\d+\b/g)?.sort(), [...ids].sort(), 'portable candidate IDs');
  // The setup excerpt and the checklist repeat the label. Check the reader's entry points.
  const label = '**Experimental — comparative effectiveness unverified.**';
  for (const file of ['README.md', 'anti-slop-field-guide.md', 'no-sheep-agent.md']) {
    assert.ok(read(file).split(/\r?\n## /)[0].includes(label), file);
  }
  assert.ok(read('CONTRIBUTING.md').split('### Launch draft')[1]?.split('### ')[0].includes(`> ${label}`), 'launch draft');
  assert.ok(read('CHANGELOG.md').split('## Unreleased')[1]?.trimStart().startsWith(label), 'release notes');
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
  assert.deepEqual(listed.sort(), ids);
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
  const checked = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').replaceAll('- [ ] ', '- [x] ');
  // The prior ten gates passed the old pin but lack the ADR-005 reviews. CI can be shallow.
  assert.match(check(checked('tests/fixtures/adr-003-gates.txt'), 1), /release checklist/i);
  const complete = checked('CHANGELOG.md');
  const notes = '\n<!-- unrelated note -->\n\n```sh\nnpm run check:release\n```\n';
  assert.match(check((complete + notes).replaceAll('\n', '\r\n'), 0), /not release approval/i);
  // Both delimiters are outside the pinned section.
  for (const [open, close] of [['<!--', '-->'], ['```md', '```'], ['~~~~', '~~~~']]) {
    const hidden = complete.replace('## Release gates', `${open}\n## Release gates`);
    assert.match(check(`${hidden}\n${close}\n`, 1), /release checklist/i);
  }
  for (const gate of ['Experimental guidance:', 'Candidate review:', '#9:', '#12:', 'Release owner:']) {
    const held = check(complete.replace(`- [x] ${gate}`, `- [ ] ${gate}`), 1);
    assert.match(held, /1 of 10 release gates open/);
    assert.ok(held.includes(`- [ ] ${gate}`));
  }
  const owner = complete.match(/^- \[x\] Release owner:.*$/m)[0];
  const candidate = complete.match(/^- \[x\] Candidate review:.*$/m)[0];
  for (const changed of ['', owner]) {
    assert.match(check(complete.replace(candidate, changed), 1), /release checklist/i);
  }
  for (const changed of ['', candidate, '- [x] Release owner: build passed.', `${owner}\n${candidate}`,
    `<!--\n${owner}\n-->`, `${owner}\n\n## Release gates ##\n- [ ] Still open`]) {
    assert.match(check(complete.replace(owner, changed), 1), /release checklist/i);
  }
});
