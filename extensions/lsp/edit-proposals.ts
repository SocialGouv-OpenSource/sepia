/** Prepare server edits against exact source bytes. Application delegates every
 * file to the normal edit tool, so ordinary permissions and the GUI diff apply.
 * Multi-file application is ordered, not filesystem-atomic: interruption reports
 * completed files and never rolls back over another writer's work. */
import {randomUUID,createHash} from 'node:crypto';
import {join} from 'node:path';
import {SourceIndex,sourceRevision,type Policy} from './source-index.ts';
import {MonorepoIndex,type LanguageQuery} from './monorepo-index.ts';
import {validTextEdits,type TextEdit,type FileEdits} from './edit-data.ts';
import {readRegularBytes,withNoLeaseWait} from '../shared/regular-file.ts';
const fail=()=>new Error('SEPIA_LSP_REFUSED');
const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
export function applyTextEdits(text:string,edits:TextEdit[]):string {
 if(!validTextEdits(edits))throw fail();const starts=[0];for(let i=0;i<text.length;i++)if(text[i]==='\n')starts.push(i+1);
 const at=(p:{line:number;character:number})=>{
  const start=starts[p.line];if(start===undefined)throw fail();let end=p.line+1<starts.length?starts[p.line+1]!-1:text.length;if(text[end-1]==='\r')end--;
  const offset=start+p.character;if(offset>end||offset>0&&/[\uD800-\uDBFF]/.test(text[offset-1]!)&&/[\uDC00-\uDFFF]/.test(text[offset]??''))throw fail();return offset;
 };
 const ranges=edits.map(e=>{if(Buffer.from(e.newText).toString('utf8')!==e.newText)throw fail();return {start:at(e.range.start),end:at(e.range.end),text:e.newText};}).sort((a,b)=>a.start-b.start||a.end-b.end);
 for(let i=1;i<ranges.length;i++)if(ranges[i]!.start<ranges[i-1]!.end||ranges[i]!.start===ranges[i-1]!.start)throw fail();
 let result=text;for(const e of ranges.reverse())result=result.slice(0,e.start)+e.text+result.slice(e.end);
 if(Buffer.byteLength(result)>256<<10)throw fail();return result;
}
/** Whole-file ordinary edits preserve the original newline convention. Refuse
 * mixed endings instead of changing untouched lines as a side effect. BOMs in
 * the source are preserved by the SDK; proposals may not introduce a new one. */
function ordinaryImage(text:string,edits:TextEdit[]):string {
 const lf=text.replaceAll('\r\n','');if(lf.includes('\r')||text.includes('\r\n')&&lf.includes('\n'))throw fail();
 const ending=text.includes('\r\n')?'\r\n':'\n';
 const result=applyTextEdits(text,edits.map(e=>({...e,newText:e.newText.replace(/\r\n?|\n/g,ending)})));
 if(result.startsWith('\uFEFF')||!text&&result)throw fail();return result;
}
type Change={path:string;before:string;after:string;revision:string;edits:TextEdit[]};
type Proposal={changes:Change[];policy:string;timer:ReturnType<typeof setTimeout>;bytes:number};
type Rename={id:string;path:string;line:number;character:number;newName:string;files:string[];offset:number;generation:number;changes:Map<string,Change>;policy:string;timer:ReturnType<typeof setTimeout>};
export class EditProposals {
 #source:SourceIndex;#catalog:MonorepoIndex;#policy:()=>string;#proposals=new Map<string,Proposal>();#rename?:Rename;#busy=false;#closed=false;
 constructor(source:SourceIndex,catalog:MonorepoIndex,policy:()=>string){this.#source=source;this.#catalog=catalog;this.#policy=policy;}
 close(){this.#closed=true;for(const p of this.#proposals.values())clearTimeout(p.timer);this.#proposals.clear();if(this.#rename)clearTimeout(this.#rename.timer);this.#rename=undefined;}
 #alive(signal?:AbortSignal){if(this.#closed||signal?.aborted)throw fail();}
 #read(path:string,allowed:Policy){const absolute=join(this.#source.root,path);const revision=sourceRevision(absolute,allowed);const read=withNoLeaseWait(()=>readRegularBytes(absolute,256<<10,{follow:false,authorize:p=>p===absolute&&allowed(p)}));if(!('bytes' in read)||sourceRevision(absolute,allowed)!==revision)throw fail();return {text:new TextDecoder('utf-8',{fatal:true}).decode(read.bytes),revision};}
 #changes(edits:FileEdits[],snapshot:ReturnType<SourceIndex['snapshot']>):Change[]{
  if(!Array.isArray(edits)||edits.length>256)throw fail();const seen=new Set<string>();return edits.map(item=>{
   if(seen.has(item.path))throw fail();seen.add(item.path);const source=snapshot.sources.find(s=>s.path===item.path);if(!source)throw fail();
   const path=(snapshot.base?snapshot.base+'/':'')+item.path;const revision=snapshot.versions.get(join(this.#source.root,path));if(!revision)throw fail();
   return {path,before:source.text,after:ordinaryImage(source.text,item.edits),revision,edits:item.edits};
  }).filter(c=>c.before!==c.after);
 }
 #publish(changes:Change[],policy:string){
  const bytes=changes.reduce((n,c)=>n+Buffer.byteLength(c.before)+Buffer.byteLength(c.after)+Buffer.byteLength(JSON.stringify(c.edits)),0);
  if(changes.length>256||bytes>2<<20||policy!==this.#policy())throw fail();
  while(this.#proposals.size>=4||[...this.#proposals.values()].reduce((n,p)=>n+p.bytes,bytes)>4<<20){const first=this.#proposals.keys().next().value!;clearTimeout(this.#proposals.get(first)!.timer);this.#proposals.delete(first);}
  const id=randomUUID(),timer=setTimeout(()=>this.#proposals.delete(id),120000);timer.unref();this.#proposals.set(id,{changes,policy,timer,bytes});
  return {proposal:id,expiresInSeconds:120,files:changes.map(c=>({path:c.path,before:hash(c.before),after:hash(c.after),edits:c.edits})),application:'normal edit permissions per file; ordered application, explicit partial results on interruption'};
 }
 async prepare(action:'rename'|'formatting'|'code_actions',params:{path?:string;line?:number;character?:number;newName?:string;cursor?:string},allowed:Policy,query:LanguageQuery,signal?:AbortSignal){
  this.#alive(signal);if(this.#busy)throw fail();this.#busy=true;
  try{
   const policy=this.#policy();let job:Rename|undefined;
   if(action==='rename'){
    if(params.cursor){job=this.#rename;if(!job||job.id!==params.cursor||job.policy!==policy)throw fail();}
    else{
     if(!params.path||!Number.isSafeInteger(params.line)||!Number.isSafeInteger(params.character)||!params.newName)throw fail();
     const files=[params.path,...await this.#catalog.candidateFiles(params.path,params.line!,params.character!,allowed,query,signal)];
     if(this.#rename)clearTimeout(this.#rename.timer);const id=randomUUID(),timer=setTimeout(()=>{if(this.#rename?.id===id)this.#rename=undefined;},120000);timer.unref();
     job={id,path:params.path,line:params.line!,character:params.character!,newName:params.newName,files,offset:0,generation:this.#catalog.generation,changes:new Map(),policy,timer};this.#rename=job;
    }
    if(job.generation!==this.#catalog.generation)throw fail();
   }else if(!params.path||params.cursor)throw fail();
   if(policy!==this.#policy())throw fail();
   const path=job?.path??params.path!;const include=job?.files.slice(job.offset,job.offset+16);
   const snapshot=this.#source.snapshot(path,allowed,{include,signal});
   const answer=await query({query:{action,path:snapshot.path,...(action==='formatting'?{}:{line:job?.line??params.line,character:job?.character??params.character}),...(job?{newName:job.newName}:{})},sources:snapshot.sources,...(snapshot.module?{module:snapshot.module}:{})},signal);
   this.#alive(signal);snapshot.verify(allowed);if(policy!==this.#policy())throw fail();
   if(action==='code_actions'){
    if(!Array.isArray(answer?.result?.actions))throw fail();const actions=answer.result.actions.slice(0,2).map((a:any)=>({title:a.title,kind:a.kind,...this.#publish(this.#changes(a.changes,snapshot),policy)}));
    return {actions,omitted:Math.max(0,answer.result.actions.length-actions.length)};
   }
   const changes=this.#changes(answer?.result?.changes,snapshot);
   if(!job)return this.#publish(changes,policy);
   if(this.#rename!==job)throw fail();
   for(const change of changes){
    const old=job.changes.get(change.path);if(old){if(old.before!==change.before||old.revision!==change.revision)throw fail();const unique=new Map([...old.edits,...change.edits].map(e=>[JSON.stringify(e),e]));old.edits=[...unique.values()];old.after=ordinaryImage(old.before,old.edits);}else job.changes.set(change.path,change);
   }
   if(job.changes.size>256||Buffer.byteLength(JSON.stringify([...job.changes.values()]))>2<<20)throw fail();job.offset+=include!.length;job.timer.refresh();
   await this.#catalog.dependents(path,allowed,signal);if(job.generation!==this.#catalog.generation)throw fail();
   if(job.offset<job.files.length)return {cursor:job.id,complete:false,examined:job.offset,candidates:job.files.length};
   const all=[...job.changes.values()];for(const change of all){const current=this.#read(change.path,allowed);if(current.revision!==change.revision||current.text!==change.before)throw fail();}
   clearTimeout(job.timer);this.#rename=undefined;return {complete:true,...this.#publish(all,policy)};
  }catch(error){if(action==='rename'){if(this.#rename)clearTimeout(this.#rename.timer);this.#rename=undefined;}throw error;}finally{this.#busy=false;}
 }
 async apply(id:string,allowed:Policy,execute:(name:string,args:unknown)=>Promise<{isError?:boolean}>,signal?:AbortSignal){
  this.#alive(signal);if(this.#busy)throw fail();const proposal=this.#proposals.get(id);if(!proposal||proposal.policy!==this.#policy())throw fail();
  this.#busy=true;this.#proposals.delete(id);clearTimeout(proposal.timer);const completed:string[]=[],uncertain:string[]=[];let attempted:string|undefined;
  try{
   for(const c of proposal.changes){const current=this.#read(c.path,allowed);if(current.revision!==c.revision||current.text!==c.before)throw fail();}
   for(const c of proposal.changes){
    this.#alive(signal);this.#policy();const current=this.#read(c.path,allowed);if(current.revision!==c.revision||current.text!==c.before)throw fail();
    // The full old image must match the ordinary edit tool. The nested call owns
    // its approval dialog, mode checks, execution events and file mutation queue.
    attempted=c.path;const result=await execute('edit',{path:c.path,edits:[{oldText:c.before.replace(/^\uFEFF/,''),newText:c.after.replace(/^\uFEFF/,'')}]});
    // Session edit consent may change write rules. Reload live read authority,
    // while the nested tool independently owns each file's write permission.
    this.#alive(signal);this.#policy();
    const after=this.#read(c.path,allowed).text;
    if(result.isError||after!==c.after){if(after!==c.before)uncertain.push(c.path);attempted=undefined;throw fail();}completed.push(c.path);attempted=undefined;
   }
   return {complete:true,completed,uncertain};
  }catch{if(attempted&&!uncertain.includes(attempted))uncertain.push(attempted);return {complete:false,completed,uncertain,remaining:proposal.changes.map(c=>c.path).filter(p=>!completed.includes(p)&&!uncertain.includes(p))};}
  finally{this.#catalog.invalidate();this.#busy=false;}
 }
}
