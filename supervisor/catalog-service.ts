/** Native-attested, private host compilation and checkpoint delivery. Workers
 * select a current Read view, never supply saved symbols/edges or a host path.
 * Logical Read still belongs to the extension; OS peers share one authority.
 */
import {createHash,randomUUID} from 'node:crypto';
import {createConnection} from 'node:net';
import {resolve,relative} from 'node:path';
import {SourceIndex,directoryRevision,type Policy} from '../extensions/lsp/source-index.ts';
import {MonorepoIndex,type LanguageQuery} from '../extensions/lsp/monorepo-index.ts';
import {languageOf,representablePath} from '../extensions/lsp/languages.ts';
import {configName} from '../extensions/lsp/ts-config.ts';
import type {CacheAuthority} from '../extensions/lsp/semantic-cache.ts';
import {SemanticCatalogStore,type CatalogBinding} from './semantic-catalog.ts';
import {isLanguageFailure} from './language-service.ts';
const fail=()=>new Error('SEPIA_CATALOG_REFUSED');
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const object=(v:any)=>v&&typeof v==='object'&&!Array.isArray(v);
const MAX=8<<20,PAGE=48,CHUNK=65536;
type Entry={path:string;directory:boolean};
type Manifest={available:true;identity:string;entries:Entry[]};
type Native=(request:unknown,signal:AbortSignal)=>Promise<any>;

/** Fixed host-only abstract endpoint; the native acceptor checks SO_PEERCRED.
 * No caller-supplied path, inherited environment or credential is consulted. */
export function nativeCatalog(token:string):Native {
 if(!hex(token))throw fail();
 return (request,signal)=>new Promise((yes,no)=>{
  const body=JSON.stringify(request);if(signal.aborted||Buffer.byteLength(body)>1<<20){no(fail());return;}
  const socket=createConnection({path:'\0sepia-catalog-'+token});let done=false,bytes=0;const chunks:Buffer[]=[];
  const finish=(error?:Error,value?:unknown)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);socket.destroy();error?no(error):yes(value);};
  const cancel=()=>finish(fail());const timer=setTimeout(cancel,30000);signal.addEventListener('abort',cancel,{once:true});
  socket.on('error',cancel);socket.on('connect',()=>{if(signal.aborted)cancel();else socket.end(body);});
  socket.on('data',(data:Buffer)=>{bytes+=data.length;if(bytes>32<<20){cancel();return;}chunks.push(data);});
  socket.on('end',()=>{try{finish(undefined,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))));}catch{cancel();}});
  socket.on('close',()=>{if(!done)cancel();});if(signal.aborted)cancel();
 });
}
function manifest(value:any):Manifest|undefined {
 if(value?.available===false)return undefined;
 if(!object(value)||value.available!==true||!hex(value.identity)||!Array.isArray(value.entries)||value.entries.length<1||value.entries.length>100000)throw fail();
 const seen=new Map<string,boolean>();let bytes=0;
 const entries=value.entries.map((e:any,i:number)=>{
  if(!object(e)||typeof e.path!=='string'||typeof e.directory!=='boolean'||Buffer.byteLength(e.path)>4096||/[\\\x00-\x1f\x7f]/.test(e.path)||seen.has(e.path)||i===0&&(e.path!=='.'||!e.directory)||i>0&&(relative('/project',resolve('/project',e.path))!==e.path||e.path.startsWith('../')))throw fail();
  if(i>0){const parent=e.path.includes('/')?e.path.slice(0,e.path.lastIndexOf('/')):'.';if(seen.get(parent)!==true)throw fail();}
  bytes+=Buffer.byteLength(e.path)+32;if(bytes>MAX)throw fail();seen.set(e.path,e.directory);return {path:e.path,directory:e.directory};
 });return {available:true,identity:value.identity,entries};
}
const representable=representablePath;
/** A canonical base64 bit set of exactly `count` bits, the unused high bits clear. */
function bits(value:unknown,count:number):Buffer {
 if(typeof value!=='string'||value.length>4*Math.ceil(Math.ceil(count/8)/3))throw fail();const set=Buffer.from(value,'base64');
 if(set.toString('base64')!==value||set.length!==Math.ceil(count/8)||count%8&&(set.at(-1)!>>(count%8))!==0)throw fail();return set;
}
const CONFIGS=['tsconfig.json','jsconfig.json'];
class ManifestSource extends SourceIndex {
 #names:string[];#directories:string[];#withheld:Set<string>;#closed=false;
 /** `withheld` names the `tsconfig.json` and `jsconfig.json` of manifest folders the
  * worker's live policy withholds, whether they exist or not. */
 constructor(root:string,entries:Entry[],allowed:Set<string>,withheld:Set<string>){
  super(root);this.#withheld=withheld;const traversable=(p:string)=>{let at=p;for(;;){if(!allowed.has(at))return false;if(at==='.')return true;at=at.includes('/')?at.slice(0,at.lastIndexOf('/')):'.';}};
  this.#names=entries.filter(e=>!e.directory&&representable(e.path)&&traversable(e.path)&&languageOf(e.path)).map(e=>e.path).sort();
  this.#directories=entries.filter(e=>e.directory&&(e.path==='.'||representable(e.path))&&traversable(e.path)).map(e=>e.path);
 }
 override close(){this.#closed=true;super.close();}
 /** The nearest-config search stops at a candidate the worker's live policy withholds,
  * whether or not it exists: what the manifest holds decides nothing. Every folder the
  * search passes is a manifest folder, whose candidates the worker judged. An `extends`
  * candidate the view does not permit ends the chain whether it is withheld or not. */
 override configHidden(file:string,_allowed:Policy):boolean{return this.#withheld.has(relative(this.root,file));}
 override retainCursor(cursor:string){if(this.#closed||!/^manifest:[1-9][0-9]{0,5}$/.test(cursor)||Number(cursor.slice(9))>=this.#names.length)throw fail();}
 override async files(options:Parameters<SourceIndex['files']>[0],allowed:Policy,signal?:AbortSignal,observe?:Parameters<SourceIndex['files']>[3]){
  if(this.#closed||signal?.aborted||options.path!==undefined||options.query!==undefined||options.limit!==undefined&&options.limit!==200)throw fail();
  if(options.cursor)this.retainCursor(options.cursor);const offset=options.cursor?Number(options.cursor.slice(9)):0;
  if(offset===0)for(const dir of this.#directories){const p=resolve(this.root,dir);observe?.(p,directoryRevision(p,allowed));}
  const files=this.#names.slice(offset,offset+200),next=offset+files.length,complete=next===this.#names.length;
  return {files,cursor:complete?null:'manifest:'+next,complete,visited:next,omitted:0};
 }
}
type State={id:string;owner:string;authority:CacheAuthority;manifest:Manifest;abort:AbortController;timer?:ReturnType<typeof setTimeout>;policy?:string;allowed?:Policy;binding?:CatalogBinding;indices?:number[];source?:ManifestSource;index?:MonorepoIndex;cursor?:string;busy?:boolean;verified?:boolean;text?:string;files?:number};
export function catalogService(options:{root:string;namespace:string;store:SemanticCatalogStore;native:Native},query:(value:unknown,signal:AbortSignal,authority?:CacheAuthority)=>Promise<unknown>){
 if(resolve(options.root)!==options.root||!hex(options.namespace))throw fail();
 const states=new Map<string,State>(),owners=new Map<string,string>(),stop=new AbortController();let closed=false;
 /** A native session that failed by itself on a symbol batch answers `{nativeFailed:true}`:
  * the catalog leaves that batch's roots out as a transient omission. Another action,
  * or any other error, reaches the caller unchanged. */
 const ask=async(value:unknown,signal:AbortSignal,authority?:CacheAuthority)=>{
  try{return await query(value,signal,authority);}
  catch(error){if(isLanguageFailure(error)&&(value as any)?.query?.action==='symbols_batch')return {nativeFailed:true};throw error;}
 };
 const drop=(state:State)=>{clearTimeout(state.timer);state.abort.abort();state.index?.close();state.source?.close();state.text=undefined;states.delete(state.id);if(owners.get(state.owner)===state.id)owners.delete(state.owner);};
 const alive=(state:State,signal:AbortSignal)=>{if(closed||signal.aborted||state.abort.signal.aborted||states.get(state.id)!==state||!state.authority.valid())throw fail();};
 /** The native view cannot attest the contents it is asked about (a file held under
  * a write lease, a changed workspace): the host catalog steps aside for that request,
  * and the worker builds its own (`index`, `read`). Never a refusal of the catalog by
  * itself; a stopped, stale or revoked state and a malformed reply stay refusals. */
 const unavailable=Object.freeze({});
 const current=async(state:State,signal:AbortSignal,content=true)=>{alive(state,signal);const reply=await options.native({action:'verify',identity:state.manifest.identity,...(content?{indices:state.indices??[]}: {files:[]})},signal);alive(state,signal);if(content&&reply?.available===false)throw unavailable;if(reply?.available!==true||reply.identity!==state.manifest.identity)throw fail();};
 /** As `current`, for the requests that must not step aside: an attestation the worker
  * asked for (`verify`) refuses whatever the native view could not attest. */
 const attested=async(state:State,signal:AbortSignal)=>{try{await current(state,signal);}catch(error){throw error===unavailable?fail():error;}};
 const page=(state:State,offset:number)=>{if(!Number.isSafeInteger(offset)||offset<0||offset>=state.manifest.entries.length)throw fail();const items=state.manifest.entries.slice(offset,offset+PAGE).map(e=>[e.path,e.directory]);return {available:true,cursor:state.id,items,total:state.manifest.entries.length,next:offset+items.length<state.manifest.entries.length?offset+items.length:null};};
 const ready=async(state:State,signal:AbortSignal,fresh:boolean)=>{
  // A catalog that holds a lease omission is handed to no worker: the worker builds
  // its own, and a lease that has ended by then omits nothing there.
  if(state.index!.holdsTransient()){drop(state);return {available:false};}
  const snapshot=await state.index!.checkpoint(state.allowed!,signal),text=JSON.stringify(snapshot);if(Buffer.byteLength(text)>MAX){drop(state);return {available:false};}
  if(fresh)await options.store.save(state.index!,state.binding!,state.allowed!,signal);
  // The omissions are the host's own projection's, carried in the checkpoint it
  // delivers; no worker request field can add, remove or reword one.
  const omitted=snapshot.folders.length+snapshot.records.filter(([,e])=>typeof e==='object'&&e.omitted!==undefined).length;
  await current(state,signal);state.files=snapshot.records.length;state.text=text;state.index!.close();state.source!.close();state.index=undefined;state.source=undefined;
  return {available:true,cursor:state.id,complete:true,files:state.files,omitted,bytes:Buffer.byteLength(text)};
 };
 return {
  close(){if(closed)return;closed=true;stop.abort();for(const state of states.values())drop(state);},
  async run(value:unknown,incoming:AbortSignal,authority?:CacheAuthority):Promise<unknown>{
   const signal=AbortSignal.any([incoming,stop.signal]);if(closed||signal.aborted)throw fail();
   const v=value as any;if(v?.kind!=='catalog')return ask(value,signal,authority);
   if(!object(v)||Object.keys(v).some(k=>!['kind','action','cursor','offset','mask','withheld','policy'].includes(k))||!['manifest','index','read','verify'].includes(v.action)||!authority||typeof authority.key!=='string'||authority.key.length>4096||typeof authority.valid!=='function'||!authority.valid())throw fail();
   const owner=hash(authority.key);
   if(v.action==='manifest'&&v.cursor===undefined){
    if(v.offset!==undefined||v.mask!==undefined||v.withheld!==undefined||v.policy!==undefined)throw fail();
    for(const state of states.values())if(!state.authority.valid())drop(state);const previous=owners.get(owner);if(previous&&!states.get(previous)?.verified)drop(states.get(previous)!);if(states.size>=10)return {available:false};
    const found=manifest(await options.native({action:'manifest'},signal));if(!found)return {available:false};if(signal.aborted||closed||!authority.valid())throw fail();const replaced=owners.get(owner);if(replaced&&!states.get(replaced)?.verified)drop(states.get(replaced)!);const prior=[...states.values()].filter(s=>s.owner===owner);while(prior.length>=2)drop(prior.shift()!);if(states.size>=10)return {available:false};
    const state:State={id:randomUUID(),owner,authority,manifest:found,abort:new AbortController()};states.set(state.id,state);owners.set(owner,state.id);state.timer=setTimeout(()=>drop(state),120000);state.timer.unref();return page(state,0);
   }
   if(typeof v.cursor!=='string')throw fail();const state=states.get(v.cursor);if(!state||state.owner!==owner)throw fail();const active=AbortSignal.any([signal,state.abort.signal]);alive(state,active);state.timer?.refresh();
   if(v.action==='manifest'){if(v.mask!==undefined||v.withheld!==undefined||v.policy!==undefined)throw fail();await current(state,active,false);return page(state,v.offset);}
   if(v.action==='verify'){if(v.offset!==undefined||v.mask!==undefined||v.withheld!==undefined||v.policy!==undefined||!state.binding||state.files===undefined)throw fail();await attested(state,active);state.verified=true;state.text=undefined;clearTimeout(state.timer);state.timer=undefined;return {available:true};}
   if(v.action==='read'){if(v.mask!==undefined||v.withheld!==undefined||v.policy!==undefined||typeof state.text!=='string'||!Number.isSafeInteger(v.offset)||v.offset<0||v.offset>=state.text.length)throw fail();
    try{await current(state,active);}catch(error){if(error!==unavailable)throw error;drop(state);return {available:false};}
    const chunk=state.text.slice(v.offset,v.offset+CHUNK);return {available:true,chunk,next:v.offset+chunk.length<state.text.length?v.offset+chunk.length:null};}
   if(v.offset!==undefined||state.busy||state.files!==undefined)throw fail();state.busy=true;
   try{
    if(state.policy===undefined){
     if(!hex(v.policy))throw fail();const total=state.manifest.entries.length,mask=bits(v.mask,total),withheld=bits(v.withheld,2*total);
     if([...states.values()].some(s=>s!==state&&s.index)){drop(state);return {available:false};}
     const selected=new Set<string>(),hidden=new Set<string>(),indices:number[]=[];state.manifest.entries.forEach((e,i)=>{
      for(const k of [0,1])if(withheld[(2*i+k)>>3]!&(1<<((2*i+k)&7))){if(!e.directory)throw fail();hidden.add(e.path==='.'?CONFIGS[k]!:e.path+'/'+CONFIGS[k]);}
      if(mask[i>>3]!&(1<<(i&7))){selected.add(e.path);if(!e.directory&&representable(e.path)&&(languageOf(e.path)||e.path==='go.mod'||e.path.endsWith('/go.mod')||configName(e.path)))indices.push(i);}});
     if(!selected.has('.')){drop(state);return {available:false};}
     state.policy=v.policy;state.indices=indices;state.allowed=file=>{const p=relative(options.root,file);return (p===''||!p.startsWith('../')&&p!=='..')&&selected.has(p||'.');};
     state.binding={namespace:hash(options.namespace+'\n'+authority.key),workspace:state.manifest.identity,view:hash(v.policy+'\n'+v.mask+'\n'+v.withheld),attest:()=>current(state,active)};
     state.source=new ManifestSource(options.root,state.manifest.entries,selected,hidden);state.index=new MonorepoIndex(state.source,()=>state.policy!);
     await current(state,active);if(await options.store.restore(state.index,state.binding,state.allowed,active))return await ready(state,active,false);
    }else if(v.mask!==undefined||v.withheld!==undefined||v.policy!==undefined)throw fail();
    // Each request owns its cancellation signal; persisted header validity must
    // not retain a previous model request's signal after that request ended.
    state.binding!.attest=()=>current(state,active);
    await current(state,active);const progress=await state.index!.refresh(state.cursor,state.allowed!,request=>ask(request,active,authority),active);state.cursor=progress.cursor??undefined;await current(state,active);
    return progress.complete?await ready(state,active,true):{available:true,cursor:state.id,complete:false,files:progress.files,discovered:progress.discovered,phase:progress.phase};
   }catch(error){
    // Native attestation unavailable at any step of the build (a lease): step aside.
    if(error!==unavailable)throw error;drop(state);return {available:false};
   }finally{state.busy=false;}
  }
 };
}
