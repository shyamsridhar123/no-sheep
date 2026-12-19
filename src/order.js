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
export const total = { before:'3.5', after:'$3.50' };

export const cases = [
  {
    id: 'remove', label: 'Display only', caller: 'On render',
    request: 'Format the total. Leave order history alone.',
    decision: 'Remove', subject: 'the history write',
    reason: rule.reasoning,
    events: [{at:'Render 1', writes:1}, {at:'Render 2', writes:1}],
    check: 'Render twice. Expect two formatted totals and 0 history writes.',
  },
  {
    id: 'keep', label: 'Track opens', caller: 'On open',
    request: 'Format the total. Track the last order I open.',
    decision: 'Keep', subject: 'the write in onOpen',
    reason: rule.exception,
    events: [{at:'Open', writes:1}, {at:'Render 1', writes:0}, {at:'Render 2', writes:0}],
    check: 'Open once, then render twice. Expect 1 history write in total.',
  },
  {
    id: 'ask', label: 'Unclear', caller: 'Unknown caller',
    request: 'Show the order total.',
    decision: 'Ask', subject: 'who owns history',
    reason: 'Is this handler responsible for recording the last opened order? The diff alone doesn’t tell us when it runs.',
    check: 'Keep the formatter. Read the caller and its tests before proposing a deletion.',
  },
];
