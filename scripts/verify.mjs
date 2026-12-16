import { checkoutRoot, clean, evidenceFile, hasHiddenEntries } from './checkout.mjs';
import { steps } from './build-plan.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

checkoutRoot();
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
const head = () => git('rev-parse','HEAD');
const revision = head();
const build = {revision, clean:clean(), started:new Date(), status:'running', steps:[]};
function checkRevision() {
  if (head() !== revision || (build.clean ? !clean() : hasHiddenEntries())) {
    build.status = 'invalidated';
    throw Error('Checkout changed during verification');
  }
}
mkdirSync('.monitor',{recursive:true});
const record = () => writeFileSync(evidenceFile(),JSON.stringify(build,null,2)+'\n');
record();
console.log(`Verifying ${revision}${build.clean ? '' : ' (working tree only)'}`);
process.env.ASTRO_TELEMETRY_DISABLED = '1';
process.env.NO_SHEEP_VERIFY = '1';
try {
  if (process.env.GITHUB_ACTIONS && (!build.clean || revision !== process.env.GITHUB_SHA)) {
    throw Error('Checkout does not match the event revision');
  }
  for (const [name,cmd,...args] of steps) {
    console.log(`\n${name}`);
    checkRevision();
    const start=performance.now();
    const result=spawnSync(cmd,args,{stdio:'inherit',windowsHide:true});
    build.steps.push({name,exit:result.status,ms:Math.round(performance.now()-start)});
    checkRevision();
    record();
    if (result.status!==0) throw result.error ?? Error(`${name} failed`);
  }
  build.status='passed';
} finally {
  if (build.status==='running') build.status='failed';
  build.finished=new Date();
  record();
}
