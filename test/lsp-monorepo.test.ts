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
  await assert.rejects(f.index.refresh(undefined,()=>true,async input=>{f.write(input.query.path,'changed');return f.query(input);}));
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
 const f=fixture();try{for(let i=0;i<30;i++)f.write(`${i}.ts`);await refresh(f);const abort=new AbortController();setImmediate(()=>abort.abort());await assert.rejects(f.index.refresh(undefined,()=>true,f.query,abort.signal));}finally{f.close();}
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
