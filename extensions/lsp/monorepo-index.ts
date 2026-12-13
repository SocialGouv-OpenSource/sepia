/** Session-local semantic catalog. Servers see bounded shards; the catalog holds
 * symbols and dependency candidates, never repository source contents. A refresh
 * rescans metadata and recomputes only changed projections. References are always
 * confirmed by a real LSP query, not inferred from an import spelling. */
import {randomUUID} from 'node:crypto';
import {resolve,relative} from 'node:path';
import {SourceIndex,sourceRevision,directoryRevision,candidateRevision,type Policy} from './source-index.ts';
import {representablePath} from './languages.ts';
import type {LanguageInput} from '../../supervisor/language-service.ts';
const fail=()=>new Error('SEPIA_LSP_REFUSED');
const LIMIT_FILES=100000,LIMIT_BYTES=64<<20,DISCOVERY_BYTES=8<<20;
type SymbolRecord={name:string;kind:number;uri:string;range:unknown;container?:string};
type Entry={resolutions:Map<string,string>;versions:Map<string,string>;directories:Map<string,string>;dependencies:string[];symbols:SymbolRecord[];bytes:number};
type Refresh={id:string;cursor?:string;records:Map<string,Entry>;directories:Map<string,string>;bytes:number;reused:number;indexed:number;queue:string[];files:string[];offset:number;discoveryBytes:number;scanComplete:boolean;policy:string};
export type LanguageQuery=(input:LanguageInput,signal?:AbortSignal)=>Promise<any>;
function symbols(value:any,uri:string,parent?:string,depth=0):SymbolRecord[]{
 if(depth>32||!Array.isArray(value))throw fail();const result:SymbolRecord[]=[];
 for(const v of value){
  if(typeof v?.name!=='string'||v.name.length>512||!Number.isInteger(v.kind))throw fail();
  const location=v.location??{uri,range:v.selectionRange??v.range};
  if(location.uri!==uri)throw fail();result.push({name:v.name,kind:v.kind,uri,range:location.range,...(parent?{container:parent}:{})});
  if(v.children)result.push(...symbols(v.children,uri,v.name,depth+1));
  if(result.length>2048)throw fail();
 }
 return result;
}
export class MonorepoIndex {
 #source:SourceIndex;#records=new Map<string,Entry>();#directories=new Map<string,string>();#reverse=new Map<string,Set<string>>();#versions=new Map<string,string>();#resolutions=new Map<string,string>();
 #symbols:SymbolRecord[]=[];#refresh?:Refresh;#ready=false;#busy=false;#generation=0;#closed=false;#policy="";#policyVersion:()=>string;#attest?:(signal?:AbortSignal)=>Promise<void>;
 constructor(source:SourceIndex,policyVersion:()=>string=()=>""){this.#source=source;this.#policyVersion=policyVersion;}
 get generation(){return this.#generation;}
 close(){this.#closed=true;this.invalidate();}
 invalidate(){this.#attest=undefined;this.#symbols=[];this.#refresh=undefined;this.#records.clear();this.#directories.clear();this.#reverse.clear();this.#versions.clear();this.#resolutions.clear();this.#ready=false;this.#generation++;}
 #alive(signal?:AbortSignal){if(this.#closed||signal?.aborted)throw fail();}
 #current(entry:Entry,allowed:Policy){try{return [...entry.resolutions].every(([file,version])=>candidateRevision(file,allowed)===version)&&[...entry.versions].every(([file,version])=>sourceRevision(file,allowed)===version)&&[...entry.directories].every(([path,version])=>directoryRevision(path,allowed)===version);}catch{return false;}}
 async #validate(versions:Map<string,string>,directories:Map<string,string>,allowed:Policy,signal?:AbortSignal,resolutions:Map<string,string>=this.#resolutions){
  let count=0;
  for(const [path,stamp] of directories){this.#alive(signal);if(directoryRevision(path,allowed)!==stamp)throw fail();if(++count%128===0)await new Promise<void>(r=>setImmediate(r));}
  for(const [path,stamp] of versions){this.#alive(signal);if(sourceRevision(path,allowed)!==stamp)throw fail();if(++count%128===0)await new Promise<void>(r=>setImmediate(r));}
  for(const [path,stamp] of resolutions){this.#alive(signal);if(candidateRevision(path,allowed)!==stamp)throw fail();if(++count%128===0)await new Promise<void>(r=>setImmediate(r));}
  this.#alive(signal);
 }
 async #verify(allowed:Policy,signal?:AbortSignal){
  this.#alive(signal);if(!this.#ready||this.#busy||this.#refresh||this.#policy!==this.#policyVersion())throw fail();const generation=this.#generation;
  await this.#attest?.(signal);await this.#validate(this.#versions,this.#directories,allowed,signal);await this.#attest?.(signal);
  if(this.#refresh||!this.#ready||generation!==this.#generation||this.#policy!==this.#policyVersion())throw fail();
 }
 /** Discover at most 200 names per step, then process 32 canonical source roots
  * and at most two native shards per step. Only a complete, current generation
  * publishes. The bounded discovery inventory survives between steps in memory;
  * active scans renew their lease, while idle expired scans cannot be revived. */
 async refresh(cursor:string|undefined,allowed:Policy,query:LanguageQuery,signal?:AbortSignal){
  this.#alive(signal);if(this.#busy)throw fail();
  if(!cursor&&this.#attest){try{await this.#attest(signal);}catch{this.#alive(signal);this.invalidate();}}
  if(this.#busy)throw fail();this.#busy=true;
  try{
   if(cursor){if(this.#refresh?.id!==cursor)throw fail();}
   else this.#refresh={id:randomUUID(),records:new Map(),directories:new Map(),bytes:0,reused:0,indexed:0,queue:[],files:[],offset:0,discoveryBytes:0,scanComplete:false,policy:this.#policyVersion()};
   const state=this.#refresh!;if(state.policy!==this.#policyVersion())throw fail();
   const progress=(complete=false)=>({cursor:complete?null:state.id,complete,files:state.records.size,discovered:state.files.length,phase:complete?'ready':state.scanComplete?'indexing':'discovering',indexed:state.indexed,reused:state.reused,bytes:state.bytes,generation:this.#generation,coverage:'authorized source files; local literal dependencies; executable configuration and external packages excluded'});
   if(!state.scanComplete){
    if(state.cursor)this.#source.retainCursor(state.cursor);
    const found=await this.#source.files(state.cursor?{cursor:state.cursor,limit:200}:{limit:200},allowed,signal,(path,stamp)=>{
     const old=state.directories.get(path);if(old!==undefined&&old!==stamp||state.directories.size>=LIMIT_FILES&&!state.directories.has(path))throw fail();state.directories.set(path,stamp);
    });
    this.#alive(signal);if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();
    for(const file of found.files){
     state.discoveryBytes+=Buffer.byteLength(file)+32;
     if(state.files.length>=LIMIT_FILES||state.discoveryBytes>DISCOVERY_BYTES)throw fail();state.files.push(file);
    }
    state.cursor=found.cursor??undefined;state.scanComplete=found.complete;
    if(!state.scanComplete)return progress();
    // Discovery boundaries and filesystem enumeration order must not select the
    // native context. Execute exactly the canonical batch whose answer is cached.
    await new Promise<void>(r=>setImmediate(r));this.#alive(signal);
    await this.#validate(new Map(),state.directories,allowed,signal,new Map());
    if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();
    state.files.sort();if(state.files.some((file,i)=>i>0&&file===state.files[i-1]))throw fail();
   }
   if(state.policy!==this.#policyVersion())throw fail();
   const files=state.queue.length?state.queue:state.files.slice(state.offset,state.offset+32);
   if(!state.queue.length)state.offset+=files.length;state.queue=[];
   type Snapshot=ReturnType<SourceIndex['snapshot']>;
   type Member={file:string;snapshot:Snapshot};
   const planned:Array<{snapshot:Snapshot;sources:Map<string,{path:string;text:string}>;bytes:number;members:Member[]}>=[];
   const stepBudget={};let work=0;let deferred:string[]=[];let consumed=0;
   const reserve=(file:string,snapshot:Snapshot)=>{
    for(const batch of planned){
     const first=batch.snapshot;
     if(snapshot.base!==first.base||snapshot.language!==first.language||snapshot.module!==first.module||JSON.stringify(snapshot.typescriptPaths)!==JSON.stringify(first.typescriptPaths))continue;
     const extra=snapshot.sources.filter(source=>!batch.sources.has(source.path)),more=extra.reduce((n,source)=>n+Buffer.byteLength(source.text)+Buffer.byteLength(source.path),0);
     if(batch.sources.size+extra.length>256||batch.bytes+more>1<<20)continue;
     for(const source of snapshot.sources){const old=batch.sources.get(source.path);if(old&&old.text!==source.text)throw fail();batch.sources.set(source.path,source);}batch.bytes+=more;batch.members.push({file,snapshot});return true;
    }
    if(planned.length>=2)return false;
    planned.push({snapshot,members:[{file,snapshot}],sources:new Map(snapshot.sources.map(source=>[source.path,source])),bytes:snapshot.sources.reduce((n,source)=>n+Buffer.byteLength(source.text)+Buffer.byteLength(source.path),0)});return true;
   };
   const save=(file:string,entry:Entry)=>{const bytes=Buffer.byteLength(JSON.stringify({versions:[...entry.versions],directories:[...entry.directories],resolutions:[...entry.resolutions],dependencies:entry.dependencies,symbols:entry.symbols}))+256;if(state.records.has(file)||state.records.size>=LIMIT_FILES||state.bytes+bytes>LIMIT_BYTES)throw fail();state.records.set(file,{...entry,bytes});state.bytes+=bytes;};
   for(const [position,file] of files.entries()){
    // Yield before every root, including reuse, so cancellation is not delayed by a shard.
    await new Promise<void>(r=>setImmediate(r));this.#alive(signal);if(state.policy!==this.#policyVersion()||this.#refresh!==state)throw fail();
    const old=this.#attest?undefined:this.#records.get(file);
    if(old&&state.policy===this.#policy&&this.#current(old,allowed)){save(file,old);state.reused++;consumed++;continue;}
    let snapshot:Snapshot;
    try{snapshot=this.#source.snapshot(file,allowed,{signal,work:()=>{if(++work>32768)throw stepBudget;}});}
    catch(error){if(error!==stepBudget||consumed===0)throw error;deferred=files.slice(position);break;}
    // Re-resolve imports even when the root is unchanged: a new file or a newly
    // permitted module can change an earlier unresolved dependency.
    if(old&&old.versions.size===snapshot.versions.size&&[...snapshot.versions].every(([p,v])=>old.versions.get(p)===v)){save(file,{...old,directories:new Map(snapshot.language==='go'?snapshot.directoryVersions:[]),resolutions:new Map(snapshot.resolutions)});state.reused++;consumed++;}
    else{
     // A single lookahead may be deferred; later roots have not been opened.
     if(!reserve(file,snapshot)){deferred=files.slice(position);break;}consumed++;
    }
   }
   for(const batch of planned){
    this.#alive(signal);const group=batch.members,sources=batch.sources,snapshot=batch.snapshot;
    const answer=await query({query:{action:'symbols_batch',path:snapshot.path,targets:group.map(v=>v.snapshot.path)},sources:[...sources.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),...(snapshot.module?{module:snapshot.module}:{}),...(snapshot.typescriptPaths?{typescriptPaths:snapshot.typescriptPaths}:{})},signal);
    this.#alive(signal);if(this.#refresh!==state||state.policy!==this.#policyVersion()||!Array.isArray(answer?.result))throw fail();
    for(const item of group){
     await new Promise<void>(r=>setImmediate(r));this.#alive(signal);if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();
     item.snapshot.verify(allowed);const found=answer.result.find((v:any)=>v.uri===item.snapshot.path);if(!found)throw fail();
     const records=symbols(found.symbols,item.snapshot.path).map(v=>({...v,uri:item.file}));
     const dependencies=item.snapshot.sources.map(s=>(item.snapshot.base?item.snapshot.base+'/':'')+s.path).filter(p=>p!==item.file);
     const entry={versions:new Map(item.snapshot.versions),directories:new Map(item.snapshot.language==='go'?item.snapshot.directoryVersions:[]),resolutions:new Map(item.snapshot.resolutions),dependencies,symbols:records,bytes:0};
     entry.bytes=Buffer.byteLength(JSON.stringify({versions:[...entry.versions],directories:[...entry.directories],dependencies,symbols:records}))+256;save(item.file,entry);state.indexed++;
    }
   }
   state.queue=deferred;
   const complete=state.offset===state.files.length&&state.queue.length===0;
   if(state.policy!==this.#policyVersion())throw fail();
   if(complete){
    const versions=new Map<string,string>(),directories=new Map(state.directories),resolutions=new Map<string,string>();let examined=0;
    const merge=(target:Map<string,string>,entries:Map<string,string>)=>{for(const [path,revision] of entries){const old=target.get(path);if(old!==undefined&&old!==revision)throw fail();target.set(path,revision);}};
    for(const entry of state.records.values()){merge(versions,entry.versions);merge(directories,entry.directories);merge(resolutions,entry.resolutions);if(++examined%128===0){await new Promise<void>(r=>setImmediate(r));this.#alive(signal);}}
    await this.#validate(versions,directories,allowed,signal,resolutions);if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();
    this.#records=state.records;this.#symbols=[];for(const entry of state.records.values())for(const symbol of entry.symbols)this.#symbols.push(symbol);this.#versions=versions;this.#resolutions=resolutions;this.#directories=directories;this.#reverse=new Map();
    for(const [file,entry] of this.#records)for(const dependency of entry.dependencies){let users=this.#reverse.get(dependency);if(!users)this.#reverse.set(dependency,users=new Set());users.add(file);}
    this.#attest=undefined;this.#policy=state.policy;this.#refresh=undefined;this.#ready=true;this.#generation++;
   }
   return progress(complete);
  }catch(error){this.#refresh=undefined;throw error;}finally{this.#busy=false;}
 }
 /** Host-owned persistence only: neither method is reachable through the worker
  * tool/broker API. The caller must attest the COMPLETE immutable workspace and
  * current read view before and after restoring; saved path metadata is not an
  * attestation and cannot authenticate a worker-supplied checkpoint. */
 async checkpoint(allowed:Policy,signal?:AbortSignal){
  await this.#verify(allowed,signal);
  const logical=(entries:Map<string,string>,values=false)=>[...entries].map(([p,v])=>[resolve('/project',relative(this.#source.root,p)),values?v:'']).sort((a,b)=>a[0]!<b[0]!?-1:a[0]!>b[0]!?1:0);
  return {version:1,root:'/project',policy:this.#policy,directories:logical(this.#directories),records:[...this.#records].map(([file,e])=>[file,{versions:logical(e.versions),directories:logical(e.directories),resolutions:logical(e.resolutions,true),dependencies:[...e.dependencies],symbols:structuredClone(e.symbols)}])};
 }
 async restore(checkpoint:unknown,attest:(signal?:AbortSignal)=>Promise<void>,allowed:Policy,signal?:AbortSignal,replace=false){
  this.#alive(signal);if(this.#busy||this.#refresh||this.#ready&&!replace)throw fail();this.#busy=true;
  try{
   const generation=this.#generation;await attest(signal);this.#alive(signal);const saved=checkpoint as any,policy=this.#policyVersion();
   if(!saved||saved.version!==1||typeof saved.root!=='string'||resolve(saved.root)!==saved.root||saved.policy!==policy||!Array.isArray(saved.records)||saved.records.length>LIMIT_FILES||!Array.isArray(saved.directories)||saved.directories.length>LIMIT_FILES||Buffer.byteLength(JSON.stringify(saved))>LIMIT_BYTES)throw fail();
   const path=(value:unknown)=>{
    if(typeof value!=='string')throw fail();const name=relative(saved.root,value);
    if(!value.startsWith(saved.root+'/')&&value!==saved.root||resolve(saved.root,name)!==value||name!==''&&!representablePath(name))throw fail();
    return resolve(this.#source.root,name);
   };
   function* pairs(value:unknown):Generator<[string,string]>{
    if(!Array.isArray(value)||value.length>LIMIT_FILES)throw fail();const seen=new Set<string>();
    for(const v of value){if(!Array.isArray(v)||v.length!==2||typeof v[0]!=='string'||typeof v[1]!=='string'||seen.has(v[0]))throw fail();seen.add(v[0]);yield [v[0],v[1]];}
   }
   // Repeated paths cost one metadata read per kind in this restore only. A memo
   // is not authority: every unique observation is checked live again below.
   const checkedSources=new Map<string,string>(),checkedDirectories=new Map<string,string>(),checkedCandidates=new Map<string,string>();let examined=0;
   const current=(checkPolicy=false)=>{this.#alive(signal);if(generation!==this.#generation||checkPolicy&&policy!==this.#policyVersion())throw fail();};
   const remap=async(value:unknown,revision:(p:string,policy:Policy)=>string,memo:Map<string,string>,expected=false)=>{
    current();const result=new Map<string,string>();
    for(const [p,v] of pairs(value)){
     const next=path(p);let stamp=memo.get(next);if(stamp===undefined){stamp=revision(next,allowed);memo.set(next,stamp);}
     if(expected&&stamp!==v)throw fail();result.set(next,stamp);
     // Count memo hits too: repeated in-memory edges must yield to cancellation.
     if(++examined%128===0){await new Promise<void>(r=>setImmediate(r));current(true);}
    }
    return result;
   };
   const records=new Map<string,Entry>(),versions=new Map<string,string>(),resolutions=new Map<string,string>(),restoredSymbols:SymbolRecord[]=[],reverse=new Map<string,Set<string>>();let bytes=0;
   const directories=await remap(saved.directories,directoryRevision,checkedDirectories);
   const merge=(target:Map<string,string>,values:Map<string,string>)=>{for(const [p,v] of values){const old=target.get(p);if(old!==undefined&&old!==v)throw fail();target.set(p,v);}};
   for(const item of saved.records){
    current();
    if(!Array.isArray(item)||item.length!==2||typeof item[0]!=='string'||!item[0]||relative(saved.root,resolve(saved.root,item[0]))!==item[0]||item[0].startsWith('../')||records.has(item[0]))throw fail();
    const [file,e]=item;if(!e||!Array.isArray(e.dependencies)||!Array.isArray(e.symbols)||e.dependencies.length>256||e.symbols.length>2048||e.dependencies.some((p:unknown)=>typeof p!=='string'||!p||relative(saved.root,resolve(saved.root,p))!==p||p.startsWith('../'))||e.symbols.some((v:any)=>v?.uri!==file||typeof v.name!=='string'||v.name.length>512||!Number.isInteger(v.kind)))throw fail();
    const entry:Entry={versions:await remap(e.versions,sourceRevision,checkedSources),directories:await remap(e.directories,directoryRevision,checkedDirectories),resolutions:await remap(e.resolutions,candidateRevision,checkedCandidates,true),dependencies:[...e.dependencies],symbols:structuredClone(e.symbols),bytes:0};
    if(!entry.versions.has(resolve(this.#source.root,file)))throw fail();
    entry.bytes=Buffer.byteLength(JSON.stringify(e))+256;bytes+=entry.bytes;if(bytes>LIMIT_BYTES)throw fail();
    records.set(file,entry);merge(versions,entry.versions);merge(directories,entry.directories);merge(resolutions,entry.resolutions);
    for(const symbol of entry.symbols)restoredSymbols.push(symbol);
    for(const dependency of entry.dependencies){let users=reverse.get(dependency);if(!users)reverse.set(dependency,users=new Set());users.add(file);}
    if(records.size%128===0){await new Promise<void>(r=>setImmediate(r));current(true);}
   }
   await this.#validate(versions,directories,allowed,signal,resolutions);await attest(signal);this.#alive(signal);
   if(generation!==this.#generation||policy!==this.#policyVersion())throw fail();
   this.#records=records;this.#directories=directories;this.#versions=versions;this.#resolutions=resolutions;this.#symbols=restoredSymbols;this.#reverse=reverse;
   this.#policy=policy;this.#attest=attest;this.#ready=true;this.#generation++;
   return {complete:true,files:records.size,generation:this.#generation};
  }finally{this.#busy=false;}
 }
 /** Assert the selected graph root belongs to this complete live generation. */
 async verify(file:string,allowed:Policy,signal?:AbortSignal,expectedGeneration?:number){
  await this.#verify(allowed,signal);if(!this.#records.has(file)||expectedGeneration!==undefined&&expectedGeneration!==this.#generation)throw fail();return this.#generation;
 }
 async search(query:string,offset:number,allowed:Policy,signal?:AbortSignal,expectedGeneration?:number){
  if(query.length>200||!Number.isSafeInteger(offset)||offset<0||(offset>0||expectedGeneration!==undefined)&&expectedGeneration!==this.#generation)throw fail();const generation=this.#generation;await this.#verify(allowed,signal);
  if(query==='')return {symbols:this.#symbols.slice(offset,offset+200),next:offset+200<this.#symbols.length?offset+200:null,total:this.#symbols.length,generation};
  const matches:SymbolRecord[]=[];let total=0;
  for(const entry of this.#records.values())for(const symbol of entry.symbols)if(symbol.name.includes(query)){if(total>=offset&&matches.length<200)matches.push(symbol);total++;}
  if(generation!==this.#generation||this.#policy!==this.#policyVersion())throw fail();return {symbols:matches,next:offset+matches.length<total?offset+matches.length:null,total,generation};
 }
 async dependents(file:string,allowed:Policy,signal?:AbortSignal){
  await this.#verify(allowed,signal);if(!this.#records.has(file))throw fail();const found=new Set<string>(),pending=[file];
  while(pending.length){const next=pending.pop()!;for(const user of this.#reverse.get(next)??[])if(!found.has(user)&&user!==file){found.add(user);pending.push(user);}}
  return [...found].sort();
 }
 /** Resolve the selected symbol before choosing reverse callers: selecting an
  * imported use must include sibling users of its defining file as well. */
 async candidateFiles(path:string,line:number,character:number,allowed:Policy,query:LanguageQuery,signal?:AbortSignal){
  await this.#verify(allowed,signal);if(!this.#records.has(path))throw fail();const generation=this.#generation;
  const snapshot=this.#source.snapshot(path,allowed,{signal});
  const answer=await query({query:{action:'definition',path:snapshot.path,line,character},sources:snapshot.sources,...(snapshot.module?{module:snapshot.module}:{}),...(snapshot.typescriptPaths?{typescriptPaths:snapshot.typescriptPaths}:{})},signal);
  if(this.#policy!==this.#policyVersion())throw fail();snapshot.verify(allowed);const roots=new Set([path]);
  for(const item of Array.isArray(answer?.result)?answer.result:answer?.result?[answer.result]:[]){const local=item.uri??item.targetUri;if(typeof local!=='string')throw fail();const file=(snapshot.base?snapshot.base+'/':'')+local;if(this.#records.has(file))roots.add(file);}
  const found=new Set<string>(),pending=[...roots];let visited=0;
  while(pending.length){const file=pending.pop()!;if(found.has(file))continue;found.add(file);for(const user of this.#reverse.get(file)??[])pending.push(user);if(++visited%128===0){await new Promise<void>(r=>setImmediate(r));this.#alive(signal);}}
  await this.#verify(allowed,signal);if(generation!==this.#generation)throw fail();found.delete(path);return [...found].sort();
 }
 async references(path:string,line:number,character:number,offset:number,allowed:Policy,query:LanguageQuery,signal?:AbortSignal,expectedGeneration?:number){
  if(!Number.isSafeInteger(offset)||offset<0||(offset>0||expectedGeneration!==undefined)&&expectedGeneration!==this.#generation)throw fail();const generation=this.#generation;const candidates=await this.candidateFiles(path,line,character,allowed,query,signal);
  const page=candidates.slice(offset,offset+16);const results=new Map<string,unknown>();
  if(offset>candidates.length)throw fail();
  if(offset===0||page.length){
   const snapshot=this.#source.snapshot(path,allowed,{include:page,signal});
   const answer=await query({query:{action:'references',path:snapshot.path,line,character},sources:snapshot.sources,...(snapshot.module?{module:snapshot.module}:{}),...(snapshot.typescriptPaths?{typescriptPaths:snapshot.typescriptPaths}:{})},signal);
   snapshot.verify(allowed);if(!Array.isArray(answer?.result)&&answer?.result!==null)throw fail();
   const paths=new Set(snapshot.sources.map(s=>s.path));
   for(const location of answer.result??[]){
    const uri=paths.has(location.uri)?(snapshot.base?snapshot.base+'/':'')+location.uri:location.uri;
    const result={...location,uri};results.set(JSON.stringify(result),result);if(results.size>4096)throw fail();
   }
  }
  await this.#verify(allowed,signal);if(generation!==this.#generation||this.#policy!==this.#policyVersion())throw fail();
  return {result:[...results.values()],next:offset+page.length<candidates.length?offset+page.length:null,candidates:candidates.length,generation,coverage:'semantic references confirmed in reverse-dependency shards; repeated locations may occur across pages'};
 }
}
