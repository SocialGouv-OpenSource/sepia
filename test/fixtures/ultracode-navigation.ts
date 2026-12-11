import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** A controlled observation in the real runtime's branch-install / tree-hook interval. */
export function navigationFixture(root: string): { extension: string; report: string; waiting: string; release: string } {
 const extension = join(root, "navigation-fixture.mjs"), report = join(root, "navigation-report.json");
 const waiting = join(root, "navigation-waiting"), release = join(root, "navigation-release");
 writeFileSync(extension, `
import {writeFileSync,existsSync} from 'node:fs';
import {setTimeout} from 'node:timers/promises';
import {ChildProcess} from 'node:child_process';
let childPid;
const spawn=ChildProcess.prototype.spawn;
ChildProcess.prototype.spawn=function(options){const result=spawn.call(this,options);if(options.envPairs?.includes('SEPIA_AGENT_NAME=nav-worker'))childPid=this.pid;return result;};
export default function(pi){
 if(process.env.SEPIA_AGENT_NAME)return;
 let target;
 pi.registerCommand('nav-fixture',{description:'Synthetic navigation witness',handler:async(args,ctx)=>{
  const manager=ctx.sessionManager;
  if(args==='mark'){pi.appendEntry('sepia-navigation-target-test-v1',{});target=manager.getLeafId();return;}
  if(!['detach','journal','shutdown','drain'].includes(args)||!target)throw Error('Missing fixture target or mode');
  const run=globalThis[Symbol.for('sepia.ultracode.runs.v1')]?.get(manager);
  const member=run?.snapshot()?.team?.find(m=>m.name==='nav-worker');
  if(!run?.active||!member||!childPid)throw Error('Expected live owned worker');
  process.kill(childPid,0); // Require the owned worker to still be alive before injection.
  const before=run.snapshot(),branch=manager.branch.bind(manager),append=manager.appendCustomEntry.bind(manager);
  let observed=false,faulted=false;
  try{
   if(args==='journal'){
    manager.appendCustomEntry=(kind,data)=>{if(kind==='sepia-ultracode-run-v1'){faulted=true;throw Error('synthetic journal failure');}return append(kind,data);};
    run.observeAgent(member.id,{status:'idle'});observed=true;manager.appendCustomEntry=append;
   }
   if(args==='shutdown'){const reservation=run.reserveAgent();if(!reservation)throw Error('Missing fixture shutdown reservation');reservation.attach(async()=>{faulted=true;throw Error('synthetic unconfirmed shutdown');});}
   if(args==='drain'){const reservation=run.reserveAgent();if(!reservation)throw Error('Missing fixture drain reservation');reservation.attach(async()=>{writeFileSync(${JSON.stringify(waiting)},'waiting');const deadline=Date.now()+30000;while(!existsSync(${JSON.stringify(release)})){if(Date.now()>deadline)throw Error('Fixture drain was not released');await setTimeout(10);}});}
   manager.branch=(id)=>{branch(id);if(id===target&&args!=='journal'){observed=true;run.observeAgent(member.id,{status:'idle'});}};
   const outcome=await ctx.navigateTree(target,{summarize:false});
   if(outcome.cancelled)throw Error('Fixture navigation cancelled');
   let reaped=false;try{process.kill(childPid,0);}catch(error){if(error.code!=='ESRCH')throw error;reaped=true;}
   writeFileSync(${JSON.stringify(report)},JSON.stringify({mode:args,observed,reaped,faulted,beforeRun:before.id,afterActive:run.active,afterDetached:run.branchDetached,selectedTarget:manager.getBranch().some(e=>e.id===target),selectedRunRecords:manager.getBranch().filter(e=>e.type==='custom'&&e.customType==='sepia-ultracode-run-v1').length}));
  }finally{manager.branch=branch;manager.appendCustomEntry=append;}
 }});
}
`);
 return { extension, report, waiting, release };
}
