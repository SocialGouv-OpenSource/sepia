import {queryWithCache,type SemanticCache,type CacheAuthority} from '../extensions/lsp/semantic-cache.ts';
/** Host-only service: fixed executable/limits, source bytes instead of host paths. */
import {editResult} from '../extensions/lsp/edit-data.ts';
import { spawnNativeSession, nativeFailure } from './native-session.ts';
import { actions, LspClient, queryLsp, lspFailure, type LspQuery } from './lsp-client.ts';
import {languageOf,validModule,PATH_BYTES} from '../extensions/lsp/languages.ts';
import {validTypescriptPaths,type TypescriptPaths} from '../extensions/lsp/ts-config.ts';
type Source={path:string;text:string};
export type LanguageInput={query:LspQuery;sources:Source[];module?:string;typescriptPaths?:TypescriptPaths};
const object=(v:any)=>v&&typeof v==='object'&&!Array.isArray(v);
export function languageInput(value:unknown):LanguageInput {
 const v=value as any;
 if(!object(v)||!['query,sources','module,query,sources','query,sources,typescriptPaths'].includes(Object.keys(v).sort().join(','))||!object(v.query)||Object.keys(v.query).some(k=>!['action','path','line','character','query','targets','newName'].includes(k))||!Object.hasOwn(actions,v.query.action)||!Array.isArray(v.sources)||v.sources.length<1||v.sources.length>256)throw lspFailure();
 if(typeof v.query.path!=='string')throw lspFailure();
 const language=languageOf(v.query.path);if(!language||v.module!==undefined&&(language!=='go'||!validModule(v.module))||v.query.query!==undefined&&(typeof v.query.query!=='string'||v.query.query.length>200))throw lspFailure();
 // Aliases reach the native server only for TypeScript, as projection-relative targets.
 if(v.typescriptPaths!==undefined&&(language!=='typescript'||!validTypescriptPaths(v.typescriptPaths)))throw lspFailure();
 if(v.query.action==='rename'){if(typeof v.query.newName!=='string'||v.query.newName.length>128||!/^[$_\p{ID_Start}][$_\u200c\u200d\p{ID_Continue}]*$/u.test(v.query.newName))throw lspFailure();}else if(v.query.newName!==undefined)throw lspFailure();
 const paths=new Set<string>();let bytes=0;
 for(const source of v.sources){
  if(!object(source)||Object.keys(source).sort().join(',')!=='path,text'||typeof source.path!=='string'||Buffer.byteLength(source.path)>PATH_BYTES||!source.path||/[\\\x00-\x1f\x7f]/.test(source.path)||source.path.split('/').length>24||source.path.split('/').some((p:string)=>!p||p.startsWith('.')||p==='node_modules')||languageOf(source.path)!==language||paths.has(source.path)||typeof source.text!=='string'||Buffer.byteLength(source.text)>256<<10)throw lspFailure();
  paths.add(source.path);bytes+=Buffer.byteLength(source.text)+Buffer.byteLength(source.path);if(bytes>1<<20)throw lspFailure();
 }
 if(v.query.action==='symbols_batch'){if(!Array.isArray(v.query.targets)||v.query.targets.length<1||v.query.targets.length>32||new Set(v.query.targets).size!==v.query.targets.length||v.query.targets.some((p:unknown)=>typeof p!=='string'||!paths.has(p)))throw lspFailure();}else if(v.query.targets!==undefined)throw lspFailure();
 const target=v.sources.find((s:Source)=>s.path===v.query.path);if(!target)throw lspFailure();
 if(!['symbols','symbols_batch','diagnostics','workspace_symbols','formatting'].includes(v.query.action)){
  const {line,character}=v.query;if(!Number.isSafeInteger(line)||line<0||!Number.isSafeInteger(character)||character<0)throw lspFailure();
  const lines=target.text.split(/\r?\n/);if(line>=lines.length||character>lines[line]!.length)throw lspFailure();
 }
 if(Buffer.byteLength(JSON.stringify(v))>1800<<10)throw lspFailure();return structuredClone(v);
}
export function languageResult(value:unknown,paths:ReadonlySet<string>,depth=0):unknown {
 if(depth>32)throw lspFailure();
 if(Array.isArray(value))return value.map(v=>languageResult(v,paths,depth+1));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>{
  if(k==='uri'||k==='targetUri'){try{
   if(typeof v!=='string')throw lspFailure();const u=new URL(v);if(u.protocol!=='file:'||u.host||u.search||u.hash)throw lspFailure();const path=decodeURIComponent(u.pathname);
   if(path.startsWith('/project/')&&paths.has(path.slice(9)))return [k,path.slice(9)];
   if(/^\/server\/lib(?:\.[A-Za-z0-9]+)*\.d\.ts$/.test(path))return [k,'typescript:'+path.slice(8)];
   if(/^\/server\/dist\/typeshed-fallback\/[A-Za-z0-9_./-]+\.pyi$/.test(path))return [k,'python:'+path.slice(8)];
   if(/^\/server\/go\/src\/[A-Za-z0-9_./-]+\.go$/.test(path))return [k,'go:'+path.slice(11)];
   throw lspFailure();
  }catch{throw lspFailure();}}
  return [k,languageResult(v,paths,depth+1)];
 }));
 return value;
}
/** A native language session that failed by itself before it completed and settled:
 * the host's own time limit fired, or the controller ended or broke its pipes, then
 * exited cleanly or with a plain refusal.
 * Distinct from a refusal of admission, of input or of a malformed answer, which stay
 * `lspFailure`; a caller may treat this one as a property of the request's sources. */
class LanguageFailure extends Error {constructor(){super('SEPIA_LSP_NATIVE_FAILED');}}
export const languageFailure=()=>new LanguageFailure();
export const isLanguageFailure=(error:unknown):boolean=>error instanceof LanguageFailure;
export function languageService(owner:{program:string;cgroup:string;limitMs?:number},persistence?:{cache:SemanticCache;namespace:string}){
 const native={...owner},limit=owner.limitMs??30000;let busy=false,uncertain=false;
 if(!Number.isSafeInteger(limit)||limit<1||limit>30000)throw lspFailure();
 return async (value:unknown,signal:AbortSignal,authority?:CacheAuthority):Promise<unknown>=>{
  const input=languageInput(value);if(busy||uncertain||signal.aborted)throw lspFailure();busy=true;
  try{
   const compute=async()=>{
   const child=spawnNativeSession(native.program,Buffer.from(JSON.stringify({Version:1,Operation:'language',Cgroup:native.cgroup,Sources:input.sources,...(input.module===undefined?{}:{LanguageModule:input.module}),...(input.typescriptPaths===undefined?{}:{TypeScriptPaths:input.typescriptPaths.paths}),LimitMS:limit})));
   child.stderr.resume();const stop=()=>child.kill('SIGTERM');
   const seen={exit:null as number|null,timedOut:false};let answered=false,cleaned=false;
   const settled=new Promise<void>((resolve,reject)=>{child.once('error',()=>{});child.once('close',(code)=>{seen.exit=code;code===0?resolve():reject(lspFailure());});});void settled.catch(()=>{});
   const channel=new LspClient(child.stdin,child.stdout);
   let refuse!:()=>void;const cancelled=new Promise<never>((_,reject)=>{refuse=()=>reject(lspFailure());});void cancelled.catch(()=>{});
   const cancel=()=>{refuse();channel.close();stop();};signal.addEventListener('abort',cancel,{once:true});const timer=setTimeout(()=>{seen.timedOut=true;cancel();},limit);
   try{try{
    if(signal.aborted)cancel();
    const result=await queryLsp(channel,input.query,input.sources.find(s=>s.path===input.query.path)!.text,input.sources);answered=true;
    await Promise.race([settled,cancelled]);if(signal.aborted)throw lspFailure();
    const paths=new Set(input.sources.map(s=>s.path));
    const mapped=['rename','formatting','code_actions'].includes(input.query.action)?editResult(input.query.action,result,input.query.path,paths):languageResult(result,paths);if(Buffer.byteLength(JSON.stringify(mapped))>256<<10)throw lspFailure();
    return {result:mapped,scope:{files:input.sources.map(s=>s.path),language:languageOf(input.query.path),configuration:'synthetic source-only project; executable project configuration and external dependencies excluded',positions:'zero-based UTF-16'}};
   }finally{
    clearTimeout(timer);signal.removeEventListener('abort',cancel);channel.close();stop();
    let cleanupTimer:ReturnType<typeof setTimeout>|undefined;
    const closed=await Promise.race([settled.then(()=>true,()=>true),new Promise<false>(resolve=>{cleanupTimer=setTimeout(()=>resolve(false),3000);})]);
    clearTimeout(cleanupTimer);
    if(!closed){
     // A forced owner exit cannot attest native cleanup. Refuse future admission
     // and close only this child's channels, including its liveness descriptor.
     uncertain=true;child.kill('SIGKILL');for(const stream of child.stdio)stream?.destroy();
     throw lspFailure();
    }
    cleaned=true;
   }
   }catch(error){
    // Only a settled native session that failed on its own before it completed (its
    // answer validated, `shutdown` acknowledged and `exit` sent) is a language failure:
    // the host's limit, or the controller ending or breaking its pipes. The owner exits
    // 0 whenever its worker was reaped and cleaned (the language server died, was
    // killed, ran to the sandbox's deadline or never started; the server's status is
    // no error of its), and 78 with no admission or state code when it failed itself.
    // A completed session, an abort, an uncertain cleanup and anything the host's
    // validators refused stay refusals.
    if(cleaned&&!signal.aborted&&!answered&&(seen.timedOut||channel.endedRemotely&&(seen.exit===0||seen.exit===78&&nativeFailure(child,78).kind==='REFUSED')))throw languageFailure();
    throw error;
   }
   };
   if(!persistence||!['symbols','symbols_batch','definition','references','workspace_symbols','incoming_calls','outgoing_calls'].includes(input.query.action))return await compute();
   const saved=await queryWithCache(persistence.cache,persistence.namespace,input,signal,compute,authority);if(signal.aborted)throw lspFailure();
   return {...saved.value,cache:saved.cache};
  }finally{busy=false;}
 };
}
