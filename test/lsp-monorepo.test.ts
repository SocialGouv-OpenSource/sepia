import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,unlinkSync,utimesSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SourceIndex} from '../extensions/lsp/source-index.ts';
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
  const saved={version:1,root:'/project',policy:'',directories:[['/project','']],records:roots.map(file=>[file,{
   versions:[file,...shared].map(p=>['/project/'+p,'']),directories:[['/project','']],resolutions:shared.map(p=>['/project/'+p,'file']),dependencies:shared,symbols:[],
  }])};let calls=0;
  await f.index.restore(saved,async()=>{},()=>{calls++;return true;});assert.ok(calls<900,`policy checks ${calls}`);
  assert.equal((await f.index.search('',0,()=>true)).total,0);
 }finally{f.close();}
});
it('semantic restore yields within one dependency record and observes cancellation',async()=>{
 const f=fixture();try{
  f.write('root.ts');const saved={version:1,root:'/project',policy:'',directories:[],records:[['root.ts',{
   versions:[['/project/root.ts','']],directories:[],resolutions:Array.from({length:1000},(_,i)=>[`/project/missing${i}.ts`,'missing']),dependencies:[],symbols:[],
  }]]};const abort=new AbortController();let calls=0;
  await assert.rejects(f.index.restore(saved,async()=>{},()=>{if(++calls===10)setImmediate(()=>abort.abort());return true;},abort.signal),/SEPIA_LSP_REFUSED/);
  assert.ok(calls<=256,`checks before cancellation ${calls}`);await assert.rejects(f.index.search('',0,()=>true));
 }finally{f.close();}
});
it('semantic restore rejects conflicting expected resolutions even after memoization',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('b.ts');const saved={version:1,root:'/project',policy:'',directories:[],records:['a.ts','b.ts'].map((file,i)=>[file,{
   versions:[['/project/'+file,'']],directories:[],resolutions:[['/project/a.ts',i?'missing':'file']],dependencies:[],symbols:[],
  }])};await assert.rejects(f.index.restore(saved,async()=>{},()=>true),/SEPIA_LSP_REFUSED/);
 }finally{f.close();}
});

it('semantic restore revalidates memoized candidates after yielding',async()=>{
 const f=fixture();try{
  f.write('root.ts');const saved={version:1,root:'/project',policy:'',directories:[],records:[['root.ts',{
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
  f.write('root.ts');const saved={version:1,root:'/project',policy:'',directories:[],records:[['root.ts',{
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
