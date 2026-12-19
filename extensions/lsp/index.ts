import {CatalogResume} from './catalog-resume.ts';
import {CallGraph} from './call-graph.ts';
import {runtimeHarness} from '../shared/harness.ts';
import {getAgentDir,type ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {Type} from 'typebox';
import {strictCall,strictWorker} from '../shared/strict-control.ts';
import {readPolicy,readPolicyRevision} from '../shared/read-policy.ts';
import {EditProposals} from './edit-proposals.ts';
import {MonorepoIndex} from './monorepo-index.ts';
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
 if(!runtimeHarness(getAgentDir()).languageTools)return;
 let context:Parameters<typeof readPolicyRevision>[0];
 const index=new SourceIndex('/project'),catalogSource=new SourceIndex('/project'),catalog=new MonorepoIndex(catalogSource,()=>readPolicyRevision(context)),edits=new EditProposals(index,catalog,()=>readPolicyRevision(context)),graph=new CallGraph(index,catalog);const resume=new CatalogResume(catalog,(request,signal)=>strictCall('language',{request},'/run/model.sock',{signal,requestBytes:2<<20}),()=>readPolicy(context),()=>readPolicyRevision(context));pi.on('session_shutdown',async()=>{resume.close();edits.close();catalog.close();catalogSource.close();index.close();});
 pi.registerTool({name:'lsp_apply',label:tr("lsp.applyLabel"),description:tr("lsp.applyDescription"),parameters:Type.Object({proposal:Type.String()}),annotations:{readOnlyHint:false,openWorldHint:false},
  async execute(_id,params,signal,_update,ctx){
   try{if(!strictWorker()||ctx.cwd!=='/project')throw new Error('SEPIA_LSP_REFUSED');context=ctx;const allowed=readPolicy(ctx);
    const result=await edits.apply(params.proposal,allowed,(name,args)=>ctx.executeTool(name,args,{signal}),signal);
    return {content:[{type:'text',text:JSON.stringify(result)}],isError:!result.complete,details:{action:'apply',files:result.completed.length}};
   }catch{return {content:[{type:'text',text:tr("lsp.refused")}],isError:true,details:{action:'apply',files:0}};}
  }
 });
 pi.registerTool({name:'lsp',label:tr("lsp.label"),description:tr("lsp.description"),
  parameters:Type.Object({action:Type.Union(['call_graph','indexed_incoming_calls','indexed_outgoing_calls','incoming_calls','outgoing_calls','rename','formatting','code_actions','preview','index','indexed_symbols','indexed_references','files','definition','references','hover','symbols','workspace_symbols','diagnostics'].map(v=>Type.Literal(v))),path:Type.Optional(Type.String()),newName:Type.Optional(Type.String({maxLength:128})),offset:Type.Optional(Type.Integer({minimum:0})),generation:Type.Optional(Type.Integer({minimum:0})),query:Type.Optional(Type.String({maxLength:200})),cursor:Type.Optional(Type.String()),proposal:Type.Optional(Type.String({maxLength:64})),include:Type.Optional(Type.Array(Type.String(),{maxItems:64})),line:Type.Optional(Type.Integer({minimum:0})),character:Type.Optional(Type.Integer({minimum:0}))}),
  annotations:{readOnlyHint:true,openWorldHint:false},
  async execute(_id,params,signal,_update,ctx){
   try{
    if(!strictWorker()||ctx.cwd!=='/project')throw new Error('SEPIA_LSP_REFUSED');
    // Cache within a synchronous phase. Catalog operations pin and refresh the
    // policy revision at publication; direct calls refresh again after awaiting.
    context=ctx;let policy=readPolicy(ctx);const allowed=(file:string)=>policy(file);
    const languageQuery=(request:any,signal?:AbortSignal)=>strictCall('language',{request},'/run/model.sock',{signal,requestBytes:2<<20});
    if(['call_graph','indexed_incoming_calls','indexed_outgoing_calls'].includes(params.action)){
     const result=params.action==='call_graph'?await graph.page(params.offset??0,allowed,languageQuery,signal,params.generation):await graph.neighbors(params.action==='indexed_incoming_calls'?'incoming_calls':'outgoing_calls',params.path??'',params.line!,params.character!,params.offset??0,allowed,languageQuery,signal,params.generation);
     return {content:[{type:'text',text:JSON.stringify(result)}],details:{action:params.action,files:0}};
    }
    if(['rename','formatting','code_actions'].includes(params.action)){
     const result=await edits.prepare(params.action as 'rename'|'formatting'|'code_actions',params,allowed,languageQuery,signal);
     return {content:[{type:'text',text:JSON.stringify(result)}],details:{action:params.action,files:0}};
    }
    if(params.action==='preview'){
     // Read-only view of a live proposal under the live read policy; the handle,
     // its expiry and its store slot are left as they are.
     if(!params.proposal)throw new Error('SEPIA_LSP_REFUSED');
     const result=edits.preview(params.proposal,allowed,signal);
     return {content:[{type:'text',text:JSON.stringify(result)}],details:{action:params.action,files:result.files.length}};
    }
    if(['index','indexed_symbols','indexed_references'].includes(params.action)){
     const result=params.action==='index'?await resume.refresh(params.cursor,allowed,languageQuery,signal):params.action==='indexed_symbols'?await catalog.search(params.query??'',params.offset??0,allowed,signal,params.generation):await catalog.references(params.path??'',params.line!,params.character!,params.offset??0,allowed,languageQuery,signal,params.generation);
     return {content:[{type:'text',text:JSON.stringify(result)}],details:{action:params.action,files:0}};
    }
    if(params.action==='files'){
     const result=await index.files({path:params.path,query:params.query,cursor:params.cursor},allowed,signal);
     policy=readPolicy(ctx);if(result.files.some(file=>!allowed('/project/'+file)))throw new Error('SEPIA_LSP_REFUSED');
     return {content:[{type:'text',text:JSON.stringify(result)}],details:{action:params.action,files:result.files.length}};
    }
    if(!params.path||params.cursor)throw new Error('SEPIA_LSP_REFUSED');
    const snapshot=index.snapshot(params.path,allowed,{include:params.include,signal});
    const query={action:params.action,path:snapshot.path,...(params.line===undefined?{}:{line:params.line}),...(params.character===undefined?{}:{character:params.character}),...(params.query===undefined?{}:{query:params.query})};
    const result=await strictCall('language',{request:{query,sources:snapshot.sources,...(snapshot.module===undefined?{}:{module:snapshot.module}),...(snapshot.typescriptPaths===undefined?{}:{typescriptPaths:snapshot.typescriptPaths})}},'/run/model.sock',{signal,requestBytes:2<<20});
    policy=readPolicy(ctx);snapshot.verify(allowed);if(signal?.aborted)throw new Error('SEPIA_LSP_REFUSED');
    const mapped=projectLocations(result,snapshot.base,new Set(snapshot.sources.map(s=>s.path)));
    return {content:[{type:'text',text:JSON.stringify({...mapped as object,projection:{files:snapshot.sources.map(s=>(snapshot.base?snapshot.base+'/':'')+s.path),language:snapshot.language,coverage:snapshot.coverage,unresolved:snapshot.unresolved,...(snapshot.aliases?{aliases:snapshot.aliases}:{})},omitted:snapshot.omitted})}],details:{action:params.action,files:snapshot.sources.length}};
   }catch{return {content:[{type:'text',text:tr("lsp.refused")}],isError:true,details:{action:params.action,files:0}};}
  }
 });
}
