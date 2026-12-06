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
it('strict language transport cancels a held response and bounds expanded requests',async()=>{
 const root=mkdtempSync(join(tmpdir(),'sepia-control-cancel-')),path=join(root,'socket');const server=createServer();server.listen(path);await once(server,'listening');
 const abort=new AbortController();const accepted=once(server,'connection');const result=strictCall('language',{request:{text:'x'.repeat(20000)}},path,{signal:abort.signal,requestBytes:2<<20});const rejected=assert.rejects(result,/SEPIA_STRICT_CONTROL_REFUSED/);const [socket]=await accepted;socket.resume();const closed=once(socket,'close');abort.abort();await rejected;await closed;await new Promise<void>(r=>server.close(()=>r()));
 await assert.rejects(strictCall('language',{},path,{requestBytes:(2<<20)+1}));
});

it('strict control data cannot replace its action or parent',async()=>{
 const root=mkdtempSync(join(tmpdir(),'sepia-control-action-')),path=join(root,'socket');const server=createServer(socket=>{socket.on('error',()=>{});socket.once('data',bytes=>{const message=JSON.parse(bytes.toString()).messages[0];socket.end(JSON.stringify({type:'event',event:message})+'\n'+JSON.stringify({type:'end'})+'\n');});});server.listen(path);await once(server,'listening');
 try{assert.deepEqual(await strictCall('valid',{action:'release',parent:'foreign',id:'owned'},path),{action:'valid',parent:null,id:'owned'});}finally{await new Promise<void>(r=>server.close(()=>r()));}
});
