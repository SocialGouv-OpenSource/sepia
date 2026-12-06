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
