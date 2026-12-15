import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {it} from 'node:test';
import {PassThrough} from 'node:stream';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,mkdirSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LspClient,queryLsp,validLspResult} from '../supervisor/lsp-client.ts';
import {languageInput,languageResult} from '../supervisor/language-service.ts';
import {sourceSnapshot} from '../extensions/lsp/snapshot.ts';
import {readRegularBytes} from '../extensions/shared/regular-file.ts';
const frame=(v:unknown)=>{const s=JSON.stringify(v);return Buffer.from(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`);};
async function refusedWithin(promise:Promise<unknown>,client:LspClient){
 let timer:ReturnType<typeof setTimeout>;try{await assert.rejects(Promise.race([promise,new Promise((_yes,no)=>{timer=setTimeout(()=>no(new Error('probe deadline: refusal missing')),1000);})]),/SEPIA_LSP_REFUSED/);}finally{clearTimeout(timer!);client.close();}
}
function pair(){const input=new PassThrough(),output=new PassThrough();const client=new LspClient(input,output);return {input,output,client};}
it('LSP framing handles fragmented UTF-8 and refuses protocol ambiguity',{timeout:3000},async()=>{
 const {client,output}=pair();const answer=client.request('test');const bytes=frame({jsonrpc:'2.0',id:1,result:{value:'é😀'}});for(const byte of bytes)output.write(Buffer.from([byte]));assert.deepEqual(await answer,{value:'é😀'});client.close();
 for(const body of [Buffer.from('Content-Length: 2\r\nContent-Length: 2\r\n\r\n{}'),Buffer.from('Content-Length: 1048577\r\n\r\n'),Buffer.from('x'.repeat(4097)),frame({jsonrpc:'2.0',id:2,result:null}),frame({jsonrpc:'1.0',id:1,result:null}),frame({jsonrpc:'2.0',id:1,result:null,error:{}}),frame({jsonrpc:'2.0',id:1}),Buffer.from('Content-Length: 2\r\n\r\n'+String.fromCharCode(255,255),'latin1')]){
  const {client,output}=pair();const answer=client.request('test');output.write(body);await refusedWithin(answer,client);
 }
});
it('LSP rejects server edits and registrations without executing them',{timeout:3000},async()=>{
 const {client,input,output}=pair();let sent='';input.on('data',b=>sent+=b);const pending=client.request('test');output.write(frame({jsonrpc:'2.0',id:'evil',method:'workspace/applyEdit',params:{edit:{changes:{}}}}));assert.match(sent,/-32601/);assert.doesNotMatch(sent,/"applied":true/);output.write(frame({jsonrpc:'2.0',id:1,error:{message:'untrusted-secret'}}));await assert.rejects(pending,/^Error: SEPIA_LSP_REFUSED$/);client.close();
});
it('LSP closes pending requests on pipe end, cancellation and output budgets',{timeout:3000},async()=>{
 for(const event of ['end','close','bytes','frames']){const {client,output}=pair();const request=client.request('wait');const rejected=refusedWithin(request,client);
  if(event==='end')output.end();else if(event==='close')client.close();else if(event==='bytes')for(let i=0;i<18;i++)output.write(frame({jsonrpc:'2.0',method:'window/logMessage',params:{message:'x'.repeat(500000)}}));else for(let i=0;i<4097;i++)output.write(frame({jsonrpc:'2.0',method:'window/logMessage'}));await rejected;client.close();}
});
it('LSP bounds a source path in bytes, as the owner and the index do',()=>{
 // A path of two-byte letters fits 512 UTF-16 units long before 512 bytes; the owner counts bytes.
 const input=(path:string)=>({query:{action:'symbols' as const,path},sources:[{path,text:''}]});
 for(const path of ['é'.repeat(254)+'.ts','é'.repeat(254)+'a.ts'])assert.equal(languageInput(input(path)).query.path,path);
 for(const path of ['é'.repeat(254)+'ab.ts','é'.repeat(300)+'.ts'])assert.throws(()=>languageInput(input(path)),/^Error: SEPIA_LSP_REFUSED$/);
});
it('LSP validates source closure, positions and result locations',()=>{
 const good={query:{action:'definition',path:'a.ts',line:0,character:2},sources:[{path:'a.ts',text:'😀x'}]};assert.deepEqual(languageInput(good),good);
 for(const bad of [{...good,command:'evil'},{...good,query:{...good.query,action:'__proto__'}},{...good,query:{...good.query,line:1}},{...good,query:{...good.query,character:4}},{...good,sources:[...good.sources,...good.sources]},{...good,sources:Array.from({length:257},(_,i)=>({path:i===0?'a.ts':i+'.ts',text:'😀x'}))},{...good,sources:[{path:'a.ts',text:'x'.repeat((256<<10)+1)}]}])assert.throws(()=>languageInput(bad),/SEPIA_LSP_REFUSED/);
 for(const path of ['../a.ts','/a.ts','.env.ts','node_modules/a.ts','a//b.ts','a\\b.ts','a\nb.ts','a.json'])assert.throws(()=>languageInput({...good,sources:[{path,text:''}]}));
 const paths=new Set(['a.ts']);assert.deepEqual(languageResult({uri:'file:///project/a.ts'},paths),{uri:'a.ts'});assert.deepEqual(languageResult({targetUri:'file:///server/lib.es5.d.ts'},paths),{targetUri:'typescript:lib.es5.d.ts'});
 for(const uri of ['file:///etc/passwd','file:///project/secret.ts','file://remote/project/a.ts','https://example.test/a','file:///project/a.ts#x'])assert.throws(()=>languageResult({uri},paths));
});
it('LSP snapshot excludes denied content, links and executable configuration before indexing',()=>{
 const root=mkdtempSync(join(tmpdir(),'sepia-index-'));try{
  writeFileSync(join(root,'a.ts'),'import { secret } from "./secret";');writeFileSync(join(root,'secret.ts'),'SYNTHETIC_DENIED');writeFileSync(join(root,'tsconfig.json'),'{}');mkdirSync(join(root,'node_modules'));writeFileSync(join(root,'node_modules/x.ts'),'ignored');symlinkSync(join(root,'secret.ts'),join(root,'link.ts'));
  const snapshot=sourceSnapshot(root,'a.ts',f=>!f.endsWith('secret.ts'));assert.deepEqual(snapshot.sources,[{path:'a.ts',text:'import { secret } from "./secret";'}]);assert.ok(snapshot.omitted>=1);assert.throws(()=>snapshot.verify(()=>false));assert.throws(()=>sourceSnapshot(root,'../secret.ts',()=>true));
  let physical='';const read=readRegularBytes(join(root,'a.ts'),1024,{follow:false,authorize:p=>{physical=p;return false;}});assert.equal(physical,join(root,'a.ts'));assert.ok(!('bytes' in read));
 }finally{rmSync(root,{recursive:true,force:true});}
});
it('LSP refuses a missing capability instead of returning a fake empty success',{timeout:3000},async()=>{
 const {client,output}=pair();const result=queryLsp(client,{action:'definition',path:'a.ts',line:0,character:0},'x');output.write(frame({jsonrpc:'2.0',id:1,result:{capabilities:{positionEncoding:'utf-16'}}}));await assert.rejects(result,/SEPIA_LSP_REFUSED/);client.close();
});

it('LSP result validation refuses acknowledgements and malformed ranges',()=>{
 const range={start:{line:0,character:0},end:{line:0,character:1}},location={uri:'file:///project/a.ts',range};
 for(const action of ['definition','references','hover','symbols','diagnostics'] as const)assert.equal(!!validLspResult(action,{status:'dispatched'}),false);
 assert.equal(!!validLspResult('definition',[location]),true);assert.equal(!!validLspResult('references',[location]),true);
 assert.equal(!!validLspResult('hover',{contents:{kind:'plaintext',value:'const x: 1'},range}),true);
 assert.equal(!!validLspResult('symbols',[{name:'x',kind:13,location}]),true);
 assert.equal(!!validLspResult('diagnostics',{kind:'full',items:[{range,message:'bad type'}]}),true);
 assert.equal(!!validLspResult('definition',[{...location,range:{start:{line:0,character:2},end:{line:0,character:1}}}]),false);
 assert.equal(!!validLspResult('diagnostics',{kind:'unchanged',items:[]}),false);
});

it('immutable language packaging includes the base declarations and excludes executable extras',{timeout:3000},async()=>{
 const {strictLanguageFile}=await import(new URL('../scripts/strict-package.mjs',import.meta.url).href);
 for(const name of ['tsc','lib.d.ts','lib.es5.d.ts','lib.es2025.promise.d.ts'])assert.equal(strictLanguageFile(name),true);
 for(const name of ['tsc.js','../lib.d.ts','lib..d.ts','lib.evil.js','plugin.ts'])assert.equal(strictLanguageFile(name),false);
 assert.deepEqual(languageResult({uri:'file:///server/lib.d.ts'},new Set()),{uri:'typescript:lib.d.ts'});
});

it('LSP malformed result URIs produce only the generic refusal',()=>{
 for(const uri of ['http://[bad','file:///project/%zz'])assert.throws(()=>languageResult({uri},new Set()),/^Error: SEPIA_LSP_REFUSED$/);
});

it('LSP snapshot bounds source counts and aggregate bytes',()=>{
 for(const kind of ['files','bytes']){
  const root=mkdtempSync(join(tmpdir(),'sepia-index-limit-'));try{
   const count=kind==='files'?257:5;for(let i=0;i<count;i++)writeFileSync(join(root,i+'.ts'),`import './${i+1}';\n`+(kind==='files'?'':'x'.repeat((256<<10)-32)));
   assert.throws(()=>sourceSnapshot(root,'0.ts',()=>true),/SEPIA_LSP_REFUSED/);
  }finally{rmSync(root,{recursive:true,force:true});}
 }
});

it('LSP multilingual packets reject mixed families and malformed modules',()=>{
 for(const path of ['a.py','a.pyi','a.go'])assert.equal(languageInput({query:{action:'symbols',path},sources:[{path,text:''}]}).query.path,path);
 for(const module of ['../escape','x\ny','x/y/..','x'.repeat(201)])assert.throws(()=>languageInput({query:{action:'symbols',path:'a.go'},sources:[{path:'a.go',text:''}],module}),/SEPIA_LSP_REFUSED/);
 for(const path of [null,42,{},[]])assert.throws(()=>languageInput({query:{action:'symbols',path},sources:[{path:'a.ts',text:''}]}),/^Error: SEPIA_LSP_REFUSED$/);
 assert.throws(()=>languageInput({query:{action:'symbols',path:'a.go'},sources:[{path:'a.go',text:''},{path:'b.py',text:''}]}));
 assert.throws(()=>languageInput({query:{action:'symbols',path:'a.py'},sources:[{path:'a.py',text:''}],module:'x'}));
});
it('LSP accepts only the read-only diagnostic registration',async()=>{
 const {validDiagnosticRegistration}=await import('../supervisor/lsp-client.ts');
 const good={id:'d',method:'textDocument/diagnostic',registerOptions:{documentSelector:null}};assert.equal(validDiagnosticRegistration({registrations:[good]}),true);
 for(const registrations of [[],[good,good],[{...good,method:'workspace/executeCommand'}],[{...good,id:''}],[{...good,registerOptions:{documentSelector:[{pattern:'/**'}]}}]])assert.equal(validDiagnosticRegistration({registrations}),false);
 const p=pair();const pending=p.client.registeredDiagnostics();p.client.close();await assert.rejects(pending,/SEPIA_LSP_REFUSED/);
});

it('LSP Go SDK excludes optional object files and test fixtures',async()=>{
 const {strictGoSource}=await import(new URL('../scripts/strict-package.mjs',import.meta.url).href);
 for(const path of ['fmt/print.go','runtime/asm_amd64.s','crypto/internal/boring/boring.go'])assert.equal(strictGoSource(path),true);
 for(const path of ['cmd','cmd/go/main.go','runtime/testdata/probe/main.go','fmt/print_test.go','crypto/internal/boring/syso/goboringcrypto_linux_amd64.syso'])assert.equal(strictGoSource(path),false);
});

it('LSP diagnostics negotiates only the read-only pull registration',async()=>{
 const p=pair();let sent='';p.input.on('data',b=>sent+=b);const result=queryLsp(p.client,{action:'diagnostics',path:'use.py'},'x: int = "wrong"');void result.catch(()=>{});
 p.output.write(frame({jsonrpc:'2.0',id:1,result:{capabilities:{}}}));await new Promise(r=>setImmediate(r));
 p.output.write(frame({jsonrpc:'2.0',id:'registration',method:'client/registerCapability',params:{registrations:[{id:'diagnostics',method:'textDocument/diagnostic',registerOptions:{documentSelector:null,interFileDependencies:true,workspaceDiagnostics:false}}]}}));await new Promise(r=>setImmediate(r));
 assert.match(sent,/"id":"registration","result":null/);
 p.output.write(frame({jsonrpc:'2.0',id:'refresh',method:'workspace/diagnostic/refresh'}));assert.match(sent,/"id":"refresh","result":null/);assert.match(sent,/"method":"textDocument\/diagnostic"/);
 const report={kind:'full',items:[{message:'wrong type',range:{start:{line:0,character:0},end:{line:0,character:1}}}]};
 p.output.write(frame({jsonrpc:'2.0',id:2,result:report}));await new Promise(r=>setImmediate(r));p.output.write(frame({jsonrpc:'2.0',id:3,result:null}));assert.deepEqual(await result,report);p.client.close();
});

it('LSP release inputs verify server bytes and forbid module replacements',async()=>{
 const {verifiedTypeScriptFile,pinnedGopls}=await import(new URL('../scripts/strict-package.mjs',import.meta.url).href);
 const manifest=JSON.parse(readFileSync(new URL('../language-servers/typescript-7.0.2.json',import.meta.url),'utf8'));
 const body=readFileSync(new URL('../node_modules/@typescript/typescript-linux-x64/lib/lib.d.ts',import.meta.url));assert.equal(verifiedTypeScriptFile(manifest,'lib/lib.d.ts',body),true);
 const changed=Buffer.from(body);changed[0]^=1;assert.equal(verifiedTypeScriptFile(manifest,'lib/lib.d.ts',changed),false);assert.equal(verifiedTypeScriptFile(manifest,'lib/extra.d.ts',body),false);
 const good={Path:'golang.org/x/tools/gopls',Version:'v0.21.1'};assert.equal(pinnedGopls(good),true);assert.equal(pinnedGopls({...good,Version:'v0.20.0'}),false);assert.equal(pinnedGopls({...good,Replace:{Dir:'/project/replacement'}}),false);
});

it('LSP normalizes only the pinned Go completed diagnostic report',async()=>{
 const {completedDiagnostic}=await import('../supervisor/lsp-client.ts');const report={kind:'',items:[]};assert.deepEqual(completedDiagnostic('go',report),{kind:'full',items:[]});
 assert.equal(completedDiagnostic('python',report),report);for(const bad of [{kind:'',items:null},{kind:'',items:[],status:'dispatched'},{kind:'unchanged',items:[]}])assert.equal(completedDiagnostic('go',bad),bad);
});

it('LSP release budget includes per-file allocation before product admission',async()=>{
 const {runtimeFitsProduct}=await import(new URL('../scripts/strict-package.mjs',import.meta.url).href);
 assert.equal(runtimeFitsProduct({dataBytes:487934642,entries:28935}),true);
 for(const value of [{dataBytes:700<<20,entries:30000},{dataBytes:-1,entries:1},{dataBytes:1,entries:-1},{dataBytes:1,entries:1.5}])assert.equal(runtimeFitsProduct(value),false);
});

it('LSP release host budget includes the backing archive',async()=>{
 const {runtimeFitsHost}=await import(new URL('../scripts/strict-package.mjs',import.meta.url).href);
 assert.equal(runtimeFitsHost({size:600*2**20,dataBytes:600*2**20,entries:10000}),true);
 assert.equal(runtimeFitsHost({size:900*2**20,dataBytes:600*2**20,entries:10000}),false);
 for(const size of [-1,0,Infinity,Number.MAX_SAFE_INTEGER+1])assert.equal(runtimeFitsHost({size,dataBytes:1,entries:1}),false);
 for(const entries of [0,65537])assert.equal(runtimeFitsHost({size:1,dataBytes:1,entries}),false);
});


it('LSP build download verifies bytes and stops oversized streams before publication', {skip: !process.env.SEPIA_TEST_PYRIGHT_ARCHIVE},()=>{
 const script=new URL('../scripts/language-assets.mjs',import.meta.url).pathname;
 const code=`
  import assert from 'node:assert/strict';
  import {readFileSync,writeFileSync} from 'node:fs';
  import {pathToFileURL} from 'node:url';
  const [script,archive,mode]=process.argv.slice(1);
  const good=readFileSync(archive);if(mode==='corrupt')good[0]^=1;
  globalThis.fetch=async(url,options)=>{
   assert.equal(url,'https://registry.npmjs.org/pyright/-/pyright-1.1.407.tgz');
   assert.equal(options.redirect,'error');assert.ok(options.signal instanceof AbortSignal);
   return {ok:mode!=='http',body:(async function*(){
    if(mode==='oversize'){yield Buffer.alloc(33<<20);writeFileSync('overread','');}
    else yield good;
   })()};
  };
  process.argv=[process.execPath,script,'fetch'];await import(pathToFileURL(script).href);
 `;
 for(const mode of ['valid','corrupt','oversize','http']){
  const root=mkdtempSync(join(tmpdir(),'sepia-download-'));
  try{
   const run=spawnSync(process.execPath,['--input-type=module','-e',code,script,process.env.SEPIA_TEST_PYRIGHT_ARCHIVE!,mode],{cwd:root,encoding:'utf8',timeout:30000});
   assert.equal(run.status===0,mode==='valid',run.stderr);
   const output=join(root,'.scratch/language-assets/pyright-1.1.407.tgz');
   assert.equal(existsSync(output),mode==='valid');assert.equal(existsSync(join(root,'overread')),false);
   if(mode==='valid')assert.deepEqual(readFileSync(output),readFileSync(process.env.SEPIA_TEST_PYRIGHT_ARCHIVE!));
  }finally{rmSync(root,{recursive:true,force:true});}
 }
});
