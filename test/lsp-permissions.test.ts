import assert from 'node:assert/strict';
import {it} from 'node:test';
import {join} from 'node:path';
import {files,load,place,call} from './loaded-permissions.ts';
import {readPolicy,readPolicyRevision} from '../extensions/shared/read-policy.ts';
it('LSP read authority follows real deny and ask rules even in bypass mode',async()=>{
 const f=place();files(f.project,{'a.ts':'safe','secret.ts':'SYNTHETIC_SECRET','ask.ts':'ask'});
 files(f.agentDir,{'sepia/permissions.json':JSON.stringify({deny:['Read(**/secret.ts)'],ask:['Read(**/ask.ts)']})});
 const loaded=await load(f.project,'bypass');let policy=readPolicy(loaded.ctx() as any);
 assert.equal(policy(join(f.project,'a.ts')),true);assert.equal(policy(join(f.project,'secret.ts')),false);assert.equal(policy(join(f.project,'ask.ts')),false);assert.equal(policy(join(f.agentDir,'auth.json')),false);
 files(f.agentDir,{'sepia/permissions.json':JSON.stringify({deny:['Read(**/a.ts)']})});policy=readPolicy(loaded.ctx() as any);assert.equal(policy(join(f.project,'a.ts')),false);
});

it('LSP read authority refuses invalid permission configuration',async()=>{
 const f=place();files(f.project,{'a.ts':'safe'});const loaded=await load(f.project,'bypass');
 assert.equal(readPolicy(loaded.ctx() as any)(join(f.project,'a.ts')),true);
 files(f.agentDir,{'sepia/permissions.json':'{invalid'});
 assert.equal(readPolicy(loaded.ctx() as any)(join(f.project,'a.ts')),false);
 assert.throws(()=>readPolicyRevision(loaded.ctx() as any));
});

it('LSP internal apply orchestration never exempts the nested edit from mode and deny rules',async()=>{
 for(const mode of ['plan','default','acceptEdits','bypass']){
  const f=place();files(f.project,{'a.ts':'a'});files(f.agentDir,{'sepia/permissions.json':JSON.stringify({deny:['Edit(**/a.ts)']})});
  const loaded=await load(f.project,mode as any);assert.equal((await call(loaded,'lsp_apply',{proposal:'opaque'})).refused,undefined);
  assert.ok((await call(loaded,'edit',{path:'a.ts',edits:[{oldText:'a',newText:'b'}]})).refused);
 }
 const f=place();files(f.project,{'a.ts':'a'});const loaded=await load(f.project,'plan');assert.ok((await call(loaded,'edit',{path:'a.ts',edits:[{oldText:'a',newText:'b'}]})).refused);
});


it('LSP cached read callback follows revision reload after a session write grant',async()=>{
 const f=place();files(f.project,{'a.ts':'safe'});const loaded=await load(f.project,'bypass'),ctx=loaded.ctx() as any;
 const allowed=readPolicy(ctx),before=readPolicyRevision(ctx);assert.equal(allowed(join(f.project,'a.ts')),true);
 files(f.agentDir,{'sepia/permissions.json':JSON.stringify({allow:['Edit(**/a.ts)']})});
 assert.notEqual(readPolicyRevision(ctx),before);assert.equal(allowed(join(f.project,'a.ts')),true);
 files(f.agentDir,{'sepia/permissions.json':JSON.stringify({deny:['Read(**/a.ts)']})});
 readPolicyRevision(ctx);assert.equal(allowed(join(f.project,'a.ts')),false);
 files(f.agentDir,{'sepia/permissions.json':'{invalid'});assert.throws(()=>readPolicyRevision(ctx));assert.equal(allowed(join(f.project,'a.ts')),false);
});
