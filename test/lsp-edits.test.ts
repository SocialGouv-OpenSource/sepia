import assert from 'node:assert/strict';
import {it} from 'node:test';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
  const result=await f.edits.apply(p.proposal,()=>true,async(name,args:any)=>{assert.equal(name,'edit');assert.deepEqual(args,{path:'a.ts',edits:[{oldText:'a',newText:'b'}]});called++;writeFileSync(join(f.root,'a.ts'),'b');return {};});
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
  let count=0;const result=await f.edits.apply(p.proposal,()=>true,async(_name,args:any)=>{if(++count===2)return {isError:true};writeFileSync(join(f.root,args.path),args.edits[0].newText);return {};});
  assert.deepEqual(result,{complete:false,completed:['a.ts'],uncertain:[],remaining:['b.ts']});assert.equal(readFileSync(join(f.root,'b.ts'),'utf8'),'b');assert.match(readFileSync(join(f.root,'a.ts'),'utf8'),/^export/);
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
   calls++;writeFileSync(join(f.root,args.path),args.edits[0].newText);
   if(calls===1){f.policy('session write grant');if(mode==='current')pending='a.ts';if(mode==='next')pending='b.ts';if(mode==='lockdown')pending='lockdown';if(mode==='close')f.edits.close();if(mode==='abort')signal.abort();}
   return {};
  },signal.signal);
  if(mode==='grant'){assert.deepEqual(applied,{complete:true,completed:['a.ts','b.ts'],uncertain:[]});assert.equal(calls,2);}
  else{assert.equal(calls,1);assert.deepEqual(applied,mode==='next'?{complete:false,completed:['a.ts'],uncertain:[],remaining:['b.ts']}:{complete:false,completed:[],uncertain:['a.ts'],remaining:['b.ts']});assert.equal(readFileSync(join(f.root,'b.ts'),'utf8'),'b');}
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
