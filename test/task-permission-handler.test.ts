import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync,mkdirSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const probe=fileURLToPath(new URL("./fixtures/task-permission-probe.ts",import.meta.url));
it("task permission handler keeps the approved target and live parent policy across consent",{timeout:30000},()=>{
 for(const scenario of ["stable","changed","lost","target","target-first","target-last","denied"]){
  const root=mkdtempSync(join(tmpdir(),"task-permission-handler-")),project=join(root,"project"),agent=join(root,"agent"),context=join(root,"task.json");
  mkdirSync(project);mkdirSync(agent);writeFileSync(context,"{}");
  const run=spawnSync("bwrap",["--die-with-parent","--unshare-user","--unshare-pid","--unshare-net","--tmpfs","/",...(["/usr","/bin","/lib","/lib64","/etc","/home","/nix","/tmp"].flatMap(path=>["--ro-bind",path,path])),"--dev","/dev","--proc","/proc","--bind",root,root,"--bind",project,"/project","--bind",agent,"/agent","--ro-bind",context,"/agent/sepia/task.json","--chdir","/project","--",process.execPath,probe,scenario],{encoding:"utf8",env:{...process.env,HOME:root,PI_CODING_AGENT_DIR:"/agent",SEPIA_LANGUAGE:"fr"},timeout:6000,maxBuffer:1<<20});
  assert.equal(run.status,0,scenario+": "+run.stderr);const value=JSON.parse(run.stdout.trim().split("\n").at(-1)!);
  assert.equal(value.questions,["target-first","denied"].includes(scenario)?0:1,scenario);assert.deepEqual(value.modes,["sequential","sequential","sequential"]);
  assert.equal(value.written,scenario==="stable",scenario);assert.equal(value.first,"first");assert.equal(value.second,"second");
  if(scenario==="stable"){assert.equal(value.refused,undefined);assert.equal(value.policies,2);}else assert.equal(typeof value.refused,"string",scenario);
  assert.equal(value.policies,["target","target-first","denied"].includes(scenario)?1:2,scenario);
 }
});
