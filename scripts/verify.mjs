import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
const head = () => git('rev-parse','HEAD');
const clean = () => !git('status','--porcelain');
const revision = head();
const build = {revision, clean:clean(), started:new Date(), status:'running', steps:[]};
mkdirSync('.monitor',{recursive:true});
const record = () => writeFileSync('.monitor/build.json',JSON.stringify(build,null,2)+'\n');
record();
console.log(`Verifying ${revision}${build.clean ? '' : ' (working tree only)'}`);
const node = process.execPath;
process.env.ASTRO_TELEMETRY_DISABLED = '1';
process.env.NO_SHEEP_VERIFY = '1';
try {
  if (process.env.GITHUB_ACTIONS && (!build.clean || revision !== process.env.GITHUB_SHA)) {
    throw Error('Checkout does not match the event revision');
  }
  for (const [name,cmd,...args] of [
    ['Rust tests', 'cargo','test','--locked'],
    ['Catalog', 'cargo','run','--locked','--release','--','check','anti-slop-catalog.json'],
    ['Offline drift',node,'scripts/explorer.mjs','--check'],
    ['Refresh invariants',node,'--test','tests/drift.test.mjs'],
    ['Static docs',node,process.env.npm_execpath,'run','build'],
    ['Browser parity',node,process.env.npm_execpath,'run','test:browser'],
  ]) {
    console.log(`\n${name}`);
    const start=performance.now();
    const result=spawnSync(cmd,args,{stdio:'inherit',windowsHide:true});
    build.steps.push({name,exit:result.status,ms:Math.round(performance.now()-start)});
    record();
    if (result.status!==0) throw result.error ?? Error(`${name} failed`);
  }
  if (head()!==revision || (build.clean && !clean())) throw Error('Checkout changed during verification');
  build.status='passed';
} finally {
  if (build.status==='running') build.status='failed';
  build.finished=new Date();
  record();
}
