import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { GRANTS_STATUS_CHARS, MAX_GRANTS } from "../extensions/shared/agent-grants.ts";
import { ThreadState, MAX_KEYS } from "../gui/thread-state.ts";
import { startGui } from "../gui/server.ts";
import { homeBeside } from "./fixtures/gui-home.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
const id = "12345678-1234-1234-1234-123456789012";
const child = `import {createInterface} from 'node:readline';
const send=r=>process.stdout.write(JSON.stringify(r)+'\\n');
let view={revision:1,grants:[{id:'${id}',name:'Review',provider:'other',model:'other/main',scope:'session',active:true}]};
const show=()=>send({type:'extension_ui_request',method:'setStatus',statusKey:'sepia-grants',statusText:JSON.stringify(view)});
createInterface({input:process.stdin}).on('line',async line=>{
 const r=JSON.parse(line),answer=data=>send({type:'response',id:r.id,success:true,data});
 if(r.type==='get_commands') {show();answer({commands:[{name:'permissions',sourceInfo:{path:${JSON.stringify(join(REPO_ROOT,"extensions/permissions/index.ts"))}}},{name:'sepia-grants:2',sourceInfo:{path:process.argv[1]==='foreign'?${JSON.stringify(join(REPO_ROOT,"extensions/providers.ts"))}:${JSON.stringify(join(REPO_ROOT,"extensions/subagents/index.ts"))}}}]});}
 else if(r.type==='prompt') {
  if(!r.message.startsWith('/sepia-grants:2')) throw new Error('an unproven prompt must never reach this fixture');
  const raw=r.message.slice('/sepia-grants:2'.length).trim();
  if(raw) {const change=JSON.parse(raw);await new Promise(resolve=>setTimeout(resolve,10));if(change.revision!==view.revision)send({type:'extension_error',extensionPath:'command:sepia-grants:2',error:'Error: grants.conflict'});else{view={...view,revision:view.revision+1,grants:view.grants.map(g=>({...g,active:change.active}))};show();}}
  else show();
  answer({disposition:'handled'});
 }else answer({});
});`;
async function server(mode = "ok") {
 const place = mkdtempSync(join(tmpdir(), "sepia-grant-api-"));
 const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", child, mode] }) });
 const api = async (route: string, data: unknown) => {const response=await fetch(`${gui.origin}/api/${route}`,{method:"POST",headers:{Origin:gui.origin,"X-Sepia-Key":gui.key,"Content-Type":"application/json"},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});return {status:response.status,body:await response.json() as any};};
 const thread = (await api("new",{private:true})).body.id; return {gui,api,thread};
}
describe("agent grant GUI transport", () => {
 it("serializes explicit revocation and preserves the newer state when another view has an old revision", async () => {
  const {gui,api,thread}=await server();try {
   const first=await api("grants/list",{thread});assert.equal(first.status,200);assert.equal(first.body.grants[0].active,true);
   const [revoked,stale]=await Promise.all([api("grants/change",{thread,id,active:false,revision:1}),api("grants/change",{thread,id,active:true,revision:1})]);
   assert.equal(revoked.status,200);assert.equal(revoked.body.grants[0].active,false);assert.equal(stale.status,409);assert.equal(stale.body.error,"grants.conflict");
   const after=await api("grants/list",{thread});assert.equal(after.body.revision,2);assert.equal(after.body.grants[0].active,false);
  }finally{await gui.close();}
 });
 it("refuses an unproven grants command and malformed changes without forwarding a prompt", async () => {
  const {gui,api,thread}=await server("foreign");try {
   assert.equal((await api("grants/list",{thread})).status,409);
   for(const change of [{thread,id,active:"true",revision:1},{thread,id,active:true,revision:-1},{thread,id,active:true,revision:1,account:"private"}]) assert.equal((await api("grants/change",change)).status,400);
  }finally{await gui.close();}
 });
 it("retains maximum-size grants and a profile together through status churn within the snapshot budget", () => {
  const view={revision:1,grants:Array.from({length:MAX_GRANTS},()=>({id:randomUUID(),name:'"'.repeat(128),provider:'p'.repeat(128),model:'"'.repeat(512),scope:"session",active:true}))};
  const value=JSON.stringify(view);assert.ok(value.length>4096);assert.ok(value.length<=GRANTS_STATUS_CHARS);
  const profile={version:1,revision:1,selection:{profile:null,overrides:{}},effective:{model:"fake/main",thinking:"off"},pending:null,ready:true,problem:null};
  const state=new ThreadState();state.take({type:"extension_ui_request",method:"setStatus",statusKey:"sepia-grants",statusText:value});state.take({type:"extension_ui_request",method:"setStatus",statusKey:"sepia-profile",statusText:JSON.stringify(profile)});
  for(let n=0;n<MAX_KEYS*3;n++)state.take({type:"extension_ui_request",method:"setStatus",statusKey:`other-${n}`,statusText:"working"});
  assert.deepEqual(state.grants(),view);assert.deepEqual(state.profile(),profile);const snapshot=state.snapshot();assert.ok(Array.isArray(snapshot.statuses));assert.equal(snapshot.statuses.length,MAX_KEYS);assert.ok(JSON.stringify(snapshot).length<12*1024*1024);
 });
});
