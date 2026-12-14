import assert from 'node:assert/strict';
import {it} from 'node:test';
import {languageService,isLanguageFailure} from '../supervisor/language-service.ts';
it('LSP host service receives real definitions and settles the native owner',{timeout:15000},async t=>{
 const program=process.env.SEPIA_TEST_LSP_CONTROLLER,cgroup=process.env.SEPIA_TEST_CGROUP;if(!program||!cgroup){t.skip('requires immutable native LSP fixture and delegated cgroup');return;}
 const run=languageService({program,cgroup});const result=await run({query:{action:'definition',path:'use.ts',line:1,character:14},sources:[{path:'value.ts',text:'export const answer = 42;\n'},{path:'use.ts',text:'import { answer } from "./value";\nconsole.log(answer);\n'}]},AbortSignal.timeout(10000));assert.match(JSON.stringify(result),/value.ts/);
});

it('LSP missing controller settles refusal without an outstanding owner',{timeout:3000},async()=>{
 const run=languageService({program:'/nonexistent-sepia-lsp-fixture/controller',cgroup:'/sys/fs/cgroup/own'});
 for(let i=0;i<2;i++)await assert.rejects(run({query:{action:'symbols',path:'a.ts'},sources:[{path:'a.ts',text:'export const x=1;'}]},AbortSignal.timeout(1000)),/SEPIA_LSP_REFUSED/);
});

for(const language of ['typescript','python','go'] as const)it(`LSP real ${language} provides navigation, symbols and diagnostics`,{timeout:180000},async t=>{
 const program=process.env.SEPIA_TEST_LSP_CONTROLLER,cgroup=process.env.SEPIA_TEST_CGROUP;if(!program||!cgroup){t.skip('requires immutable native LSP fixture and delegated cgroup');return;}
 const run=languageService({program,cgroup});
 const sources=language==='typescript'?[{path:'value.ts',text:'export const answer = 42;\n'},{path:'use.ts',text:'import {answer} from "./value";\nexport const Result = answer;\nexport const bad: number = "wrong";\n'}]:language==='python'?[{path:'value.py',text:'answer: int = 42\n'},{path:'use.py',text:'from value import answer\nresult = answer\nbad: int = "wrong"\n'}]:[{path:'value.go',text:'package sample\nconst Answer = 42\n'},{path:'use.go',text:'package sample\nvar Result = Answer\nvar Bad int = "wrong"\n'}];
 const path=language==='typescript'?'use.ts':language==='python'?'use.py':'use.go',character=language==='typescript'?23:language==='python'?10:15;
 for(const action of ['definition','references','hover','symbols','workspace_symbols','diagnostics']){
  const value=await run({query:{action,path,line:1,character,query:language==='python'?'result':'Result'},sources},AbortSignal.timeout(30000)) as any;
  if(action==='definition')assert.match(JSON.stringify(value.result),language==='typescript'?/value.ts/:language==='python'?/value.py/:/value.go/);
  if(action==='references')assert.ok(value.result.length>=2);
  if(action==='hover')assert.ok(value.result?.contents);
  if(action==='symbols')assert.ok(value.result.length>=2);
  if(action==='diagnostics')assert.ok(value.result.items.length>=1);
  if(action==='workspace_symbols')assert.ok(Array.isArray(value.result)&&value.result.length>=1);
 }
});

it('LSP cancellation settles a stuck owner and blocks uncertain reuse',{timeout:15000},async()=>{
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const root=mkdtempSync(join(tmpdir(),'sepia-lsp-stuck-'));try{
  const program=join(root,'controller');writeFileSync(program,`#!${process.execPath}\nprocess.on('SIGTERM',()=>{});setTimeout(()=>process.exit(0),8000);`,{mode:0o700});
  const run=languageService({program,cgroup:'/sys/fs/cgroup/own'}),request={query:{action:'symbols',path:'a.ts'},sources:[{path:'a.ts',text:'export const x=1;'}]};const began=performance.now();
  await assert.rejects(run(request,AbortSignal.timeout(200)),/SEPIA_LSP_REFUSED/);assert.ok(performance.now()-began<6000,'cancellation waited for unresponsive owner');
  const next=performance.now();await assert.rejects(run(request,new AbortController().signal),/SEPIA_LSP_REFUSED/);assert.ok(performance.now()-next<300,'uncertain owner was admitted again');
 }finally{rmSync(root,{recursive:true,force:true});}
});

for(const language of ['typescript','python','go'] as const)it(`LSP real ${language} batches semantic symbols and prepares rename edits`,{timeout:120000},async t=>{
 const program=process.env.SEPIA_TEST_LSP_CONTROLLER,cgroup=process.env.SEPIA_TEST_CGROUP;if(!program||!cgroup){t.skip('requires immutable native LSP fixture and delegated cgroup');return;}
 const run=languageService({program,cgroup});const extension=language==='typescript'?'ts':language==='python'?'py':'go';
 const sources=language==='typescript'?[{path:'value.ts',text:'export const answer = 42;\n'},{path:'use.ts',text:'import {answer} from "./value";\nexport const result=answer;\n'}]:language==='python'?[{path:'value.py',text:'answer = 42\n'},{path:'use.py',text:'from value import answer\nresult = answer\n'}]:[{path:'value.go',text:'package sample\nconst Answer = 42\n'},{path:'use.go',text:'package sample\nvar Result = Answer\n'}];
 const path='value.'+extension;
 const batch=await run({query:{action:'symbols_batch',path,targets:sources.map(s=>s.path)},sources},AbortSignal.timeout(30000)) as any;
 assert.equal(batch.result.length,2);assert.ok(batch.result.every((x:any)=>x.symbols.length>=1));
 const rename=await run({query:{action:'rename',path,line:language==='go'?1:0,character:language==='typescript'?14:language==='python'?3:8,newName:language==='go'?'Renamed':'renamed'},sources},AbortSignal.timeout(30000)) as any;
 assert.ok(rename.result.changes.some((x:any)=>x.path==='use.'+extension));assert.ok(rename.result.changes.every((x:any)=>x.edits.length>0));
 if(language==='go'){
  const formatted=await run({query:{action:'formatting',path:'a.go'},sources:[{path:'a.go',text:'package sample\nvar X=1\n'}]},AbortSignal.timeout(30000)) as any;assert.ok(formatted.result.changes[0].edits.length>0);
  const actions=await run({query:{action:'code_actions',path:'a.go',line:1,character:0},sources:[{path:'a.go',text:'package sample\nvar X = 1\n'}]},AbortSignal.timeout(30000)) as any;assert.deepEqual(actions.result.actions,[]);
  const fix=await run({query:{action:'code_actions',path:'a.go',line:1,character:0},sources:[{path:'a.go',text:'package sample\nimport "fmt"\nvar X = 1\n'}]},AbortSignal.timeout(30000)) as any;assert.ok(fix.result.actions.some((a:any)=>a.changes.length>0),'real organize imports edit missing');
 }
});

for(const language of ['typescript','python','go'] as const)it(`LSP real ${language} resolves incoming and outgoing calls`,{timeout:90000},async t=>{
 const program=process.env.SEPIA_TEST_LSP_CONTROLLER,cgroup=process.env.SEPIA_TEST_CGROUP;if(!program||!cgroup){t.skip('requires immutable native LSP fixture and delegated cgroup');return;}
 const run=languageService({program,cgroup});
 const sources=language==='typescript'?[{path:'core.ts',text:'export function leaf() { return 1; }\nexport function branch() { return leaf(); }\n'},{path:'use.ts',text:'import {branch} from "./core";\nexport function root() { return branch(); }\n'}]:language==='python'?[{path:'core.py',text:'def leaf():\n    return 1\ndef branch():\n    return leaf()\n'},{path:'use.py',text:'from core import branch\ndef root():\n    return branch()\n'}]:[{path:'core.go',text:'package sample\nfunc Leaf() int { return 1 }\nfunc Branch() int { return Leaf() }\n'},{path:'use.go',text:'package sample\nfunc Root() int { return Branch() }\n'}];
 const path=sources[0]!.path,line=language==='typescript'?1:2,character=language==='typescript'?18:language==='python'?6:8;
 for(const action of ['incoming_calls','outgoing_calls']){
  const value=await run({query:{action,path,line,character},sources},AbortSignal.timeout(30000)) as any;
  assert.ok(value.result.items.length>=1,'real hierarchy missing');
  const calls=value.result.items.flatMap((v:any)=>v.calls),key=action==='incoming_calls'?'from':'to',name=action==='incoming_calls'?'root':'leaf';
  assert.ok(calls.some((c:any)=>c[key].name.toLowerCase()===name),'actual call edge missing: '+JSON.stringify(value.result));
  assert.ok(calls.some((c:any)=>c.fromRanges.length>0),'call site missing');assert.doesNotMatch(JSON.stringify(value.result),/"data":/);
 }
});


it('LSP persistent monorepo shards survive a fresh catalog and confirm paginated callers',{timeout:180000},async t=>{
 const program=process.env.SEPIA_TEST_LSP_CONTROLLER,cgroup=process.env.SEPIA_TEST_CGROUP;if(!program||!cgroup){t.skip('requires immutable native LSP fixture and delegated cgroup');return;}
 const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {SemanticCache}=await import('../extensions/lsp/semantic-cache.ts');const {SourceIndex}=await import('../extensions/lsp/source-index.ts');const {MonorepoIndex}=await import('../extensions/lsp/monorepo-index.ts');const {CallGraph}=await import('../extensions/lsp/call-graph.ts');
 const root=mkdtempSync(join(tmpdir(),'sepia-native-persistent-'));const namespace='c'.repeat(64);
 try{
  for(let restart=0;restart<2;restart++){
   const project=join(root,'project'+restart);mkdirSync(project);writeFileSync(join(project,'core.ts'),'export function leaf(){return 1;}\n');writeFileSync(join(project,'style.css'),'body {}');writeFileSync(join(project,'data.json'),'{"value":1}');
   for(const i of Array.from({length:35},(_,i)=>restart?34-i:i))writeFileSync(join(project,`caller${i}.ts`),`import './style.css'; import data from './data.json'; import {leaf} from './core'; export function root${i}(){return leaf();}\n`);
   const source=new SourceIndex(project),catalog=new MonorepoIndex(source),graph=new CallGraph(source,catalog),run=languageService({program,cgroup},{cache:new SemanticCache(join(root,'cache')),namespace});
   const statuses:string[]=[];const query=async(input:any,signal?:AbortSignal)=>{const value=await run(input,signal??AbortSignal.timeout(30000)) as any;statuses.push(value.cache);return value;};
   try{
    let page=await catalog.refresh(undefined,()=>true,query);while(page.cursor)page=await catalog.refresh(page.cursor,()=>true,query);assert.equal(page.files,36);if(restart)assert.ok(statuses.every(v=>v==='hit'));
    const callers=new Set<string>();let offset=0;
    for(;;){const value=await graph.neighbors('incoming_calls','core.ts',0,18,offset,()=>true,query,undefined,page.generation);if(restart)assert.ok(statuses.every(v=>v==='hit'));for(const entry of value.items)for(const call of entry.calls)callers.add(call.from.uri);if(value.next===null)break;offset=value.next;}
    assert.equal(callers.size,35);assert.ok(callers.has('caller34.ts'));
    await assert.rejects(graph.neighbors('incoming_calls','core.ts',0,18,0,p=>!p.endsWith('caller34.ts'),query));
   }finally{catalog.close();source.close();}
  }
 }finally{rmSync(root,{recursive:true,force:true});}
});

it('LSP native results survive cache read and post-compute write failures',{timeout:15000},async t=>{
 const program=process.env.SEPIA_TEST_LSP_CONTROLLER,cgroup=process.env.SEPIA_TEST_CGROUP;if(!program||!cgroup){t.skip('requires immutable native LSP fixture and delegated cgroup');return;}
 const input={query:{action:'symbols',path:'a.ts'},sources:[{path:'a.ts',text:'export const answer=1;'}]};
 for(const after of [false,true]){let computes=0;const cache={run:async(_namespace:any,_input:any,_signal:any,compute:any)=>{if(after){computes++;await compute();}throw Object.assign(new Error('cache storage unavailable'),{code:'ENOSPC'});}};
  const run=languageService({program,cgroup},{cache:cache as any,namespace:'f'.repeat(64)});const result=await run(input,AbortSignal.timeout(5000)) as any;assert.equal(result.cache,'bypassed');assert.match(JSON.stringify(result.result),/answer/);assert.equal(computes,after?1:0);
 }
});

/** A fake native controller: a node script that owns fd 3 (packet), 4 (lifetime) and
 * 5 (diagnostic) as the real one does, with `body` as its behaviour. */
async function fakeController(body:string,use:(program:string)=>Promise<void>){
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const root=mkdtempSync(join(tmpdir(),'sepia-lsp-fake-'));
 try{const program=join(root,'controller');writeFileSync(program,`#!${process.execPath}\nconst fs=process.getBuiltinModule('node:fs');\n${body}`,{mode:0o700});await use(program);}
 finally{rmSync(root,{recursive:true,force:true});}
}
const batchRequest={query:{action:'symbols_batch',path:'a.ts',targets:['a.ts']},sources:[{path:'a.ts',text:'export const x=1;'}]};
const nativeFailed=(error:unknown)=>isLanguageFailure(error)&&(error as Error).message==='SEPIA_LSP_NATIVE_FAILED';
const refused=(error:unknown)=>!isLanguageFailure(error)&&(error as Error).message==='SEPIA_LSP_REFUSED';
// Answers a symbol batch over LSP framing, then exits 78 with a plain refusal.
const ANSWERING=`let pending=Buffer.alloc(0);const send=v=>{const b=Buffer.from(JSON.stringify(v));process.stdout.write(Buffer.concat([Buffer.from('Content-Length: '+b.length+'\\r\\n\\r\\n'),b]));};
process.stdin.on('data',c=>{pending=Buffer.concat([pending,c]);for(;;){const at=pending.indexOf('\\r\\n\\r\\n');if(at<0)return;const size=Number(/Content-Length: (\\d+)/i.exec(pending.subarray(0,at).toString())[1]);if(pending.length<at+4+size)return;const m=JSON.parse(pending.subarray(at+4,at+4+size).toString());pending=pending.subarray(at+4+size);
 if(m.method==='initialize')send({jsonrpc:'2.0',id:m.id,result:{capabilities:{documentSymbolProvider:true}}});
 else if(m.method==='textDocument/documentSymbol')send({jsonrpc:'2.0',id:m.id,result:[]});
 else if(m.method==='shutdown')send({jsonrpc:'2.0',id:m.id,result:null});
 else if(m.method==='exit'){fs.writeSync(5,'SEPIA_CONTROLLER_REFUSED\\n');process.stdout.end(()=>process.exit(78));}}});`;

it('LSP native session the controller ends before any answer with a plain refusal is a language failure',{timeout:15000},async()=>{
 // The packet carries the owner's limit: the fake refuses with another status unless it is the one given.
 await fakeController(`const packet=JSON.parse(fs.readFileSync(3,'utf8'));fs.writeSync(5,'SEPIA_CONTROLLER_REFUSED\\n');process.exit(packet.LimitMS===5000?78:1);`,async program=>{
  const run=languageService({program,cgroup:'/sys/fs/cgroup/own',limitMs:5000});
  await assert.rejects(run(batchRequest,new AbortController().signal),nativeFailed);
  // A settled language failure leaves the service usable: the next request is judged on its own.
  await assert.rejects(run(batchRequest,new AbortController().signal),nativeFailed);
 });
});
it('LSP native session whose language server died before any answer, the owner exiting cleanly, is a language failure',{timeout:15000},async()=>{
 // The owner's own shape: it ends the output when the server dies and exits 0 with no
 // code, the server's status being no error of its.
 await fakeController(`fs.readFileSync(3);process.exit(0);`,async program=>{
  await assert.rejects(languageService({program,cgroup:'/sys/fs/cgroup/own'})(batchRequest,new AbortController().signal),nativeFailed);
 });
});
it('LSP native session that answered then outlives the host limit stays a refusal',{timeout:15000},async()=>{
 const late=ANSWERING.replace("else if(m.method==='exit'){fs.writeSync(5,'SEPIA_CONTROLLER_REFUSED\\n');process.stdout.end(()=>process.exit(78));}","else if(m.method==='exit')setTimeout(()=>process.exit(0),5000);");
 assert.notEqual(late,ANSWERING);
 await fakeController(late,async program=>{
  await assert.rejects(languageService({program,cgroup:'/sys/fs/cgroup/own',limitMs:2000})(batchRequest,new AbortController().signal),refused);
 });
});
it('LSP native session ended with an admission code stays a refusal',{timeout:15000},async()=>{
 await fakeController(`fs.writeSync(5,'SEPIA_CONTROLLER_CAPACITY\\n');process.exit(78);`,async program=>{
  await assert.rejects(languageService({program,cgroup:'/sys/fs/cgroup/own'})(batchRequest,new AbortController().signal),refused);
 });
});
it('LSP native session that ends with another status stays a refusal',{timeout:15000},async()=>{
 await fakeController(`process.exit(1);`,async program=>{
  await assert.rejects(languageService({program,cgroup:'/sys/fs/cgroup/own'})(batchRequest,new AbortController().signal),refused);
 });
});
it('LSP native session that answered then exits with a refusal stays a refusal',{timeout:15000},async()=>{
 await fakeController(ANSWERING,async program=>{
  await assert.rejects(languageService({program,cgroup:'/sys/fs/cgroup/own'})(batchRequest,new AbortController().signal),refused);
 });
});
it('LSP malformed frame stays a refusal even when the controller then exits with a plain refusal',{timeout:15000},async()=>{
 await fakeController(`process.stdout.write('garbage\\r\\n\\r\\n');process.on('SIGTERM',()=>{fs.writeSync(5,'SEPIA_CONTROLLER_REFUSED\\n');process.exit(78);});setInterval(()=>{},1000);`,async program=>{
  await assert.rejects(languageService({program,cgroup:'/sys/fs/cgroup/own'})(batchRequest,new AbortController().signal),refused);
 });
});
it('LSP host limit on a session that never answers is a language failure',{timeout:15000},async()=>{
 await fakeController(`setInterval(()=>{},1000);`,async program=>{
  const run=languageService({program,cgroup:'/sys/fs/cgroup/own',limitMs:200});const began=performance.now();
  await assert.rejects(run(batchRequest,new AbortController().signal),nativeFailed);assert.ok(performance.now()-began<5000,'the owner limit was not applied');
 });
});
it('LSP host limit on an owner that does not settle stays a refusal and blocks reuse',{timeout:15000},async()=>{
 await fakeController(`process.on('SIGTERM',()=>{});setInterval(()=>{},1000);`,async program=>{
  const run=languageService({program,cgroup:'/sys/fs/cgroup/own',limitMs:200});
  await assert.rejects(run(batchRequest,new AbortController().signal),refused);
  const next=performance.now();await assert.rejects(run(batchRequest,new AbortController().signal),refused);assert.ok(performance.now()-next<300,'uncertain owner was admitted again');
 });
});
it('LSP caller abort during native cleanup stays a refusal',{timeout:15000},async()=>{
 // The host limit fires first; the caller aborts while the owner is still settling.
 await fakeController(`process.on('SIGTERM',()=>setTimeout(()=>process.exit(0),600));setInterval(()=>{},1000);`,async program=>{
  const run=languageService({program,cgroup:'/sys/fs/cgroup/own',limitMs:100}),caller=new AbortController();setTimeout(()=>caller.abort(),300);
  await assert.rejects(run(batchRequest,caller.signal),refused);
 });
});
it('LSP caller abort of a session that never answers stays a refusal',{timeout:15000},async()=>{
 await fakeController(`setInterval(()=>{},1000);`,async program=>{
  await assert.rejects(languageService({program,cgroup:'/sys/fs/cgroup/own'})(batchRequest,AbortSignal.timeout(200)),refused);
 });
});
it('LSP host service refuses an owner time limit outside its bounds',()=>{
 for(const limitMs of [0,-1,1.5,30001,Number.NaN])assert.throws(()=>languageService({program:'/nonexistent',cgroup:'/sys/fs/cgroup/own',limitMs}),/SEPIA_LSP_REFUSED/);
 assert.doesNotThrow(()=>languageService({program:'/nonexistent',cgroup:'/sys/fs/cgroup/own',limitMs:30000}));
});
