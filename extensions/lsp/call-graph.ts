import {languageOf} from './languages.ts';
/** Paginated adjacency over the complete authorized semantic catalog. Every edge
 * comes from a native LSP answer in a bounded projection, not from import text. */
import type {SourceIndex,Policy} from './source-index.ts';
import type {MonorepoIndex,LanguageQuery} from './monorepo-index.ts';
import {validHierarchyResult,type HierarchyAction} from './hierarchy.ts';
const fail=()=>new Error('SEPIA_LSP_REFUSED');
export class CallGraph {
 readonly source:SourceIndex;readonly catalog:MonorepoIndex;
 constructor(source:SourceIndex,catalog:MonorepoIndex){this.source=source;this.catalog=catalog;}
 async neighbors(action:HierarchyAction,path:string,line:number,character:number,offset:number,allowed:Policy,query:LanguageQuery,signal?:AbortSignal,expectedGeneration?:number){
  if(!Number.isSafeInteger(offset)||offset<0||offset>0&&expectedGeneration===undefined)throw fail();
  // A root the catalog left out says so, instead of an empty answer as if it had no calls.
  const skipped=await this.catalog.notIndexed(path,allowed,signal,expectedGeneration);
  if(skipped)return {items:[],next:null,candidates:0,...skipped,coverage:'this file is not indexed: the catalog left it out (see notIndexed.reason)'};
  const generation=await this.catalog.verify(path,allowed,signal,expectedGeneration);
  const candidates=action==='incoming_calls'?await this.catalog.candidateFiles(path,line,character,allowed,query,signal):[];
  if(offset>candidates.length)throw fail();const page=candidates.slice(offset,offset+16);
  const snapshot=this.source.snapshot(path,allowed,{include:page,signal});
  const answer=await query({query:{action,path:snapshot.path,line,character},sources:snapshot.sources,...(snapshot.module?{module:snapshot.module}:{}),...(snapshot.typescriptPaths?{typescriptPaths:snapshot.typescriptPaths}:{})},signal);
  snapshot.verify(allowed);if(!validHierarchyResult(answer?.result,action))throw fail();
  const paths=new Set(snapshot.sources.map(s=>s.path));
  const mapped=(item:any)=>({...item,uri:paths.has(item.uri)?(snapshot.base?snapshot.base+'/':'')+item.uri:item.uri});
  const key=action==='incoming_calls'?'from':'to';
  const items=answer.result.items.map((entry:any)=>({item:mapped(entry.item),calls:entry.calls.map((call:any)=>({[key]:mapped(call[key]),fromRanges:call.fromRanges}))}));
  if(!validHierarchyResult({items},action))throw fail();await this.catalog.verify(path,allowed,signal,generation);
  const partial=this.catalog.omissions();
  return {items,next:offset+page.length<candidates.length?offset+page.length:null,candidates:candidates.length,generation,omitted:partial.omitted,partial:partial.partial,coverage:(partial.omitted?`partial catalog: ${partial.omitted} roots or folders omitted and not indexed; `:'')+'native call edges in local dependency shards; deduplicate repeated edges across pages; external packages and compiler aliases excluded'};
 }
 /** Walk callable declaration candidates, including TS/Python variables for callable values. Go values do not
  * implement gopls call-hierarchy preparation and are excluded before dispatch.
  * One page resolves at most one symbol; an empty page can still have a next offset. */
 async page(offset:number,allowed:Policy,query:LanguageQuery,signal?:AbortSignal,expectedGeneration?:number){
  const page=await this.catalog.search('',offset,allowed,signal,expectedGeneration);
  const at=page.symbols.findIndex(s=>[6,9,12].includes(s.kind)||languageOf(s.uri)!=='go'&&[5,13,14].includes(s.kind));
  if(at<0)return {items:[],next:page.next,total:page.total,generation:page.generation,omitted:page.omitted,partial:page.partial,coverage:(page.omitted?`partial catalog: ${page.omitted} roots or folders omitted and not indexed; `:'')+'callable declaration candidates reported by native servers'};
  const symbol=page.symbols[at]!,position=(symbol.range as any)?.start;
  if(!Number.isSafeInteger(position?.line)||position.line<0||!Number.isSafeInteger(position?.character)||position.character<0)throw fail();
  const result=await this.neighbors('outgoing_calls',symbol.uri,position.line,position.character,0,allowed,query,signal,page.generation);
  const next=offset+at+1;
  return {...result,selected:{path:symbol.uri,line:position.line,character:position.character},next:next<page.total?next:null,total:page.total};
 }
}
