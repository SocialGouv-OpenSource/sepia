import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readdirSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {catalogService,nativeCatalog} from '../supervisor/catalog-service.ts';
import {languageFailure} from '../supervisor/language-service.ts';
import {SemanticCatalogStore} from '../supervisor/semantic-catalog.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
import {SourceIndex} from '../extensions/lsp/source-index.ts';
import {CatalogResume} from '../extensions/lsp/catalog-resume.ts';
import {leased,LEASES} from './fixtures/lease-holder.ts';
import {setTimeout as delay} from 'node:timers/promises';
const signal=()=>new AbortController().signal;
function fixture(count=5){
 const base=mkdtempSync(join(tmpdir(),'sepia-catalog-service-')),root=join(base,'project'),folder=join(base,'catalog');mkdirSync(root);
 const entries=[{path:'.',directory:true}];for(let i=0;i<count;i++){const path=`source${i}.ts`;writeFileSync(join(root,path),'export const value=1;');entries.push({path,directory:false});}
 let valid=true,view=true,held=false,verified:any,revision='a'.repeat(64),queries=0,classics=0,verifications=0,fault:((input:any)=>Error|undefined)|undefined;const authority={key:'session/profile',valid:()=>valid};
 // `held` stands for a file of the native view under a write lease: the manifest and a
 // verification of names alone answer, a verification of contents cannot.
 const native=async(request:any,s:AbortSignal)=>{assert.equal(s.aborted,false);if(!view)return {available:false};if(held&&request.action==='verify'&&request.files===undefined)return {available:false};if(request.action==='manifest')return {available:true,identity:'b'.repeat(64),entries};verifications++;assert.equal(request.identity,'b'.repeat(64));assert.ok(request.indices===undefined||request.indices.every((i:number)=>i>0&&i<entries.length));return verified??{available:true,identity:'b'.repeat(64)};};
 // `fault` stands for the host language service failing a request: what it throws, if anything.
 const query=async(input:any)=>{queries++;const error=fault?.(input);if(error)throw error;return {result:input.query.targets.map((uri:string)=>({uri,symbols:[{name:'value',kind:13,range:{start:{line:0,character:0},end:{line:0,character:5}}}]}))};};
 const services:ReturnType<typeof catalogService>[]=[],bridges:CatalogResume[]=[],indices:MonorepoIndex[]=[],sources:SourceIndex[]=[];
 const start=(key=authority.key,hook?:(request:any)=>void)=>{
  const service=catalogService({root,namespace:'c'.repeat(64),store:new SemanticCatalogStore(folder),native},query);services.push(service);
  const source=new SourceIndex(root);sources.push(source);const index=new MonorepoIndex(source,()=>revision);indices.push(index);
  const bridge=new CatalogResume(index,(value,s)=>{hook?.(value);return service.run(value,s??signal(),{...authority,key});},()=>()=>true,()=>revision);bridges.push(bridge);
  return {service,index,bridge};
 };
 const refresh=async(bridge:CatalogResume)=>{let cursor:string|undefined,result:any,steps=0;do{result=await bridge.refresh(cursor,()=>true,async()=>{throw new Error('unexpected classic scan');},signal());cursor=result.cursor??undefined;assert.ok(++steps<100);}while(cursor);return result;};
 // The worker's own build, as a strict worker runs it when the host catalog steps aside.
 const classic=async(input:any)=>{classics++;return {result:input.query.targets.map((uri:string)=>({uri,symbols:[{name:'value',kind:13,range:{start:{line:0,character:0},end:{line:0,character:5}}}]}))};};
 const either=async(bridge:CatalogResume)=>{let cursor:string|undefined,result:any,steps=0;do{result=await bridge.refresh(cursor,()=>true,classic,signal());cursor=result.cursor??undefined;assert.ok(++steps<100);}while(cursor);return result;};
 return {base,root,folder,entries,start,refresh,either,fail:(f?:(input:any)=>Error|undefined)=>{fault=f;},classics:()=>classics,hold:(on:boolean)=>held=on,queries:()=>queries,verifications:()=>verifications,revoke:()=>valid=false,changed:()=>view=false,verifiedAs:(reply:any)=>verified=reply,policy:()=>revision='d'.repeat(64),close:()=>{bridges.forEach(v=>v.close());services.forEach(v=>v.close());indices.forEach(v=>v.close());sources.forEach(v=>v.close());rmSync(base,{recursive:true,force:true});}};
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
 // `identity` and `malformed` stand for a native view of another workspace and an answer
 // that is neither yes nor no: refused, not taken for a view that cannot attest.
 for(const mode of ['native','identity','malformed','policy','authority']){const f=fixture();try{
  const {bridge,index}=f.start();await f.refresh(bridge);const done=new AbortController();await index.search('',0,()=>true,done.signal);done.abort();assert.equal((await index.search('',0,()=>true,signal())).total,5);
  if(mode==='native')f.changed();else if(mode==='identity')f.verifiedAs({available:true,identity:'e'.repeat(64)});else if(mode==='malformed')f.verifiedAs({available:'no',identity:'b'.repeat(64)});else if(mode==='policy')f.policy();else f.revoke();await assert.rejects(index.search('',0,()=>true,signal()),mode);
 }finally{f.close();}}
});
it('catalogue protocol rejects caller checkpoints wrong cursors malformed masks and stale owners',async()=>{
 const f=fixture();try{
  const {service}=f.start(),authority={key:'session/profile',valid:()=>true};
  await assert.rejects(service.run({kind:'catalog',action:'manifest',checkpoint:{}},signal(),authority));
  const page:any=await service.run({kind:'catalog',action:'manifest'},signal(),authority);
  await assert.rejects(service.run({kind:'catalog',action:'index',cursor:page.cursor,mask:'AQAA',withheld:'AAA=',policy:'a'.repeat(64)},signal(),authority));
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
/** A host catalog over files, built and resumed under a worker read policy; the store
 * folder is shared by every run of one fixture. */
function configFixture(files:Record<string,string>){
 const base=mkdtempSync(join(tmpdir(),'sepia-catalog-config-')),root=join(base,'project'),folder=join(base,'catalog');mkdirSync(root);
 const entries=[{path:'.',directory:true}],folders=new Set<string>();
 for(const path of Object.keys(files).sort()){for(let at=path;at.includes('/');){at=at.slice(0,at.lastIndexOf('/'));folders.add(at);}mkdirSync(join(root,path,'..'),{recursive:true});writeFileSync(join(root,path),files[path]!);}
 for(const path of [...folders].sort())entries.push({path,directory:true});for(const path of Object.keys(files).sort())entries.push({path,directory:false});
 const native=async(request:any)=>request.action==='manifest'?{available:true,identity:'b'.repeat(64),entries}:{available:true,identity:'b'.repeat(64)};
 const query=async(input:any)=>({result:input.query.targets.map((uri:string)=>({uri,symbols:[{name:'answer',kind:13,range:{start:{line:0,character:0},end:{line:0,character:1}}}]}))});
 const run=async(policy:(file:string)=>boolean)=>{
  const asked:string[]=[],live=(file:string)=>{asked.push(file);return policy(file);};
  const service=catalogService({root,namespace:'c'.repeat(64),store:new SemanticCatalogStore(folder),native},query);
  const source=new SourceIndex(root),index=new MonorepoIndex(source,()=>'a'.repeat(64));
  const bridge=new CatalogResume(index,(value,s)=>service.run(value,s??signal(),{key:'session/profile',valid:()=>true}),()=>live,()=>'a'.repeat(64));
  try{let cursor:string|undefined,result:any;do{result=await bridge.refresh(cursor,live,async()=>{throw new Error('unexpected classic scan');},signal());cursor=result.cursor??undefined;}while(cursor);
   return {deps:await index.dependents('src/value.ts',live),asked};}
  finally{bridge.close();service.close();index.close();source.close();}
 };
 return {run,close:()=>rmSync(base,{recursive:true,force:true})};
}
const aliased={'tsconfig.json':JSON.stringify({compilerOptions:{paths:{'@app/*':['src/*']}}}),'src/value.ts':'export const answer=42;\n','apps/use.ts':"import {answer} from '@app/value';\nexport const x=answer;\n"};
it('host catalogue stops the config search at a withheld candidate whether or not it exists',async()=>{
 const deny=(file:string)=>!file.endsWith('/apps/tsconfig.json');
 for(const files of [aliased,{...aliased,'apps/tsconfig.json':'{}'}]){const f=configFixture(files);try{assert.deepEqual((await f.run(deny)).deps,[]);}finally{f.close();}}
 const f=configFixture(aliased);try{assert.deepEqual((await f.run(()=>true)).deps,['apps/use.ts']);}finally{f.close();}
});
it('host catalogue binds its persisted generation to the withheld config candidates',async()=>{
 const f=configFixture(aliased);
 try{assert.deepEqual((await f.run(file=>!file.endsWith('/apps/tsconfig.json'))).deps,[]);assert.deepEqual((await f.run(()=>true)).deps,['apps/use.ts']);}finally{f.close();}
});
it('worker read view hands the policy no path it would judge under another spelling',async()=>{
 const f=configFixture({...aliased,'odd\u00A0name.ts':'export const y=1;\n','odd\u00A0dir/z.ts':'export const z=1;\n'});
 try{const {asked}=await f.run(()=>true);assert.ok(asked.length>0);assert.deepEqual(asked.filter(p=>p.includes('\u00A0')),[]);}finally{f.close();}
});
it('catalogue protocol bounds the withheld config bits',async()=>{
 const f=fixture(3);try{
  const {service}=f.start(),authority={key:'session/profile',valid:()=>true};
  const index=async(fields:object)=>{const page:any=await service.run({kind:'catalog',action:'manifest'},signal(),authority);return service.run({kind:'catalog',action:'index',cursor:page.cursor,policy:'a'.repeat(64),mask:'Dw==',...fields},signal(),authority);};
  // Four entries, '.' then three files: two bits each, one byte.
  assert.equal(((await index({withheld:'Aw=='})) as any).available,true);
  for(const withheld of [undefined,'','AwA=','Aw','Aw=','BA==','Ax==',12])await assert.rejects(index(withheld===undefined?{}:{withheld}),JSON.stringify(withheld));
  const page:any=await service.run({kind:'catalog',action:'manifest'},signal(),authority);
  await assert.rejects(service.run({kind:'catalog',action:'manifest',cursor:page.cursor,offset:0,withheld:'AA=='},signal(),authority));
  await assert.rejects(service.run({kind:'catalog',action:'manifest',withheld:'AA=='},signal(),authority));
 }finally{f.close();}
});

/** A protocol fixture isolates worker view work from native source indexing. */
function viewFixture(total=300,steps=12,change?:'index'|'verify'){
 let calls=0,indexCalls=0,verifyCalls=0,live=true,published=false,middle=false;const abort=new AbortController();let onPolicy:(()=>void)|undefined;
 const fake={generation:0,restore:async(_saved:any,attest:(signal?:AbortSignal)=>Promise<void>)=>{await attest(abort.signal);middle=true;await attest(abort.signal);published=true;return {complete:true,files:total,omitted:0};}} as unknown as MonorepoIndex;
 const bridge=new CatalogResume(fake,async request=>{
  if(request.action==='manifest'){const offset=request.offset??0,end=Math.min(total,offset+48);return {available:true,cursor:'view',total,items:Array.from({length:end-offset},(_,i)=>['source'+(offset+i)+'.ts',false]),next:end===total?null:end};}
  if(request.action==='index'){indexCalls++;if(change==='index'&&indexCalls===2)live=false;return {available:true,complete:indexCalls>=steps,files:total,omitted:0,bytes:2};}
  if(request.action==='read')return {available:true,chunk:'{}',next:null};
  if(request.action==='verify'){verifyCalls++;if(change==='verify')live=false;return {available:true};}
  throw Error('unexpected catalog request');
 },()=>()=>{calls++;onPolicy?.();return live;},()=>'a'.repeat(64));
 const refresh=async()=>{let cursor:string|undefined;do{const p=await bridge.refresh(cursor,()=>true,async()=>{throw Error('unexpected fallback');},abort.signal);cursor=p.cursor??undefined;}while(cursor);};
 return {bridge,refresh,calls:()=>calls,indexCalls:()=>indexCalls,published:()=>published,middle:()=>middle,verifyCalls:()=>verifyCalls,onPolicy:(f:()=>void)=>onPolicy=f,abort};
}
it('worker catalogue evaluates one initial view and fresh final attestations across continuation steps',async()=>{
 const f=viewFixture();try{await f.refresh();assert.equal(f.published(),true);assert.equal(f.indexCalls(),12);assert.equal(f.calls(),300*5);}finally{f.bridge.close();}
});
it('worker catalogue revalidates live authority before and after host attestation with an unchanged rules revision',async()=>{
 for(const change of ['index','verify'] as const){const f=viewFixture(300,12,change);try{await assert.rejects(f.refresh(),/SEPIA_LSP_REFUSED/);assert.equal(f.published(),false);assert.equal(f.middle(),false);assert.equal(f.verifyCalls(),change==='index'?0:1);}finally{f.bridge.close();}}
});
it('worker catalogue view yields to cancellation before dispatching index work',async()=>{
 const f=viewFixture();let queued=false;try{f.onPolicy(()=>{if(!queued){queued=true;setImmediate(()=>f.abort.abort());}});await assert.rejects(f.refresh(),/SEPIA_LSP_REFUSED/);assert.equal(f.indexCalls(),0);assert.ok(f.calls()<=128);}finally{f.bridge.close();}
});

it('host catalogue bounds dense-graph policy work between event-loop turns',{timeout:120000},async()=>{
 const measurements:unknown[]=[];
 for(const count of [16,32,64]){
  const f=fixture(count),original=SourceIndex.prototype.snapshot;let calls=0,maxCalls=0,turnCalls=0,active=true,maxDelay=0,last=performance.now();
  const tick=()=>{maxCalls=Math.max(maxCalls,turnCalls);turnCalls=0;const now=performance.now();maxDelay=Math.max(maxDelay,now-last);last=now;if(active)setImmediate(tick);};setImmediate(tick);
  const counted=(allowed:(p:string)=>boolean)=>(path:string)=>{calls++;turnCalls++;assert.ok(turnCalls<=20000,'policy work must yield before accumulating across roots');return allowed(path);};
  SourceIndex.prototype.snapshot=function(target,allowed,options){const snapshot=original.call(this,target,counted(allowed),options),verify=snapshot.verify;return {...snapshot,verify:policy=>verify(counted(policy))};};
  try{
   const imports=Array.from({length:count},(_,i)=>`import './source${i}';`).join('');for(let i=0;i<count;i++)writeFileSync(join(f.root,`source${i}.ts`),imports);
   const start=performance.now(),{bridge}=f.start();assert.equal((await f.refresh(bridge)).files,count);
   measurements.push({files:count,policyCalls:calls,maxPolicyCallsPerTurn:Math.max(maxCalls,turnCalls),milliseconds:Math.round(performance.now()-start),maxObservedTurnMilliseconds:Math.round(maxDelay)});
  }finally{active=false;SourceIndex.prototype.snapshot=original;f.close();}
 }
 console.log('Dense catalogue qualification',JSON.stringify(measurements));
});
it('catalog service declares the omissions of its own projection, and the worker holds them to the restored catalog',async()=>{
 const f=fixture(3);try{
  writeFileSync(join(f.root,'huge.ts'),'export const huge="'+'x'.repeat(300<<10)+'";');f.entries.push({path:'huge.ts',directory:false});
  const first=f.start();const done=await f.refresh(first.bridge);
  assert.equal(done.files,4);assert.equal(done.omitted,1);assert.equal(done.partial,true);assert.deepEqual(done.omissions,[{path:'huge.ts',reason:'projection-too-large',kind:'root'}]);
  assert.equal((await first.index.search('',0,()=>true)).total,3);
  const refs:any=await first.index.references('huge.ts',0,0,0,()=>true,async()=>{throw new Error('no native query');});assert.equal(refs.notIndexed.reason,'projection-too-large');
  // A worker request cannot carry omissions of its own: the request fields are closed.
  const page:any=await first.service.run({kind:'catalog',action:'manifest'},signal(),{key:'session/profile',valid:()=>true});
  const again=(extra:object)=>first.service.run({kind:'catalog',action:'manifest',cursor:page.cursor,offset:0,...extra},signal(),{key:'session/profile',valid:()=>true});
  assert.equal(((await again({})) as any).available,true);
  for(const extra of [{omitted:0},{omissions:[]},{folders:[]}])await assert.rejects(again(extra));
 }finally{f.close();}
});
it('worker catalogue refuses a host count of omissions that is missing, out of bounds or not the restored one',async()=>{
 for(const omitted of [undefined,-1,1.5,'0',301,2]){
  let restored=false;
  const fake={generation:0,invalidate:()=>{},restore:async(_saved:any,attest:(signal?:AbortSignal)=>Promise<void>)=>{await attest();restored=true;return {complete:true,files:300,omitted:0};}} as unknown as MonorepoIndex;
  const bridge=new CatalogResume(fake,async request=>{
   if(request.action==='manifest'){const offset=request.offset??0,end=Math.min(300,offset+48);return {available:true,cursor:'view',total:300,items:Array.from({length:end-offset},(_,i)=>['source'+(offset+i)+'.ts',false]),next:end===300?null:end};}
   if(request.action==='index')return {available:true,complete:true,files:300,bytes:2,...(omitted===undefined?{}:{omitted})};
   if(request.action==='read')return {available:true,chunk:'{}',next:null};
   if(request.action==='verify')return {available:true};
   throw Error('unexpected catalog request');
  },()=>()=>true,()=>'a'.repeat(64));
  try{await assert.rejects(async()=>{let cursor:string|undefined;do{const p=await bridge.refresh(cursor,()=>true,async()=>{throw Error('unexpected fallback');});cursor=p.cursor??undefined;}while(cursor);},/SEPIA_LSP_REFUSED/,String(omitted));
   assert.equal(restored,omitted===2,String(omitted));}finally{bridge.close();}
 }
});
it('catalog service never persists an omission a write lease caused: a restart after the lease indexes the file',{skip:!LEASES,timeout:20000},async()=>{
 const f=fixture(3);try{
  writeFileSync(join(f.root,'leased.ts'),'export const leased=1;');f.entries.push({path:'leased.ts',directory:false});
  // The lease outlasts both builds (the host's, then the worker's own), whatever the load of the
  // machine: it is ended by the test once the first catalog is built, not by a timer.
  const holder=await leased(join(f.root,'leased.ts'),10);
  try{
   // The host's catalog holds the lease omission: it hands it to no worker, which builds its own.
   const first=f.start();const during=await f.either(first.bridge);assert.deepEqual(during.omissions,[{path:'leased.ts',reason:'unreadable',kind:'root'}]);
   assert.ok(f.classics()>0,'the worker built its own catalog');assert.equal(first.index.holdsTransient(),true,'the worker keeps its own lease omission transient');
  }finally{holder.end();}
  await delay(1200);
  // The restart: a new host service and worker, the same store and workspace identity, the file untouched.
  const used=f.classics();const second=f.start();const after=await f.refresh(second.bridge);assert.equal(after.omitted,0);assert.equal((await second.index.search('',0,()=>true)).total,4);assert.equal(f.classics(),used);
  const answer:any=await second.index.references('leased.ts',0,0,0,()=>true,async()=>({result:[]}));assert.equal(answer.notIndexed,undefined);
 }finally{f.close();}
});
it('host catalog store refuses to save a catalog holding a lease omission',{skip:!LEASES,timeout:20000},async()=>{
 const base=mkdtempSync(join(tmpdir(),'sepia-transient-store-')),root=join(base,'p');mkdirSync(root);
 const source=new SourceIndex(root),index=new MonorepoIndex(source);
 try{
  writeFileSync(join(root,'a.ts'),'export const a=1;');writeFileSync(join(root,'leased.ts'),'export const b=1;');
  const query=async(input:any)=>({result:input.query.targets.map((uri:string)=>({uri,symbols:[]}))});
  const holder=await leased(join(root,'leased.ts'),0.05);
  try{let p:any=await index.refresh(undefined,()=>true,query);while(p.cursor)p=await index.refresh(p.cursor,()=>true,query);assert.equal(p.omitted,1);}finally{holder.end();}
  assert.equal(index.holdsTransient(),true);
  const binding={namespace:'a'.repeat(64),workspace:'b'.repeat(64),view:'c'.repeat(64),attest:async()=>{}};
  assert.equal(await new SemanticCatalogStore(join(base,'store')).save(index,binding,()=>true,signal()),false);
 }finally{index.close();source.close();rmSync(base,{recursive:true,force:true});}
});
it('catalog service steps aside when the native view cannot attest a file under a lease, and the worker builds its own catalog',async()=>{
 const f=fixture(3);try{
  f.hold(true);const first=f.start();const done=await f.either(first.bridge);
  assert.equal(done.complete,true);assert.equal(done.files,3);assert.ok(f.classics()>0,'the worker built its own catalog');
  // Once the native view attests again, the host catalog serves, and the worker builds nothing.
  f.hold(false);const used=f.classics();const second=f.start();const after=await f.either(second.bridge);assert.equal(after.files,3);assert.equal(f.classics(),used);
 }finally{f.close();}
});
it('catalog service steps aside when a lease starts during the download of its catalog',async()=>{
 const f=fixture(3);try{
  const first=f.start(undefined,request=>{if(request?.action==='read')f.hold(true);});
  const done=await f.either(first.bridge);assert.equal(done.complete,true);assert.equal(done.files,3);assert.ok(f.classics()>0,'the worker built its own catalog');
 }finally{f.close();}
});
it('catalog service refuses the attestation of a restored catalog that the native view cannot attest',async()=>{
 const f=fixture(3);try{
  const first=f.start(undefined,request=>{if(request?.action==='verify')f.hold(true);});
  await assert.rejects(f.either(first.bridge),/SEPIA_CATALOG_REFUSED/);assert.equal(f.classics(),0);
 }finally{f.close();}
});
it('host catalog store judges a lease omission on the generation it checkpoints, after its attestation',{skip:!LEASES,timeout:20000},async()=>{
 const base=mkdtempSync(join(tmpdir(),'sepia-transient-toctou-')),root=join(base,'p');mkdirSync(root);
 const source=new SourceIndex(root),index=new MonorepoIndex(source);
 try{
  writeFileSync(join(root,'a.ts'),'export const a=1;');writeFileSync(join(root,'leased.ts'),'export const b=1;');
  const query=async(input:any)=>({result:input.query.targets.map((uri:string)=>({uri,symbols:[]}))});
  const build=async()=>{let p:any=await index.refresh(undefined,()=>true,query);while(p.cursor)p=await index.refresh(p.cursor,()=>true,query);return p;};
  assert.equal((await build()).omitted,0);assert.equal(index.holdsTransient(),false);
  // While the store awaits its attestation, a refresh publishes a generation that holds a lease omission.
  let republished=false;
  const binding={namespace:'a'.repeat(64),workspace:'b'.repeat(64),view:'c'.repeat(64),attest:async()=>{
   if(republished)return;republished=true;
   // The next refresh projects every root again instead of reusing the unchanged ones: it meets the lease.
   index.invalidate();const holder=await leased(join(root,'leased.ts'),0.05);
   try{assert.equal((await build()).omitted,1);}finally{holder.end();}
  }};
  assert.equal(await new SemanticCatalogStore(join(base,'store')).save(index,binding,()=>true,signal()),false);
  assert.equal(republished,true);assert.equal(index.holdsTransient(),true);
 }finally{index.close();source.close();rmSync(base,{recursive:true,force:true});}
});
it('host catalog store stores no checkpoint of a generation that moved before it is stored',async()=>{
 const base=mkdtempSync(join(tmpdir(),'sepia-moved-store-')),root=join(base,'p');mkdirSync(root);
 class Moving extends MonorepoIndex {override async checkpoint(...args:Parameters<MonorepoIndex['checkpoint']>){const saved=await super.checkpoint(...args);this.invalidate();return saved;}}
 const source=new SourceIndex(root),index=new Moving(source);
 try{
  writeFileSync(join(root,'a.ts'),'export const a=1;');
  const query=async(input:any)=>({result:input.query.targets.map((uri:string)=>({uri,symbols:[]}))});
  let p:any=await index.refresh(undefined,()=>true,query);while(p.cursor)p=await index.refresh(p.cursor,()=>true,query);
  const binding={namespace:'a'.repeat(64),workspace:'b'.repeat(64),view:'c'.repeat(64),attest:async()=>{}};
  assert.equal(await new SemanticCatalogStore(join(base,'store')).save(index,binding,()=>true,signal()),false);assert.equal(index.holdsTransient(),false);
 }finally{index.close();source.close();rmSync(base,{recursive:true,force:true});}
});
it('catalog service answers a native failure of a symbol batch as nativeFailed to the worker',async()=>{
 const f=fixture(2);try{
  const {service}=f.start(),authority={key:'session/profile',valid:()=>true};
  const batch={query:{action:'symbols_batch',path:'source0.ts',targets:['source0.ts']},sources:[{path:'source0.ts',text:'export const value=1;'}]};
  f.fail(()=>languageFailure());assert.deepEqual(await service.run(batch,signal(),authority),{nativeFailed:true});
  f.fail();assert.ok(Array.isArray(((await service.run(batch,signal(),authority)) as any).result));
 }finally{f.close();}
});
it('catalog service passes on a native failure of another action and any other error of a symbol batch',async()=>{
 const f=fixture(2);try{
  const {service}=f.start(),authority={key:'session/profile',valid:()=>true};
  const batch={query:{action:'symbols_batch',path:'source0.ts',targets:['source0.ts']},sources:[{path:'source0.ts',text:'export const value=1;'}]};
  const symbols={query:{action:'symbols',path:'source0.ts'},sources:[{path:'source0.ts',text:'export const value=1;'}]};
  f.fail(()=>languageFailure());await assert.rejects(service.run(symbols,signal(),authority),/SEPIA_LSP_NATIVE_FAILED/);
  f.fail(()=>new Error('SEPIA_LSP_REFUSED'));await assert.rejects(service.run(batch,signal(),authority),/SEPIA_LSP_REFUSED/);
 }finally{f.close();}
});
it('catalog service steps aside and stores nothing when a symbol batch failed natively, then serves once it answers',async()=>{
 const f=fixture(2);try{
  // The Python root's batch of the host's own index fails natively while the TypeScript
  // roots are indexed: its catalog holds a transient omission, which it neither stores
  // nor hands to the worker, which builds its own.
  writeFileSync(join(f.root,'extra.py'),'value = 1\n');f.entries.push({path:'extra.py',directory:false});
  f.fail(input=>input?.query?.action==='symbols_batch'&&String(input.query.path).endsWith('.py')?languageFailure():undefined);
  const first=f.start();const done=await f.either(first.bridge);
  assert.equal(done.complete,true);assert.equal(done.files,3);assert.ok(f.classics()>0,'the worker built its own catalog');
  const stored=()=>{try{return readdirSync(f.folder);}catch(error:any){if(error?.code==='ENOENT')return [];throw error;}};
  assert.deepEqual(stored(),[],'no catalog holding a native failure is stored');
  f.fail();const used=f.classics();const second=f.start();const after=await f.either(second.bridge);
  assert.equal(after.files,3);assert.equal(after.omitted,0);assert.equal(f.classics(),used,'the host catalog serves');assert.equal(stored().length,1);
 }finally{f.close();}
});
