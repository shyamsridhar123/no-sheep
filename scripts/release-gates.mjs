import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Pin the ADR-005 v0.1.0 section, not a second copy of its policy. Only check marks may change.
const expected = 'ce56fae54baf7b39eaeccc055a98702cc6449268d236c745ce174bf307dea523';
const changelog = readFileSync('CHANGELOG.md', 'utf8').replaceAll('\r\n', '\n');
const sections = changelog.split(/^ {0,3}##[ \t]+Release[ \t]+gates(?:[ \t]+#+)?[ \t]*$/im);
const checklist = sections[1]?.split(/^## /m, 1)[0].trim() ?? '';
const normalized = checklist.replace(/^- \[x\] /gm, '- [ ] ');
const gates = checklist.match(/^- \[[ x]\] .+$/gm) ?? [];
// Check before npm ci without parsing Markdown: no comment or fence can precede the gates.
if (sections.length !== 2 || sections[0] !== '# Changelog\n\n' || gates.length !== 10 ||
    createHash('sha256').update(normalized).digest('hex') !== expected) {
  console.error('Missing, duplicate, misplaced or changed v0.1.0 release checklist. Keep it first in CHANGELOG.md.');
  process.exitCode = 1;
} else {
  const open = gates.filter(line => line.startsWith('- [ ] '));
  if (open.length) {
    console.error(`${open.length} of ${gates.length} release gates open in CHANGELOG.md:\n${open.join('\n')}`);
    process.exitCode = 1;
  } else console.log('All v0.1.0 gates are checked. This is not release approval.');
}
