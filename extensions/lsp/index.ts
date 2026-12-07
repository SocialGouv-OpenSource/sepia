import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {Type} from 'typebox';
import {strictCall,strictWorker} from '../shared/strict-control.ts';
import {readPolicy} from '../shared/read-policy.ts';
import {SourceIndex} from './source-index.ts';
import {tr} from '../shared/words.ts';
import {holdSessionsToTheVerifiedStore} from '../shared/verified-store.ts';
/** Only locations of projected sources are rebased; standard-library labels stay intact. */
export function projectLocations(value:unknown,base:string,paths:ReadonlySet<string>,depth=0):unknown {
 if(depth>32)throw new Error('SEPIA_LSP_REFUSED');
 if(Array.isArray(value))return value.map(v=>projectLocations(v,base,paths,depth+1));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>{
  const rebase=(p:unknown)=>typeof p==='string'&&paths.has(p)?(base?base+'/':'')+p:p;
  return [k,k==='uri'||k==='targetUri'?rebase(v):k==='files'&&Array.isArray(v)?v.map(rebase):projectLocations(v,base,paths,depth+1)];
 }));
 return value;
}
export default function(pi:ExtensionAPI){
 holdSessionsToTheVerifiedStore(pi);
 const index=new SourceIndex('/project');pi.on('session_shutdown',async()=>{index.close();});
 pi.registerTool({name:'lsp',label:tr("lsp.label"),description:tr("lsp.description"),
  parameters:Type.Object({action:Type.Union(['files','definition','references','hover','symbols','workspace_symbols','diagnostics'].map(v=>Type.Literal(v))),path:Type.Optional(Type.String()),query:Type.Optional(Type.String({maxLength:200})),cursor:Type.Optional(Type.String()),include:Type.Optional(Type.Array(Type.String(),{maxItems:64})),line:Type.Optional(Type.Integer({minimum:0})),character:Type.Optional(Type.Integer({minimum:0}))}),
  annotations:{readOnlyHint:true,openWorldHint:false},
  async execute(_id,params,signal,_update,ctx){
   try{
    if(!strictWorker()||ctx.cwd!=='/project')throw new Error('SEPIA_LSP_REFUSED');
    // Refresh policy at each authorization, including after an asynchronous yield.
    const allowed=(file:string)=>readPolicy(ctx)(file);
    if(params.action==='files'){
     const result=await index.files({path:params.path,query:params.query,cursor:params.cursor},allowed,signal);
     return {content:[{type:'text',text:JSON.stringify(result)}],details:{action:params.action,files:result.files.length}};
    }
    if(!params.path||params.cursor)throw new Error('SEPIA_LSP_REFUSED');
    const snapshot=index.snapshot(params.path,allowed,{include:params.include,signal});
    const query={action:params.action,path:snapshot.path,...(params.line===undefined?{}:{line:params.line}),...(params.character===undefined?{}:{character:params.character}),...(params.query===undefined?{}:{query:params.query})};
    const result=await strictCall('language',{request:{query,sources:snapshot.sources,...(snapshot.module===undefined?{}:{module:snapshot.module})}},'/run/model.sock',{signal,requestBytes:2<<20});
    snapshot.verify(allowed);if(signal?.aborted)throw new Error('SEPIA_LSP_REFUSED');
    const mapped=projectLocations(result,snapshot.base,new Set(snapshot.sources.map(s=>s.path)));
    return {content:[{type:'text',text:JSON.stringify({...mapped as object,projection:{files:snapshot.sources.map(s=>(snapshot.base?snapshot.base+'/':'')+s.path),language:snapshot.language,coverage:snapshot.coverage,unresolved:snapshot.unresolved},omitted:snapshot.omitted})}],details:{action:params.action,files:snapshot.sources.length}};
   }catch{return {content:[{type:'text',text:tr("lsp.refused")}],isError:true,details:{action:params.action,files:0}};}
  }
 });
}
