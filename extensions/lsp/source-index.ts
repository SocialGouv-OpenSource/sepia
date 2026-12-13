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
/** Metadata identity is a cache invalidator, never authority to read content. */
export function sourceRevision(file:string,allowed:Policy):string {
 if(!allowed(file)||realpathSync(file)!==file)throw refused();
 const s=lstatSync(file,{bigint:true});if(!s.isFile())throw refused();
 return `${s.dev}:${s.ino}:${s.mode}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
}
/** The entry at a path, or none. A path through a file names nothing, as an absent
 * name does; any other failure to look is an error. */
export function entryAt(file:string){
 try{return lstatSync(file,{throwIfNoEntry:false});}catch(error){if((error as NodeJS.ErrnoException).code==='ENOTDIR')return undefined;throw error;}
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
 if(!allowed(file)||realpathSync(file)!==file)throw refused();const s=lstatSync(file,{bigint:true});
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
  let fd:number;try{fd=holdFolder(file);}catch{throw refused();}
  try{
   if(readlinkSync(`/proc/self/fd/${fd}`)!==file)throw refused();
   const reader=folderReader(`/proc/self/fd/${fd}`);
   return {path:file,fd,reader,stamp:stamp(fstatSync(fd,{bigint:true}))};
  }catch(error){closeSync(fd);throw error;}
 }
 #current(d:Directory,allowed:Policy){
  if(!this.#permitted(d.path,allowed)||readlinkSync(`/proc/self/fd/${d.fd}`)!==d.path||stamp(lstatSync(d.path,{bigint:true}))!==d.stamp||stamp(fstatSync(d.fd,{bigint:true}))!==d.stamp)throw refused();
 }
 #closeDirectory(d:Directory){try{d.reader.close();}finally{closeSync(d.fd);}}
 #drop(id:string){const scan=this.#scans.get(id);if(!scan)return;this.#scans.delete(id);clearTimeout(scan.timer);for(const d of scan.stack)this.#closeDirectory(d);scan.stack=[];}
 /** A cursor is session-local and expires. A changed directory or permission
  * invalidates its generation; no stale cursor is silently resumed. */
 async files(options:{path?:string;query?:string;cursor?:string;limit?:number},allowed:Policy,signal?:AbortSignal,observe?:(path:string,stamp:string)=>void){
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
     if(scan.stack.length>=64)throw refused();const next=this.#directory(file,allowed);scan.stack.push(next);observe?.(next.path,next.stamp);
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
  const values=literalImports(text,language);const bytes=values.reduce((sum,v)=>sum+Buffer.byteLength(v)+32,64);
  if(bytes>2<<20)throw refused();
  while(this.#imports.size>=128||this.#bytes+bytes>2<<20){const first=this.#imports.keys().next().value!;this.#bytes-=this.#imports.get(first)!.bytes;this.#imports.delete(first);}
  this.#imports.set(key,{values,bytes});this.#bytes+=bytes;return values;
 }
 snapshot(target:string,allowed:Policy,options:ProjectionOptions={}){
  allowed=this.admitted(allowed);const targetFile=resolve(this.root,target);const language=languageOf(targetFile);
  if(!language||targetFile===this.root||!this.#permitted(targetFile,allowed)||options.include&&options.include.length>64)throw refused();
  let base=this.root,module:string|undefined,omitted=0,bytes=0;const checked:string[]=[],versions=new Map<string,string>(),directoryVersions=new Map<string,string>(),resolutions=new Map<string,string>();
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
   observe(file);let before:string|undefined;try{before=sourceRevision(file,allowed);}catch{if(entryAt(file)!==undefined)throw refused();}
   const value=withNoLeaseWait(()=>readRegularBytes(file,limit,{follow:false,authorize:p=>p===file&&this.#permitted(p,allowed)}));
   if('bytes' in value){const after=sourceRevision(file,allowed);if(after!==before)throw refused();versions.set(file,after);}
   // A file that stands but cannot be read now (too large, unreadable, held) is an input
   // as well: fixing it in place changes its revision and invalidates the projection.
   else if(before!==undefined)versions.set(file,'problem' in value&&value.problem==='held'?'held':before);
   return value;
  };
  if(language==="go"){
   module="sepia.local/workspace";
   for(let dir=dirname(targetFile);this.#inside(dir);dir=dirname(dir)){
    const name=join(dir,"go.mod");
    if(this.#permitted(name,allowed)){
     const value=read(name,65536);if('problem' in value)throw refused();
     if('bytes' in value){checked.push(name);const text=new TextDecoder('utf-8',{fatal:true}).decode(value.bytes);const found=/^module[ \t]+([^ \t\r\n]+)[ \t]*$/m.exec(text)?.[1];if(!validModule(found))throw refused();module=found;base=dir;break;}
    }
    if(dir===this.root)break;
   }
  }
  const sources:Array<{path:string;text:string}>=[],seen=new Set<string>(),pending=[...new Set([targetFile,...(options.include??[]).map(p=>resolve(this.root,p))])],packages=new Set<string>(),unresolved=new Set<string>();
  const withinBase=(p:string)=>{const r=relative(base,p);return !!r&&r!==".."&&!r.startsWith("../")&&!r.startsWith("/");};
  const representable=(file:string)=>withinBase(file)&&representablePath(relative(base,file));
  const queued=new Set(pending);
  const queue=(file:string)=>{if(!queued.has(file)){queued.add(file);pending.push(file);if(pending.length>1024)throw refused();}};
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
     let entry;try{entry=entryAt(at);}catch(error){if((error as NodeJS.ErrnoException).code!=='ELOOP')throw error;return true;}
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
  const charge=()=>{options.work?.();if(++effort>PROJECTION_WORK)throw refused();};
  const find=(candidates:string[],alias=false)=>{
   for(const candidate of candidates){
    if(options.signal?.aborted)throw refused();
    if(alias){if(languageOf(candidate)!==language)continue;if(++probes>ALIAS_PROBES){budgeted=true;return false;}}
    const cached=found.get(candidate);if(cached!==undefined){if(cached)return true;continue;}
    charge();if(!alias&&++work>RESOLUTION_PROBES)throw refused();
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
   if(packages.has(directory))return;packages.add(directory);const d=this.#directory(directory,allowed);let entries=0;
   try{for(;;){if(options.signal?.aborted)throw refused();const entry=d.reader.next();if(!entry)break;charge();if(++entries>8192)throw refused();const name=entry.name.toString('utf8');if(!Buffer.from(name).equals(entry.name)||name.startsWith('.'))continue;
    const file=join(directory,name);if(entry.isFile()&&name.endsWith('.go')&&representable(file)&&this.#permitted(file,allowed)){queue(file);}
   }this.#current(d,allowed);}finally{this.#closeDirectory(d);}
  };
  while(pending.length){
   const file=pending.shift()!;if(seen.has(file))continue;
   if(!representable(file)||languageOf(file)!==language||!this.#permitted(file,allowed))throw refused();seen.add(file);
   if(sources.length>=256)throw refused();
   const value=read(file,256<<10);if(!('bytes' in value))throw refused();
   const text=new TextDecoder('utf-8',{fatal:true}).decode(value.bytes),path=relative(base,file);
   bytes+=value.bytes.length+Buffer.byteLength(path);if(bytes>1<<20)throw refused();sources.push({path,text});checked.push(file);
   if(language==='go')packageFiles(dirname(file));
   for(const specifier of this.#parsed(text,language)){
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
  const prefix=relative(this.root,base);
  const notFollowed:NotFollowed[]=[...(aliases?.notFollowed??[]),...(budgeted?["budget" as const]:[])];
  const typescriptPaths=aliases?nativePaths(aliases.aliases,base):undefined;
  return {path:relative(base,targetFile),sources,module,language,omitted,base:prefix,versions,directoryVersions,resolutions,unresolved:[...unresolved],aliases:aliases?{config:aliases.config,patterns:aliases.aliases.length,notFollowed}:undefined,typescriptPaths,coverage:'dependency-focused source projection; references and symbols cover the included files only',verify:(raw:Policy)=>{const policy=this.admitted(raw);if(options.signal?.aborted||[...resolutions].some(([file,version])=>candidateRevision(file,policy)!==version)||checked.some(file=>!this.#permitted(file,policy))||[...versions].some(([file,version])=>sourceRevision(file,policy)!==version)||[...directoryVersions].some(([file,version])=>directoryRevision(file,policy)!==version))throw refused();}};
 }
}
