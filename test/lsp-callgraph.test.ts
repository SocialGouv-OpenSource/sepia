import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SourceIndex} from '../extensions/lsp/source-index.ts';
import {MonorepoIndex,type LanguageQuery} from '../extensions/lsp/monorepo-index.ts';
import {CallGraph} from '../extensions/lsp/call-graph.ts';
const range={start:{line:0,character:16},end:{line:0,character:20}};
const item=(uri:string)=>({uri,name:'leaf',kind:12,range,selectionRange:range});
function fixture(){const root=mkdtempSync(join(tmpdir(),'sepia-call-graph-'));let revision='one';const source=new SourceIndex(root),catalog=new MonorepoIndex(source,()=>revision),graph=new CallGraph(source,catalog);
 const write=(name:string,text='export function leaf() {return 1;}')=>writeFileSync(join(root,name),text);
 const query:LanguageQuery=async input=>({result:input.query.action==='symbols_batch'?input.query.targets!.map(uri=>({uri,symbols:[item(uri)]})):input.query.action==='definition'?[{uri:'core.ts',range}]:{items:[{item:item(input.query.path),calls:input.sources.filter(s=>s.path!==input.query.path).map(s=>({[input.query.action==='incoming_calls'?'from':'to']:item(s.path),fromRanges:[range]}))}]}});
 const refresh=async()=>{let p=await catalog.refresh(undefined,()=>true,query);while(p.cursor)p=await catalog.refresh(p.cursor,()=>true,query);return p;};
 return {root,source,catalog,graph,write,query,refresh,revoke:()=>{revision='two';},close:()=>{catalog.close();source.close();rmSync(root,{recursive:true,force:true});}};
}
it('call graph discovers reverse callers across the catalog with bounded generation pages',async()=>{
 const f=fixture();try{f.write('core.ts');for(let i=0;i<35;i++)f.write(`caller${i}.ts`,"import {leaf} from './core'; export function root(){return leaf();}");f.write('unrelated.ts');await f.refresh();let largest=0;
  const query:LanguageQuery=input=>{largest=Math.max(largest,input.sources.length);return f.query(input);};
  const first=await f.graph.neighbors('incoming_calls','core.ts',0,16,0,()=>true,query);assert.equal(first.candidates,35);assert.equal(first.next,16);assert.equal(first.items[0].calls.length,16);
  const second=await f.graph.neighbors('incoming_calls','core.ts',0,16,16,()=>true,query,undefined,first.generation);assert.equal(second.next,32);
  const last=await f.graph.neighbors('incoming_calls','core.ts',0,16,32,()=>true,query,undefined,first.generation);assert.equal(last.next,null);assert.equal(last.items[0].calls.length,3);assert.ok(largest<=17);
  const callers=[...first.items[0].calls,...second.items[0].calls,...last.items[0].calls].map(c=>c.from.uri);assert.equal(new Set(callers).size,35);assert.ok(!callers.includes('unrelated.ts'));
  await assert.rejects(f.graph.neighbors('incoming_calls','core.ts',0,16,16,()=>true,query));await f.refresh();await assert.rejects(f.graph.neighbors('incoming_calls','core.ts',0,16,16,()=>true,query,undefined,first.generation));
 }finally{f.close();}
});
it('call graph walks declaration candidates and rejects stale or revoked edges',async()=>{
 const f=fixture();try{f.write('core.ts');f.write('caller.ts',"import {leaf} from './core'; export function root(){return leaf();}");await f.refresh();
  const first=await f.graph.page(0,()=>true,f.query);assert.equal(first.total,2);assert.equal(first.next,1);assert.ok('selected' in first&&first.selected);
  const last=await f.graph.page(1,()=>true,f.query,undefined,first.generation);assert.equal(last.next,null);
  await assert.rejects(f.graph.neighbors('outgoing_calls','core.ts',0,16,0,p=>!p.endsWith('caller.ts'),f.query));
  await assert.rejects(f.graph.neighbors('outgoing_calls','core.ts',0,16,0,()=>true,async input=>{f.write('core.ts','changed');return f.query(input);}));await f.refresh();
  await assert.rejects(f.graph.neighbors('outgoing_calls','core.ts',0,0,0,()=>true,async input=>{f.revoke();return f.query(input);}));
 }finally{f.close();}
});
it('call graph refuses malformed answers, cancellation and closed catalogs',async()=>{
 const f=fixture();try{f.write('core.ts');await f.refresh();
  await assert.rejects(f.graph.neighbors('outgoing_calls','core.ts',0,16,0,()=>true,async()=>({result:{items:[{item:{...item('core.ts'),data:'opaque'},calls:[]}]}})));
  await assert.rejects(f.graph.neighbors('outgoing_calls','core.ts',0,16,0,()=>true,async()=>({result:{items:[],unexpected:true}})));
  const abort=new AbortController();await assert.rejects(f.graph.neighbors('outgoing_calls','core.ts',0,16,0,()=>true,async input=>{abort.abort();return f.query(input);},abort.signal));
  f.catalog.close();await assert.rejects(f.graph.page(0,()=>true,f.query));
 }finally{f.close();}
});

it('call graph skips noncallable Go values instead of asking the server for a false function',async()=>{
 const f=fixture();try{f.write('value.go','package sample\nconst Answer = 42\n');let followups=0;
  const query:LanguageQuery=async input=>{if(input.query.action==='symbols_batch')return {result:input.query.targets!.map(uri=>({uri,symbols:[{...item(uri),kind:14}]}))};followups++;throw new Error('Go selected declaration is not a function');};
  await f.catalog.refresh(undefined,()=>true,query);const page=await f.graph.page(0,()=>true,query);assert.deepEqual(page.items,[]);assert.equal(page.next,null);assert.equal(followups,0);
 }finally{f.close();}
});

it('call graph rejects an explicit stale generation even on its first page',async()=>{
 const f=fixture();try{f.write('core.ts');const old=await f.refresh();await f.refresh();await assert.rejects(f.graph.page(0,()=>true,f.query,undefined,old.generation));}finally{f.close();}
});
it('call graph says an omitted root is not indexed and marks its answers partial',async()=>{
 const f=fixture();try{f.write('core.ts');f.write('caller.ts',"import {leaf} from './core'; export function root(){return leaf();}");f.write('huge.ts','export function leaf() {return "'+'x'.repeat(300<<10)+'";}');
  const done=await f.refresh();assert.equal(done.omitted,1);
  for(const action of ['incoming_calls','outgoing_calls'] as const){
   const answer:any=await f.graph.neighbors(action,'huge.ts',0,16,0,()=>true,async()=>{throw new Error('no native query for an omitted root');});
   assert.deepEqual(answer.notIndexed,{path:'huge.ts',reason:'projection-too-large'});assert.deepEqual(answer.items,[]);assert.equal(answer.omitted,1);
  }
  const edges:any=await f.graph.neighbors('incoming_calls','core.ts',0,16,0,()=>true,f.query);assert.equal(edges.omitted,1);assert.equal(edges.partial,true);assert.match(edges.coverage,/^partial catalog: 1 /);
  const page:any=await f.graph.page(0,()=>true,f.query);assert.equal(page.omitted,1);assert.equal(page.partial,true);
 }finally{f.close();}
});
it('call graph refuses its answer when a refresh publishes a new generation during the native query',async()=>{
 const f=fixture();try{f.write('core.ts');f.write('caller.ts',"import {leaf} from './core'; export function root(){return leaf();}");await f.refresh();
  const racing:LanguageQuery=async input=>{if(input.query.action==='outgoing_calls')await f.refresh();return f.query(input);};
  await assert.rejects(f.graph.neighbors('outgoing_calls','caller.ts',0,16,0,()=>true,racing),/SEPIA_LSP_REFUSED/);
  const settled:any=await f.graph.neighbors('outgoing_calls','caller.ts',0,16,0,()=>true,f.query);assert.equal(settled.items.length,1);
 }finally{f.close();}
});
it('call graph membership refuses an omitted root',async()=>{
 const f=fixture();try{f.write('core.ts');f.write('huge.ts','export function leaf() {return "'+'x'.repeat(300<<10)+'";}');await f.refresh();
  assert.equal(typeof await f.catalog.verify('core.ts',()=>true),'number');
  await assert.rejects(f.catalog.verify('huge.ts',()=>true),/SEPIA_LSP_REFUSED/);await assert.rejects(f.catalog.verify('absent.ts',()=>true),/SEPIA_LSP_REFUSED/);
 }finally{f.close();}
});
