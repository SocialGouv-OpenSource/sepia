import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readdirSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {catalogService,nativeCatalog} from '../supervisor/catalog-service.ts';
import {SemanticCatalogStore} from '../supervisor/semantic-catalog.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
import {SourceIndex} from '../extensions/lsp/source-index.ts';
import {CatalogResume} from '../extensions/lsp/catalog-resume.ts';
const signal=()=>new AbortController().signal;
function fixture(count=5){
 const base=mkdtempSync(join(tmpdir(),'sepia-catalog-service-')),root=join(base,'project'),folder=join(base,'catalog');mkdirSync(root);
 const entries=[{path:'.',directory:true}];for(let i=0;i<count;i++){const path=`source${i}.ts`;writeFileSync(join(root,path),'export const value=1;');entries.push({path,directory:false});}
 let valid=true,view=true,revision='a'.repeat(64),queries=0,verifications=0;const authority={key:'session/profile',valid:()=>valid};
 const native=async(request:any,s:AbortSignal)=>{assert.equal(s.aborted,false);if(!view)return {available:false};if(request.action==='manifest')return {available:true,identity:'b'.repeat(64),entries};verifications++;assert.equal(request.identity,'b'.repeat(64));assert.ok(request.indices===undefined||request.indices.every((i:number)=>i>0&&i<entries.length));return {available:true,identity:'b'.repeat(64)};};
 const query=async(input:any)=>{queries++;return {result:input.query.targets.map((uri:string)=>({uri,symbols:[{name:'value',kind:13,range:{start:{line:0,character:0},end:{line:0,character:5}}}]}))};};
 const services:ReturnType<typeof catalogService>[]=[],bridges:CatalogResume[]=[],indices:MonorepoIndex[]=[],sources:SourceIndex[]=[];
 const start=(key=authority.key)=>{
  const service=catalogService({root,namespace:'c'.repeat(64),store:new SemanticCatalogStore(folder),native},query);services.push(service);
  const source=new SourceIndex(root);sources.push(source);const index=new MonorepoIndex(source,()=>revision);indices.push(index);
  const bridge=new CatalogResume(index,(value,s)=>service.run(value,s??signal(),{...authority,key}),()=>()=>true,()=>revision);bridges.push(bridge);
  return {service,index,bridge};
 };
 const refresh=async(bridge:CatalogResume)=>{let cursor:string|undefined,result:any,steps=0;do{result=await bridge.refresh(cursor,()=>true,async()=>{throw new Error('unexpected classic scan');},signal());cursor=result.cursor??undefined;assert.ok(++steps<100);}while(cursor);return result;};
 return {base,root,folder,entries,start,refresh,queries:()=>queries,verifications:()=>verifications,revoke:()=>valid=false,changed:()=>view=false,policy:()=>revision='d'.repeat(64),close:()=>{bridges.forEach(v=>v.close());services.forEach(v=>v.close());indices.forEach(v=>v.close());sources.forEach(v=>v.close());rmSync(base,{recursive:true,force:true});}};
}
it('catalog service and worker resume a paginated private generation without discovery or native rebuild',async()=>{
 const f=fixture(250);try{
  const first=f.start();assert.equal((await f.refresh(first.bridge)).files,250);const calls=f.queries();assert.ok(calls>0);
  const before=readdirSync(f.folder).map(p=>{const s=statSync(join(f.folder,p));return [p,s.ino,s.mtimeMs];});assert.equal(before.length,1);first.service.close();first.bridge.close();
  const original=SourceIndex.prototype.snapshot;SourceIndex.prototype.snapshot=()=>{throw new Error('unexpected warm source projection');};
  try{const second=f.start();assert.equal((await f.refresh(second.bridge)).files,250);assert.equal((await second.index.search('value',0,()=>true,signal())).total,250);assert.equal(f.queries(),calls);}finally{SourceIndex.prototype.snapshot=original;}
  assert.deepEqual(readdirSync(f.folder).map(p=>{const s=statSync(join(f.folder,p));return [p,s.ino,s.mtimeMs];}),before);
 }finally{f.close();}
});
it('restored catalogue checks the current request signal and refuses native or permission revocation',async()=>{
 for(const mode of ['native','policy','authority']){const f=fixture();try{
  const {bridge,index}=f.start();await f.refresh(bridge);const done=new AbortController();await index.search('',0,()=>true,done.signal);done.abort();assert.equal((await index.search('',0,()=>true,signal())).total,5);
  if(mode==='native')f.changed();else if(mode==='policy')f.policy();else f.revoke();await assert.rejects(index.search('',0,()=>true,signal()));
 }finally{f.close();}}
});
it('catalogue protocol rejects caller checkpoints wrong cursors malformed masks and stale owners',async()=>{
 const f=fixture();try{
  const {service}=f.start(),authority={key:'session/profile',valid:()=>true};
  await assert.rejects(service.run({kind:'catalog',action:'manifest',checkpoint:{}},signal(),authority));
  const page:any=await service.run({kind:'catalog',action:'manifest'},signal(),authority);
  await assert.rejects(service.run({kind:'catalog',action:'index',cursor:page.cursor,mask:'AQAA',policy:'a'.repeat(64)},signal(),authority));
  await assert.rejects(service.run({kind:'catalog',action:'manifest',cursor:page.cursor,offset:0},signal(),{...authority,key:'other'}));
  await service.run({kind:'catalog',action:'manifest'},signal(),authority);
  await assert.rejects(service.run({kind:'catalog',action:'manifest',cursor:page.cursor,offset:0},signal(),authority));
 }finally{f.close();}
});
it('catalogue canonical checkpoints omit private host paths and inode stamps',async()=>{
 const f=fixture();try{const {bridge,index}=f.start();await f.refresh(bridge);const saved=await index.checkpoint(()=>true,signal());assert.equal(saved.root,'/project');assert.equal(JSON.stringify(saved).includes(f.root),false);assert.ok(saved.directories.every(v=>v[1]===''));}finally{f.close();}
});
it('native catalogue client supports the Linux abstract endpoint and bounded cancellation',async()=>{
 const token=randomBytes(32).toString('hex'),server=createServer({allowHalfOpen:true},socket=>{let text='';socket.on('data',data=>text+=data);socket.on('end',()=>{assert.equal(JSON.parse(text).action,'manifest');socket.end(JSON.stringify({available:false}));});});
 server.listen('\0sepia-catalog-'+token);await once(server,'listening');try{assert.deepEqual(await nativeCatalog(token)({action:'manifest'},signal()),{available:false});const abort=new AbortController();abort.abort();await assert.rejects(nativeCatalog(token)({},abort.signal));assert.throws(()=>nativeCatalog('../other'));}finally{await new Promise<void>(yes=>server.close(()=>yes()));}
});
it('failed catalogue refresh preserves a still-current published generation',async()=>{
 const f=fixture();try{const {bridge,index}=f.start();await f.refresh(bridge);const generation=index.generation;
  await assert.rejects(bridge.refresh('catalog:expired',()=>true,async()=>{throw new Error('unexpected');},signal()));
  assert.equal((await index.search('value',0,()=>true,signal(),generation)).total,5);
 }finally{f.close();}
});
it('private manifest progress does not disclose denied or unsupported file counts',async()=>{
 const f=fixture();try{const source=new SourceIndex(f.root),index=new MonorepoIndex(source,()=> 'a'.repeat(64));
  const bridge=new CatalogResume(index,async request=>({available:true,cursor:'opaque',total:1000,items:Array.from({length:48},(_,i)=>['secret'+((request.offset??0)+i)+'.txt',false]),next:(request.offset??0)+48}),()=>()=>false,()=> 'a'.repeat(64));
  try{const progress=await bridge.refresh(undefined,()=>false,async()=>{throw new Error('unexpected');},signal());assert.equal(Object.hasOwn(progress,'discovered'),false);assert.equal(progress.files,0);}finally{bridge.close();index.close();source.close();}
 }finally{f.close();}
});
it('classic refresh rebuilds imported entries before dropping native attestation',async()=>{
 const f=fixture();try{const {bridge,index}=f.start();await f.refresh(bridge);let calls=0,cursor:string|undefined;
  do{const result=await index.refresh(cursor,()=>true,async input=>{calls++;return {result:input.query.targets!.map(uri=>({uri,symbols:[{name:'rebuilt',kind:13,range:{start:{line:0,character:0},end:{line:0,character:1}}}]}))};},signal());cursor=result.cursor??undefined;}while(cursor);
  assert.ok(calls>0);assert.equal((await index.search('rebuilt',0,()=>true,signal())).total,5);f.changed();assert.equal((await index.search('rebuilt',0,()=>true,signal())).total,5);
 }finally{f.close();}
});
