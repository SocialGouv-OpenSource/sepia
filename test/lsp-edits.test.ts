import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {validLspResult} from '../supervisor/lsp-client.ts';
import {workspaceEdits,editResult,validTextEdits} from '../extensions/lsp/edit-data.ts';
import {applyTextEdits,EditProposals} from '../extensions/lsp/edit-proposals.ts';
import {SourceIndex} from '../extensions/lsp/source-index.ts';
import {MonorepoIndex} from '../extensions/lsp/monorepo-index.ts';
const range=(start:number,end:number)=>({start:{line:0,character:start},end:{line:0,character:end}});
it('LSP edits reject resource operations, commands, annotations, foreign URIs and versions',()=>{
 const paths=new Set(['a.ts']);const edit={range:range(0,1),newText:'b'};
 assert.deepEqual(workspaceEdits({changes:{'file:///project/a.ts':[edit]}},paths),[{path:'a.ts',edits:[edit]}]);
 for(const value of [null,{documentChanges:[{kind:'delete',uri:'file:///project/a.ts'}]},{changes:{'file:///etc/passwd':[edit]}},{changes:{'file://host/project/a.ts':[edit]}},{changes:{'file:///project/a.ts?x':[edit]}},{changes:{'file:///project/a.ts':[{...edit,annotationId:'consent'}]}},{changes:{},changeAnnotations:{}},{documentChanges:[{textDocument:{uri:'file:///project/a.ts',version:2},edits:[edit]}]}])assert.throws(()=>workspaceEdits(value,paths));
 assert.deepEqual(editResult('code_actions',[{title:'run',command:'exec',edit:{changes:{'file:///project/a.ts':[edit]}}},{title:'unresolved',data:{}},{title:'safe',edit:{changes:{'file:///project/a.ts':[edit]}}}], 'a.ts',paths),{actions:[{title:'safe',kind:'',changes:[{path:'a.ts',edits:[edit]}]}]});
 assert.equal(validTextEdits([{range:range(2,1),newText:'x'}]),false);
 assert.deepEqual(editResult('code_actions',null,'a.ts',paths),{actions:[]});assert.equal(validLspResult('code_actions',null),true);
});
it('LSP text edits preserve UTF-16 boundaries and reject overlap or excess output',()=>{
 const text='a😀b\r\nnext';assert.equal(applyTextEdits(text,[{range:range(1,3),newText:'X'}]),'aXb\r\nnext');
 for(const edits of [[{range:range(2,3),newText:'x'}],[{range:range(0,3),newText:'x'},{range:range(1,3),newText:'y'}],[{range:range(0,0),newText:'x'},{range:range(0,0),newText:'y'}],[{range:range(0,1),newText:'\ud800'}],[{range:range(0,1),newText:'x'.repeat(256<<10)}]])assert.throws(()=>applyTextEdits(text,edits));
});
function fixture(revision?:(policy:string)=>string){const root=mkdtempSync(join(tmpdir(),'sepia-edit-plan-')),source=new SourceIndex(root);let policy='one';const index=new MonorepoIndex(source,()=>revision?revision(policy):policy);const edits=new EditProposals(source,index,()=>revision?revision(policy):policy);writeFileSync(join(root,'a.ts'),'a');
 return {root,source,index,edits,policy:(p:string)=>{policy=p;},prepare:()=>edits.prepare('formatting',{path:'a.ts'},()=>true,async()=>({result:{changes:[{path:'a.ts',edits:[{range:range(0,1),newText:'b'}]}]}})) as Promise<any>,close:()=>{edits.close();index.close();source.close();rmSync(root,{recursive:true,force:true});}};
}
it('LSP proposal preparation writes nothing and application uses only the nested edit tool',async()=>{
 const f=fixture();try{const p=await f.prepare();assert.equal(readFileSync(join(f.root,'a.ts'),'utf8'),'a');let called=0;
  const result=await f.edits.apply(p.proposal,()=>true,async(name,args:any)=>{assert.equal(name,'edit');assert.deepEqual(args,{path:join(f.root,'a.ts'),edits:[{oldText:'a',newText:'b'}]});called++;writeFileSync(join(f.root,'a.ts'),'b');return {};});
  assert.deepEqual(result,{complete:true,completed:['a.ts'],uncertain:[]});assert.equal(called,1);await assert.rejects(f.edits.apply(p.proposal,()=>true,async()=>({})));
 }finally{f.close();}
});
it('LSP proposal refuses stale files, policy drift, expiry and cancellation before dispatch',async t=>{
 for(const mode of ['file','policy','permission','abort']){const f=fixture();try{const p=await f.prepare();if(mode==='file')writeFileSync(join(f.root,'a.ts'),'changed');if(mode==='policy')f.policy('two');let called=0;let result:any;
  try{result=await f.edits.apply(p.proposal,()=>mode!=='permission',async()=>{called++;return {};},mode==='abort'?AbortSignal.abort():undefined);}catch{}
  assert.equal(called,0);assert.notEqual(result?.complete,true);
 }finally{f.close();}}
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture();try{const p=await f.prepare();t.mock.timers.tick(120001);await assert.rejects(f.edits.apply(p.proposal,()=>true,async()=>({})));}finally{f.close();t.mock.timers.reset();}
});
it('LSP application records uncertain writes and never rolls them back',async()=>{
 const f=fixture();try{const p=await f.prepare();const result=await f.edits.apply(p.proposal,()=>true,async()=>{writeFileSync(join(f.root,'a.ts'),'another writer');throw new Error('lost result');});assert.equal(result.complete,false);assert.deepEqual(result.uncertain,['a.ts']);assert.equal(readFileSync(join(f.root,'a.ts'),'utf8'),'another writer');}finally{f.close();}
});

it('LSP proposals preserve ordinary SDK line endings and BOM, and refuse mixed endings',async()=>{
 const {createEditTool}=await import('@earendil-works/pi-coding-agent');
 for(const prefix of ['', '\uFEFF'])for(const ending of ['\n','\r\n']){
  const f=fixture();try{const before='const a=1;'+ending;writeFileSync(join(f.root,'a.ts'),prefix+before);
   const p=await f.edits.prepare('formatting',{path:'a.ts'},()=>true,async()=>({result:{changes:[{path:'a.ts',edits:[{range:{start:{line:0,character:0},end:{line:1,character:0}},newText:'const a = 1;\n'}]}]}})) as any;
   const tool=createEditTool(f.root);const applied=await f.edits.apply(p.proposal,()=>true,async(_name,args:any)=>tool.execute('lsp-test',args));
   assert.equal(applied.complete,true,JSON.stringify(applied));assert.equal(readFileSync(join(f.root,'a.ts'),'utf8'),prefix+'const a = 1;'+ending);
  }finally{f.close();}
 }
 for(const before of ['a\r\nb\n','a\rb','a']){const f=fixture();try{writeFileSync(join(f.root,'a.ts'),before);await assert.rejects(f.edits.prepare('formatting',{path:'a.ts'},()=>true,async()=>({result:{changes:[{path:'a.ts',edits:[{range:range(0,1),newText:before==='a'?'\uFEFFb':'b'}]}]}})));}finally{f.close();}}
});

it('LSP unrelated refused formatting preserves an active rename continuation',async()=>{
 const f=fixture();try{
  const symbol={name:'answer',kind:13,range:range(0,1),selectionRange:range(0,1)};
  for(let i=0;i<20;i++)writeFileSync(join(f.root,`use${i}.ts`),"import './a';");
  const query:any=async(input:any)=>({result:input.query.action==='symbols_batch'?input.query.targets.map((uri:string)=>({uri,symbols:[symbol]})):input.query.action==='definition'?[{uri:'a.ts',range:range(0,1)}]:{changes:[{path:'a.ts',edits:[{range:range(0,1),newText:'b'}]}]}});
  let page=await f.index.refresh(undefined,()=>true,query);while(page.cursor)page=await f.index.refresh(page.cursor,()=>true,query);
  const first=await f.edits.prepare('rename',{path:'a.ts',line:0,character:0,newName:'b'},()=>true,query) as any;assert.equal(first.complete,false);
  await assert.rejects(f.edits.prepare('formatting',{path:'missing.ts'},()=>true,query));
  const last=await f.edits.prepare('rename',{cursor:first.cursor},()=>true,query) as any;assert.equal(last.complete,true);assert.equal(last.files.length,1);
 }finally{f.close();}
});

it('LSP multi-file application preserves completed files after a later edit refusal',async()=>{
 const f=fixture();try{writeFileSync(join(f.root,'a.ts'),"import './b';");writeFileSync(join(f.root,'b.ts'),'b');
  const p=await f.edits.prepare('formatting',{path:'a.ts'},()=>true,async()=>({result:{changes:[{path:'a.ts',edits:[{range:range(0,6),newText:'export'}]},{path:'b.ts',edits:[{range:range(0,1),newText:'c'}]}]}})) as any;
  let count=0;const result=await f.edits.apply(p.proposal,()=>true,async(_name,args:any)=>{if(++count===2)return {isError:true};writeFileSync(resolve(f.root,args.path),args.edits[0].newText);return {};});
  assert.deepEqual(result,{complete:false,completed:['a.ts'],uncertain:[],remaining:['b.ts'],reasons:[{path:'b.ts',reason:'edit-error'}]});assert.equal(readFileSync(join(f.root,'b.ts'),'utf8'),'b');assert.match(readFileSync(join(f.root,'a.ts'),'utf8'),/^export/);
 }finally{f.close();}
});

it('LSP edit data enforces aggregate, per-edit and action budgets',()=>{
 const paths=new Set(Array.from({length:257},(_,i)=>`${i}.ts`));const one={range:range(0,1),newText:'b'};
 assert.equal(validTextEdits(Array(4097).fill(one)),false);assert.equal(validTextEdits([{...one,newText:'x'.repeat((256<<10)+1)}]),false);
 assert.throws(()=>workspaceEdits({changes:Object.fromEntries([...paths].map(p=>['file:///project/'+p,[one]]))},paths));
 assert.throws(()=>workspaceEdits({changes:{'file:///project/0.ts':[{...one,newText:'x'.repeat(140000)}],'file:///project/1.ts':[{...one,newText:'y'.repeat(140000)}]}},paths));
 assert.throws(()=>workspaceEdits({documentChanges:[{textDocument:{uri:'file:///project/0.ts',version:1},edits:[one]},{textDocument:{uri:'file:///project/%30.ts',version:1},edits:[one]}]},paths));
 assert.throws(()=>editResult('code_actions',Array(129).fill({title:'unresolved'}),'0.ts',paths));assert.throws(()=>editResult('code_actions',[{title:'x'.repeat(513)}],'0.ts',paths));
});
it('LSP proposal stores enforce per-proposal bytes and total handle budgets',async()=>{
 for(const count of [3,4]){const f=fixture();try{
  const names=['a','b','c','d'].slice(0,count).map(n=>n+'.ts'),contents=names.map((p,i)=>(i?'':names.slice(1).map(n=>`import './${n.slice(0,-3)}';`).join(''))+'a'.repeat(count===4?150000:120000));
  names.forEach((p,i)=>writeFileSync(join(f.root,p),contents[i]!));
  const prepare=()=>f.edits.prepare('formatting',{path:'a.ts'},()=>true,async()=>({result:{changes:names.map((path,i)=>({path,edits:[{range:range(0,contents[i]!.length),newText:'b'.repeat(count===4?200000:150000)}]}))}})) as Promise<any>;
  if(count===4)await assert.rejects(prepare());else{const first=await prepare();await prepare();await prepare();await prepare();await assert.rejects(f.edits.apply(first.proposal,()=>true,async()=>({isError:true})));}
 }finally{f.close();}}
 const f=fixture();try{const first=await f.prepare();for(let i=0;i<4;i++)await f.prepare();await assert.rejects(f.edits.apply(first.proposal,()=>true,async()=>({isError:true})));}finally{f.close();}
});


it('LSP application accepts live write grants but stops on revoked reads or shutdown',async()=>{
 for(const mode of ['grant','current','next','lockdown','close','abort']){let revoked='',pending='';const f=fixture(policy=>{if(pending==='lockdown')throw new Error('policy invalid');if(pending){revoked=pending;pending='';}return policy;});try{
  writeFileSync(join(f.root,'a.ts'),"import './b';");writeFileSync(join(f.root,'b.ts'),'b');const signal=new AbortController();
  const allowed=(file:string)=>!file.endsWith('/'+revoked);
  const p=await f.edits.prepare('formatting',{path:'a.ts'},allowed,async()=>({result:{changes:[{path:'a.ts',edits:[{range:range(0,6),newText:'export'}]},{path:'b.ts',edits:[{range:range(0,1),newText:'c'}]}]}})) as any;
  let calls=0;const applied=await f.edits.apply(p.proposal,allowed,async(_name,args:any)=>{
   calls++;writeFileSync(resolve(f.root,args.path),args.edits[0].newText);
   if(calls===1){f.policy('session write grant');if(mode==='current')pending='a.ts';if(mode==='next')pending='b.ts';if(mode==='lockdown')pending='lockdown';if(mode==='close')f.edits.close();if(mode==='abort')signal.abort();}
   return {};
  },signal.signal);
  if(mode==='grant'){assert.deepEqual(applied,{complete:true,completed:['a.ts','b.ts'],uncertain:[]});assert.equal(calls,2);}
  else{assert.equal(calls,1);const first=mode==='close'||mode==='abort'?'interrupted':'denied';
  assert.deepEqual(applied,mode==='next'?{complete:false,completed:['a.ts'],uncertain:[],remaining:['b.ts'],reasons:[{path:'b.ts',reason:'denied'}]}:{complete:false,completed:[],uncertain:['a.ts'],remaining:['b.ts'],reasons:[{path:'a.ts',reason:first},{path:'b.ts',reason:'interrupted'}]});assert.equal(readFileSync(join(f.root,'b.ts'),'utf8'),'b');}
 }finally{f.close();}}
});


it('LSP rename reloads policy inside the awaited final dependency verification',async()=>{
 const f=fixture();try{
  writeFileSync(join(f.root,'a.ts'),"import './b';");writeFileSync(join(f.root,'b.ts'),'b');
  const query:any=async(input:any)=>({result:input.query.action==='symbols_batch'?input.query.targets.map((uri:string)=>({uri,symbols:[]})):input.query.action==='definition'?[{uri:'a.ts',range:range(0,1)}]:{changes:[{path:'a.ts',edits:[{range:range(0,6),newText:'export'}]}]}});
  let page=await f.index.refresh(undefined,()=>true,query);while(page.cursor)page=await f.index.refresh(page.cursor,()=>true,query);
  const original=f.index.dependents.bind(f.index);let reached=false;
  f.index.dependents=async(...args)=>{reached=true;queueMicrotask(()=>f.policy('read revoked during dependency verification'));return original(...args);};
  await assert.rejects(f.edits.prepare('rename',{path:'a.ts',line:0,character:0,newName:'renamed'},()=>true,query));assert.equal(reached,true);assert.equal(readFileSync(join(f.root,'a.ts'),'utf8'),"import './b';");
 }finally{f.close();}
});

function three(f:ReturnType<typeof fixture>,allowed:(file:string)=>boolean=()=>true){
 writeFileSync(join(f.root,'a.ts'),"import './b';import './c';");writeFileSync(join(f.root,'b.ts'),'b');writeFileSync(join(f.root,'c.ts'),'c');
 return f.edits.prepare('formatting',{path:'a.ts'},allowed,async()=>({result:{changes:[{path:'a.ts',edits:[{range:range(0,6),newText:'export'}]},{path:'b.ts',edits:[{range:range(0,1),newText:'B'}]},{path:'c.ts',edits:[{range:range(0,1),newText:'C'}]}]}})) as Promise<any>;
}
const states=(view:any)=>view.files.map((x:any)=>[x.path,x.state]);
it('LSP preview marks only a concurrently edited file stale and apply then refuses before any write',async()=>{
 const f=fixture();try{const p=await three(f);writeFileSync(join(f.root,'b.ts'),'human');
  const view=f.edits.preview(p.proposal,()=>true) as any;
  assert.deepEqual(states(view),[['a.ts','fresh'],['b.ts','stale'],['c.ts','fresh']]);assert.equal(view.applicable,false);assert.equal(view.files[1].diff,undefined);
  assert.equal(view.files[2].diff,'--- a/c.ts\n+++ b/c.ts\n@@ -1 +1 @@\n-c\n\\ No newline at end of file\n+C\n\\ No newline at end of file');
  let called=0;const result=await f.edits.apply(p.proposal,()=>true,async()=>{called++;return {};});
  assert.equal(called,0);
  assert.deepEqual(result,{complete:false,completed:[],uncertain:[],remaining:['a.ts','b.ts','c.ts'],reasons:[{path:'a.ts',reason:'interrupted'},{path:'b.ts',reason:'stale'},{path:'c.ts',reason:'interrupted'}]});
  assert.equal(readFileSync(join(f.root,'a.ts'),'utf8'),"import './b';import './c';");assert.equal(readFileSync(join(f.root,'b.ts'),'utf8'),'human');assert.equal(readFileSync(join(f.root,'c.ts'),'utf8'),'c');
 }finally{f.close();}
});
it('LSP preview neither consumes nor extends a proposal',async t=>{
 const g=fixture();try{const p=await g.prepare();g.edits.preview(p.proposal,()=>true);g.edits.preview(p.proposal,()=>true);assert.equal(readFileSync(join(g.root,'a.ts'),'utf8'),'a');
  const result=await g.edits.apply(p.proposal,()=>true,async()=>{writeFileSync(join(g.root,'a.ts'),'b');return {};});assert.deepEqual(result,{complete:true,completed:['a.ts'],uncertain:[]});
 }finally{g.close();}
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture();try{
  const p=await f.prepare();t.mock.timers.tick(60000);
  const view=f.edits.preview(p.proposal,()=>true) as any;assert.deepEqual(states(view),[['a.ts','fresh']]);assert.ok(view.expiresInSeconds<=120);
  t.mock.timers.tick(60001);
  assert.throws(()=>f.edits.preview(p.proposal,()=>true));await assert.rejects(f.edits.apply(p.proposal,()=>true,async()=>({})));
 }finally{f.close();t.mock.timers.reset();}
});
it('LSP preview reports unauthorized and missing files and refuses policy drift, cancellation and a busy store',async()=>{
 const f=fixture();try{const p=await three(f);rmSync(join(f.root,'c.ts'));
  const view=f.edits.preview(p.proposal,(file:string)=>!file.endsWith('/b.ts')) as any;
  assert.deepEqual(states(view),[['a.ts','fresh'],['b.ts','unauthorized'],['c.ts','missing']]);assert.equal(view.files[1].diff,undefined);assert.equal(view.files[2].diff,undefined);
  f.policy('two');assert.throws(()=>f.edits.preview(p.proposal,()=>true));f.policy('one');
  assert.throws(()=>f.edits.preview(p.proposal,()=>{f.policy('two');return true;}));f.policy('one');
  const signal=new AbortController();assert.throws(()=>f.edits.preview(p.proposal,()=>{signal.abort();return true;},signal.signal));
  assert.deepEqual(states(f.edits.preview(p.proposal,()=>true)),[['a.ts','fresh'],['b.ts','fresh'],['c.ts','missing']]);
 }finally{f.close();}
 const g=fixture();try{const first=await g.prepare(),second=await g.prepare();let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});
  const pending=g.edits.apply(first.proposal,()=>true,async()=>{await gate;writeFileSync(join(g.root,'a.ts'),'b');return {};});
  assert.throws(()=>g.edits.preview(second.proposal,()=>true));release();assert.equal((await pending).complete,true);
  assert.deepEqual(states(g.edits.preview(second.proposal,()=>true)),[['a.ts','stale']]);
 }finally{g.close();}
});
it('LSP application names a reason for every file it did not complete',async()=>{
 const denied=fixture();try{const p=await three(denied);let called=0;
  const result=await denied.edits.apply(p.proposal,(file:string)=>!file.endsWith('/b.ts'),async()=>{called++;return {};});assert.equal(called,0);
  assert.deepEqual(result,{complete:false,completed:[],uncertain:[],remaining:['a.ts','b.ts','c.ts'],reasons:[{path:'a.ts',reason:'interrupted'},{path:'b.ts',reason:'denied'},{path:'c.ts',reason:'interrupted'}]});
 }finally{denied.close();}
 const thrown=fixture();try{const p=await three(thrown);
  const result=await thrown.edits.apply(p.proposal,()=>true,async()=>{throw new Error('edit tool failed');});
  assert.deepEqual(result,{complete:false,completed:[],uncertain:['a.ts'],remaining:['b.ts','c.ts'],reasons:[{path:'a.ts',reason:'edit-error'},{path:'b.ts',reason:'interrupted'},{path:'c.ts',reason:'interrupted'}]});
 }finally{thrown.close();}
 const other=fixture();try{const p=await three(other);
  const result=await other.edits.apply(p.proposal,()=>true,async(_name,args:any)=>{writeFileSync(resolve(other.root,args.path),'another writer');return {};});
  assert.deepEqual(result,{complete:false,completed:[],uncertain:['a.ts'],remaining:['b.ts','c.ts'],reasons:[{path:'a.ts',reason:'stale'},{path:'b.ts',reason:'interrupted'},{path:'c.ts',reason:'interrupted'}]});
 }finally{other.close();}
});
async function previewOf(before:string,edits:any[]){
 const f=fixture();try{writeFileSync(join(f.root,'a.ts'),before);
  const p=await f.edits.prepare('formatting',{path:'a.ts'},()=>true,async()=>({result:{changes:[{path:'a.ts',edits}]}})) as any;
  return f.edits.preview(p.proposal,()=>true) as any;
 }finally{f.close();}
}
it('LSP preview diffs show hunks with context and spell out control characters',async()=>{
 const lines=Array.from({length:20},(_,i)=>`l${i}`).join('\n')+'\n';
 const two=await previewOf(lines,[{range:range(0,0),newText:''},{range:{start:{line:1,character:0},end:{line:1,character:2}},newText:'L1'},{range:{start:{line:15,character:0},end:{line:15,character:3}},newText:'L15'}]);
 assert.equal(two.files[0].diff,['--- a/a.ts','+++ b/a.ts','@@ -1,5 +1,5 @@',' l0','-l1','+L1',' l2',' l3',' l4','@@ -13,7 +13,7 @@',' l12',' l13',' l14','-l15','+L15',' l16',' l17',' l18'].join('\n'));
 assert.equal(two.files[0].truncated,false);assert.equal(two.diff.truncated,false);assert.equal(two.diff.bytes,Buffer.byteLength(two.files[0].diff)+1);
 const inserted=await previewOf('a\nb\n',[{range:{start:{line:1,character:0},end:{line:1,character:0}},newText:'x\n'}]);
 assert.equal(inserted.files[0].diff,'--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,3 @@\n a\n+x\n b');
 const crlf=await previewOf('a\r\nb\r\n',[{range:{start:{line:1,character:0},end:{line:1,character:1}},newText:'c'}]);
 assert.equal(crlf.files[0].diff,'--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n a\n-b\n+c');assert.equal(crlf.files[0].lineEnding,'crlf');
 const control=await previewOf('x\u001b[2J\u202ey\n',[{range:{start:{line:0,character:0},end:{line:1,character:0}},newText:'z\u0007\n'}]);
 assert.equal(control.files[0].diff,'--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-x\\x1b[2J\\u202ey\n+z\\x07');assert.doesNotMatch(control.files[0].diff,/[\u001b\u202e\u0007]/);
});
it('LSP preview diffs stay within their budget on 256 files and on large files, and say what they leave out',async()=>{
 const f=fixture();try{
  const names=Array.from({length:255},(_,i)=>`f${i}.ts`);writeFileSync(join(f.root,'a.ts'),names.map(n=>`import './${n.slice(0,-3)}';`).join('\n'));for(const n of names)writeFileSync(join(f.root,n),'x'.repeat(400));
  const p=await f.edits.prepare('formatting',{path:'a.ts'},()=>true,async()=>({result:{changes:[{path:'a.ts',edits:[{range:range(0,0),newText:'// z\n'}]},...names.map(path=>({path,edits:[{range:range(0,400),newText:'y'.repeat(400)}]}))]}})) as any;
  const view=f.edits.preview(p.proposal,()=>true) as any;
  assert.equal(view.files.length,256);assert.ok(view.files.every((x:any)=>x.state==='fresh'));
  assert.equal(view.diff.truncated,true);assert.ok(view.diff.bytes<=64<<10);assert.ok(view.diff.omittedFiles>0);assert.ok(view.diff.omittedLines>0);
  assert.equal(view.files.reduce((n:number,x:any)=>n+(x.diff?Buffer.byteLength(x.diff)+1:0),0),view.diff.bytes);
  assert.equal(view.files.filter((x:any)=>!x.diff).length,view.diff.omittedFiles);assert.ok(view.files.at(-1).truncated);
  assert.ok(Buffer.byteLength(JSON.stringify(view))<(64<<10)+256*400);
 }finally{f.close();}
 const many=Array.from({length:200},()=>'x'.repeat(1000)).join('\n')+'\n';
 const large=await previewOf(many,[{range:{start:{line:0,character:0},end:{line:200,character:0}},newText:Array.from({length:200},()=>'y'.repeat(1000)).join('\n')+'\n'}]);
 assert.equal(large.diff.truncated,true);assert.equal(large.files[0].truncated,true);assert.ok(large.diff.bytes<=64<<10);assert.ok(large.diff.omittedLines>300);assert.equal(large.diff.bytes,Buffer.byteLength(large.files[0].diff)+1);
 const wide=await previewOf('x'.repeat(100000),[{range:range(0,100000),newText:'y'.repeat(100000)}]);
 assert.equal(wide.diff.cutLines,1);assert.ok(wide.diff.bytes<=64<<10);assert.match(wide.files[0].diff,/\n-x+$/);assert.equal(wide.diff.bytes,Buffer.byteLength(wide.files[0].diff)+1);
});
it('LSP preview is an action of the lsp tool that takes a proposal handle',async()=>{
 const {default:registerLsp}=await import('../extensions/lsp/index.ts');const tools:any[]=[];registerLsp({on:()=>{},registerTool:(tool:any)=>tools.push(tool)} as any);
 const lsp=tools.find(t=>t.name==='lsp');assert.ok(lsp.parameters.properties.action.anyOf.some((v:any)=>v.const==='preview'));assert.equal(lsp.parameters.properties.proposal.maxLength,64);assert.equal(lsp.annotations.readOnlyHint,true);
});
it('LSP application reports an edit error when the edit tool fails and its file can no longer be read',async()=>{
 const f=fixture();try{const p=await three(f);
  const result=await f.edits.apply(p.proposal,()=>true,async(_name,args:any)=>{rmSync(resolve(f.root,args.path));return {isError:true};});
  assert.deepEqual(result,{complete:false,completed:[],uncertain:['a.ts'],remaining:['b.ts','c.ts'],reasons:[{path:'a.ts',reason:'edit-error'},{path:'b.ts',reason:'interrupted'},{path:'c.ts',reason:'interrupted'}]});
 }finally{f.close();}
});
it('LSP preview of a cancelled request reads nothing',async()=>{
 const f=fixture();try{const p=await three(f);const cancel=new AbortController();cancel.abort();let asked=0;
  assert.throws(()=>f.edits.preview(p.proposal,()=>{asked++;return true;},cancel.signal),/SEPIA_LSP_REFUSED/);assert.equal(asked,0);
 }finally{f.close();}
});

it('LSP dispatch preserves the exact preview target for scoped and literal home-like folders',async()=>{
 const {createEditTool}=await import('@earendil-works/pi-coding-agent');
 const f=fixture();try{
  const tool=createEditTool(f.root);
  for(const path of ['@scope/pkg/value.ts','~/value.ts']){
   const absolute=join(f.root,path);mkdirSync(dirname(absolute),{recursive:true});writeFileSync(absolute,'a');
   const proposal=await f.edits.prepare('formatting',{path},()=>true,async()=>({result:{changes:[{path,edits:[{range:range(0,1),newText:'b'}]}]}})) as any;
   assert.equal((f.edits.preview(proposal.proposal,()=>true) as any).files[0].path,path);
   let calls=0;
   const result=await f.edits.apply(proposal.proposal,()=>true,async(name,args:any)=>{
    calls++;assert.equal(name,'edit');assert.equal(args.path,absolute,'dispatch must use the exact qualified absolute target');
    return tool.execute('lsp-exact-target',args);
   });
   assert.deepEqual(result,{complete:true,completed:[path],uncertain:[]});assert.equal(calls,1);assert.equal(readFileSync(absolute,'utf8'),'b');
  }
 }finally{f.close();}
});
it('LSP rename on a catalog that left an importer out says the proposal is partial',async()=>{
 const f=fixture();try{
  writeFileSync(join(f.root,'core.ts'),'export const leaf=1;');writeFileSync(join(f.root,'user.ts'),"import {leaf} from './core';leaf;");
  // An importer past the projection's bounds: left out, it records no dependency on core.ts.
  writeFileSync(join(f.root,'big.ts'),"import {leaf} from './core';leaf;export const huge='"+'x'.repeat(300<<10)+"';");
  const query:any=async(input:any)=>({result:input.query.action==='symbols_batch'?input.query.targets.map((uri:string)=>({uri,symbols:[]})):input.query.action==='definition'?[{uri:'core.ts',range:range(13,17)}]:{changes:[{path:'core.ts',edits:[{range:range(13,17),newText:'root'}]}]}});
  let page:any=await f.index.refresh(undefined,()=>true,query);while(page.cursor)page=await f.index.refresh(page.cursor,()=>true,query);
  assert.deepEqual(page.omissions,[{path:'big.ts',reason:'projection-too-large',kind:'root'}]);
  const result:any=await f.edits.prepare('rename',{path:'core.ts',line:0,character:13,newName:'root'},()=>true,query);
  // Its pages are complete; what is partial is the catalog it was drawn from.
  assert.equal(result.complete,true);assert.equal(result.cursor,undefined);assert.equal(result.partial,true);assert.equal(result.omitted,1);
  assert.match(result.coverage,/^partial catalog: 1 /);assert.equal(typeof result.proposal,'string');
 }finally{f.close();}
});
it('LSP an omitted root is no member of the graph: no rename, no dependents, no reverse candidates',async()=>{
 const f=fixture();try{
  writeFileSync(join(f.root,'many.ts'),'export const leaf=1;');writeFileSync(join(f.root,'user.ts'),"import {leaf} from './many';leaf;");
  const calls:string[]=[];const point={start:{line:0,character:0},end:{line:0,character:1}};
  // many.ts is left out by its native symbols (past 2048): its projection itself succeeds.
  const query:any=async(input:any)=>{calls.push(input.query.action+':'+input.query.path);return {result:input.query.action==='symbols_batch'?input.query.targets.map((uri:string)=>({uri,symbols:uri==='many.ts'?Array.from({length:2049},(_,i)=>({name:'s'+i,kind:13,range:point,selectionRange:point})):[]})):input.query.action==='definition'?[{uri:'many.ts',range:point}]:{changes:[]}}};
  let page:any=await f.index.refresh(undefined,()=>true,query);while(page.cursor)page=await f.index.refresh(page.cursor,()=>true,query);
  assert.deepEqual(page.omissions,[{path:'many.ts',reason:'projection-too-large',kind:'root'}]);
  calls.length=0;
  await assert.rejects(f.edits.prepare('rename',{path:'many.ts',line:0,character:13,newName:'root'},()=>true,query),/SEPIA_LSP_REFUSED/);
  assert.deepEqual(calls,[],'no native query for an omitted root');
  await assert.rejects(f.index.dependents('many.ts',()=>true),/SEPIA_LSP_REFUSED/);
  // A definition inside an omitted root adds no reverse candidates of its own.
  assert.deepEqual(await f.index.candidateFiles('user.ts',0,0,()=>true,query),[]);
 }finally{f.close();}
});
