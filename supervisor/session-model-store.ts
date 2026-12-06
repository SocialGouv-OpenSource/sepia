/** Private host selection identities. A worker transcript cannot create or widen
 * them. Bounded metadata is kept independently of transcript recovery/archives. */
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync, fsyncSync, constants } from "node:fs";
import { dirname, join, isAbsolute, normalize, basename } from "node:path";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { withPiLock } from "../extensions/shared/pi-lock.ts";
import { selectionOf, type Selection } from "../extensions/shared/session-profile.ts";
import { isModelReference } from "../extensions/shared/profiles.ts";
export interface SessionModelRecord { id:string; project:string; file:string; model:string; selection:Selection; }
const refused=():never=>{throw new Error("SEPIA_SESSION_BINDING_REFUSED");};
const bytesLimit=1<<20, recordsLimit=1024;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
function location(project:string,file:string):void {
 if(!isAbsolute(project)||normalize(project)!==project||project==="/"||/[\x00-\x1f\x7f]/.test(project)||typeof file!=="string"||file!==basename(file)||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,153}\.jsonl$/.test(file)||file.includes(".."))refused();
}
export class SessionModelStore {
 readonly #file:string;
 constructor(agent:string){this.#file=join(agent,"sepia","session-model-bindings.json");}
 private read():SessionModelRecord[]{
  const read=readRegularBytes(this.#file,bytesLimit,{follow:false});if("missing" in read)return [];if(!("bytes" in read))return refused();
  let value:unknown;try{value=JSON.parse(read.bytes.toString("utf8"));}catch{return refused();}
  if(!object(value)||value.version!==1||!Array.isArray(value.records)||value.records.length>recordsLimit)return refused();
  const seen=new Set<string>(),ids=new Set<string>();
  return value.records.map(v=>{
   if(!object(v)||Object.keys(v).sort().join(",")!=="file,id,model,project,selection"||typeof v.id!=="string"||!/^[a-f0-9-]{36}$/.test(v.id)||ids.has(v.id)||typeof v.project!=="string"||typeof v.file!=="string"||typeof v.model!=="string"||!isModelReference(v.model))return refused();
   location(v.project,v.file);const selection=selectionOf(v.selection);if(!selection)return refused();
   const key=JSON.stringify([v.project,v.file]);if(seen.has(key))return refused();seen.add(key);ids.add(v.id);
   return {id:v.id,project:v.project,file:v.file,model:v.model,selection};
  });
 }
 get(project:string,file:string):SessionModelRecord|undefined{location(project,file);return this.read().find(r=>r.project===project&&r.file===file);}
 async replace(expected:SessionModelRecord, model:string, selection:Selection):Promise<SessionModelRecord>{
  const next=selectionOf(structuredClone(selection));if(!next||!isModelReference(model))return refused();
  return withPiLock(this.#file,()=>{
   const records=this.read(),index=records.findIndex(r=>r.id===expected.id);
   if(index<0||JSON.stringify(records[index])!==JSON.stringify(expected))return refused();
   const updated={...records[index]!,model,selection:next};records[index]=updated;
   this.write(records);return structuredClone(updated);
  });
 }
 private write(records:SessionModelRecord[]):void {
  const encoded=JSON.stringify({version:1,records});if(Buffer.byteLength(encoded)>bytesLimit)return refused();
  const temporary=this.#file+"."+randomUUID()+".tmp";
  try {
   writeFileSync(temporary,encoded,{flag:"wx",mode:0o600,flush:true});renameSync(temporary,this.#file);
   const directory=openSync(dirname(this.#file),constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
   try{fsyncSync(directory);}finally{closeSync(directory);}
  }finally{try{unlinkSync(temporary);}catch{}}
 }
 async bind(project:string,file:string,initial:()=>{model:string;selection:Selection}):Promise<SessionModelRecord>{
  location(project,file);mkdirSync(dirname(this.#file),{recursive:true,mode:0o700});
  return withPiLock(this.#file,()=>{
   const records=this.read(),existing=records.find(r=>r.project===project&&r.file===file);if(existing)return structuredClone(existing);
   if(records.length>=recordsLimit)return refused();
   const value=initial(),selection=selectionOf(value.selection);if(!selection||!isModelReference(value.model))return refused();
   const record={id:randomUUID(),project,file,model:value.model,selection};records.push(record);
   this.write(records);
   return structuredClone(record);
  });
 }
}
