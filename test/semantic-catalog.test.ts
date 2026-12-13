import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,cpSync,readdirSync,unlinkSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SemanticCatalogStore} from '../supervisor/semantic-catalog.ts';
import {SourceIndex} from '../extensions/lsp/source-index.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
const signal=()=>new AbortController().signal,allowed=()=>true;
function fixture(){
 const base=mkdtempSync(join(tmpdir(),'sepia-host-catalog-')),root=join(base,'first'),copy=join(base,'resumed'),folder=join(base,'catalog');mkdirSync(root);
 const source=new SourceIndex(root);let revision='scope1',valid=true,attestations=0,queries=0;
 const index=new MonorepoIndex(source,()=>revision);
 const binding={namespace:'a'.repeat(64),workspace:'b'.repeat(64),view:'c'.repeat(64),attest:async()=>{attestations++;if(!valid)throw new Error('test native attestation refused');}};
 const store=()=>new SemanticCatalogStore(folder);
 const write=(name:string,text='export const a=1;')=>{mkdirSync(join(root,name,'..'),{recursive:true});writeFileSync(join(root,name),text);};
 const build=async()=>{let cursor:string|undefined;do {const result=await index.refresh(cursor,allowed,async input=>{queries++;return {result:input.query.targets!.map(uri=>({uri,symbols:[{name:uri,kind:12,range:{start:{line:0,character:0},end:{line:0,character:1}}}]}))};});cursor=result.cursor??undefined;}while(cursor);};
 const resume=()=>{cpSync(root,copy,{recursive:true});class NoRescan extends SourceIndex {
  override files(..._:Parameters<SourceIndex['files']>):ReturnType<SourceIndex['files']>{throw new Error('unexpected complete discovery');}
  override snapshot(..._:Parameters<SourceIndex['snapshot']>):ReturnType<SourceIndex['snapshot']>{throw new Error('unexpected source projection/native rebuild');}
 };return new MonorepoIndex(new NoRescan(copy),()=>revision);};
 return {base,root,copy,folder,source,index,binding,store,write,build,resume,queries:()=>queries,attestations:()=>attestations,policy:(s:string)=>revision=s,revoke:()=>valid=false,close:()=>{index.close();source.close();rmSync(base,{recursive:true,force:true});}};
}
it('host catalog persists complete symbols and reverse edges across fresh roots without discovery',async()=>{
 const f=fixture();try{
  f.write('value.ts');for(let i=0;i<70;i++)f.write(`src/${i}.ts`,"import '../value';");await f.build();const cold=f.queries();
  assert.equal(await f.store().save(f.index,f.binding,allowed,signal()),true);f.index.close();f.source.close();
  const resumed=f.resume();assert.equal(await f.store().restore(resumed,f.binding,allowed,signal()),true);
  assert.equal((await resumed.search('',0,allowed)).total,71);assert.equal((await resumed.dependents('value.ts',allowed)).length,70);assert.equal(f.queries(),cold);assert.ok(f.attestations()>=5);
  resumed.close();
 }finally{f.close();}
});
it('host catalog resume handles twenty thousand roots with no source projection or native request',{timeout:120000},async()=>{
 const f=fixture();try{
  for(let i=0;i<20000;i++)f.write(`src/${i}.ts`);await f.build();assert.equal(f.queries(),625);
  assert.equal(await f.store().save(f.index,f.binding,allowed,signal()),true);const resumed=f.resume();
  assert.equal(await f.store().restore(resumed,f.binding,allowed,signal()),true);
  const page=await resumed.search('',0,allowed);assert.equal(page.total,20000);assert.equal(page.next,200);assert.equal((await resumed.search('',200,allowed,undefined,page.generation)).symbols.length,200);assert.equal(f.queries(),625);resumed.close();
 }finally{f.close();}
});
it('host catalog binding partitions runtime workspace and read view and rejects revocation',async()=>{
 const f=fixture();try{
  f.write('a.ts');await f.build();assert.equal(await f.store().save(f.index,f.binding,allowed,signal()),true);const resumed=f.resume();
  for(const key of ['namespace','workspace','view'] as const)assert.equal(await f.store().restore(resumed,{...f.binding,[key]:'d'.repeat(64)},allowed,signal()),false);
  await assert.rejects(f.store().restore(resumed,{...f.binding,workspace:'bad'},allowed,signal()));
  f.revoke();await assert.rejects(f.store().restore(resumed,f.binding,allowed,signal()));await assert.rejects(resumed.search('',0,allowed));resumed.close();
 }finally{f.close();}
});
it('host catalog rechecks live permissions and rejects changed policy before publication',async()=>{
 for(const change of ['rule','path']){const f=fixture();try{f.write('a.ts');await f.build();await f.store().save(f.index,f.binding,allowed,signal());const resumed=f.resume();
  if(change==='rule')f.policy('scope2');await assert.rejects(f.store().restore(resumed,f.binding,change==='path'?p=>!p.endsWith('/a.ts'):allowed,signal()));await assert.rejects(resumed.search('',0,allowed));resumed.close();
 }finally{f.close();}}
});
it('host catalog missing corrupt or interrupted storage never publishes a partial generation',async()=>{
 for(const mode of ['remove','corrupt']){const f=fixture();try{f.write('a.ts');await f.build();await f.store().save(f.index,f.binding,allowed,signal());const files=readdirSync(f.folder);assert.equal(files.length,1);
  for(const name of files){const body=JSON.parse(readFileSync(join(f.folder,name),'utf8'));if(mode==='remove')unlinkSync(join(f.folder,name));else writeFileSync(join(f.folder,name),'broken');}
  const resumed=f.resume();assert.equal(await f.store().restore(resumed,f.binding,allowed,signal()),false);await assert.rejects(resumed.search('',0,allowed));resumed.close();
 }finally{f.close();}}
});
it('host catalog cancellation invalidation and final attestation prevent publication',async()=>{
 const f=fixture();try{
  f.write('a.ts');await f.build();await f.store().save(f.index,f.binding,allowed,signal());const saved=await f.index.checkpoint(allowed);const resumed=f.resume();
  const aborted=new AbortController();aborted.abort();await assert.rejects(f.store().restore(resumed,f.binding,allowed,aborted.signal));
  let calls=0;await assert.rejects(resumed.restore(saved,async()=>{if(++calls===2)throw new Error('native view changed');},allowed));await assert.rejects(resumed.search('',0,allowed));
  await assert.rejects(resumed.restore(saved,async()=>{resumed.invalidate();},allowed));await assert.rejects(resumed.search('',0,allowed));
  calls=0;await assert.rejects(resumed.restore(saved,async()=>{if(++calls===2)resumed.invalidate();},allowed));await assert.rejects(resumed.search('',0,allowed));
  assert.equal(await f.store().restore(resumed,f.binding,allowed,signal()),true);resumed.close();
 }finally{f.close();}
});
it('host catalog refuses incomplete checkpoints and malformed stored metadata',async()=>{
 const f=fixture();try{
  f.write('a.ts');await assert.rejects(f.index.checkpoint(allowed));await f.build();const saved=await f.index.checkpoint(allowed);const resumed=f.resume();
  const changes=[(v:any)=>v.version=1,(v:any)=>v.records.push(v.records[0]),(v:any)=>v.records[0][0]='../escape.ts',(v:any)=>v.records[0][1].versions[0][0]='/outside.ts',(v:any)=>v.records[0][1].dependencies=['../other.ts'],(v:any)=>v.records[0][1].symbols[0].uri='other.ts'];
  for(const change of changes){const copy=structuredClone(saved);change(copy);await assert.rejects(resumed.restore(copy,f.binding.attest,allowed));await assert.rejects(resumed.search('',0,allowed));}
  const stopped=new AbortController();stopped.abort();await assert.rejects(resumed.restore(saved,f.binding.attest,allowed,stopped.signal));resumed.close();
 }finally{f.close();}
});

it('host catalog resave repairs the same binding after eviction and inode remapping',async()=>{
 const f=fixture();try{
  f.write('a.ts');await f.build();await f.store().save(f.index,f.binding,allowed,signal());
  for(const name of readdirSync(f.folder)){const body=JSON.parse(readFileSync(join(f.folder,name),'utf8'));if(typeof JSON.parse(body.data)==='string')unlinkSync(join(f.folder,name));}
  f.resume().close();const source=new SourceIndex(f.copy),rebuilt=new MonorepoIndex(source,()=>"scope1");
  await rebuilt.refresh(undefined,allowed,async input=>({result:input.query.targets!.map(uri=>({uri,symbols:[{name:'rebuilt',kind:12,range:{start:{line:0,character:0},end:{line:0,character:1}}}]}))}));
  assert.equal(await f.store().save(rebuilt,f.binding,allowed,signal()),true);
  const resumed=new MonorepoIndex(new SourceIndex(f.copy),()=>"scope1");assert.equal(await f.store().restore(resumed,f.binding,allowed,signal()),true);assert.equal((await resumed.search('rebuilt',0,allowed)).total,1);
  resumed.close();rebuilt.close();source.close();
 }finally{f.close();}
});

it('host catalog evicts whole generations within the owner quota and repairs corrupt blobs',async()=>{
 const f=fixture();try{
  f.write('a.ts');await f.build();const store=()=>new SemanticCatalogStore(f.folder,{entries:2,bytes:8192});
  for(const workspace of ['d','e','f'].map(s=>s.repeat(64)))assert.equal(await store().save(f.index,{...f.binding,workspace},allowed,signal()),true);
  const files=readdirSync(f.folder);assert.equal(files.length,2);assert.ok(files.reduce((n,p)=>n+readFileSync(join(f.folder,p)).length,0)<=8192);
  const resumed=f.resume();assert.equal(await store().restore(resumed,{...f.binding,workspace:'f'.repeat(64)},allowed,signal()),true);resumed.close();
  for(const file of files)writeFileSync(join(f.folder,file),'broken');
  assert.equal(await store().save(f.index,{...f.binding,workspace:'f'.repeat(64)},allowed,signal()),true);
  const again=new MonorepoIndex(new SourceIndex(f.copy),()=>"scope1");assert.equal(await store().restore(again,{...f.binding,workspace:'f'.repeat(64)},allowed,signal()),true);again.close();
 }finally{f.close();}
});
it('host catalog persists its omissions and restores them declared, without a projection',async()=>{
 const f=fixture();try{
  f.write('a.ts');f.write('huge.ts','export const huge="'+'x'.repeat(300<<10)+'";');await f.build();
  assert.deepEqual(f.index.omissions(),{omitted:1,partial:true,omissions:[{path:'huge.ts',reason:'projection-too-large',kind:'root'}]});
  assert.equal(await f.store().save(f.index,f.binding,allowed,signal()),true);
  const resumed=f.resume();assert.equal(await f.store().restore(resumed,f.binding,allowed,signal()),true);
  assert.deepEqual(resumed.omissions(),f.index.omissions());const found=await resumed.search('',0,allowed);assert.equal(found.total,1);assert.equal(found.omitted,1);
  resumed.close();
 }finally{f.close();}
});
