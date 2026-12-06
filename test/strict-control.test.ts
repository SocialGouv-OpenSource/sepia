import assert from 'node:assert/strict';
import {it} from 'node:test';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {strictCall} from '../extensions/shared/strict-control.ts';
it('strict lease bootstrap survives separate native and extension module instances',()=>{
 const url=new URL('../extensions/shared/strict-control.ts',import.meta.url).href;
 const script=`import assert from 'node:assert/strict';const a=await import(${JSON.stringify(url+'?native')});assert.equal(a.strictParent(),'synthetic-lease');assert.equal(process.env.SEPIA_STRICT_LEASE,undefined);const b=await import(${JSON.stringify(url+'?extension')});assert.equal(b.strictParent(),'synthetic-lease');process.env.SEPIA_STRICT_LEASE='forged';assert.equal(b.strictParent(),'synthetic-lease');`;
 const run=spawnSync(process.execPath,['--input-type=module','-e',script],{env:{SEPIA_STRICT_LEASE:'synthetic-lease'},encoding:'utf8',timeout:5000});assert.equal(run.status,0,run.stderr);
});
it('strict control accepts only a complete bounded event and terminal response',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'sepia-strict-control-')),path=join(folder,'model.sock');let mode='valid';
 const server=createServer(socket=>{socket.on('error',()=>{});socket.once('data',bytes=>{const r=JSON.parse(bytes.toString());assert.equal(r.model,'sepia/control');
  if(mode==='valid')socket.end(JSON.stringify({type:'event',event:{valid:true}})+'\n'+JSON.stringify({type:'end'})+'\n');
  else if(mode==='extra')socket.end('{"type":"event","event":{}}\n{"type":"end"}\nextra\n');
  else if(mode==='large')socket.end('x'.repeat((512<<10)+1));else socket.end('{"type":"event","event":{}}\n');
 });});server.listen(path);await once(server,'listening');t.after(()=>new Promise<void>(r=>server.close(()=>r())));
 assert.deepEqual(await strictCall('valid',{id:null},path),{valid:true});
 for(mode of ['extra','large','partial'])await assert.rejects(strictCall('valid',{id:null},path));
});
