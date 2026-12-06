import "./fixtures/own-agent-directory.ts";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync, readFileSync, symlinkSync, unlinkSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionModelStore } from "../supervisor/session-model-store.ts";
const initial=()=>({model:"fixture/first",selection:{profile:null,overrides:{}}});
it("host session identities serialize binding and preserve the original selection",async()=>{
 const agent=mkdtempSync(join(tmpdir(),"sepia-bindings-")),store=new SessionModelStore(agent);
 const records=await Promise.all(Array.from({length:6},()=>store.bind("/project","one.jsonl",initial)));
 assert.equal(new Set(records.map(r=>r.id)).size,1);
 const resumed=await store.bind("/project","one.jsonl",()=>{throw new Error("transcript attempted to change authority");});
 assert.deepEqual(resumed,records[0]);resumed.selection.overrides.model="fixture/forged";
 assert.equal(store.get("/project","one.jsonl")!.selection.overrides.model,undefined);
 assert.notEqual((await store.bind("/project","two.jsonl",initial)).id,resumed.id);
 assert.notEqual((await store.bind("/other","one.jsonl",initial)).id,resumed.id);
 assert.equal(statSync(join(agent,"sepia/session-model-bindings.json")).mode&0o777,0o600);
});
it("host binding store refuses malformed paths, schemas, duplicates and linked or oversized metadata",async()=>{
 const agent=mkdtempSync(join(tmpdir(),"sepia-bindings-")),store=new SessionModelStore(agent);
 for(const [project,file] of [["relative","x.jsonl"],["/","x.jsonl"],["/project","../x.jsonl"],["/project","a..b.jsonl"]])await assert.rejects(store.bind(project!,file!,initial));
 await assert.rejects(store.bind("/project","one.jsonl",()=>({model:"invalid",selection:{profile:null,overrides:{}}})));
 const record=await store.bind("/project","one.jsonl",initial),file=join(agent,"sepia/session-model-bindings.json"),valid=readFileSync(file);
 for(const data of [{version:2,records:[record]},{version:1,records:[record,record]},{version:1,records:[{...record,selection:{profile:null,overrides:{secret:true}}}]},{version:1,records:Array.from({length:1025},(_,i)=>({...record,id:randomUUID(),file:`session-${i}.jsonl`}))}]){
  writeFileSync(file,JSON.stringify(data));assert.throws(()=>store.get("/project","one.jsonl"));
 }
 writeFileSync(file,JSON.stringify({version:1,records:[record],padding:"x".repeat(1<<20)}));assert.throws(()=>store.get("/project","one.jsonl"));
 const full=Array.from({length:1024},(_,i)=>({...record,id:randomUUID(),file:`session-${i}.jsonl`}));
 writeFileSync(file,JSON.stringify({version:1,records:full}));await assert.rejects(store.bind("/project","overflow.jsonl",initial));
 writeFileSync(file+".target",valid);unlinkSync(file);symlinkSync(file+".target",file);assert.throws(()=>store.get("/project","one.jsonl"));
});
it("host profile replacement compares the complete durable selection under the lock",async()=>{
 const store=new SessionModelStore(mkdtempSync(join(tmpdir(),'sepia-binding-swap-'))),old=await store.bind('/project','one.jsonl',initial);
 const next=await store.replace(old,'fixture/second',{profile:null,overrides:{model:'fixture/second'}});assert.equal(next.id,old.id);
 await assert.rejects(store.replace(old,'fixture/stale',{profile:null,overrides:{}}));
 assert.equal(store.get('/project','one.jsonl')!.model,'fixture/second');
 await assert.rejects(store.replace({...next,project:'/foreign'},'fixture/foreign',{profile:null,overrides:{}}));
 await assert.rejects(store.replace(next,'invalid',{profile:null,overrides:{}}));
});
