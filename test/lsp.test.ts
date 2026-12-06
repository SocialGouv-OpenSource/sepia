import assert from 'node:assert/strict';
import {it} from 'node:test';
import {PassThrough} from 'node:stream';
import {mkdtempSync,writeFileSync,mkdirSync,symlinkSync,rmSync} from 'node:fs';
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
  const snapshot=sourceSnapshot(root,'a.ts',f=>!f.endsWith('secret.ts'));assert.deepEqual(snapshot.sources,[{path:'a.ts',text:'import { secret } from "./secret";'}]);assert.ok(snapshot.omitted>=4);assert.throws(()=>snapshot.verify(()=>false));assert.throws(()=>sourceSnapshot(root,'../secret.ts',()=>true));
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
   const count=kind==='files'?257:5;for(let i=0;i<count;i++)writeFileSync(join(root,i+'.ts'),kind==='files'?'':'x'.repeat(256<<10));
   assert.throws(()=>sourceSnapshot(root,'0.ts',()=>true),/SEPIA_LSP_REFUSED/);
  }finally{rmSync(root,{recursive:true,force:true});}
 }
});
