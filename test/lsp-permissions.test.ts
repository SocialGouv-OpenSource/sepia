import assert from 'node:assert/strict';
import {it} from 'node:test';
import {join} from 'node:path';
import {files,load,place} from './loaded-permissions.ts';
import {readPolicy} from '../extensions/shared/read-policy.ts';
it('LSP read authority follows real deny and ask rules even in bypass mode',async()=>{
 const f=place();files(f.project,{'a.ts':'safe','secret.ts':'SYNTHETIC_SECRET','ask.ts':'ask'});
 files(f.agentDir,{'sepia/permissions.json':JSON.stringify({deny:['Read(**/secret.ts)'],ask:['Read(**/ask.ts)']})});
 const loaded=await load(f.project,'bypass');let policy=readPolicy(loaded.ctx() as any);
 assert.equal(policy(join(f.project,'a.ts')),true);assert.equal(policy(join(f.project,'secret.ts')),false);assert.equal(policy(join(f.project,'ask.ts')),false);assert.equal(policy(join(f.agentDir,'auth.json')),false);
 files(f.agentDir,{'sepia/permissions.json':JSON.stringify({deny:['Read(**/a.ts)']})});policy=readPolicy(loaded.ctx() as any);assert.equal(policy(join(f.project,'a.ts')),false);
});
