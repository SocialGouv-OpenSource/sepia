import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync,mkdirSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const probe=fileURLToPath(new URL("./fixtures/task-runner-probe.ts",import.meta.url));
it("task runner cancels only its admitted incarnation and requires cleanup evidence",{timeout:60000},()=>{
 for(const scenario of ["resume","reserve","foreign","confirmed","unknown","pair-budget","pair-blocked","pair-stop","pair-ok"]){
  const root=mkdtempSync(join(tmpdir(),"task-runner-")),agent=join(root,"agent"),run=join(root,"run");mkdirSync(agent);mkdirSync(join(agent,"sepia"));mkdirSync(run);writeFileSync(join(agent,"sepia/broker.json"),"{}");
  const result=spawnSync("bwrap",["--die-with-parent","--unshare-user","--unshare-pid","--unshare-net","--tmpfs","/",...(["/usr","/bin","/lib","/lib64","/etc","/home","/nix","/tmp"].flatMap(path=>["--ro-bind",path,path])),"--dev","/dev","--proc","/proc","--bind",root,root,"--bind",agent,"/agent","--bind",run,"/run","--",process.execPath,probe,scenario],{encoding:"utf8",env:{...process.env,HOME:root,PI_CODING_AGENT_DIR:"/agent",SEPIA_LANGUAGE:"en"},timeout:6000,maxBuffer:1<<20});
  assert.equal(result.status,0,scenario+": "+result.stderr);const value=JSON.parse(result.stdout.trim().split("\n").at(-1)!);
  if(scenario.startsWith("pair")){
   const admitted=scenario==="pair-stop"||scenario==="pair-ok";
   assert.equal(value.shutdown,0,scenario);assert.equal(value.active,false,scenario);
   assert.equal(value.activeAgents,0,scenario);assert.equal(value.agents,admitted?2:0,scenario);
   assert.deepEqual(value.tasks,admitted?[scenario==="pair-stop"?"interrupted":"completed","completed"]:["pending","pending"],scenario);
   assert.deepEqual(value.calls,admitted?["start","next","next","published","ack1","published","ack0",...(scenario==="pair-stop"?["cancel"]:[])]:[],scenario);
   continue;
  }
  assert.deepEqual(value.calls,["confirmed","unknown"].includes(scenario)?["start","next","cancel"]:[],scenario);
  assert.equal(value.shutdown,scenario==="unknown"?1:0,scenario);
  if(scenario==="foreign")assert.equal(value.active,true,"an unrelated run was settled by this operator");
  if(scenario==="unknown"){assert.equal(value.status,"interrupted");assert.equal(value.reason,"shutdown");}
 }
});
