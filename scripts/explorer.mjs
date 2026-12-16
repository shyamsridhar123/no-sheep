import { readFileSync, writeFileSync } from 'node:fs';
import { matchingRules } from '../src/filter.js';

const file = 'anti-slop-explorer.html';
const mode = process.argv[2];
if (!['--check', '--write'].includes(mode)) throw Error('Expected --check or --write');
const catalog = JSON.parse(readFileSync('anti-slop-catalog.json', 'utf8'));
const original = readFileSync(file, 'utf8');
const start = '<script type="application/json" id="research-data">';
const end = '</script>';
const [prefix, tail, duplicate] = original.split(start);
if (!tail || duplicate !== undefined || !tail.includes(end)) throw Error('Expected one research-data block');
// The standalone inventory is an independent curated index, not a catalog field.
const { antithesisIndex } = JSON.parse(tail.slice(0, tail.indexOf(end)));
if (!antithesisIndex?.items?.length) throw Error('Missing Antithesis index');
const { families, checks, patterns, repositories, repositoryGroups, sources, researchFindings,
  localExperiment, deepDives, framework } = catalog;
const data = { families, checks, patterns, repositories, repositoryGroups, sources, researchFindings,
  localExperiment, deepDives, antithesisIndex, framework };
const json = JSON.stringify(data).replaceAll('<', '\\u003c');
const body = tail.slice(tail.indexOf(end));
const marker = /\/\* filter:start \*\/[\s\S]*?\/\* filter:end \*\//g;
if (body.match(marker)?.length !== 1) throw Error('Expected one filter block');
const newline = original.includes('\r\n') ? '\r\n' : '\n';
const filter = ['/* filter:start */', matchingRules.toString().replace(/\r?\n/g, newline), '/* filter:end */'].join(newline);
const updated = prefix + start + json + body.replace(marker, () => filter);
if (updated !== original) {
  if (mode === '--check') {
    console.error(`${file} is stale. Run npm run refresh:offline and review the diff.`);
    process.exitCode = 1;
  } else writeFileSync(file, updated);
}
