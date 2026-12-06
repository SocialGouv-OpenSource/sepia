/** Host-only service: fixed executable/limits, source bytes instead of host paths. */
import { spawnNativeSession } from './native-session.ts';
import { actions, LspClient, queryLsp, lspFailure, type LspQuery } from './lsp-client.ts';
type Source={path:string;text:string};
export type LanguageInput={query:LspQuery;sources:Source[]};
const object=(v:any)=>v&&typeof v==='object'&&!Array.isArray(v);
export function languageInput(value:unknown):LanguageInput {
 const v=value as any;
 if(!object(v)||Object.keys(v).sort().join(',')!=='query,sources'||!object(v.query)||Object.keys(v.query).some(k=>!['action','path','line','character'].includes(k))||!Object.hasOwn(actions,v.query.action)||!Array.isArray(v.sources)||v.sources.length<1||v.sources.length>256)throw lspFailure();
 const paths=new Set<string>();let bytes=0;
 for(const source of v.sources){
  if(!object(source)||Object.keys(source).sort().join(',')!=='path,text'||typeof source.path!=='string'||source.path.length>512||!source.path||/[\\\x00-\x1f\x7f]/.test(source.path)||source.path.split('/').length>24||source.path.split('/').some((p:string)=>!p||p.startsWith('.')||p==='node_modules')||! /\.(?:[cm]?[jt]s|[jt]sx)$/.test(source.path)||paths.has(source.path)||typeof source.text!=='string'||Buffer.byteLength(source.text)>256<<10)throw lspFailure();
  paths.add(source.path);bytes+=Buffer.byteLength(source.text)+Buffer.byteLength(source.path);if(bytes>1<<20)throw lspFailure();
 }
 const target=v.sources.find((s:Source)=>s.path===v.query.path);if(!target)throw lspFailure();
 if(v.query.action!=='symbols'&&v.query.action!=='diagnostics'){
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
   throw lspFailure();
  }catch{throw lspFailure();}}
  return [k,languageResult(v,paths,depth+1)];
 }));
 return value;
}
export function languageService(owner:{program:string;cgroup:string}){
 const native={...owner};let busy=false;
 return async (value:unknown,signal:AbortSignal):Promise<unknown>=>{
  const input=languageInput(value);if(busy||signal.aborted)throw lspFailure();busy=true;
  try{
   const child=spawnNativeSession(native.program,Buffer.from(JSON.stringify({Version:1,Operation:'language',Cgroup:native.cgroup,Sources:input.sources,LimitMS:30000})));
   child.stderr.resume();const stop=()=>child.kill('SIGTERM');
   const settled=new Promise<void>((resolve,reject)=>{child.once('error',()=>{});child.once('close',(code)=>code===0?resolve():reject(lspFailure()));});void settled.catch(()=>{});
   const channel=new LspClient(child.stdin,child.stdout);
   const cancel=()=>{channel.close();stop();};signal.addEventListener('abort',cancel,{once:true});const timer=setTimeout(cancel,30000);
   try{
    if(signal.aborted)cancel();
    const result=await queryLsp(channel,input.query,input.sources.find(s=>s.path===input.query.path)!.text);
    await settled;if(signal.aborted)throw lspFailure();
    const mapped=languageResult(result,new Set(input.sources.map(s=>s.path)));if(Buffer.byteLength(JSON.stringify(mapped))>256<<10)throw lspFailure();
    return {result:mapped,scope:{files:input.sources.map(s=>s.path),configuration:'synthetic source-only TypeScript/JavaScript project; project configuration and dependencies excluded',positions:'zero-based UTF-16'}};
   }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);channel.close();stop();await settled.catch(()=>{});}
  }finally{busy=false;}
 };
}
