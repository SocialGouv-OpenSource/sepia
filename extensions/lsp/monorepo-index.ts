/** Session-local semantic catalog. Servers see bounded shards; the catalog holds
 * symbols and dependency candidates, never repository source contents. A refresh
 * rescans metadata and recomputes only changed projections. References are always
 * confirmed by a real LSP query, not inferred from an import spelling. */
import {randomUUID} from 'node:crypto';
import {resolve,relative} from 'node:path';
import {SourceIndex,sourceRevision,directoryRevision,candidateRevision,ProjectionOmitted,OMISSION_REASONS,type OmissionReason,type Policy} from './source-index.ts';
import {representablePath} from './languages.ts';
import type {LanguageInput} from '../../supervisor/language-service.ts';
const fail=()=>new Error('SEPIA_LSP_REFUSED');
const LIMIT_FILES=100000,LIMIT_BYTES=64<<20,DISCOVERY_BYTES=8<<20;
/** At most this many omissions are listed in an answer, the first by path; the count is whole. */
export const LISTED_OMISSIONS=64;
type SymbolRecord={name:string;kind:number;uri:string;range:unknown;container?:string};
/** An entry with `omitted` is a root left out of the catalog: no symbols and no
 * dependencies, only what its projection observed before it stopped. */
type Entry={resolutions:Map<string,string>;versions:Map<string,string>;directories:Map<string,string>;dependencies:string[];symbols:SymbolRecord[];bytes:number;omitted?:OmissionReason;transient?:boolean};
type Refresh={id:string;cursor?:string;records:Map<string,Entry>;directories:Map<string,string>;folders:Map<string,OmissionReason>;bytes:number;reused:number;indexed:number;queue:string[];files:string[];offset:number;discoveryBytes:number;scanComplete:boolean;policy:string};
export type LanguageQuery=(input:LanguageInput,signal?:AbortSignal)=>Promise<any>;
/** A file whose well-formed symbols pass their bounds (2048 symbols, nesting 32, a name
 * of 512 characters): a property of that file, which leaves its root out. A malformed
 * answer stays fatal. */
const symbolBound=Object.freeze({});
function symbols(value:any,uri:string,parent?:string,depth=0):SymbolRecord[]{
 if(!Array.isArray(value))throw fail();if(depth>32)throw symbolBound;const result:SymbolRecord[]=[];
 for(const v of value){
  if(typeof v?.name!=='string'||!Number.isInteger(v.kind))throw fail();if(v.name.length>512)throw symbolBound;
  const location=v.location??{uri,range:v.selectionRange??v.range};
  if(location.uri!==uri)throw fail();result.push({name:v.name,kind:v.kind,uri,range:location.range,...(parent?{container:parent}:{})});
  if(v.children)result.push(...symbols(v.children,uri,v.name,depth+1));
  if(result.length>2048)throw symbolBound;
 }
 return result;
}
export class MonorepoIndex {
 #source:SourceIndex;#records=new Map<string,Entry>();#directories=new Map<string,string>();#reverse=new Map<string,Set<string>>();#versions=new Map<string,string>();#resolutions=new Map<string,string>();
 #folders=new Map<string,OmissionReason>();#symbols:SymbolRecord[]=[];#refresh?:Refresh;#ready=false;#busy=false;#generation=0;#closed=false;#policy="";#policyVersion:()=>string;#attest?:(signal?:AbortSignal)=>Promise<void>;
 constructor(source:SourceIndex,policyVersion:()=>string=()=>""){this.#source=source;this.#policyVersion=policyVersion;}
 get generation(){return this.#generation;}
 close(){this.#closed=true;this.invalidate();}
 invalidate(){this.#attest=undefined;this.#symbols=[];this.#refresh=undefined;this.#records.clear();this.#folders.clear();this.#directories.clear();this.#reverse.clear();this.#versions.clear();this.#resolutions.clear();this.#ready=false;this.#generation++;}
 #alive(signal?:AbortSignal){if(this.#closed||signal?.aborted)throw fail();}
 #current(entry:Entry,allowed:Policy){if(entry.transient)return false;try{return [...entry.resolutions].every(([file,version])=>candidateRevision(file,allowed)===version)&&[...entry.versions].every(([file,version])=>sourceRevision(file,allowed)===version)&&[...entry.directories].every(([path,version])=>directoryRevision(path,allowed)===version);}catch{return false;}}
 async #validate(versions:Map<string,string>,directories:Map<string,string>,allowed:Policy,signal?:AbortSignal,resolutions:Map<string,string>=this.#resolutions){
  let count=0;
  for(const [path,stamp] of directories){this.#alive(signal);if(directoryRevision(path,allowed)!==stamp)throw fail();if(++count%128===0)await new Promise<void>(r=>setImmediate(r));}
  for(const [path,stamp] of versions){this.#alive(signal);if(sourceRevision(path,allowed)!==stamp)throw fail();if(++count%128===0)await new Promise<void>(r=>setImmediate(r));}
  for(const [path,stamp] of resolutions){this.#alive(signal);if(candidateRevision(path,allowed)!==stamp)throw fail();if(++count%128===0)await new Promise<void>(r=>setImmediate(r));}
  this.#alive(signal);
 }
 /** The omissions of a catalog: their whole count, and whether any. */
 #declared(records:Map<string,Entry>,folders:Map<string,OmissionReason>){
  let omitted=folders.size;for(const entry of records.values())if(entry.omitted)omitted++;
  return {omitted,partial:omitted>0};
 }
 /** The first omissions by path, each with its reason; paths are the catalog's own. */
 #listed(records:Map<string,Entry>,folders:Map<string,OmissionReason>){
  const all:Array<{path:string;reason:OmissionReason;kind:'root'|'folder'}>=[];
  for(const [path,entry] of records)if(entry.omitted)all.push({path,reason:entry.omitted,kind:'root'});
  for(const [folder,reason] of folders)all.push({path:relative(this.#source.root,folder),reason,kind:'folder'});
  return all.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0).slice(0,LISTED_OMISSIONS);
 }
 #coverage(omitted:number,text:string){return omitted?`partial catalog: ${omitted} roots or folders omitted and not indexed (see omissions); `+text:text;}
 /** Why a path of the published catalog is not indexed: its own root was omitted,
  * or a folder above it could not be listed. Undefined for an indexed root. */
 #omission(file:string):OmissionReason|undefined{
  const entry=this.#records.get(file);if(entry)return entry.omitted;
  for(const [folder,reason] of this.#folders){const inside=relative(folder,resolve(this.#source.root,file));if(inside&&inside!=='..'&&!inside.startsWith('../')&&!inside.startsWith('/'))return reason;}
  return undefined;
 }
 /** A member of the catalog's graph: an indexed root. An omitted root records no
  * symbols and no dependencies, so it is never one, wherever membership is asked. */
 #indexed(file:string){const entry=this.#records.get(file);return !!entry&&!entry.omitted;}
 /** For an answer of the published catalog: whether it is partial, and how much. */
 #partial(){return this.#declared(this.#records,this.#folders);}
 /** Whether `file` was left out of the current, verified catalog, and why. */
 async notIndexed(file:string,allowed:Policy,signal?:AbortSignal,expectedGeneration?:number){
  // The queried path is admitted as any other indexed query's: representable, and permitted
  // by the live read policy as it stands after the last await. A path denied, a path that
  // is no member and a path the catalog left out each cost the same verification.
  if(!representablePath(file))throw fail();
  await this.#verify(allowed,signal);if(expectedGeneration!==undefined&&expectedGeneration!==this.#generation)throw fail();
  if(!this.#source.admitted(allowed)(resolve(this.#source.root,file)))throw fail();
  const reason=this.#omission(file);
  if(reason)return {generation:this.#generation,notIndexed:{path:file,reason},...this.#partial()};
  if(!this.#indexed(file))throw fail();
  return undefined;
 }
 /** Whether the published catalog holds an omission caused by a write lease. Such a
  * catalog is not persisted: the end of a lease changes no revision, so a restore could
  * not tell that the omission no longer holds. */
 holdsTransient(){for(const entry of this.#records.values())if(entry.transient)return true;return false;}
 /** Omissions of the published catalog, as `index` declares them. */
 omissions(){return {...this.#partial(),omissions:this.#listed(this.#records,this.#folders)};}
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
   else this.#refresh={id:randomUUID(),records:new Map(),directories:new Map(),folders:new Map(),bytes:0,reused:0,indexed:0,queue:[],files:[],offset:0,discoveryBytes:0,scanComplete:false,policy:this.#policyVersion()};
   const state=this.#refresh!;if(state.policy!==this.#policyVersion())throw fail();
   const progress=(complete=false)=>{
    const declared=this.#declared(state.records,state.folders);
    return {cursor:complete?null:state.id,complete,files:state.records.size,discovered:state.files.length,phase:complete?'ready':state.scanComplete?'indexing':'discovering',indexed:state.indexed,reused:state.reused,bytes:state.bytes,generation:this.#generation,...declared,...(complete?{omissions:this.#listed(state.records,state.folders)}:{}),coverage:this.#coverage(declared.omitted,'authorized source files; local literal dependencies; executable configuration and external packages excluded')};
   };
   if(!state.scanComplete){
    if(state.cursor)this.#source.retainCursor(state.cursor);
    const seen=(path:string,stamp:string)=>{
     const old=state.directories.get(path);if(old!==undefined&&old!==stamp||state.directories.size>=LIMIT_FILES&&!state.directories.has(path))throw fail();state.directories.set(path,stamp);
    };
    // A folder discovery cannot list is an omission; its stamp is validated with the
    // other folders, so that a change of its rights invalidates and retries it.
    const found=await this.#source.files(state.cursor?{cursor:state.cursor,limit:200}:{limit:200},allowed,signal,seen,(path,stamp)=>{seen(path,stamp);state.folders.set(path,'unreadable');});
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
   const save=(file:string,entry:Entry)=>{const bytes=Buffer.byteLength(JSON.stringify({versions:[...entry.versions],directories:[...entry.directories],resolutions:[...entry.resolutions],dependencies:entry.dependencies,symbols:entry.symbols,omitted:entry.omitted}))+256;if(state.records.has(file)||state.records.size>=LIMIT_FILES||state.bytes+bytes>LIMIT_BYTES)throw fail();state.records.set(file,{...entry,bytes});state.bytes+=bytes;};
   for(const [position,file] of files.entries()){
    // Yield before every root, including reuse, so cancellation is not delayed by a shard.
    await new Promise<void>(r=>setImmediate(r));this.#alive(signal);if(state.policy!==this.#policyVersion()||this.#refresh!==state)throw fail();
    const old=this.#attest?undefined:this.#records.get(file);
    if(old&&state.policy===this.#policy&&this.#current(old,allowed)){save(file,old);state.reused++;consumed++;continue;}
    let snapshot:Snapshot;
    try{snapshot=this.#source.snapshot(file,allowed,{signal,work:()=>{if(++work>32768)throw stepBudget;}});}
    catch(error){
     // A root its projection's bounds or an unreadable entry stop is left out, with
     // what it observed; cancellation, policy, staleness and anything else stay fatal.
     if(error instanceof ProjectionOmitted){
      save(file,{versions:error.versions,directories:error.directoryVersions,resolutions:error.resolutions,dependencies:[],symbols:[],bytes:0,omitted:error.reason,...(error.transient?{transient:true}:{})});consumed++;continue;
     }
     if(error!==stepBudget||consumed===0)throw error;deferred=files.slice(position);break;
    }
    // Re-resolve imports even when the root is unchanged: a new file or a newly
    // permitted module can change an earlier unresolved dependency.
    if(old&&!old.omitted&&old.versions.size===snapshot.versions.size&&[...snapshot.versions].every(([p,v])=>old.versions.get(p)===v)){save(file,{...old,directories:new Map(snapshot.language==='go'?snapshot.directoryVersions:[]),resolutions:new Map(snapshot.resolutions)});state.reused++;consumed++;}
    else{
     // A single lookahead may be deferred; later roots have not been opened.
     if(!reserve(file,snapshot)){deferred=files.slice(position);break;}consumed++;
    }
   }
   for(const batch of planned){
    this.#alive(signal);const group=batch.members,sources=batch.sources,snapshot=batch.snapshot;
    const answer=await query({query:{action:'symbols_batch',path:snapshot.path,targets:group.map(v=>v.snapshot.path)},sources:[...sources.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),...(snapshot.module?{module:snapshot.module}:{}),...(snapshot.typescriptPaths?{typescriptPaths:snapshot.typescriptPaths}:{})},signal);
    this.#alive(signal);if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();
    // The host answers exactly `{nativeFailed:true}` when the batch's native session
    // failed by itself: every root of the batch is left out, transient, with what its
    // projection observed, and projected again at the next refresh.
    if(answer&&typeof answer==='object'&&!Array.isArray(answer)&&Reflect.ownKeys(answer).length===1&&Object.hasOwn(answer,'nativeFailed')&&answer.nativeFailed===true){
     for(const item of group){item.snapshot.verify(allowed);save(item.file,{versions:new Map(item.snapshot.versions),directories:new Map(item.snapshot.directoryVersions),resolutions:new Map(item.snapshot.resolutions),dependencies:[],symbols:[],bytes:0,omitted:'native-failure',transient:true});}
     continue;
    }
    if(!Array.isArray(answer?.result))throw fail();
    for(const item of group){
     await new Promise<void>(r=>setImmediate(r));this.#alive(signal);if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();
     item.snapshot.verify(allowed);const found=answer.result.find((v:any)=>v.uri===item.snapshot.path);if(!found)throw fail();
     let records:SymbolRecord[];
     try{records=symbols(found.symbols,item.snapshot.path).map(v=>({...v,uri:item.file}));}
     catch(error){
      if(error!==symbolBound)throw error;
      save(item.file,{versions:new Map(item.snapshot.versions),directories:new Map(item.snapshot.directoryVersions),resolutions:new Map(item.snapshot.resolutions),dependencies:[],symbols:[],bytes:0,omitted:'projection-too-large'});continue;
     }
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
    let indexedAny=false,nativeAny=false;
    for(const entry of state.records.values()){merge(versions,entry.versions);merge(directories,entry.directories);merge(resolutions,entry.resolutions);if(!entry.omitted)indexedAny=true;else if(entry.omitted==='native-failure')nativeAny=true;if(++examined%128===0){await new Promise<void>(r=>setImmediate(r));this.#alive(signal);}}
    // A catalogue in which a native batch failed and no root is indexed shows only the
    // failure of the native service itself, not of one shard: it is refused.
    if(nativeAny&&!indexedAny)throw fail();
    await this.#validate(versions,directories,allowed,signal,resolutions);if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();
    this.#records=state.records;this.#folders=state.folders;this.#symbols=[];for(const entry of state.records.values())for(const symbol of entry.symbols)this.#symbols.push(symbol);this.#versions=versions;this.#resolutions=resolutions;this.#directories=directories;this.#reverse=new Map();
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
  return {version:2,root:'/project',policy:this.#policy,directories:logical(this.#directories),folders:logical(this.#folders,true),records:[...this.#records].map(([file,e])=>[file,{versions:logical(e.versions),directories:logical(e.directories),resolutions:logical(e.resolutions,true),dependencies:[...e.dependencies],symbols:structuredClone(e.symbols),...(e.omitted?{omitted:e.omitted}:{})}])};
 }
 async restore(checkpoint:unknown,attest:(signal?:AbortSignal)=>Promise<void>,allowed:Policy,signal?:AbortSignal,replace=false){
  this.#alive(signal);if(this.#busy||this.#refresh||this.#ready&&!replace)throw fail();this.#busy=true;
  try{
   const generation=this.#generation;await attest(signal);this.#alive(signal);const saved=checkpoint as any,policy=this.#policyVersion();
   if(!saved||saved.version!==2||typeof saved.root!=='string'||resolve(saved.root)!==saved.root||saved.policy!==policy||!Array.isArray(saved.records)||saved.records.length>LIMIT_FILES||!Array.isArray(saved.directories)||saved.directories.length>LIMIT_FILES||Buffer.byteLength(JSON.stringify(saved))>LIMIT_BYTES)throw fail();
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
   // An unlisted folder is declared with its own stamp: it must stand among the
   // folders validated live, and its reason is the one discovery gives.
   const folders=new Map<string,OmissionReason>();
   for(const [p,reason] of pairs(saved.folders)){const folder=path(p);if(reason!=='unreadable'||!directories.has(folder)||folder===this.#source.root)throw fail();folders.set(folder,reason);}
   const merge=(target:Map<string,string>,values:Map<string,string>)=>{for(const [p,v] of values){const old=target.get(p);if(old!==undefined&&old!==v)throw fail();target.set(p,v);}};
   for(const item of saved.records){
    current();
    if(!Array.isArray(item)||item.length!==2||typeof item[0]!=='string'||!item[0]||relative(saved.root,resolve(saved.root,item[0]))!==item[0]||item[0].startsWith('../')||records.has(item[0]))throw fail();
    const [file,e]=item;
    // An omission is a closed reason with nothing indexed; any other shape is forged.
    // A native failure is never checkpointed by the catalog; one read back stays transient.
    if(e?.omitted!==undefined&&(!OMISSION_REASONS.includes(e.omitted)||!Array.isArray(e.dependencies)||!Array.isArray(e.symbols)||e.dependencies.length||e.symbols.length))throw fail();
    if(!e||!Array.isArray(e.dependencies)||!Array.isArray(e.symbols)||e.dependencies.length>256||e.symbols.length>2048||e.dependencies.some((p:unknown)=>typeof p!=='string'||!p||relative(saved.root,resolve(saved.root,p))!==p||p.startsWith('../'))||e.symbols.some((v:any)=>v?.uri!==file||typeof v.name!=='string'||v.name.length>512||!Number.isInteger(v.kind)))throw fail();
    const entry:Entry={versions:await remap(e.versions,sourceRevision,checkedSources),directories:await remap(e.directories,directoryRevision,checkedDirectories),resolutions:await remap(e.resolutions,candidateRevision,checkedCandidates,true),dependencies:[...e.dependencies],symbols:structuredClone(e.symbols),bytes:0,...(e.omitted?{omitted:e.omitted as OmissionReason}:{}),...(e.omitted==='native-failure'?{transient:true}:{})};
    if(!entry.versions.has(resolve(this.#source.root,file)))throw fail();
    entry.bytes=Buffer.byteLength(JSON.stringify(e))+256;bytes+=entry.bytes;if(bytes>LIMIT_BYTES)throw fail();
    records.set(file,entry);merge(versions,entry.versions);merge(directories,entry.directories);merge(resolutions,entry.resolutions);
    for(const symbol of entry.symbols)restoredSymbols.push(symbol);
    for(const dependency of entry.dependencies){let users=reverse.get(dependency);if(!users)reverse.set(dependency,users=new Set());users.add(file);}
    if(records.size%128===0){await new Promise<void>(r=>setImmediate(r));current(true);}
   }
   // The rule of a refresh holds for what is restored: native failures and no indexed root.
   if([...records.values()].some(e=>e.omitted==='native-failure')&&![...records.values()].some(e=>!e.omitted))throw fail();
   await this.#validate(versions,directories,allowed,signal,resolutions);await attest(signal);this.#alive(signal);
   if(generation!==this.#generation||policy!==this.#policyVersion())throw fail();
   this.#records=records;this.#folders=folders;this.#directories=directories;this.#versions=versions;this.#resolutions=resolutions;this.#symbols=restoredSymbols;this.#reverse=reverse;
   this.#policy=policy;this.#attest=attest;this.#ready=true;this.#generation++;
   return {complete:true,files:records.size,generation:this.#generation,...this.omissions()};
  }finally{this.#busy=false;}
 }
 /** Assert the selected graph root belongs to this complete live generation. */
 async verify(file:string,allowed:Policy,signal?:AbortSignal,expectedGeneration?:number){
  // An omitted root is no member of the graph: its record holds no symbols or edges.
  await this.#verify(allowed,signal);if(!this.#indexed(file)||expectedGeneration!==undefined&&expectedGeneration!==this.#generation)throw fail();return this.#generation;
 }
 async search(query:string,offset:number,allowed:Policy,signal?:AbortSignal,expectedGeneration?:number){
  if(query.length>200||!Number.isSafeInteger(offset)||offset<0||(offset>0||expectedGeneration!==undefined)&&expectedGeneration!==this.#generation)throw fail();const generation=this.#generation;await this.#verify(allowed,signal);
  if(query==='')return {symbols:this.#symbols.slice(offset,offset+200),next:offset+200<this.#symbols.length?offset+200:null,total:this.#symbols.length,generation,...this.#partial()};
  const matches:SymbolRecord[]=[];let total=0;
  for(const entry of this.#records.values())for(const symbol of entry.symbols)if(symbol.name.includes(query)){if(total>=offset&&matches.length<200)matches.push(symbol);total++;}
  if(generation!==this.#generation||this.#policy!==this.#policyVersion())throw fail();return {symbols:matches,next:offset+matches.length<total?offset+matches.length:null,total,generation,...this.#partial()};
 }
 async dependents(file:string,allowed:Policy,signal?:AbortSignal){
  await this.#verify(allowed,signal);if(!this.#indexed(file))throw fail();const found=new Set<string>(),pending=[file];
  while(pending.length){const next=pending.pop()!;for(const user of this.#reverse.get(next)??[])if(!found.has(user)&&user!==file){found.add(user);pending.push(user);}}
  return [...found].sort();
 }
 /** Resolve the selected symbol before choosing reverse callers: selecting an
  * imported use must include sibling users of its defining file as well. */
 async candidateFiles(path:string,line:number,character:number,allowed:Policy,query:LanguageQuery,signal?:AbortSignal){
  await this.#verify(allowed,signal);if(!this.#indexed(path))throw fail();const generation=this.#generation;
  const snapshot=this.#source.snapshot(path,allowed,{signal});
  const answer=await query({query:{action:'definition',path:snapshot.path,line,character},sources:snapshot.sources,...(snapshot.module?{module:snapshot.module}:{}),...(snapshot.typescriptPaths?{typescriptPaths:snapshot.typescriptPaths}:{})},signal);
  if(this.#policy!==this.#policyVersion())throw fail();snapshot.verify(allowed);const roots=new Set([path]);
  for(const item of Array.isArray(answer?.result)?answer.result:answer?.result?[answer.result]:[]){const local=item.uri??item.targetUri;if(typeof local!=='string')throw fail();const file=(snapshot.base?snapshot.base+'/':'')+local;if(this.#indexed(file))roots.add(file);}
  const found=new Set<string>(),pending=[...roots];let visited=0;
  while(pending.length){const file=pending.pop()!;if(found.has(file))continue;found.add(file);for(const user of this.#reverse.get(file)??[])pending.push(user);if(++visited%128===0){await new Promise<void>(r=>setImmediate(r));this.#alive(signal);}}
  await this.#verify(allowed,signal);if(generation!==this.#generation)throw fail();found.delete(path);return [...found].sort();
 }
 async references(path:string,line:number,character:number,offset:number,allowed:Policy,query:LanguageQuery,signal?:AbortSignal,expectedGeneration?:number){
  if(!Number.isSafeInteger(offset)||offset<0||(offset>0||expectedGeneration!==undefined)&&expectedGeneration!==this.#generation)throw fail();const generation=this.#generation;
  // A root the catalog left out says so, instead of an empty answer as if it had no uses.
  const skipped=await this.notIndexed(path,allowed,signal,expectedGeneration);
  if(skipped){if(skipped.generation!==generation)throw fail();return {result:[],next:null,candidates:0,...skipped,coverage:this.#coverage(skipped.omitted,'this file is not indexed')};}
  const candidates=await this.candidateFiles(path,line,character,allowed,query,signal);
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
  const partial=this.#partial();
  return {result:[...results.values()],next:offset+page.length<candidates.length?offset+page.length:null,candidates:candidates.length,generation,...partial,coverage:this.#coverage(partial.omitted,'semantic references confirmed in reverse-dependency shards; repeated locations may occur across pages')};
 }
}
