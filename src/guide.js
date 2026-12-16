import guide from '../anti-slop-field-guide.md?raw';
import pilot from '../PILOT.md?raw';
import readme from '../README.md?raw';

function section(source, from, to) {
  const start = source.indexOf(from);
  const end = to ? source.indexOf(to) : source.length;
  if (start < 0 || end <= start) throw Error(`Missing Markdown range: ${from} – ${to}`);
  return source.slice(start,end);
}

export function guideSection(from, to) {
  if (from === 'pilot') {
    // Only the task briefs and protocol belong on the site, not the evaluator key.
    const tasks = section(pilot, '## Six task briefs', '## Evaluator key');
    const afterKey = section(pilot, '## Evaluator key');
    return tasks + section(afterKey, '## Run and blind the comparison');
  }
  if (from === 'client-setup') {
    const heading = '### Optional client setup';
    return section(readme,heading,'## Try it on your next change').slice(heading.length);
  }
  return section(guide,`<a id="${from}">`,to && `<a id="${to}">`);
}
