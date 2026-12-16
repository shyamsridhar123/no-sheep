import catalog from '../anti-slop-catalog.json';
import { guideSection } from './guide.js';

export const rule = catalog.framework.rules.find(r => r.id === 'NS01');
const review = guideSection('review', 'contract').replaceAll('\r\n', '\n');
// The guide owns the original line and the hunk location. The catalog owns the proposed edit.
const hunk = review.match(/```diff\n@@ -\d+ \+(\d+),2 @@\n-([^\n]+)\n\+([^\n]+)\n\+([^\n]+)\n```/);
if (!hunk || !rule || rule.before !== `${hunk[3]}\n${hunk[4]}` || rule.after !== hunk[3]) {
  throw Error('NS01: the order demo needs the matching two-line proposal and formatter-only fix in the review guide and catalog');
}
export const lines = [hunk[2], ...rule.before.split('\n')];
export const firstLine = Number(hunk[1]);

export const cases = [
  {
    id: 'remove', label: 'Display only', caller: 'On render',
    request: 'Format the total. Leave order history alone.',
    decision: 'Remove', subject: 'the history write',
    reason: rule.reasoning,
    check: 'Render twice. Expect two formatted totals and 0 history writes.',
  },
  {
    id: 'keep', label: 'Track opens', caller: 'On open',
    request: 'Format the total and remember the last order I opened.',
    decision: 'Keep', subject: 'the write in onOpen',
    reason: rule.exception,
    check: 'Open once, then render twice. Expect 1 history write in total.',
  },
  {
    id: 'ask', label: 'Unclear', caller: 'Unknown caller',
    request: 'Show the order total.',
    decision: 'Ask', subject: 'who owns history',
    reason: 'Is this handler responsible for recording the last opened order? The request doesn’t say when it runs or whether it should update history.',
    check: 'Keep the formatter. Check the opening contract before proposing a deletion.',
  },
];
