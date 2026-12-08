import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,rmSync,readdirSync,writeFileSync,symlinkSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SemanticCache,queryWithCache} from '../extensions/lsp/semantic-cache.ts';
const namespace='a'.repeat(64),signal=()=>new AbortController().signal;
function fixture(limits={entries:8,bytes:4096}){const root=mkdtempSync(join(tmpdir(),'sepia-semantic-cache-'));const folder=join(root,'cache');return {root,folder,cache:()=>new SemanticCache(folder,limits),close:()=>rmSync(root,{recursive:true,force:true})};}
it('semantic artifacts survive owner restart and bind exact sources, scope and runtime',async()=>{
 const f=fixture();let calls=0;const compute=async()=>({result:{symbols:['name'+(++calls)]}});
 try{
  const first=await f.cache().run(namespace,{sources:[{path:'a.ts',text:'one'}]},signal(),compute);
  assert.equal(first.cache,'stored');const again=await f.cache().run(namespace,{sources:[{path:'a.ts',text:'one'}]},signal(),compute);
  assert.equal(again.cache,'hit');assert.deepEqual(again.value,first.value);assert.equal(calls,1);
  for(const [scope,input] of [[namespace,{sources:[{path:'a.ts',text:'two'}]}],['b'.repeat(64),{sources:[{path:'a.ts',text:'one'}]}],[namespace,{sources:[{path:'b.ts',text:'one'}]}]] as const)await f.cache().run(scope,input,signal(),compute);
  assert.equal(calls,4);assert.ok(readdirSync(f.folder).every(n=>/^[a-f0-9]{64}\.json$/.test(n)));assert.ok(readdirSync(f.folder).every(n=>!readFileSync(join(f.folder,n),'utf8').includes('sources')));
 }finally{f.close();}
});
it('semantic persistence bounds entries and bytes and refuses unsafe cache paths',async()=>{
 const f=fixture({entries:2,bytes:1024});try{
  for(let i=0;i<5;i++)await f.cache().run(namespace,{i},signal(),async()=>({result:'x'.repeat(100)}));
  assert.ok(readdirSync(f.folder).length<=2);assert.ok(readdirSync(f.folder).reduce((n,p)=>n+readFileSync(join(f.folder,p)).length,0)<=1024);
  const outside=join(f.root,'outside');writeFileSync(outside,'unchanged');const name=readdirSync(f.folder)[0]!;rmSync(join(f.folder,name));symlinkSync(outside,join(f.folder,name));
  await assert.rejects(f.cache().run(namespace,{other:true},signal(),async()=>({result:1})));assert.equal(readFileSync(outside,'utf8'),'unchanged');
 }finally{f.close();}
});
it('semantic artifacts recover interrupted staging and corruption without publishing cancelled work',async()=>{
 const f=fixture();let calls=0;const compute=async()=>({result:++calls});try{
  await f.cache().run(namespace,{a:1},signal(),compute);const name=readdirSync(f.folder)[0]!;writeFileSync(join(f.folder,name),'broken');writeFileSync(join(f.folder,'pending'),'interrupted',{mode:0o600});
  assert.equal((await f.cache().run(namespace,{a:1},signal(),compute)).value.result,2);assert.ok(!readdirSync(f.folder).includes('pending'));
  const abort=new AbortController();await assert.rejects(f.cache().run(namespace,{a:2},abort.signal,async()=>{abort.abort();return {result:3};}));
  assert.equal((await f.cache().run(namespace,{a:2},signal(),compute)).cache,'stored');
  const stopped=new AbortController();stopped.abort();await assert.rejects(f.cache().run(namespace,{a:1},stopped.signal,compute));
 }finally{f.close();}
});

it('semantic cache validates budgets, request identities and artifact envelopes',async()=>{
 const f=fixture();try{
  for(const limits of [{entries:0,bytes:1024},{entries:8193,bytes:1024},{entries:1.5,bytes:1024},{entries:1,bytes:0},{entries:1,bytes:(64<<20)+1}])assert.throws(()=>new SemanticCache(f.folder,limits));
  for(const path of ['relative','/',f.folder+'/../cache'])assert.throws(()=>new SemanticCache(path));
  await assert.rejects(f.cache().run('bad',{},signal(),async()=>1));await assert.rejects(f.cache().run(namespace,{large:'x'.repeat(2<<20)},signal(),async()=>1));
  let calls=0;const compute=async()=>({result:++calls});await f.cache().run(namespace,{key:1},signal(),compute);
  for(const change of [(v:any)=>v.version=2,(v:any)=>v.key='0'.repeat(64),(v:any)=>v.sha256='bad',(v:any)=>v.data=JSON.stringify({result:'forged'}),(v:any)=>v.extra=true]){
   const name=readdirSync(f.folder)[0]!;const v=JSON.parse(readFileSync(join(f.folder,name),'utf8'));change(v);writeFileSync(join(f.folder,name),JSON.stringify(v));
   const before=calls;const answer=await f.cache().run(namespace,{key:1},signal(),compute);assert.equal(calls,before+1);assert.equal(answer.cache,'stored');assert.equal(answer.value.result,calls);
  }
  await assert.rejects(f.cache().run(namespace,{failure:1},signal(),async()=>{throw new Error('native failure');}));
  assert.equal((await f.cache().run(namespace,{failure:1},signal(),compute)).cache,'stored');
 }finally{f.close();}
});
it('semantic cache refuses foreign entries and oversized records and bypasses oversized answers',async()=>{
 const {chmodSync,linkSync}=await import('node:fs');
 for(const mode of ['unknown','hardlink','public','oversized','directory','top-public']){const f=fixture({entries:8,bytes:2<<20});try{
  await f.cache().run(namespace,{first:true},signal(),async()=>({result:1}));const name=readdirSync(f.folder)[0]!;
  if(mode==='unknown')writeFileSync(join(f.folder,'unexpected'),'x',{mode:0o600});
  if(mode==='hardlink')linkSync(join(f.folder,name),join(f.root,'linked'));
  if(mode==='top-public')chmodSync(f.folder,0o755);
  if(mode==='public')chmodSync(join(f.folder,name),0o644);
  if(mode==='oversized')writeFileSync(join(f.folder,name),'x'.repeat((512<<10)+1));
  if(mode==='directory'){rmSync(join(f.folder,name));symlinkSync(f.root,join(f.folder,name));}
  if(mode!=='unknown')await assert.rejects(f.cache().run(namespace,{first:true},signal(),async()=>({result:2})));
  await assert.rejects(f.cache().run(namespace,{second:true},signal(),async()=>({result:2})));
 }finally{f.close();}}
 const f=fixture({entries:8,bytes:2<<20});try{assert.equal((await f.cache().run(namespace,{},signal(),async()=>({result:'x'.repeat(512<<10)}))).cache,'bypassed');assert.equal(readdirSync(f.folder).length,0);}finally{f.close();}
});
it('semantic service cache hits retain admission, source validation and edit exclusion',async()=>{
 const {languageService}=await import('../supervisor/language-service.ts');const f=fixture();try{
  const request={query:{action:'symbols',path:'a.ts'},sources:[{path:'a.ts',text:'export const x=1;'}]};const cached={result:[],scope:{files:['a.ts']}};
  await f.cache().run(namespace,request,signal(),async()=>cached);
  const run=languageService({program:'/nonexistent-sepia-lsp-cache/controller',cgroup:'/sys/fs/cgroup/own'},{cache:f.cache(),namespace});
  assert.equal((await run(request,signal()) as any).cache,'hit');await assert.rejects(run({...request,query:{...request.query,command:'evil'}},signal()));
  const stopped=new AbortController();stopped.abort();await assert.rejects(run(request,stopped.signal));
  const edits={...request,query:{action:'formatting',path:'a.ts'}};await f.cache().run(namespace,edits,signal(),async()=>cached);await assert.rejects(run(edits,signal()));
  let release!:()=>void;const blocked=languageService({program:'/nonexistent',cgroup:'/sys/fs/cgroup/own'},{cache:{run:async()=>{await new Promise<void>(r=>release=r);return {value:cached,cache:'hit'};}} as any,namespace});
  const pending=blocked(request,signal());await assert.rejects(blocked(request,signal()));release();await pending;
 }finally{f.close();}
});

it('semantic cache hits avoid a full cache-directory scan',async()=>{
 const {default:fs}=await import('node:fs');const {syncBuiltinESMExports}=await import('node:module');const f=fixture();try{
  await f.cache().run(namespace,{},signal(),async()=>({result:1}));const original=fs.opendirSync;let scans=0;
  try{fs.opendirSync=((...args:any[])=>{scans++;return (original as any)(...args);}) as typeof fs.opendirSync;syncBuiltinESMExports();assert.equal((await f.cache().run(namespace,{},signal(),async()=>{throw new Error('native query repeated');})).cache,'hit');assert.equal(scans,0,'cache hit scanned unrelated artifacts');}
  finally{fs.opendirSync=original;syncBuiltinESMExports();}
 }finally{f.close();}
});
it('semantic cache rejects revoked host authority before artifact publication',async()=>{
 const f=fixture();let valid=true;try{
  await assert.rejects((f.cache().run as any)(namespace,{},signal(),async()=>{valid=false;return {result:1};},()=>valid));
  valid=true;assert.equal((await f.cache().run(namespace,{},signal(),async()=>({result:2}))).cache,'stored');
 }finally{f.close();}
});

it('semantic cache fallback preserves exactly one computation and never masks native failure or revocation',async()=>{
 for(const after of [false,true]){let calls=0;const cache={run:async(_n:any,_i:any,_s:any,compute:any)=>{if(after)await compute();throw new Error('disk full');}};
  const answer=await queryWithCache(cache as any,namespace,{},signal(),async()=>({result:++calls}));assert.equal(calls,1);assert.equal(answer.cache,'bypassed');assert.equal(answer.value.result,1);
 }
 let calls=0;const cache={run:async(_n:any,_i:any,_s:any,compute:any)=>compute()};
 await assert.rejects(queryWithCache(cache as any,namespace,{},signal(),async()=>{calls++;throw new Error('native failed');}),/native failed/);assert.equal(calls,1);
 const abort=new AbortController();await assert.rejects(queryWithCache(cache as any,namespace,{},abort.signal,async()=>{abort.abort();return 1;}));
 let valid=true;await assert.rejects(queryWithCache(cache as any,namespace,{},signal(),async()=>{valid=false;return 1;},{key:'scope',valid:()=>valid}));
});
it('semantic artifacts isolate host authorities without losing same-authority restart reuse',async()=>{
 const f=fixture();let calls=0;try{const compute=async()=>({result:++calls});
  const first=await queryWithCache(f.cache(),namespace,{},signal(),compute,{key:'first',valid:()=>true});assert.equal(first.cache,'stored');
  assert.equal((await queryWithCache(f.cache(),namespace,{},signal(),compute,{key:'second',valid:()=>true})).cache,'stored');assert.equal(calls,2);
  assert.equal((await queryWithCache(f.cache(),namespace,{},signal(),compute,{key:'first',valid:()=>true})).cache,'hit');assert.equal(calls,2);
  await assert.rejects(queryWithCache(f.cache(),namespace,{},signal(),compute,{key:'first',valid:()=>false}));
  await assert.rejects(queryWithCache(f.cache(),namespace,{},signal(),compute,{key:'x'.repeat(4097),valid:()=>true}));
 }finally{f.close();}
});
