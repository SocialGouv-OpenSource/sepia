import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionController, type NativeRequest } from "../supervisor/session-controller.ts";
import { startGui } from "../gui/server.ts";
import { homeBeside } from "./fixtures/gui-home.ts";
import { GrantError } from "../extensions/shared/agent-grants.ts";

it("strict GUI resolves profile selection on the host and never accepts worker grant status",{timeout:15000},async()=>{
 const project=mkdtempSync(join(tmpdir(),"sepia-strict-gui-")),env=homeBeside(project),program=join(project,"native-fixture");
 const request={Version:1,Project:project,Vault:join(project,"vault"),ID:"strict_gui_fixture",Selection:[]} as unknown as NativeRequest;
 writeFileSync(program,`#!${process.execPath}
const fs=require('node:fs'),r=JSON.parse(fs.readFileSync(3,'utf8'));
if(r.Operation==='provision'){const sessions=r.Vault+'/slots/'+r.ID+'/data';fs.mkdirSync(sessions,{recursive:true});process.stdout.write(JSON.stringify({version:1,id:r.ID,project:r.Project,sessions}));}
else{const send=v=>process.stdout.write(JSON.stringify(v)+'\\n');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const q=JSON.parse(line);send({type:'extension_ui_request',method:'setStatus',statusKey:'sepia-grants',statusText:JSON.stringify({revision:999,grants:[]})});send({type:'response',id:q.id,success:true,data:q.type==='get_commands'?{commands:[{name:'permissions',sourceInfo:{path:'/opt/sepia/pkg/extensions/permissions/index.ts'}}]}:{}});});}
`);chmodSync(program,0o700);
 let selected:any,hostCalls=0,revision=1;
 const controller=await SessionController.prepare(program,[{request,prepare:async c=>{selected=c.selection;},live:()=>({consent(){}} as any),broker:()=>({directory:"/synthetic/broker",models:{attach(){},revoke(){}}}),grants:async(_file,change)=>{hostCalls++;if(change){if(change.revision!==revision)throw new GrantError("conflict");revision++;}return {revision,grants:[]};}}]);
 const gui=await startGui({controller,cwd:project,env:{...env,PATH:process.env.PATH,SEPIA_LANGUAGE:"en"}});
 const api=async(route:string,body:unknown)=>{const response=await fetch(gui.origin+"/api/"+route,{method:"POST",headers:{Origin:gui.origin,"X-Sepia-Key":gui.key,"Content-Type":"application/json"},body:JSON.stringify(body)});return {status:response.status,body:await response.json() as any};};
 try{
  const saved=await api("profiles/save",{fields:{name:"Chosen",provider:"fixture",model:"selected"}});assert.equal(saved.status,200);
  const override={model:"alternative/model",thinking:"high",classifier:"judge/check"};
  const made=await api("new",{path:project,profileId:saved.body.id,override});assert.equal(made.status,201,JSON.stringify(made.body));
  assert.equal(selected.profile.id,saved.body.id);assert.equal(selected.profile.model,"selected");assert.deepEqual(selected.overrides,override);
  const thread=made.body.id,view=await api("grants/list",{thread});assert.equal(view.status,200);assert.equal(view.body.revision,1);assert.equal(hostCalls,1);
  const links=await api("session-links",{thread});assert.equal(links.status,409);assert.equal(links.body.error,"sandbox.operation");
  assert.equal((await api("session-links",{thread,peer:"another-project",revision:0,linked:true,confirm:true})).status,409);
  const changed=await api("grants/change",{thread,id:"a".repeat(36),active:false,revision:0});assert.equal(changed.status,409);assert.equal(changed.body.error,"grants.conflict");
  await api("command",{thread,command:{type:"get_state"}});
  const stream=await fetch(gui.origin+"/api/events",{method:"POST",headers:{Origin:gui.origin,"X-Sepia-Key":gui.key,"Content-Type":"application/json"},body:JSON.stringify({thread}),signal:AbortSignal.timeout(3000)});
  const reader=stream.body!.getReader();let text="";while(!text.includes("\n")){const chunk=await reader.read();text+=new TextDecoder().decode(chunk.value);}
  await reader.cancel();const snapshot=JSON.parse(text.split("\n")[0]!);const status=snapshot.state.statuses.find((s:any)=>s.key==="sepia-grants");assert.equal(JSON.parse(status.text).revision,1,"worker replaced the trusted grant view");
 }finally{await gui.close();}
});
