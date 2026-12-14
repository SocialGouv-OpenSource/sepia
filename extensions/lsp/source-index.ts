/** Session-owned, bounded source index. Discovery streams directories; navigation
 * reads a dependency-focused projection, never every source in the repository.
 * Content is always reread through an authorized pinned descriptor. Only parsed
 * literal imports are cached, keyed by their source hash, with an LRU byte budget. */
import { createHash, randomUUID } from "node:crypto";
import { type BigIntStats, closeSync, fstatSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { resolve, relative, dirname, join, extname } from "node:path";
import { folderReader, holdFolder, readRegularBytes, withNoLeaseWait } from "../shared/regular-file.ts";
import { languageOf, languages, representablePath, validModule, type Language } from "./languages.ts";
import { literalImports } from "./imports.ts";
import { ALIAS_PROBES, CONFIG_BYTES, aliasTargets, nativePaths, typescriptAliases, type NotFollowed } from "./ts-config.ts";
const refused=()=>new Error("SEPIA_LSP_REFUSED");
export type Policy=(file:string)=>boolean;
/** Why a projection root is left out of a catalog: a closed set of short codes,
 * never free text or a path. Anything else that stops a projection stays fatal.
 * `native-failure` is set by the catalog, never by a projection: the native session
 * of a symbol batch failed by itself, and every root of that batch is left out. */
export const OMISSION_REASONS=['projection-too-large','work-budget','unreadable','invalid-content','native-failure'] as const;
export type OmissionReason=typeof OMISSION_REASONS[number];
/** A projection stopped by one of its bounds or by an entry it could not read or
 * list. It carries what the projection observed up to the stop, so that a change
 * of any of it retries the root. Its message names no path. `transient` marks an
 * omission caused by a file held under another process's write lease: the end of a
 * lease changes no revision, so such an omission is projected again at every refresh. */
export class ProjectionOmitted extends Error {
 readonly reason:OmissionReason;readonly versions:Map<string,string>;readonly directoryVersions:Map<string,string>;readonly resolutions:Map<string,string>;readonly transient:boolean;
 constructor(reason:OmissionReason,versions:Map<string,string>,directoryVersions:Map<string,string>,resolutions:Map<string,string>,transient=false){super("SEPIA_LSP_REFUSED");this.reason=reason;this.versions=versions;this.directoryVersions=directoryVersions;this.resolutions=resolutions;this.transient=transient;}
}
/** A file-system refusal to look at or list an entry, mapped from the raw error so
 * that no host path leaves this module. To any other caller it is a plain refusal. */
export class Unreadable extends Error {readonly code:string;constructor(code:string){super("SEPIA_LSP_REFUSED");this.code=code;}}
const UNREADABLE_CODES=new Set(['EACCES','EPERM','ELOOP','ENOENT','ENOTDIR']);
/** Map a raw error of the file system: an unreadable entry, or a generic refusal. */
export function mapped(error:unknown):unknown {
 if(error instanceof Unreadable||error instanceof ProjectionOmitted)return error;
 const code=(error as NodeJS.ErrnoException)?.code;
 if(error instanceof Error&&typeof code==='string')return UNREADABLE_CODES.has(code)?new Unreadable(code):refused();
 return error;
}
const plain=<T>(look:()=>T):T=>{try{return look();}catch(error){throw mapped(error);}};
/** Metadata identity is a cache invalidator, never authority to read content. */
export function sourceRevision(file:string,allowed:Policy):string {
 if(!allowed(file)||plain(()=>realpathSync(file))!==file)throw refused();
 const s=plain(()=>lstatSync(file,{bigint:true}));if(!s.isFile())throw refused();
 return `${s.dev}:${s.ino}:${s.mode}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
}
/** The entry at a path, or none. A path through a file names nothing, as an absent
 * name does; any other failure to look is an error. */
export function entryAt(file:string){
 try{return lstatSync(file,{throwIfNoEntry:false});}catch(error){if((error as NodeJS.ErrnoException).code==='ENOTDIR')return undefined;throw mapped(error);}
}
/** Track candidate presence separately: directory clocks can have coarse ticks,
 * and creating a higher-priority or previously missing source changes resolution. */
export function candidateRevision(file:string,allowed:Policy):string {
 if(!allowed(file))throw refused();const s=entryAt(file);
 return !s?'missing':s.isSymbolicLink()?'link':s.isFile()?'file':'other';
}
type Directory={path:string;fd:number;stamp:string;reader:ReturnType<typeof folderReader>};
type Scan={stack:Directory[];scope:string;query:string;visited:number;omitted:number;timer:ReturnType<typeof setTimeout>;busy:boolean};
const stamp=(s:BigIntStats)=>`${s.dev}:${s.ino}:${s.mtimeNs}:${s.ctimeNs}`;
export function directoryRevision(file:string,allowed:Policy):string {
 if(!allowed(file)||plain(()=>realpathSync(file))!==file)throw refused();const s=plain(()=>lstatSync(file,{bigint:true}));
 if(!s.isDirectory())throw refused();return stamp(s);
}
export type ProjectionOptions={include?:readonly string[];signal?:AbortSignal;work?:()=>void};
const RESOLUTION_PROBES=4096,PROJECTION_WORK=16384;
export class SourceIndex {
 readonly root:string;
 #scans=new Map<string,Scan>();
 #imports=new Map<string,{values:string[];bytes:number}>();#bytes=0;
 constructor(root:string){this.root=resolve(root);}
 close(){for(const id of this.#scans.keys())this.#drop(id);this.#imports.clear();this.#bytes=0;}
 #inside(file:string){const p=relative(this.root,file);return p!==".."&&!p.startsWith("../")&&!p.startsWith("/");}
 /** The one admission of a path: inside the root, the root itself or a representable path
  * of it, and then the read policy. Nothing else is handed to the policy, probed or opened. */
 #permitted(file:string,allowed:Policy){return this.#inside(file)&&(file===this.root||representablePath(relative(this.root,file)))&&allowed(file);}
 /** The policy as the index applies it, for callers that check or reread its paths. */
 admitted(allowed:Policy):Policy{return file=>this.#permitted(file,allowed);}
 #directory(file:string,allowed:Policy):Directory{
  if(!this.#permitted(file,allowed))throw refused();
  let fd:number;try{fd=holdFolder(file);}catch(error){throw mapped(error);}
  try{
   if(readlinkSync(`/proc/self/fd/${fd}`)!==file)throw refused();
   const reader=folderReader(`/proc/self/fd/${fd}`);
   return {path:file,fd,reader,stamp:stamp(fstatSync(fd,{bigint:true}))};
  }catch(error){closeSync(fd);throw mapped(error);}
 }
 #current(d:Directory,allowed:Policy){
  if(!this.#permitted(d.path,allowed)||plain(()=>readlinkSync(`/proc/self/fd/${d.fd}`)!==d.path||stamp(lstatSync(d.path,{bigint:true}))!==d.stamp||stamp(fstatSync(d.fd,{bigint:true}))!==d.stamp))throw refused();
 }
 #closeDirectory(d:Directory){try{d.reader.close();}finally{closeSync(d.fd);}}
 #drop(id:string){const scan=this.#scans.get(id);if(!scan)return;this.#scans.delete(id);clearTimeout(scan.timer);for(const d of scan.stack)this.#closeDirectory(d);scan.stack=[];}
 /** A cursor is session-local and expires. A changed directory or permission
  * invalidates its generation; no stale cursor is silently resumed. A folder below
  * the scope that cannot be listed is left out: `unreadable` reports it with its own
  * stamp, so that a change of its rights is seen, and the scan goes on. */
 async files(options:{path?:string;query?:string;cursor?:string;limit?:number},allowed:Policy,signal?:AbortSignal,observe?:(path:string,stamp:string)=>void,unreadable?:(path:string,stamp:string)=>void){
  if(signal?.aborted){if(options.cursor)this.#drop(options.cursor);throw refused();}
  allowed=this.admitted(allowed);
  const limit=options.limit??200;if(!Number.isSafeInteger(limit)||limit<1||limit>200)throw refused();
  let id=options.cursor;let scan:Scan|undefined;
  if(id){scan=this.#scans.get(id);if(!scan||options.path!==undefined||options.query!==undefined)throw refused();}
  else{
   if(this.#scans.size>=2)this.#drop(this.#scans.keys().next().value!);
   const scope=resolve(this.root,options.path??".");const query=options.query??"";
   if(query.length>200||/[\x00-\x1f\x7f]/.test(query))throw refused();
   const first=this.#directory(scope,allowed);id=randomUUID();
   const timer=setTimeout(()=>this.#drop(id!),120000);timer.unref();
   scan={stack:[first],scope,query,visited:0,omitted:0,timer,busy:false};this.#scans.set(id,scan);
  }
  if(scan.busy)throw refused();scan.busy=true;const matches:string[]=[];let examined=0;
  try{
   for(const d of scan.stack){this.#current(d,allowed);observe?.(d.path,d.stamp);}
   while(scan.stack.length&&matches.length<limit&&examined<8192){
    if(signal?.aborted||this.#scans.get(id)!==scan)throw refused();
    const d=scan.stack.at(-1)!;this.#current(d,allowed);const entry=d.reader.next();
    if(!entry){this.#closeDirectory(d);scan.stack.pop();continue;}
    examined++;scan.visited++;const name=entry.name.toString("utf8");
    if(!Buffer.from(name).equals(entry.name)){scan.omitted++;continue;}
    const file=join(d.path,name);
    if(!this.#permitted(file,allowed)){scan.omitted++;continue;}
    if(entry.isDirectory()){
     if(scan.stack.length>=64)throw refused();let next:Directory;
     try{next=this.#directory(file,allowed);}
     catch(error){
      if(!(error instanceof Unreadable))throw error;
      // Its own stamp, looked at without entering it; a folder gone meanwhile is a refusal.
      scan.omitted++;unreadable?.(file,stamp(plain(()=>lstatSync(file,{bigint:true}))));continue;
     }
     scan.stack.push(next);observe?.(next.path,next.stamp);
    }else if(entry.isFile()&&languageOf(name)){
     const path=relative(this.root,file);if(path.includes(scan.query))matches.push(path);
    }else scan.omitted++;
    if(examined%128===0)await new Promise<void>(yes=>setImmediate(yes));
   }
   for(const d of scan.stack){this.#current(d,allowed);observe?.(d.path,d.stamp);}
   if(signal?.aborted||this.#scans.get(id)!==scan||matches.some(p=>!this.#permitted(join(this.root,p),allowed)))throw refused();
   const complete=scan.stack.length===0;const result={files:matches.sort(),cursor:complete?null:id,complete,visited:scan.visited,omitted:scan.omitted};
   if(complete)this.#drop(id);return result;
  }catch(error){this.#drop(id);throw error;}finally{scan.busy=false;}
 }
 /** Whether a path the policy does not permit may exist and is withheld, as a
  * config candidate. A live view cannot tell without opening a denied path: it is. */
 configHidden(_file:string,_allowed:Policy):boolean{return true;}
 /** Keep an actively consumed index scan alive; an expired scan is never revived. */
 retainCursor(id:string){const scan=this.#scans.get(id);if(!scan)throw refused();scan.timer.refresh();}
 #parsed(text:string,language:Language){
  const key=language+createHash("sha256").update(text).digest("hex");const old=this.#imports.get(key);
  if(old){this.#imports.delete(key);this.#imports.set(key,old);return old.values;}
  // Its own bounds (specifiers, their length) leave the root out, as the projection's do.
  let values:string[];try{values=literalImports(text,language);}catch{return undefined;}const bytes=values.reduce((sum,v)=>sum+Buffer.byteLength(v)+32,64);
  if(bytes>2<<20)return undefined;
  while(this.#imports.size>=128||this.#bytes+bytes>2<<20){const first=this.#imports.keys().next().value!;this.#bytes-=this.#imports.get(first)!.bytes;this.#imports.delete(first);}
  this.#imports.set(key,{values,bytes});this.#bytes+=bytes;return values;
 }
 snapshot(target:string,allowed:Policy,options:ProjectionOptions={}){
  allowed=this.admitted(allowed);const targetFile=resolve(this.root,target);const language=languageOf(targetFile);
  if(!language||targetFile===this.root||!this.#permitted(targetFile,allowed)||options.include&&options.include.length>64)throw refused();
  const versions=new Map<string,string>(),directoryVersions=new Map<string,string>(),resolutions=new Map<string,string>();
  // A bound or an unreadable entry leaves this root out of a catalog with what was
  // observed so far, its own revision included; nothing else becomes an omission.
  const omit=(reason:OmissionReason)=>{
   if(!versions.has(targetFile))versions.set(targetFile,sourceRevision(targetFile,allowed));
   // A held file has no revision that a live look can equal: the omission keeps the file's
   // own revision instead, and is marked transient so that it is never reused.
   const kept=new Map(versions);let transient=false;
   for(const [file,version] of kept)if(version==='held'){kept.set(file,sourceRevision(file,allowed));transient=true;}
   return new ProjectionOmitted(reason,kept,new Map(directoryVersions),new Map(resolutions),transient);
  };
  try{return this.#project(targetFile,language,allowed,options,versions,directoryVersions,resolutions,omit);}
  catch(error){
   if(error instanceof ProjectionOmitted)throw error;
   const cause=mapped(error);
   if(cause instanceof Unreadable)throw omit('unreadable');
   // A non-error (a caller's step budget) passes as it is; any other failure is a
   // generic refusal that names no host path.
   if(!(cause instanceof Error))throw cause;
   throw cause.message==="SEPIA_LSP_REFUSED"?cause:refused();
  }
 }
 #project(targetFile:string,language:Language,allowed:Policy,options:ProjectionOptions,versions:Map<string,string>,directoryVersions:Map<string,string>,resolutions:Map<string,string>,omit:(reason:OmissionReason)=>ProjectionOmitted){
  let base=this.root,module:string|undefined,omitted=0,bytes=0;const checked:string[]=[];
  // Each folder is observed once per projection: a walk stops at a folder already seen,
  // whose ancestors were walked then. verify() looks at every recorded folder again.
  const observed=new Set<string>();
  const observe=(file:string)=>{
   for(let dir=dirname(file);this.#inside(dir);dir=dirname(dir)){
    if(observed.has(dir))break;observed.add(dir);
    if(this.#permitted(dir,allowed)&&entryAt(dir)?.isDirectory()){
     directoryVersions.set(dir,directoryRevision(dir,allowed));
    }
    if(dir===this.root)break;
   }
  };
  const read=(file:string,limit:number)=>{
   if(options.signal?.aborted||!this.#permitted(file,allowed))throw refused();
   observe(file);let before:string|undefined;
   try{before=sourceRevision(file,allowed);}
   catch{
    // An entry that stands but is no regular file at its own path (a link, a folder): a
    // property of the project's files. Replacing it changes its folder, observed above.
    if(entryAt(file)!==undefined)throw omit('unreadable');
   }
   const value=withNoLeaseWait(()=>readRegularBytes(file,limit,{follow:false,authorize:p=>p===file&&this.#permitted(p,allowed)}));
   if('bytes' in value){const after=sourceRevision(file,allowed);if(after!==before)throw refused();versions.set(file,after);}
   // A file that stands but cannot be read now (too large, unreadable, held) is an input
   // as well: fixing it in place changes its revision and invalidates the projection.
   else if(before!==undefined)versions.set(file,'problem' in value&&value.problem==='held'?'held':before);
   return value;
  };
  // Text that is not UTF-8 is a property of the file, whose revision is recorded already.
  const decoded=(bytes:Uint8Array)=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw omit('invalid-content');}};
  if(language==="go"){
   module="sepia.local/workspace";
   for(let dir=dirname(targetFile);this.#inside(dir);dir=dirname(dir)){
    const name=join(dir,"go.mod");
    if(this.#permitted(name,allowed)){
     const value=read(name,65536);if('problem' in value)throw omit(value.problem==='too large'?'projection-too-large':'unreadable');
     if('bytes' in value){checked.push(name);const text=decoded(value.bytes);const found=/^module[ \t]+([^ \t\r\n]+)[ \t]*$/m.exec(text)?.[1];if(!validModule(found))throw omit('invalid-content');module=found;base=dir;break;}
    }
    if(dir===this.root)break;
   }
  }
  const sources:Array<{path:string;text:string}>=[],seen=new Set<string>(),pending=[...new Set([targetFile,...(options.include??[]).map(p=>resolve(this.root,p))])],packages=new Set<string>(),unresolved=new Set<string>();
  const withinBase=(p:string)=>{const r=relative(base,p);return !!r&&r!==".."&&!r.startsWith("../")&&!r.startsWith("/");};
  const representable=(file:string)=>withinBase(file)&&representablePath(relative(base,file));
  const queued=new Set(pending);
  const queue=(file:string)=>{if(!queued.has(file)){queued.add(file);pending.push(file);if(pending.length>1024)throw omit('projection-too-large');}};
  // Check each existing prefix before observing descendants: even a missing leaf
  // below a linked folder must not cause a traversal or a directory observation.
  // This memo lives only for this synchronous projection, never across requests.
  const prefixes=new Map<string,boolean>();
  const linked=(file:string)=>{
   let at=this.root;
   for(const part of relative(this.root,file).split('/')){
    if(options.signal?.aborted)throw refused();at=join(at,part);
    let link=prefixes.get(at);
    if(link===undefined){
     if(!this.#permitted(at,allowed))return true;
     let entry;try{entry=entryAt(at);}catch(error){
      if(error instanceof Unreadable&&error.code==='ELOOP')return true;
      // Record the folder that refused the look, so that a change of its rights retries.
      if(error instanceof Unreadable)observe(at);throw error;
     }
     link=entry?.isSymbolicLink()??false;prefixes.set(at,link);
     if(link){observe(at);resolutions.set(at,'link');}
    }
    if(link)return true;
   }
   return false;
  };
  // An alias candidate is only a source of the projection's language and counts
  // against the alias budget. Relative candidates have their own hard limit;
  // all cache misses and enumerated Go entries share the projection work bound.
  let probes=0,work=0,effort=0,budgeted=false;const found=new Map<string,boolean>(),goStates=new Map<string,boolean>();
  const charge=()=>{options.work?.();if(++effort>PROJECTION_WORK)throw omit('work-budget');};
  const find=(candidates:string[],alias=false)=>{
   for(const candidate of candidates){
    if(options.signal?.aborted)throw refused();
    if(alias){if(languageOf(candidate)!==language)continue;if(++probes>ALIAS_PROBES){budgeted=true;return false;}}
    const cached=found.get(candidate);if(cached!==undefined){if(cached)return true;continue;}
    charge();if(!alias&&++work>RESOLUTION_PROBES)throw omit('work-budget');
    found.set(candidate,false);
    // Count relative probes even when the exact path is an asset: that name
    // may still be visited as the parent of an index source candidate.
    if(languageOf(candidate)!==language)continue;
    if(!this.#permitted(candidate,allowed)||linked(candidate))continue;
    observe(candidate);const state=candidateRevision(candidate,allowed);resolutions.set(candidate,state);
    if(state==='file'){found.set(candidate,true);queue(candidate);return true;}
   }
   return false;
  };
  const enqueue=(candidates:string[],name:string)=>{if(!find(candidates)){unresolved.add(name);omitted++;}};
  const typescriptCandidates=(at:string)=>{const stem=/\.[cm]?js$/.test(at)?at.slice(0,-extname(at).length):at;return [at,...languages.typescript.extensions.map(ext=>stem+'.'+ext),...['ts','tsx','js','jsx'].map(ext=>join(at,'index.'+ext))];};
  // Configs are inputs: each read records its version, each candidate its presence,
  // so editing any config of the chain changes the projection and the catalog.
  const aliases=language==='typescript'?typescriptAliases(targetFile,this.root,{
   permitted:file=>this.#permitted(file,allowed),
   hidden:file=>this.configHidden(file,allowed),
   probe:file=>{if(linked(file))return 'other';observe(file);const state=candidateRevision(file,allowed) as 'missing'|'file'|'other';resolutions.set(file,state);return state;},
   read:file=>{
    try{const value=read(file,CONFIG_BYTES);if('bytes' in value){checked.push(file);return value.bytes;}if('missing' in value)return 'missing';return value.problem==='too large'?'too-large':'unreadable';}
    catch{return 'unreadable';}
   },
  }):undefined;
  const packageFiles=(directory:string)=>{
   if(packages.has(directory))return;packages.add(directory);let d:Directory;
   try{d=this.#directory(directory,allowed);}catch(error){if(error instanceof Unreadable)directoryVersions.set(directory,directoryRevision(directory,allowed));throw error;}
   let entries=0;
   try{for(;;){if(options.signal?.aborted)throw refused();const entry=d.reader.next();if(!entry)break;charge();if(++entries>8192)throw omit('work-budget');const name=entry.name.toString('utf8');if(!Buffer.from(name).equals(entry.name)||name.startsWith('.'))continue;
    const file=join(directory,name);if(entry.isFile()&&name.endsWith('.go')&&representable(file)&&this.#permitted(file,allowed)){queue(file);}
   }this.#current(d,allowed);}finally{this.#closeDirectory(d);}
  };
  while(pending.length){
   const file=pending.shift()!;if(seen.has(file))continue;
   if(!representable(file)||languageOf(file)!==language||!this.#permitted(file,allowed))throw refused();seen.add(file);
   if(sources.length>=256)throw omit('projection-too-large');
   const value=read(file,256<<10);if(!('bytes' in value))throw omit('problem' in value&&value.problem==='too large'?'projection-too-large':'unreadable');
   const text=decoded(value.bytes),path=relative(base,file);
   bytes+=value.bytes.length+Buffer.byteLength(path);if(bytes>1<<20)throw omit('projection-too-large');sources.push({path,text});checked.push(file);
   if(language==='go')packageFiles(dirname(file));
   const specifiers=this.#parsed(text,language);if(!specifiers)throw omit('projection-too-large');
   for(const specifier of specifiers){
    if(language==='typescript'){
     if(!specifier.startsWith('.')){
      // A package or an unmatched name stays unresolved; an alias is followed only
      // to sources inside the projection that the policy permits, target by target.
      const targets=aliasTargets(aliases?.aliases??[],specifier);let resolved=false;
      for(const at of targets){if(budgeted||find(typescriptCandidates(resolve(at)),true)){resolved=!budgeted;break;}}
      if(!resolved){unresolved.add(specifier);if(targets.length)omitted++;}
      continue;
     }
     enqueue(typescriptCandidates(resolve(dirname(file),specifier)),specifier);
    }else if(language==='python'){
     const dots=/^\.*/.exec(specifier)![0].length;let from=dots?dirname(file):base;
     for(let i=1;i<dots;i++)from=dirname(from);const at=resolve(from,specifier.slice(dots).replaceAll('.','/'));
     const sibling=resolve(dirname(file),specifier.replaceAll('.','/'));
     enqueue([at+'.pyi',at+'.py',join(at,'__init__.pyi'),join(at,'__init__.py'),...(!dots?[sibling+'.pyi',sibling+'.py',join(sibling,'__init__.py')]:[])],specifier);
    }else{
     if(!specifier.startsWith(module!+'/')){unresolved.add(specifier);continue;}
     const directory=resolve(base,specifier.slice(module!.length+1));
     let available=goStates.get(directory);
     if(available===undefined){
      charge();
      available=representable(join(directory,'source.go'))&&this.#permitted(directory,allowed)&&!linked(directory);
      if(available){observe(directory);const state=candidateRevision(directory,allowed);resolutions.set(directory,state);available=state==='other'&&entryAt(directory)?.isDirectory()===true;}
      goStates.set(directory,available);
     }
     if(!available){unresolved.add(specifier);omitted++;continue;}
     packageFiles(directory);
    }
   }
  }
  // A config held under a lease was read as unreadable: this projection cannot be reused.
  for(const version of versions.values())if(version==='held')throw omit('unreadable');
  const prefix=relative(this.root,base);
  const notFollowed:NotFollowed[]=[...(aliases?.notFollowed??[]),...(budgeted?["budget" as const]:[])];
  const typescriptPaths=aliases?nativePaths(aliases.aliases,base):undefined;
  return {path:relative(base,targetFile),sources,module,language,omitted,base:prefix,versions,directoryVersions,resolutions,unresolved:[...unresolved],aliases:aliases?{config:aliases.config,patterns:aliases.aliases.length,notFollowed}:undefined,typescriptPaths,coverage:'dependency-focused source projection; references and symbols cover the included files only',verify:(raw:Policy)=>{const policy=this.admitted(raw);if(options.signal?.aborted||[...resolutions].some(([file,version])=>candidateRevision(file,policy)!==version)||checked.some(file=>!this.#permitted(file,policy))||[...versions].some(([file,version])=>sourceRevision(file,policy)!==version)||[...directoryVersions].some(([file,version])=>directoryRevision(file,policy)!==version))throw refused();}};
 }
}
