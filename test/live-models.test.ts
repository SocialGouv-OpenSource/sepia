import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync,mkdirSync,writeFileSync } from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import { ProductModels } from "../supervisor/product-models.ts";
import { LiveModels, CONTROL_MODEL } from "../supervisor/live-models.ts";
import {setGrantActive,listGrants} from "../extensions/shared/agent-grants.ts";
const model={provider:"fixture",id:"one",name:"One",api:"openai-completions" as const,baseUrl:"https://synthetic.invalid/v1",reasoning:false,input:["text" as const],contextWindow:8192,maxTokens:128,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
async function fixture(language?: (request:unknown,signal:AbortSignal,authority?:{key:string;valid:()=>boolean})=>Promise<unknown>){
 const agent=mkdtempSync(join(tmpdir(),'sepia-live-')),project=join(agent,'project'),file=join(agent,'one.jsonl');mkdirSync(join(agent,'sepia'),{mode:0o700});
 writeFileSync(join(agent,'auth.json'),JSON.stringify({fixture:{type:'api_key',key:'SYNTHETIC'}}));
 writeFileSync(join(agent,'models.json'),JSON.stringify({providers:{fixture:{api:model.api,baseUrl:model.baseUrl,models:['one','two','three'].map(id=>({...model,id,provider:undefined,baseUrl:undefined}))}}}));
 const profile={id:'pr_'+'A'.repeat(22),name:'Other',provider:'fixture',model:'two',thinking:'low' as const,classifier:null};
 writeFileSync(join(agent,'sepia/profiles.json'),JSON.stringify({version:1,default:null,profiles:[]}));
 const calls:string[]=[];const product=new ProductModels({agent,fallback:model,credential:'fixture',native:{program:'/fixed',cgroup:'/sys/fs/cgroup/own'},adapter:()=>request=>{calls.push(request.model);return {settled:Promise.resolve(),events:(async function*(){yield {answer:true};})()};}});
 const policy=await product.prepare(project,file),live=new LiveModels(product,policy,language);
 const invoke=async(name:string)=>{const a=live.resolve(name);assert.ok(a);const op=a({model:name,maxTokens:10,messages:[]},AbortSignal.timeout(1000));for await(const _ of op.events){}await op.settled;};
 const control=async(action:string,data:Record<string,unknown>={},parent:string|null=null)=>{
  const op=live.resolve(CONTROL_MODEL)!({model:CONTROL_MODEL,maxTokens:1,messages:[{action,parent,...data}]},AbortSignal.timeout(1000));let answer:any;for await(const e of op.events)answer=e;await op.settled;return answer;
 };
 return {agent,project,file,profile,calls,product,policy,live,invoke,control};
}
it('strict live profile commits only after worker application and resumes the host choice',async()=>{
 const f=await fixture();try{
  assert.equal(f.live.resolve('fixture/two'),undefined);
  await f.live.change({profile:null,overrides:{model:'fixture/two'}},async selection=>{
   assert.equal(selection.overrides.model,'fixture/two');assert.equal(f.live.resolve('fixture/one'),undefined);
   assert.equal((await f.control('bootstrap')).selection.overrides.model,'fixture/two');
  });
  assert.equal(f.live.resolve('fixture/one'),undefined);await f.invoke('fixture/two');
  assert.throws(()=>f.policy.models.get('fixture/one')!({model:'fixture/one',messages:[],maxTokens:1},AbortSignal.timeout(1000)));
  const reopened=await f.product.prepare(f.project,f.file);assert.equal(reopened.primary,'fixture/two');reopened.revoke();
 }finally{f.live.revoke();}
});
it('strict live profile failure revokes admission without changing its durable selection',async()=>{
 const f=await fixture();await assert.rejects(f.live.change({profile:null,overrides:{model:'fixture/two'}},async()=>{throw new Error('lost worker');}));
 assert.equal(f.live.resolve('fixture/one'),undefined);const reopened=await f.product.prepare(f.project,f.file);assert.equal(reopened.primary,'fixture/one');reopened.revoke();
});
it('strict sessions retain their own profile and overrides across edits and removal of a shared profile',async()=>{
 const f=await fixture(),file=join(f.agent,"second.jsonl"),otherProject=join(f.agent,"other");
 const profiles=(entries:typeof f.profile[])=>writeFileSync(join(f.agent,"sepia/profiles.json"),JSON.stringify({version:1,default:entries[0]?.id??null,profiles:entries}));
 profiles([f.profile]);
 const live=new LiveModels(f.product,await f.product.prepare(otherProject,file));
 try{
  await f.live.change({profile:f.profile,overrides:{}},async()=>{});
  const edited={...f.profile,model:"three"};
  profiles([edited]);
  const snapshot=f.live.selection;
  snapshot.profile!.name="outside";
  assert.equal(f.live.selection.profile?.name,f.profile.name);
  await f.live.change({...f.live.selection,overrides:{thinking:"high"}},async()=>{});
  profiles([]);
  await live.change({...live.selection,overrides:{model:"fixture/one"}},async()=>{});
  assert.equal(f.live.selection.profile?.model,"two");
  assert.ok(f.live.resolve("fixture/two"));
  assert.equal(f.live.resolve("fixture/one"),undefined);
  f.live.revoke();
  assert.ok(live.resolve("fixture/one"));
  const reopened=await f.product.prepare(f.project,f.file);
  assert.equal(reopened.primary,"fixture/two");
  assert.equal(reopened.selection.overrides.thinking,"high");
  await assert.rejects(f.product.candidate(reopened.record,{profile:edited,overrides:{}}));
  reopened.revoke();
 }finally{f.live.revoke();live.revoke();}
});
it('strict delegation binds opaque leases, nesting and release without exposing account fingerprints',async()=>{
 const f=await fixture();try{
  const answer=await f.control('prepare',{request:{model:'fixture/two'}});
  assert.equal(answer.lease.target.authority,'0'.repeat(64));assert.equal(answer.lease.baseline,'0'.repeat(64));
  assert.equal(f.live.resolve('fixture/two'),undefined);await f.invoke('lease:'+answer.lease.id+':fixture/two');
  const nested=await f.control('prepare',{request:{model:'fixture/three'}},answer.lease.id);await f.invoke('lease:'+nested.lease.id+':fixture/three');
  assert.equal((await f.control('valid',{id:'forged'})).valid,false);
  await assert.rejects(f.control('release',{id:answer.lease.id},'forged'));await f.invoke('lease:'+answer.lease.id+':fixture/two');
  await f.control('release',{id:answer.lease.id});assert.equal(f.live.resolve('lease:'+answer.lease.id+':fixture/two'),undefined);assert.equal(f.live.resolve('lease:'+nested.lease.id+':fixture/three'),undefined);
 }finally{f.live.revoke();}
});
it('strict named profile requires host consent and old leases never revive after grant changes',async()=>{
 const f=await fixture();writeFileSync(join(f.agent,'sepia/profiles.json'),JSON.stringify({version:1,default:f.profile.id,profiles:[f.profile]}));
 try{
  await assert.rejects(f.control('prepare',{request:{profile:'Other'}}));let asks=0;
  f.live.consent(async target=>{asks++;assert.equal(target.model,'fixture/two');assert.equal('authority' in target,false);return 'session';});
  const answer=await f.control('prepare',{request:{profile:'Other'}});assert.equal(asks,1);await f.invoke('lease:'+answer.lease.id+':fixture/two');
  let view=listGrants(f.agent,f.project,f.policy.identity);const id=view.grants[0]!.id;
  await setGrantActive(f.agent,f.project,f.policy.identity,id,false,view.revision);assert.equal(f.live.resolve('lease:'+answer.lease.id+':fixture/two'),undefined);
  view=listGrants(f.agent,f.project,f.policy.identity);await setGrantActive(f.agent,f.project,f.policy.identity,id,true,view.revision);assert.equal(f.live.resolve('lease:'+answer.lease.id+':fixture/two'),undefined);
 }finally{f.live.revoke();}
});
it('strict live control refuses forged approvals and invalid parents before granting anything',async()=>{
 const f=await fixture();try{
  for(const [action,data] of [['approve',{scope:'project'}],['profile',{request:{model:'fixture/two'}}],['prepare',{request:{model:'fixture/two',authority:'forged'}}]] as const)await assert.rejects(f.control(action,data));
  await assert.rejects(f.control('prepare',{request:{model:'fixture/two'}},'forged'));
  assert.deepEqual(listGrants(f.agent,f.project,f.policy.identity).grants,[]);
  writeFileSync(join(f.agent,'auth.json'),JSON.stringify({fixture:{type:'api_key',key:'SYNTHETIC_CHANGED'}}));
  await assert.rejects(f.control('prepare',{request:{model:'fixture/two'}}));
 }finally{f.live.revoke();}
});
it('strict live pending consent is bounded and rechecked after cancellation or profile edits',async()=>{
 const f=await fixture();writeFileSync(join(f.agent,'sepia/profiles.json'),JSON.stringify({version:1,default:f.profile.id,profiles:[f.profile]}));
 let answer!:(v:'session')=>void,entered!:()=>void;const ready=new Promise<void>(r=>entered=r);
 f.live.consent(async()=>{entered();return new Promise(r=>answer=r);});
 const pending=f.control('prepare',{request:{profile:'Other'}});void pending.catch(()=>{});await ready;
 await assert.rejects(f.live.change({profile:null,overrides:{model:'fixture/three'}},async()=>{}));
 writeFileSync(join(f.agent,'sepia/profiles.json'),JSON.stringify({version:1,default:f.profile.id,profiles:[{...f.profile,model:'three'}]}));answer('session');await assert.rejects(pending);
 assert.deepEqual(listGrants(f.agent,f.project,f.policy.identity).grants,[]);f.live.revoke();
});
it('strict live provider-wide and thinking-only choices retain the effective model',async()=>{
 const f=await fixture();try{
  await f.live.change({profile:null,overrides:{model:'fixture/three'}},async()=>{});
  await f.live.change({profile:null,overrides:{thinking:'high'}},async selection=>assert.equal(selection.overrides.model,'fixture/three'));
  assert.ok(f.live.resolve('fixture/three'));assert.equal(f.live.resolve('fixture/one'),undefined);
 }finally{f.live.revoke();}
});
it('strict delegation coalesces consent and caps concurrent leases',async()=>{
 const f=await fixture();writeFileSync(join(f.agent,'sepia/profiles.json'),JSON.stringify({version:1,default:f.profile.id,profiles:[f.profile]}));
 let asks=0;
 f.live.consent(async()=>{asks++;await new Promise(r=>setTimeout(r,20));return 'session';});
 const first=f.control('prepare',{request:{profile:'Other'}}),second=f.control('prepare',{request:{profile:'Other'}});
 try{
  const results=await Promise.all([first,second]);assert.equal(asks,1);assert.notEqual(results[0].lease.id,results[1].lease.id);
  await f.control('prepare',{request:{model:'fixture/one'}});await f.control('prepare',{request:{model:'fixture/one'}});
  await assert.rejects(f.control('prepare',{request:{model:'fixture/one'}}));
  await f.control('release',{id:results[0].lease.id});assert.ok((await f.control('prepare',{request:{model:'fixture/one'}})).lease.id);
 }finally{f.live.revoke();}
});
it('strict parent release reclaims descendant leases before the next delegation',async()=>{
 const f=await fixture();try{
  for(let i=0;i<6;i++){
   const parent=await f.control('prepare',{request:{model:'fixture/one'}});
   const child=await f.control('prepare',{request:{model:'fixture/one'}},parent.lease.id);
   await f.control('release',{id:parent.lease.id});
   assert.equal((await f.control('valid',{id:child.lease.id})).valid,false);
   assert.equal(f.live.resolve('lease:'+child.lease.id+':fixture/one'),undefined);
  }
 }finally{f.live.revoke();}
});
it('strict child authority follows a revoked parent with an independently valid target',async()=>{
 const f=await fixture();writeFileSync(join(f.agent,'sepia/profiles.json'),JSON.stringify({version:1,default:f.profile.id,profiles:[f.profile]}));
 try{
  f.live.consent(async()=> 'session');
  const parent=await f.control('prepare',{request:{profile:'Other'}});
  const child=await f.control('prepare',{request:{model:'fixture/one'}},parent.lease.id);
  await f.invoke('lease:'+child.lease.id+':fixture/one');
  const view=listGrants(f.agent,f.project,f.policy.identity);
  await setGrantActive(f.agent,f.project,f.policy.identity,view.grants[0]!.id,false,view.revision);
  assert.equal((await f.control('valid',{id:child.lease.id})).valid,false);
  assert.equal(f.live.resolve('lease:'+child.lease.id+':fixture/one'),undefined);
 }finally{f.live.revoke();}
});

it('strict language work holds profile admission and follows owner cancellation',async()=>{
 let entered=0,stopped=0;
 const f=await fixture(async(_request,signal)=>{entered++;return new Promise((_yes,no)=>signal.addEventListener('abort',()=>{stopped++;no(new Error('cancelled'));},{once:true}));});
 const pending=f.control('language',{request:{}});const rejected=assert.rejects(pending,/cancelled/);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(entered,1);
 await assert.rejects(f.live.change({profile:null,overrides:{model:'fixture/two'}},async()=>{throw new Error('must not apply');}),/SEPIA_LIVE_MODEL_REFUSED/);
 f.live.revoke();await rejected;assert.equal(stopped,1);
});
it('strict language work refuses missing ownership and unavailable services',async()=>{
 const f=await fixture();try{await assert.rejects(f.control('language',{request:{}}));await assert.rejects(f.control('language',{request:{}},'forged'));}finally{f.live.revoke();}
});

it('strict profile commit retires implicit delegates and retains independently granted ones',async()=>{
 const f=await fixture();writeFileSync(join(f.agent,'sepia/profiles.json'),JSON.stringify({version:1,default:f.profile.id,profiles:[f.profile]}));
 try{
  f.live.consent(async()=> 'session');
  const implicit=await f.control('prepare',{request:{model:'fixture/one'}});
  const explicit=await f.control('prepare',{request:{profile:'Other'}});
  await f.live.change({profile:null,overrides:{model:'fixture/three'}},async()=>{});
  assert.equal(f.live.resolve('lease:'+implicit.lease.id+':fixture/one'),undefined);
  await f.invoke('lease:'+explicit.lease.id+':fixture/two');
 }finally{f.live.revoke();}
});

it('strict language cache authority separates sessions, profiles and delegates but survives resume',async()=>{
 const keys:string[]=[];const handler=async(_request:unknown,_signal:AbortSignal,authority?:{key:string;valid:()=>boolean})=>{assert.ok(authority);assert.equal(authority.valid(),true);keys.push(authority.key);return {};};
 const f=await fixture(handler);try{
  await f.control('language',{request:{}});const first=keys.at(-1);
  const child=await f.control('prepare',{request:{model:'fixture/one'}});await f.control('language',{request:{}},child.lease.id);assert.notEqual(keys.at(-1),first);
  const reopenedPolicy=await f.product.prepare(f.project,f.file),reopened=new LiveModels(f.product,reopenedPolicy,handler);try{
   const op=reopened.resolve(CONTROL_MODEL)!({model:CONTROL_MODEL,maxTokens:1,messages:[{action:'language',parent:null,request:{}}]},AbortSignal.timeout(1000));for await(const _ of op.events){}await op.settled;assert.equal(keys.at(-1),first);
  }finally{reopened.revoke();}
  await f.live.change({profile:null,overrides:{model:'fixture/two'}},async()=>{});await f.control('language',{request:{}});assert.notEqual(keys.at(-1),first);
  const other=await f.product.prepare(f.project,join(f.agent,'other.jsonl')),live=new LiveModels(f.product,other,handler);try{
   const op=live.resolve(CONTROL_MODEL)!({model:CONTROL_MODEL,maxTokens:1,messages:[{action:'language',parent:null,request:{}}]},AbortSignal.timeout(1000));for await(const _ of op.events){}await op.settled;assert.notEqual(keys.at(-1),first);
  }finally{live.revoke();}
 }finally{f.live.revoke();}
});
it('strict language release aborts owned pending work without waiting for the poll',async()=>{
 let stopped=0;const f=await fixture(async(_request,signal)=>new Promise((_yes,no)=>signal.addEventListener('abort',()=>{stopped++;no(new Error('cancelled'));},{once:true})));
 try{const child=await f.control('prepare',{request:{model:'fixture/one'}});const pending=f.control('language',{request:{}},child.lease.id),rejected=assert.rejects(pending,/cancelled/);
  await new Promise(resolve=>setImmediate(resolve));await f.control('release',{id:child.lease.id});assert.equal(stopped,1,'language work remained live after release');await rejected;
 }finally{f.live.revoke();}
});

it('strict language responses do not disclose persistent cache history on the shared worker endpoint',async()=>{
 const f=await fixture(async()=>({result:{items:[]},cache:'hit',scope:{files:['a.ts']}}));try{
  const root=await f.control('language',{request:{}});assert.equal(Object.hasOwn(root,'cache'),false);assert.deepEqual(root.result,{items:[]});
  const child=await f.control('prepare',{request:{model:'fixture/one'}});const delegated=await f.control('language',{request:{}},child.lease.id);assert.equal(Object.hasOwn(delegated,'cache'),false);
 }finally{f.live.revoke();}
});

it('task model endpoint fixes its delegate authority and cannot select root or sibling',async()=>{
 const f=await fixture();try{
  const a=await f.control('prepare',{request:{model:'fixture/two'}});
  const b=await f.control('prepare',{request:{model:'fixture/three'}});
  const oldName='lease:'+a.lease.id+':fixture/two',oldAdapter=f.live.resolve(oldName)!;
  const endpoint=f.live.taskEndpoint(a.lease.id);
  assert.throws(()=>f.live.taskEndpoint(a.lease.id));
  assert.throws(()=>oldAdapter({model:oldName,maxTokens:1,messages:[]},AbortSignal.timeout(1000)));
  assert.equal(f.live.resolve('lease:'+a.lease.id+':fixture/two'),undefined);
  await assert.rejects(f.control('bootstrap',{},a.lease.id));
  await assert.rejects(f.control('release',{id:a.lease.id}));
  await assert.rejects(f.control('valid',{id:a.lease.id}));
  const call=async(action:string,parent:unknown,id?:unknown)=>{
   const op=endpoint.resolve(CONTROL_MODEL)!({model:CONTROL_MODEL,maxTokens:1,messages:[{action,parent,...(id===undefined?{}:{id})}]},AbortSignal.timeout(1000));
   let value:unknown;for await(const event of op.events)value=event;await op.settled;return value;
  };
  const own=await call('bootstrap',a.lease.id) as any;
  assert.equal(own.lease.id,a.lease.id);assert.equal(own.models.some((m:any)=>m.id==='__strict_control_root__'),false);
  assert.equal(JSON.parse(endpoint.configuration.settings).defaultModel,'two');
  assert.deepEqual(await call('valid',a.lease.id,a.lease.id),{valid:true});
  for(const parent of [null,b.lease.id,'forged'])await assert.rejects(call('bootstrap',parent));
  for(const action of ['prepare','release','language','task-start'])await assert.rejects(call(action,a.lease.id,a.lease.id));
  await assert.rejects(call('valid',a.lease.id,b.lease.id));
  for(const name of ['fixture/one','fixture/two','lease:'+b.lease.id+':fixture/three','lease:'+a.lease.id+':fixture/one'])assert.equal(endpoint.resolve(name),undefined);
  const name='lease:'+a.lease.id+':fixture/two',adapter=endpoint.resolve(name);assert.ok(adapter);
  const operation=adapter({model:name,maxTokens:1,messages:[]},AbortSignal.timeout(1000));for await(const _ of operation.events){}await operation.settled;
  assert.deepEqual(f.calls,['fixture/two']);
  endpoint.revoke();assert.equal(endpoint.valid(),false);assert.equal(endpoint.resolve(name),undefined);
  assert.throws(()=>adapter({model:name,maxTokens:1,messages:[]},AbortSignal.timeout(1000)));
  await f.invoke('lease:'+b.lease.id+':fixture/three');
 }finally{f.live.revoke();}
});
it('task model endpoint follows root revocation and cannot adopt nested authority',async()=>{
 const f=await fixture();try{
  const a=await f.control('prepare',{request:{model:'fixture/two'}});
  const child=await f.control('prepare',{request:{model:'fixture/three'}},a.lease.id);
  assert.throws(()=>f.live.taskEndpoint(child.lease.id));
  assert.throws(()=>f.live.taskEndpoint(a.lease.id));
  await f.control("release",{id:child.lease.id});
  const endpoint=f.live.taskEndpoint(a.lease.id);
  await f.live.change({profile:null,overrides:{model:'fixture/three'}},async()=>{});
  assert.equal(endpoint.valid(),false);assert.equal(endpoint.resolve('lease:'+a.lease.id+':fixture/two'),undefined);
 }finally{f.live.revoke();}
});

it('task model endpoint refuses transfer while any shared model operation is active',async()=>{
 const f=await fixture();try{
  const a=await f.control('prepare',{request:{model:'fixture/two'}});
  const operation=f.live.resolve('fixture/one')!({model:'fixture/one',maxTokens:1,messages:[]},AbortSignal.timeout(1000));
  assert.throws(()=>f.live.taskEndpoint(a.lease.id));
  for await(const _ of operation.events){}await operation.settled;
  const endpoint=f.live.taskEndpoint(a.lease.id);assert.equal(endpoint.valid(),true);endpoint.revoke();
 }finally{f.live.revoke();}
});
