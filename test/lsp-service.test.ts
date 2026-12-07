import assert from 'node:assert/strict';
import {it} from 'node:test';
import {languageService} from '../supervisor/language-service.ts';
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
