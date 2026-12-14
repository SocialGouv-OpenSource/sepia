import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,unlinkSync,utimesSync,chmodSync,symlinkSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {leased,LEASES} from './fixtures/lease-holder.ts';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SourceIndex,ProjectionOmitted,Unreadable,sourceRevision,directoryRevision} from '../extensions/lsp/source-index.ts';
import {MonorepoIndex,type LanguageQuery} from '../extensions/lsp/monorepo-index.ts';
import {languageInput} from '../supervisor/language-service.ts';
function fixture(){const root=mkdtempSync(join(tmpdir(),'sepia-semantic-'));const source=new SourceIndex(root),index=new MonorepoIndex(source);let calls=0;
 const query:LanguageQuery=async input=>{languageInput(input);calls++;return {result:input.query.targets!.map(uri=>({uri,symbols:[{name:'answer',kind:13,range:{start:{line:0,character:0},end:{line:0,character:1}},selectionRange:{start:{line:0,character:0},end:{line:0,character:1}}}]}))};};
 return {root,source,index,query,calls:()=>calls,write:(p:string,text='export const answer=1;')=>{mkdirSync(join(root,p,'..'),{recursive:true});writeFileSync(join(root,p),text);},close:()=>{index.close();source.close();rmSync(root,{recursive:true,force:true});}};
}
async function refresh(f:ReturnType<typeof fixture>,allowed=(p:string)=>true){let page=await f.index.refresh(undefined,allowed,f.query);while(page.cursor)page=await f.index.refresh(page.cursor,allowed,f.query);return page;}
it('semantic index batches roots, reuses unchanged symbols and refreshes changed dependents',async()=>{
 const f=fixture();try{
  for(let i=0;i<70;i++)f.write(`src/${i}.ts`);f.write('a.ts',"import './value';");f.write('value.ts');
  let page=await refresh(f);assert.equal(page.files,72);assert.equal(page.indexed,72);assert.equal(f.calls(),3);
  page=await refresh(f);assert.equal(page.reused,72);assert.equal(page.indexed,0);assert.equal(f.calls(),3);
  f.write('value.ts','export const answer=123;');await assert.rejects(f.index.search('',0,()=>true));page=await refresh(f);assert.equal(page.indexed,2);assert.equal(page.reused,70);
  assert.deepEqual(await f.index.dependents('value.ts',()=>true),['a.ts']);assert.equal((await f.index.search('answer',0,()=>true)).total,72);
 }finally{f.close();}
});
it('semantic index re-resolves new imports and drops deleted or revoked files',async()=>{
 const f=fixture();try{
  f.write('a.ts',"import './missing';");await refresh(f);f.write('missing.ts');let page=await refresh(f);assert.equal(page.indexed,2);assert.deepEqual(await f.index.dependents('missing.ts',()=>true),['a.ts']);
  await assert.rejects(f.index.search('',0,p=>!p.endsWith('missing.ts')));
  page=await refresh(f,p=>!p.endsWith('missing.ts'));assert.equal(page.files,1);assert.equal(page.indexed,1);
  unlinkSync(join(f.root,'missing.ts'));page=await refresh(f);assert.equal(page.files,1);
 }finally{f.close();}
});
it('semantic generation refuses partial refresh, concurrent mutation, stale paths and shutdown',async()=>{
 const f=fixture();try{
  for(let i=0;i<40;i++)f.write(`${i}.ts`);const first=await f.index.refresh(undefined,()=>true,f.query);assert.equal(first.complete,false);await assert.rejects(f.index.search('',0,()=>true));
  f.write('new.ts');await assert.rejects(f.index.refresh(first.cursor!,()=>true,f.query));
  await refresh(f);f.write('0.ts','export const changed=2;');await assert.rejects(f.index.search('',0,()=>true));await refresh(f);f.write('another.ts');utimesSync(f.root,new Date(),new Date(Date.now()+1000));await assert.rejects(f.index.search('',0,()=>true));
  await assert.rejects(async()=>{let page=await f.index.refresh(undefined,()=>true,async input=>{f.write(input.query.path,'changed');return f.query(input);});while(page.cursor)page=await f.index.refresh(page.cursor,()=>true,async input=>{f.write(input.query.path,'changed');return f.query(input);});});
  f.index.close();await assert.rejects(f.index.refresh(undefined,()=>true,f.query));
 }finally{f.close();}
});
it('reverse dependency candidates are confirmed by real query results with source scope',async()=>{
 const f=fixture();try{
  f.write('value.ts');f.write('consumer.ts',"import './value';");f.write('unrelated.ts');await refresh(f);
  let seen:string[]=[];const result=await f.index.references('value.ts',0,0,0,()=>true,async input=>{languageInput(input);seen=input.sources.map(s=>s.path);return {result:[{uri:input.query.action==='definition'?'value.ts':'consumer.ts',range:{start:{line:0,character:0},end:{line:0,character:1}}}]};});
  assert.deepEqual(seen,['value.ts','consumer.ts']);assert.equal(result.candidates,1);assert.equal(result.result.length,1);assert.equal(result.next,null);
 }finally{f.close();}
});
it('batch symbol requests reject unprojected targets and excessive batches',()=>{
 const source={path:'a.ts',text:'export const answer=1;'};
 for(const targets of [[],['../x.ts'],Array(33).fill('a.ts'),['a.ts','a.ts']])assert.throws(()=>languageInput({query:{action:'symbols_batch',path:'a.ts',targets},sources:[source]}));
 assert.throws(()=>languageInput({query:{action:'symbols',path:'a.ts',targets:['a.ts']},sources:[source]}));
});
it('semantic refresh failure preserves a still-current published catalog',async()=>{
 const f=fixture();try{f.write('a.ts');await refresh(f);await assert.rejects(f.index.refresh('unknown',()=>true,f.query));assert.equal((await f.index.search('',0,()=>true)).total,1);}finally{f.close();}
});
it('semantic query checks each shared dependency once per generation validation',async()=>{
 const f=fixture();try{for(let i=0;i<100;i++)f.write(`${i}.ts`,"import './shared';");f.write('shared.ts');await refresh(f);let checks=0;
  await f.index.search('',0,p=>{if(p.endsWith('shared.ts'))checks++;return true;});assert.ok(checks<=2,`shared dependency was checked ${checks} times`);
 }finally{f.close();}
});
it('semantic no-op refresh does not reread unchanged source bytes',async()=>{
 const {default:fs}=await import('node:fs');const {syncBuiltinESMExports}=await import('node:module');const f=fixture();try{f.write('a.ts');await refresh(f);const original=fs.readSync;let reads=0;
  try{fs.readSync=((...args:any[])=>{reads++;return (original as any)(...args);}) as typeof fs.readSync;syncBuiltinESMExports();await refresh(f);assert.equal(reads,0);}finally{fs.readSync=original;syncBuiltinESMExports();}
 }finally{f.close();}
});
it('semantic references resolves the definition then batches reverse candidates',async()=>{
 const f=fixture();try{f.write('value.ts');for(let i=0;i<20;i++)f.write(`${i}.ts`,"import './value';");await refresh(f);let calls=0;
  const result=await f.index.references('value.ts',0,0,0,()=>true,async input=>{calls++;languageInput(input);return {result:[]};});assert.equal(calls,2);assert.equal(result.next,16);
 }finally{f.close();}
});
it('semantic no-op refresh yields to cancellation before publication',async()=>{
 const f=fixture();try{for(let i=0;i<70;i++)f.write(`${i}.ts`);await refresh(f);const first=await f.index.refresh(undefined,()=>true,f.query);const abort=new AbortController();setImmediate(()=>abort.abort());await assert.rejects(f.index.refresh(first.cursor!,()=>true,f.query,abort.signal));}finally{f.close();}
});

it('semantic references selected at an imported use include sibling callers',async()=>{
 const f=fixture();try{f.write('value.ts');f.write('first.ts',"import './value';");f.write('second.ts',"import './value';");await refresh(f);let projected:string[]=[];
  await f.index.references('first.ts',0,0,0,()=>true,async input=>{if(input.query.action==='definition')return {result:[{uri:'value.ts',range:{start:{line:0,character:0},end:{line:0,character:1}}}]};projected=input.sources.map(s=>s.path);return {result:[]};});assert.ok(projected.includes('second.ts'));
 }finally{f.close();}
});
it('semantic index scales to twenty thousand sources and paginates cached symbols', {timeout:60000},async()=>{
 const f=fixture();try{for(let i=0;i<20000;i++)f.write(`src/${i}.ts`);let p=await refresh(f);assert.equal(p.files,20000);assert.equal(f.calls(),625);
  const first=await f.index.search('answer',0,()=>true);assert.equal(first.total,20000);assert.equal(first.symbols.length,200);assert.equal(first.next,200);
  const second=await f.index.search('answer',200,()=>true,undefined,first.generation);assert.equal(second.symbols.length,200);assert.equal(new Set([...first.symbols,...second.symbols].map(s=>s.uri)).size,400);
  const before=f.calls();p=await refresh(f);assert.equal(p.reused,20000);assert.equal(f.calls(),before);await assert.rejects(f.index.search('answer',200,()=>true,undefined,first.generation));
  f.write('src/100.ts','export const answer=2;');p=await refresh(f);assert.equal(p.indexed,1);assert.equal(p.reused,19999);
 }finally{f.close();}
});
it('semantic policy generations reject newly changed permissions during a query',async()=>{
 const f=fixture();let policy='one';const index=new MonorepoIndex(f.source,()=>policy);try{f.write('a.ts');await index.refresh(undefined,()=>true,f.query);policy='two';await assert.rejects(index.search('',0,()=>true));}finally{index.close();f.close();}
});

it('semantic new source reads only its bytes and resolves missing nested import targets',async()=>{
 const {default:fs}=await import('node:fs');const {syncBuiltinESMExports}=await import('node:module');const f=fixture();
 try{
  for(let i=0;i<100;i++)f.write(`src/${i}.ts`);f.write('src/a.ts',"import './deep/missing';");f.write('src/deep/other.ts');await refresh(f);
  f.write('src/new.ts');const original=fs.readSync;let reads=0;
  try{fs.readSync=((...args:any[])=>{reads++;return (original as any)(...args);}) as typeof fs.readSync;syncBuiltinESMExports();await refresh(f);}finally{fs.readSync=original;syncBuiltinESMExports();}
  assert.ok(reads<=8,`adding one source read ${reads} chunks`);
  f.write('src/deep/missing.ts');await refresh(f);assert.deepEqual(await f.index.dependents('src/deep/missing.ts',()=>true),['src/a.ts']);
 }finally{f.close();}
});

it('semantic host rename packets require bounded identifiers and position',()=>{
 const sources=[{path:'a.ts',text:'export const answer=1;'}],query={action:'rename',path:'a.ts',line:0,character:14,newName:'renamed'};
 languageInput({query,sources});for(const newName of ['', 'bad name','../x','x'.repeat(129)])assert.throws(()=>languageInput({query:{...query,newName},sources}));
 assert.throws(()=>languageInput({query:{action:'symbols',path:'a.ts',newName:'x'},sources}));
});


it('semantic restart reuses exact native shards despite discovery order and page boundaries',async()=>{
 const {SemanticCache}=await import('../extensions/lsp/semantic-cache.ts');
 const {directoryRevision}=await import('../extensions/lsp/source-index.ts');
 const root=mkdtempSync(join(tmpdir(),'sepia-semantic-resume-'));let computations=0;
 const cache=new SemanticCache(join(root,'cache'));const names=[...Array.from({length:64},(_,i)=>`file${i}.ts`),'shared.ts'];
 class EnumeratedSource extends SourceIndex {
  names:string[];width:number;offset=0;
  constructor(root:string,names:string[],width:number){super(root);this.names=names;this.width=width;}
  override async files(...[options,allowed,signal,observe]:Parameters<SourceIndex['files']>){
   if(signal?.aborted)throw new Error('cancelled');if(!options.cursor)this.offset=0;
   observe?.(this.root,directoryRevision(this.root,allowed));
   const files=this.names.slice(this.offset,this.offset+Math.min(this.width,options.limit??200));this.offset+=files.length;
   return {files,cursor:this.offset<this.names.length?'discovery':null,complete:this.offset===this.names.length,visited:this.offset,omitted:0};
  }
  override retainCursor(_cursor:string){}
 }
 try{for(let restart=0;restart<4;restart++){
  const project=join(root,`project${restart}`);mkdirSync(project);
  const order=restart%2?[...names].reverse():[...names.slice(31),...names.slice(0,31)];
  for(const name of order)writeFileSync(join(project,name),name==='shared.ts'?'export const shared=1;':"import {shared} from './shared'; export const answer=shared;");
  const source=new EnumeratedSource(project,order,[17,23,1,200][restart]!),index=new MonorepoIndex(source);const before=computations;
  const query:LanguageQuery=async input=>{languageInput(input);
   const saved=await cache.run('d'.repeat(64),input,new AbortController().signal,async()=>{computations++;return {result:input.query.targets!.map(uri=>({uri,symbols:[{name:'answer',kind:13,range:{start:{line:0,character:0},end:{line:0,character:1}}}]}))};});
   return saved.value;
  };
  try{let page=await index.refresh(undefined,()=>true,query);while(page.cursor)page=await index.refresh(page.cursor,()=>true,query);
   assert.equal(page.files,65);assert.equal((await index.search('',0,()=>true)).total,65);
   assert.equal((await index.dependents('shared.ts',()=>true)).length,64);
   if(restart)assert.equal(computations-before,0,'an unchanged remounted project must reuse the same native batches');else assert.ok(computations>0);
  }finally{index.close();source.close();}
 }}finally{rmSync(root,{recursive:true,force:true});}
});

it('semantic discovery finishes before native indexing and detects concurrent tree changes',async()=>{
 const f=fixture();try{
  for(let i=0;i<220;i++)f.write(`${i}.ts`);
  const first=await f.index.refresh(undefined,()=>true,f.query);
  assert.equal(first.complete,false);assert.equal(f.calls(),0,'no native batches before complete discovery');
  await assert.rejects(f.index.search('',0,()=>true));f.write('new.ts');
  await assert.rejects(f.index.refresh(first.cursor!,()=>true,f.query));assert.equal(f.calls(),0);
 }finally{f.close();}
});

it('semantic native batch executes the same canonical source order used for persistence',async()=>{
 const f=fixture();try{f.write('a.ts',"import './z';");f.write('m.ts');f.write('z.ts');
  await f.index.refresh(undefined,()=>true,async input=>{const paths=input.sources.map(s=>s.path);assert.deepEqual(paths,[...paths].sort());return f.query(input);});
 }finally{f.close();}
});


it('semantic discovery bounds names and bytes and refuses duplicates before native work',async()=>{
 for(const kind of ['count','bytes','duplicate']){
  const f=fixture();let offset=0,steps=0,snapshots=0;
  f.source.snapshot=()=>{snapshots++;throw new Error('unexpected snapshot');};
  f.source.files=async()=>{
   if(++steps>(kind==='bytes'?14:502))throw new Error('unexpected discovery continuation');
   const files=Array.from({length:200},()=>kind==='duplicate'?'same.ts':`${offset++}${kind==='bytes'?'x'.repeat(4096):''}.ts`);
   return {files,cursor:kind==='duplicate'?null:'more',complete:kind==='duplicate',visited:offset,omitted:0};
  };f.source.retainCursor=()=>{};
  try{await assert.rejects(refresh(f),/SEPIA_LSP_REFUSED/);assert.equal(snapshots,0);assert.equal(f.calls(),0);await assert.rejects(f.index.search('',0,()=>true));}finally{f.close();}
 }
});

it('semantic discovery rejects cancellation and changed policy without publishing',async()=>{
 for(const event of ['cancel','policy','invalidate']){
  const f=fixture();let policy='one';const index=new MonorepoIndex(f.source,()=>policy),abort=new AbortController();
  try{
   for(let i=0;i<220;i++)f.write(`${i}.ts`);
   const first=await index.refresh(undefined,()=>true,f.query,abort.signal);assert.equal(first.phase,'discovering');assert.equal(first.discovered,200);assert.equal(f.calls(),0);
   if(event==='cancel')abort.abort();else if(event==='policy')policy='two';else index.invalidate();
   await assert.rejects(index.refresh(first.cursor!,()=>true,f.query,abort.signal));assert.equal(f.calls(),0);await assert.rejects(index.search('',0,()=>true));
  }finally{index.close();f.close();}
 }
});


it('semantic discovery revalidates completed directories before native analysis',async()=>{
 const f=fixture();try{
  f.write('visited/a.ts');f.write('later/b.ts');
  const files=f.source.files.bind(f.source);
  f.source.files=async(...args)=>{const page=await files(...args);if(page.complete){f.write('visited/new.ts');utimesSync(join(f.root,'visited'),new Date(),new Date(Date.now()+1000));}return page;};
  await assert.rejects(refresh(f));assert.equal(f.calls(),0,'stale discovery must not start native work');
 }finally{f.close();}
});

it('semantic refresh yields between every source projection',async()=>{
 const f=fixture();let projections=0,turns=0;const original=f.source.snapshot.bind(f.source);
 try{
  for(let i=0;i<20;i++)f.write(`m${i}.ts`);
  f.source.snapshot=((...args:Parameters<SourceIndex['snapshot']>)=>{assert.equal(turns,projections,'each projection starts on a new event-loop turn');projections++;setImmediate(()=>turns++);return original(...args);}) as SourceIndex['snapshot'];
  await refresh(f);assert.equal(projections,20);
 }finally{f.close();}
});

it('semantic refresh projects only the two dispatched shards and one deferred root',async()=>{
 const f=fixture();let projections=0;const original=f.source.snapshot.bind(f.source);
 try{
  for(const name of ['a.ts','b.py','c.go','d.ts','e.py','f.go','g.ts','h.py','i.go'])f.write(name,name.endsWith('.go')?'package main':name.endsWith('.py')?'value=1':'export const value=1;');
  f.source.snapshot=((...args:Parameters<SourceIndex['snapshot']>)=>{projections++;return original(...args);}) as SourceIndex['snapshot'];
  let p=await f.index.refresh(undefined,()=>true,f.query);assert.equal(p.complete,false);assert.equal(projections,3);assert.equal(f.calls(),2);
  while(p.cursor)p=await f.index.refresh(p.cursor,()=>true,f.query);
  assert.equal(p.files,9);assert.equal(p.indexed,9);assert.equal((await f.index.search('',0,()=>true)).total,9);assert.ok(projections<=13);
 }finally{f.close();}
});

it('semantic refresh defers roots at its cumulative work budget without losing them',{timeout:120000},async()=>{
 const f=fixture();try{
  for(let i=0;i<20;i++)f.write(`m${i}.ts`,Array.from({length:200},(_,j)=>`import './absent_${i}_${j}';`).join(''));
  let p=await f.index.refresh(undefined,()=>true,f.query);assert.equal(p.complete,false);assert.ok(p.files>0&&p.files<20);
  while(p.cursor)p=await f.index.refresh(p.cursor,()=>true,f.query);
  assert.equal(p.files,20);assert.equal((await f.index.search('',0,()=>true)).total,20);
 }finally{f.close();}
});

it('semantic shard result verification yields between members before publication',async()=>{
 const f=fixture();let verifications=0,turns=0;const original=f.source.snapshot.bind(f.source);
 try{
  for(let i=0;i<20;i++)f.write(`m${i}.ts`);
  f.source.snapshot=((...args:Parameters<SourceIndex['snapshot']>)=>{
   const snapshot=original(...args),verify=snapshot.verify;
   return {...snapshot,verify:(policy:(file:string)=>boolean)=>{assert.equal(turns,verifications,'post-query checks must yield between members');verifications++;setImmediate(()=>turns++);verify(policy);}};
  }) as SourceIndex['snapshot'];
  await refresh(f);assert.equal(verifications,20);
 }finally{f.close();}
});


it('semantic restore checks shared metadata once per kind before final live validation',async()=>{
 const f=fixture();try{
  const roots=Array.from({length:16},(_,i)=>`r${i}.ts`),shared=Array.from({length:96},(_,i)=>`s${i}.ts`);
  for(const name of [...roots,...shared])f.write(name);
  const saved={version:2,root:'/project',policy:'',folders:[],directories:[['/project','']],records:roots.map(file=>[file,{
   versions:[file,...shared].map(p=>['/project/'+p,'']),directories:[['/project','']],resolutions:shared.map(p=>['/project/'+p,'file']),dependencies:shared,symbols:[],
  }])};let calls=0;
  await f.index.restore(saved,async()=>{},()=>{calls++;return true;});assert.ok(calls<900,`policy checks ${calls}`);
  assert.equal((await f.index.search('',0,()=>true)).total,0);
 }finally{f.close();}
});
it('semantic restore yields within one dependency record and observes cancellation',async()=>{
 const f=fixture();try{
  f.write('root.ts');const saved={version:2,root:'/project',policy:'',folders:[],directories:[],records:[['root.ts',{
   versions:[['/project/root.ts','']],directories:[],resolutions:Array.from({length:1000},(_,i)=>[`/project/missing${i}.ts`,'missing']),dependencies:[],symbols:[],
  }]]};const abort=new AbortController();let calls=0;
  await assert.rejects(f.index.restore(saved,async()=>{},()=>{if(++calls===10)setImmediate(()=>abort.abort());return true;},abort.signal),/SEPIA_LSP_REFUSED/);
  assert.ok(calls<=256,`checks before cancellation ${calls}`);await assert.rejects(f.index.search('',0,()=>true));
 }finally{f.close();}
});
it('semantic restore rejects conflicting expected resolutions even after memoization',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('b.ts');const saved={version:2,root:'/project',policy:'',folders:[],directories:[],records:['a.ts','b.ts'].map((file,i)=>[file,{
   versions:[['/project/'+file,'']],directories:[],resolutions:[['/project/a.ts',i?'missing':'file']],dependencies:[],symbols:[],
  }])};await assert.rejects(f.index.restore(saved,async()=>{},()=>true),/SEPIA_LSP_REFUSED/);
 }finally{f.close();}
});

it('semantic restore revalidates memoized candidates after yielding',async()=>{
 const f=fixture();try{
  f.write('root.ts');const saved={version:2,root:'/project',policy:'',folders:[],directories:[],records:[['root.ts',{
   versions:[['/project/root.ts','']],directories:[],resolutions:Array.from({length:300},(_,i)=>[`/project/missing${i}.ts`,'missing']),dependencies:[],symbols:[],
  }]]};let calls=0;
  await assert.rejects(f.index.restore(saved,async()=>{},()=>{if(++calls===10)setImmediate(()=>f.write('missing0.ts'));return true;}),/SEPIA_LSP_REFUSED/);
  assert.equal(f.index.generation,0);await assert.rejects(f.index.search('',0,()=>true));
 }finally{f.close();}
});
it('semantic restore observes revoked policy during remapping and preserves the published generation',async()=>{
 const f=fixture();let policy='one';const index=new MonorepoIndex(f.source,()=>policy);
 try{
  f.write('root.ts');await index.refresh(undefined,()=>true,f.query);const generation=index.generation;
  const saved=await index.checkpoint(()=>true);const entry=saved.records[0]![1] as any;
  entry.resolutions=Array.from({length:1000},(_,i)=>[`/project/missing${i}.ts`,'missing']);let calls=0;
  await assert.rejects(index.restore(saved,async()=>{},()=>{if(++calls===10)setImmediate(()=>{policy='two';});return true;},undefined,true),/SEPIA_LSP_REFUSED/);
  assert.ok(calls<=256,`checks after revocation ${calls}`);assert.equal(index.generation,generation);
  policy='one';const result=await index.search('',0,()=>true);assert.equal(result.generation,generation);assert.equal(result.total,1);
 }finally{index.close();f.close();}
});

it('semantic restore checks cancellation between metadata kinds',async()=>{
 const f=fixture();try{
  f.write('root.ts');const saved={version:2,root:'/project',policy:'',folders:[],directories:[],records:[['root.ts',{
   versions:[['/project/root.ts','']],directories:[],resolutions:Array.from({length:300},(_,i)=>[`/project/missing${i}.ts`,'missing']),dependencies:[],symbols:[],
  }]]};const abort=new AbortController();let calls=0;
  await assert.rejects(f.index.restore(saved,async()=>{},()=>{if(++calls===1)queueMicrotask(()=>abort.abort());return true;},abort.signal),/SEPIA_LSP_REFUSED/);
  assert.equal(calls,1);assert.equal(f.index.generation,0);
 }finally{f.close();}
});


it('semantic catalog remains complete when ordinary sources import existing assets',async()=>{
 const f=fixture();try{
  f.write('src/index.css','body { color: red; }');f.write('src/data.json','{"value":1}');f.write('src/value.ts');
  for(let i=0;i<24;i++)f.write(`src/${i}.ts`,"import './index.css'; const data=require('./data.json'); import './value';");
  const page=await refresh(f);assert.equal(page.complete,true);assert.equal(page.files,25);assert.equal(page.indexed,25);
  assert.equal((await f.index.search('answer',0,()=>true)).total,25);
  assert.equal((await f.index.dependents('src/value.ts',()=>true)).length,24);
  const again=await refresh(f);assert.equal(again.reused,25);assert.equal(again.indexed,0);
 }finally{f.close();}
});

/** A source index that counts its projections, to tell a reused omission from a new projection. */
function counted(){
 const f=fixture();let projections=0;
 class Counting extends SourceIndex {override snapshot(...args:Parameters<SourceIndex['snapshot']>):ReturnType<SourceIndex['snapshot']>{projections++;return super.snapshot(...args);}}
 const source=new Counting(f.root),index=new MonorepoIndex(source);
 const run=async(allowed=(_:string)=>true)=>{let page:any=await index.refresh(undefined,allowed,f.query);while(page.cursor)page=await index.refresh(page.cursor,allowed,f.query);return page;};
 return {...f,source,index,run,projections:()=>projections,close:()=>{index.close();source.close();f.close();}};
}
const asRoot=process.getuid?.()===0;
it('semantic catalog leaves out a root past its projection bounds and publishes the rest, declared',async()=>{
 const f=counted();try{
  f.write('a.ts');f.write('b.ts');f.write('huge.ts','export const huge="'+'x'.repeat(300<<10)+'";');
  for(let i=0;i<5;i++)f.write(`part${i}.ts`,`export const p${i}="`+'y'.repeat(240<<10)+'";');
  f.write('wide.ts',Array.from({length:5},(_,i)=>`import './part${i}';`).join('\n'));
  f.write('probes.ts',Array.from({length:200},(_,i)=>`import './missing${i}';`).join('\n')+"\nimport './more';");
  f.write('more.ts',Array.from({length:200},(_,i)=>`import './absent${i}';`).join('\n'));
  f.write('many.ts',Array.from({length:300},(_,i)=>`import './many${i}';`).join('\n'));
  const page=await f.run();
  assert.equal(page.complete,true);assert.equal(page.partial,true);assert.equal(page.omitted,4);assert.match(page.coverage,/^partial catalog: 4 /);
  assert.deepEqual(page.omissions,[{path:'huge.ts',reason:'projection-too-large',kind:'root'},{path:'many.ts',reason:'projection-too-large',kind:'root'},{path:'probes.ts',reason:'work-budget',kind:'root'},{path:'wide.ts',reason:'projection-too-large',kind:'root'}]);
  const found=await f.index.search('',0,()=>true);assert.equal(found.total,8);assert.equal(found.omitted,4);assert.equal(found.partial,true);
  assert.deepEqual(found.symbols.map((s:any)=>s.uri).sort(),['a.ts','b.ts','more.ts','part0.ts','part1.ts','part2.ts','part3.ts','part4.ts']);
  const refs:any=await f.index.references('wide.ts',0,0,0,()=>true,async()=>{throw new Error('no native query for an omitted root');});
  assert.deepEqual(refs.notIndexed,{path:'wide.ts',reason:'projection-too-large'});assert.deepEqual(refs.result,[]);assert.equal(refs.omitted,4);
  assert.deepEqual(f.index.omissions().omissions.map(o=>o.path),['huge.ts','many.ts','probes.ts','wide.ts']);
 }finally{f.close();}
});
it('semantic catalog reuses an unchanged omission and retries it when it or what it read changes',async()=>{
 const f=counted();try{
  f.write('a.ts');for(let i=0;i<5;i++)f.write(`part${i}.ts`,`export const p${i}="`+'y'.repeat(240<<10)+'";');
  f.write('wide.ts',Array.from({length:5},(_,i)=>`import './part${i}';`).join('\n'));
  let page=await f.run();assert.equal(page.omitted,1);const first=f.projections();
  // Unchanged: every root, the omission included, is reused without a projection.
  page=await f.run();assert.equal(f.projections(),first);assert.equal(page.reused,7);assert.equal(page.omitted,1);
  // A file the omitted root read shrinks: the root is projected again and indexed.
  f.write('part4.ts','export const p4=1;');page=await f.run();assert.equal(page.omitted,0);assert.equal(page.partial,false);
  assert.equal((await f.index.search('',0,()=>true)).total,7);
  // The root itself grows past the bound, then shrinks back: omitted, then indexed again.
  f.write('wide.ts',Array.from({length:5},(_,i)=>`import './part${i}';`).join('\n')+'\nexport const w="'+'z'.repeat(300<<10)+'";');
  page=await f.run();assert.deepEqual(page.omissions,[{path:'wide.ts',reason:'projection-too-large',kind:'root'}]);
  f.write('wide.ts',"import './a';");page=await f.run();assert.equal(page.omitted,0);
  assert.deepEqual(await f.index.dependents('a.ts',()=>true),['wide.ts']);
 }finally{f.close();}
});
it('semantic catalog leaves out an unlistable folder and a root that imports through one, and names no host path',{skip:asRoot},async()=>{
 const f=counted();const locked=join(f.root,'locked');try{
  f.write('a.ts');f.write('locked/x.ts');f.write('main.ts',"import {answer} from './locked/x';");chmodSync(locked,0o000);
  let message='';try{f.source.snapshot('main.ts',()=>true);}catch(error:any){message=String(error?.message)+String(error?.stack);assert.ok(error instanceof ProjectionOmitted);assert.equal(error.reason,'unreadable');}
  assert.ok(message.startsWith('SEPIA_LSP_REFUSED'));assert.ok(!message.includes(f.root),'no host path in the refusal');
  const page=await f.run();assert.equal(page.complete,true);assert.equal(page.files,2);
  assert.deepEqual(page.omissions,[{path:'locked',reason:'unreadable',kind:'folder'},{path:'main.ts',reason:'unreadable',kind:'root'}]);
  const inFolder:any=await f.index.references('locked/x.ts',0,0,0,()=>true,f.query);assert.deepEqual(inFolder.notIndexed,{path:'locked/x.ts',reason:'unreadable'});
  // Its rights given back, the folder's own stamp changed: the catalog is stale, and the next refresh indexes both.
  chmodSync(locked,0o755);await assert.rejects(f.index.search('',0,()=>true));
  const again=await f.run();assert.equal(again.omitted,0);assert.equal(again.files,3);assert.equal((await f.index.search('',0,()=>true)).total,3);
 }finally{try{chmodSync(locked,0o755);}catch{}f.close();}
});
it('semantic catalog with omissions still refuses cancellation, a changed policy and a stale cursor',async()=>{
 const f=fixture();try{
  for(let i=0;i<40;i++)f.write(`${i}.ts`);f.write('huge.ts','export const huge="'+'x'.repeat(300<<10)+'";');
  const aborted=new AbortController();aborted.abort();await assert.rejects(f.index.refresh(undefined,()=>true,f.query,aborted.signal),/SEPIA_LSP_REFUSED/);
  let policy='one';const index=new MonorepoIndex(f.source,()=>policy);
  try{
   let page=await index.refresh(undefined,()=>true,f.query);while(page.cursor&&page.phase==='discovering')page=await index.refresh(page.cursor,()=>true,f.query);
   policy='two';await assert.rejects(index.refresh(page.cursor!,()=>true,f.query),/SEPIA_LSP_REFUSED/);await assert.rejects(index.refresh(page.cursor!,()=>true,f.query));
   await assert.rejects(index.refresh('stale-cursor',()=>true,f.query));
   // An abort that lands inside the root's projection is no omission.
   const stop=new AbortController();page=await index.refresh(undefined,()=>true,f.query,stop.signal);
   let calls=0;const query:LanguageQuery=async input=>{if(++calls===1)stop.abort();return f.query(input);};
   await assert.rejects(async()=>{while(page.cursor)page=await index.refresh(page.cursor,()=>true,query,stop.signal);});await assert.rejects(index.search('',0,()=>true));
  }finally{index.close();}
 }finally{f.close();}
});
it('semantic catalog checkpoint carries its omissions and a restore declares them again',async()=>{
 const f=counted();const locked=join(f.root,'locked');try{
  f.write('a.ts');f.write('huge.ts','export const huge="'+'x'.repeat(300<<10)+'";');
  if(!asRoot){f.write('locked/x.ts');chmodSync(locked,0o000);}
  await f.run();const saved:any=await f.index.checkpoint(()=>true);assert.equal(saved.version,2);
  assert.deepEqual(saved.records.filter(([,e]:any)=>e.omitted).map(([p,e]:any)=>[p,e.omitted,e.symbols.length,e.dependencies.length]),[['huge.ts','projection-too-large',0,0]]);
  assert.deepEqual(saved.folders,asRoot?[]:[['/project/locked','unreadable']]);
  const fresh=new MonorepoIndex(new SourceIndex(f.root));
  try{
   const restored:any=await fresh.restore(saved,async()=>{},()=>true);assert.equal(restored.omitted,asRoot?1:2);assert.deepEqual(restored.omissions,f.index.omissions().omissions);
   const refs:any=await fresh.references('huge.ts',0,0,0,()=>true,async()=>{throw new Error('no native query');});assert.equal(refs.notIndexed.reason,'projection-too-large');
  }finally{fresh.close();}
  // Forged omissions are refused: an unknown reason, symbols or dependencies on an omission, a folder
  // reason that discovery never gives, a folder outside the validated folders, the root as a folder.
  const forgeries=[(v:any)=>v.records.find(([p]:any)=>p==='huge.ts')[1].omitted='too-big',(v:any)=>v.records.find(([p]:any)=>p==='huge.ts')[1].symbols=[{name:'x',kind:13,uri:'huge.ts',range:{}}],
   (v:any)=>v.records.find(([p]:any)=>p==='huge.ts')[1].dependencies=['a.ts'],...(asRoot?[]:[(v:any)=>v.folders[0][1]='projection-too-large']),(v:any)=>v.folders.push(['/project/elsewhere','unreadable']),
   (v:any)=>v.folders.push(['/project','unreadable']),(v:any)=>delete v.folders,(v:any)=>v.folders=Array.from({length:100001},(_,i)=>['/project/f'+i,'unreadable'])];
  for(const forge of forgeries){const copy=structuredClone(saved);forge(copy);const target=new MonorepoIndex(new SourceIndex(f.root));try{await assert.rejects(target.restore(copy,async()=>{},()=>true),/SEPIA_LSP_REFUSED/);}finally{target.close();}}
 }finally{try{chmodSync(locked,0o755);}catch{}f.close();}
});
it('semantic restore of a source gone since the checkpoint refuses without a host path',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('b.ts');await refresh(f);const saved=await f.index.checkpoint(()=>true);unlinkSync(join(f.root,'b.ts'));
  const fresh=new MonorepoIndex(new SourceIndex(f.root));
  try{await assert.rejects(fresh.restore(saved,async()=>{},()=>true),(error:any)=>error?.message==='SEPIA_LSP_REFUSED'&&!String(error.stack).includes(f.root));}finally{fresh.close();}
 }finally{f.close();}
});
it('semantic catalog leaves out a Go root whose package folder cannot be listed or whose module is too large, and retries them',{skip:asRoot},async()=>{
 const f=counted();const pkg=join(f.root,'svc','pkg');try{
  f.write('svc/go.mod','module example.com/m\n');f.write('svc/pkg/p.go','package pkg\n');f.write('svc/main.go','package main\nimport _ "example.com/m/pkg"\nfunc main() {}\n');
  f.write('big/go.mod','module example.com/big\n// '+'x'.repeat(70000)+'\n');f.write('big/main.go','package main\nfunc main() {}\n');
  chmodSync(pkg,0o000);
  let page=await f.run();
  assert.deepEqual(page.omissions,[{path:'big/main.go',reason:'projection-too-large',kind:'root'},{path:'svc/main.go',reason:'unreadable',kind:'root'},{path:'svc/pkg',reason:'unreadable',kind:'folder'}]);
  // The module read refused before its root was read: the omission still carries the root's revision, and restores.
  const saved:any=await f.index.checkpoint(()=>true);const fresh=new MonorepoIndex(new SourceIndex(f.root));
  try{assert.equal((await fresh.restore(saved,async()=>{},()=>true)).omitted,3);}finally{fresh.close();}
  chmodSync(pkg,0o755);f.write('big/go.mod','module example.com/big\n');page=await f.run();assert.equal(page.omitted,0);assert.equal(page.files,3);
 }finally{try{chmodSync(pkg,0o755);}catch{}f.close();}
});
it('semantic catalog never reuses an omission as an indexed root, even when the retried projection reads the same files',{skip:asRoot},async()=>{
 const f=counted();const locked=join(f.root,'locked');try{
  f.write('main.ts',"import './locked/sub/x';");mkdirSync(locked);chmodSync(locked,0o000);
  let page=await f.run();assert.deepEqual(page.omissions,[{path:'locked',reason:'unreadable',kind:'folder'},{path:'main.ts',reason:'unreadable',kind:'root'}]);
  chmodSync(locked,0o755);page=await f.run();assert.equal(page.omitted,0);
  assert.deepEqual((await f.index.search('',0,()=>true)).symbols.map((s:any)=>s.uri),['main.ts']);
 }finally{try{chmodSync(locked,0o755);}catch{}f.close();}
});
it('semantic catalog lists the first omissions by path and counts them all',{skip:asRoot},async()=>{
 const f=counted();const folders=Array.from({length:70},(_,i)=>`d${String(i).padStart(2,'0')}`);try{
  f.write('a.ts');for(const d of folders){mkdirSync(join(f.root,d));chmodSync(join(f.root,d),0o000);}
  const page=await f.run();assert.equal(page.omitted,70);assert.equal(page.omissions.length,64);
  assert.deepEqual(page.omissions.map((o:any)=>o.path),folders.slice(0,64));
 }finally{for(const d of folders)try{chmodSync(join(f.root,d),0o755);}catch{}f.close();}
});
it('semantic catalog leaves out a root whose projection passes its file bound',async()=>{
 const f=counted();try{
  f.write('wide.ts',Array.from({length:200},(_,i)=>`import './a${i}';`).join('\n'));
  for(let i=0;i<200;i++)f.write(`a${i}.ts`,i<60?`import './b${i}';`:'export const a=1;');for(let i=0;i<60;i++)f.write(`b${i}.ts`);
  const page=await f.run();assert.deepEqual(page.omissions,[{path:'wide.ts',reason:'projection-too-large',kind:'root'}]);assert.equal(page.files,261);
 }finally{f.close();}
});
it('semantic catalog leaves out a source that is not UTF-8 and retries it once it is',async()=>{
 const f=counted();try{
  f.write('a.ts');writeFileSync(join(f.root,'bad.ts'),Buffer.from([0x65,0x78,0xff,0xfe,0x0a]));
  assert.throws(()=>f.source.snapshot('bad.ts',()=>true),(error:any)=>error instanceof ProjectionOmitted&&error.reason==='invalid-content'&&error.message==='SEPIA_LSP_REFUSED');
  let page=await f.run();assert.deepEqual(page.omissions,[{path:'bad.ts',reason:'invalid-content',kind:'root'}]);
  // The new code is one of the closed set a restore accepts.
  const saved:any=await f.index.checkpoint(()=>true);const fresh=new MonorepoIndex(new SourceIndex(f.root));
  try{assert.deepEqual((await fresh.restore(saved,async()=>{},()=>true)).omissions,page.omissions);}finally{fresh.close();}
  f.write('bad.ts');page=await f.run();assert.equal(page.omitted,0);assert.equal((await f.index.search('',0,()=>true)).total,2);
 }finally{f.close();}
});
it('semantic catalog leaves out a Go root whose module file is not usable, and retries it once fixed',async()=>{
 const f=counted();try{
  f.write('one/main.go','package main\nfunc main() {}\n');f.write('one/go.mod','module not a module\n');
  f.write('two/main.go','package main\nfunc main() {}\n');writeFileSync(join(f.root,'two','go.mod'),Buffer.from([0x6d,0x6f,0xff,0x0a]));
  f.write('three/main.go','package main\nfunc main() {}\n');symlinkSync('../one/go.mod',join(f.root,'three','go.mod'));
  f.write('ok.ts');
  let page=await f.run();
  assert.deepEqual(page.omissions,[{path:'one/main.go',reason:'invalid-content',kind:'root'},{path:'three/main.go',reason:'unreadable',kind:'root'},{path:'two/main.go',reason:'invalid-content',kind:'root'}]);
  f.write('one/go.mod','module example.com/one\n');f.write('two/go.mod','module example.com/two\n');unlinkSync(join(f.root,'three','go.mod'));f.write('three/go.mod','module example.com/three\n');
  page=await f.run();assert.equal(page.omitted,0);assert.equal((await f.index.search('',0,()=>true)).total,4);
 }finally{f.close();}
});
it('semantic catalog leaves out a source held under a write lease and indexes it at the next refresh once the lease ends',{skip:!LEASES,timeout:20000},async()=>{
 const f=counted();try{
  f.write('a.ts');f.write('held.ts');const holder=await leased(join(f.root,'held.ts'),0.05);
  try{
   let page=await f.run();assert.deepEqual(page.omissions,[{path:'held.ts',reason:'unreadable',kind:'root'}]);
   await delay(200);page=await f.run();assert.equal(page.omitted,0);assert.equal((await f.index.search('',0,()=>true)).total,2);
  }finally{holder.end();}
 }finally{f.close();}
});
it('semantic projection stops at its bound of pending names before reading the sources they name',()=>{
 const f=fixture();try{
  f.write('root.ts',Array.from({length:256},(_,i)=>`import './a${i}.ts';`).join('\n'));
  for(let i=0;i<256;i++)f.write(`a${i}.ts`,i<4?Array.from({length:256},(_,j)=>`import './b${i}_${j}.ts';`).join('\n'):'export const a=1;');
  for(let i=0;i<4;i++)for(let j=0;j<256;j++)f.write(`b${i}_${j}.ts`);
  assert.throws(()=>f.source.snapshot('root.ts',()=>true),(error:any)=>error instanceof ProjectionOmitted&&error.reason==='projection-too-large'&&error.versions.size<16);
 }finally{f.close();}
});
it('semantic projection stops at its bound of entries in one Go package folder',()=>{
 const f=fixture();try{
  f.write('go.mod','module example.com/m\n');f.write('main.go','package main\nimport _ "example.com/m/big"\n');f.write('big/b.go','package big\n');
  for(let i=0;i<8200;i++)writeFileSync(join(f.root,'big',`f${i}.txt`),'');
  assert.throws(()=>f.source.snapshot('main.go',()=>true),(error:any)=>error instanceof ProjectionOmitted&&error.reason==='work-budget');
 }finally{f.close();}
});
it('semantic revisions map a raw file-system error to a refusal that names no host path',()=>{
 const f=fixture();try{
  const long=join(f.root,'x'.repeat(300));
  for(const look of [()=>sourceRevision(long,()=>true),()=>directoryRevision(long,()=>true)])assert.throws(look,(error:any)=>error?.message==='SEPIA_LSP_REFUSED'&&!String(error.stack).includes(f.root)&&!(error instanceof Unreadable));
 }finally{f.close();}
});
it('semantic projection whose policy fails is a generic refusal that names no host path',()=>{
 const f=fixture();try{
  f.write('a.ts',"import './b';");f.write('b.ts');let calls=0;
  assert.throws(()=>f.source.snapshot('a.ts',()=>{if(calls++>0)throw new Error(`policy failed for ${f.root}/b.ts`);return true;}),(error:any)=>error?.message==='SEPIA_LSP_REFUSED'&&!(error instanceof ProjectionOmitted));
  assert.ok(calls>1);
 }finally{f.close();}
});
it('semantic restore with a candidate it cannot look at refuses without a host path',{skip:asRoot},async()=>{
 const f=fixture();const locked=join(f.root,'locked');try{
  f.write('root.ts');mkdirSync(locked);chmodSync(locked,0o000);
  const saved={version:2,root:'/project',policy:'',folders:[],directories:[],records:[['root.ts',{versions:[['/project/root.ts','']],directories:[],resolutions:[['/project/locked/x.ts','missing']],dependencies:[],symbols:[]}]]};
  await assert.rejects(f.index.restore(saved,async()=>{},()=>true),(error:any)=>error?.message==='SEPIA_LSP_REFUSED'&&!String(error.stack).includes(f.root));
 }finally{try{chmodSync(locked,0o755);}catch{}f.close();}
});
it('semantic catalog leaves out a source it cannot read, retries it once readable, and marks other answers partial',{skip:asRoot},async()=>{
 const f=counted();const secret=join(f.root,'secret.ts');try{
  f.write('a.ts');f.write('secret.ts');chmodSync(secret,0o000);
  let page=await f.run();assert.deepEqual(page.omissions,[{path:'secret.ts',reason:'unreadable',kind:'root'}]);
  const none:LanguageQuery=async()=>({result:[]});
  const refs:any=await f.index.references('a.ts',0,0,0,()=>true,none);assert.equal(refs.omitted,1);assert.equal(refs.partial,true);assert.match(refs.coverage,/^partial catalog: 1 /);
  chmodSync(secret,0o644);page=await f.run();assert.equal(page.omitted,0);assert.equal((await f.index.search('',0,()=>true)).total,2);
 }finally{try{chmodSync(secret,0o644);}catch{}f.close();}
});
it('semantic catalog leaves out a root whose native symbols pass their bounds, and still refuses a malformed answer',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('many.ts');f.write('deep.ts');
  const range={start:{line:0,character:0},end:{line:0,character:1}};
  const nested=(depth:number):any=>({name:'n'+depth,kind:12,range,selectionRange:range,...(depth?{children:[nested(depth-1)]}:{})});
  const answer=(uri:string)=>uri==='many.ts'?Array.from({length:2049},(_,i)=>({name:'s'+i,kind:13,range,selectionRange:range})):uri==='deep.ts'?[nested(40)]:[{name:'answer',kind:13,range,selectionRange:range}];
  const query:LanguageQuery=async input=>({result:input.query.targets!.map(uri=>({uri,symbols:answer(uri)}))});
  let page:any=await f.index.refresh(undefined,()=>true,query);while(page.cursor)page=await f.index.refresh(page.cursor,()=>true,query);
  assert.deepEqual(page.omissions,[{path:'deep.ts',reason:'projection-too-large',kind:'root'},{path:'many.ts',reason:'projection-too-large',kind:'root'}]);
  assert.equal((await f.index.search('',0,()=>true)).total,1);
  const broken:LanguageQuery=async input=>({result:input.query.targets!.map(uri=>({uri,symbols:[{name:42,kind:13,range}]}))});
  f.write('a.ts','export const changed=1;');
  await assert.rejects(async()=>{let p:any=await f.index.refresh(undefined,()=>true,broken);while(p.cursor)p=await f.index.refresh(p.cursor,()=>true,broken);},/SEPIA_LSP_REFUSED/);
 }finally{f.close();}
});
it('semantic notIndexed admits the queried path as any indexed query does',{skip:asRoot},async()=>{
 const f=counted();const locked=join(f.root,'locked');try{
  f.write('a.ts');f.write('locked/x.ts');chmodSync(locked,0o000);await f.run();
  const ask=(path:string,policy:(p:string)=>boolean=()=>true)=>f.index.references(path,0,0,0,policy,async()=>({result:[]}));
  assert.deepEqual(((await ask('locked/x.ts')) as any).notIndexed,{path:'locked/x.ts',reason:'unreadable'});
  for(const path of ['locked/.env','locked/node_modules/a.ts','locked//x.ts','../x.ts',''])await assert.rejects(ask(path),/SEPIA_LSP_REFUSED/,path);
  await assert.rejects(ask('locked/secret.ts',p=>!p.endsWith('/locked/secret.ts')),/SEPIA_LSP_REFUSED/);
  await assert.rejects(f.index.notIndexed('locked/secret.ts',p=>!p.endsWith('/locked/secret.ts')),/SEPIA_LSP_REFUSED/);
 }finally{try{chmodSync(locked,0o755);}catch{}f.close();}
});
it('semantic notIndexed judges admission after its verification, and refuses a path that is no member',{skip:asRoot},async()=>{
 const f=counted();const locked=join(f.root,'locked');try{
  f.write('a.ts');f.write('locked/x.ts');chmodSync(locked,0o000);await f.run();
  // The read policy comes to deny locked/x.ts once the call is under way: the look that
  // decides comes after the verification's awaits, not before them.
  let denied=false;const policy=(p:string)=>!(denied&&p.endsWith('/locked/x.ts'));
  const answer=f.index.notIndexed('locked/x.ts',policy);denied=true;
  await assert.rejects(answer,/SEPIA_LSP_REFUSED/);
  assert.deepEqual((await f.index.notIndexed('locked/x.ts',()=>true))?.notIndexed,{path:'locked/x.ts',reason:'unreadable'});
  assert.equal(await f.index.notIndexed('a.ts',()=>true),undefined);
  await assert.rejects(f.index.notIndexed('missing.ts',()=>true),/SEPIA_LSP_REFUSED/);
 }finally{try{chmodSync(locked,0o755);}catch{}f.close();}
});
/** A query that answers the batches of Python roots as the host does when their native
 * session failed by itself, and the others as `f.query` does. */
function failingPython(f:ReturnType<typeof fixture>){
 let failing=true;const query:LanguageQuery=async input=>failing&&input.query.path.endsWith('.py')?{nativeFailed:true}:f.query(input);
 const run=async()=>{let page:any=await f.index.refresh(undefined,()=>true,query);while(page.cursor)page=await f.index.refresh(page.cursor,()=>true,query);return page;};
 return {run,answer:()=>{failing=false;}};
}
it('semantic catalog leaves out every root of a symbol batch whose native session failed, transient, and indexes them once it answers',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('b.ts');f.write('c.py','answer = 1\n');f.write('d.py','answer = 2\n');const native=failingPython(f);
  let page=await native.run();
  assert.equal(page.complete,true);assert.equal(page.partial,true);assert.equal(page.omitted,2);assert.match(page.coverage,/^partial catalog: 2 /);
  assert.deepEqual(page.omissions,[{path:'c.py',reason:'native-failure',kind:'root'},{path:'d.py',reason:'native-failure',kind:'root'}]);
  assert.equal(f.index.holdsTransient(),true);
  assert.deepEqual((await f.index.search('',0,()=>true)).symbols.map((s:any)=>s.uri).sort(),['a.ts','b.ts']);
  assert.deepEqual((await f.index.notIndexed('c.py',()=>true))?.notIndexed,{path:'c.py',reason:'native-failure'});
  // No file changed: a transient omission is projected and asked again all the same.
  const calls=f.calls();page=await native.run();assert.equal(page.omitted,2);assert.equal(f.calls(),calls,'the TypeScript roots are reused');
  native.answer();page=await native.run();assert.equal(page.omitted,0);assert.equal(page.partial,false);assert.equal(f.index.holdsTransient(),false);
  assert.equal((await f.index.search('',0,()=>true)).total,4);
 }finally{f.close();}
});
it('semantic catalog refuses a catalogue in which every native batch failed and no root is indexed',async()=>{
 const f=fixture();try{
  f.write('c.py','answer = 1\n');f.write('d.py','answer = 2\n');const native=failingPython(f);
  await assert.rejects(native.run(),/SEPIA_LSP_REFUSED/);
  // The same roots answered by the native service are indexed.
  native.answer();const page=await native.run();assert.equal(page.complete,true);assert.equal(page.omitted,0);
 }finally{f.close();}
});
it('semantic catalog refuses an answer that only resembles a native failure',async()=>{
 const f=fixture();try{
  // The TypeScript root is indexed: an answer taken for a native failure would publish the
  // catalogue with the Python root left out instead of refusing it.
  f.write('a.ts');f.write('c.py','answer = 1\n');
  for(const answer of [{nativeFailed:true,result:[]},{nativeFailed:1},{nativeFailed:'true'},{nativeFailed:false},{failed:true},null]){
   const query:LanguageQuery=async input=>input.query.path.endsWith('.py')?answer:f.query(input);
   await assert.rejects(async()=>{let p:any=await f.index.refresh(undefined,()=>true,query);while(p.cursor)p=await f.index.refresh(p.cursor,()=>true,query);},/SEPIA_LSP_REFUSED/,JSON.stringify(answer));
  }
 }finally{f.close();}
});
it('semantic catalog leaves out a root whose native symbol name passes 512 characters, and still refuses a malformed name',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('long.ts');f.write('edge.ts');
  const range={start:{line:0,character:0},end:{line:0,character:1}};
  const name=(uri:string)=>uri==='long.ts'?'x'.repeat(513):uri==='edge.ts'?'y'.repeat(512):'answer';
  const query:LanguageQuery=async input=>({result:input.query.targets!.map(uri=>({uri,symbols:[{name:name(uri),kind:13,range,selectionRange:range}]}))});
  let page:any=await f.index.refresh(undefined,()=>true,query);while(page.cursor)page=await f.index.refresh(page.cursor,()=>true,query);
  assert.deepEqual(page.omissions,[{path:'long.ts',reason:'projection-too-large',kind:'root'}]);assert.equal(page.omitted,1);
  const found=await f.index.search('',0,()=>true);assert.deepEqual(found.symbols.map((s:any)=>s.uri).sort(),['a.ts','edge.ts']);
  assert.ok(found.symbols.some((s:any)=>s.name==='y'.repeat(512)),'a name of 512 characters is indexed');
  // A name that is not a string, and a long name with a kind that is no integer, stay fatal.
  for(const symbol of [{name:['x'],kind:13},{name:'z'.repeat(513),kind:1.5}]){
   const broken:LanguageQuery=async input=>({result:input.query.targets!.map(uri=>({uri,symbols:[{...symbol,range,selectionRange:range}]}))});
   f.write('a.ts',`export const changed=${JSON.stringify(symbol.kind)};`);
   await assert.rejects(async()=>{let p:any=await f.index.refresh(undefined,()=>true,broken);while(p.cursor)p=await f.index.refresh(p.cursor,()=>true,broken);},/SEPIA_LSP_REFUSED/,JSON.stringify(symbol.kind));
  }
 }finally{f.close();}
});
it('semantic restore keeps a native-failure omission transient',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('c.py','answer = 1\n');await failingPython(f).run();
  const saved:any=await f.index.checkpoint(()=>true);
  assert.deepEqual(saved.records.filter(([,e]:any)=>e.omitted).map(([p,e]:any)=>[p,e.omitted]),[['c.py','native-failure']]);
  const fresh=new MonorepoIndex(new SourceIndex(f.root));
  try{const restored:any=await fresh.restore(saved,async()=>{},()=>true);assert.deepEqual(restored.omissions,[{path:'c.py',reason:'native-failure',kind:'root'}]);assert.equal(fresh.holdsTransient(),true);}
  finally{fresh.close();}
 }finally{f.close();}
});
it('semantic restore refuses a checkpoint of native failures with no indexed root',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('c.py','answer = 1\n');await failingPython(f).run();
  const saved:any=await f.index.checkpoint(()=>true);
  // The same checkpoint without its indexed root: what a refresh refuses, a restore refuses.
  const alone={...saved,records:saved.records.filter(([,e]:any)=>e.omitted==='native-failure')};assert.equal(alone.records.length,1);
  const fresh=new MonorepoIndex(new SourceIndex(f.root));
  try{await assert.rejects(fresh.restore(alone,async()=>{},()=>true),/SEPIA_LSP_REFUSED/);const kept=new MonorepoIndex(new SourceIndex(f.root));try{assert.equal(((await kept.restore(saved,async()=>{},()=>true)) as any).complete,true);}finally{kept.close();}}
  finally{fresh.close();}
 }finally{f.close();}
});
