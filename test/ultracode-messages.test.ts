import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { enqueueMessages, offerMessage, acknowledgeMessage, cancelMessage, restoredMessages, messageBody, interruptMessages, validMessageTransition, setMessageAccess, type MessageLedger } from "../extensions/shared/ultracode-messages.ts";
import { UltracodeRun, DEFAULT_BUDGET, setUltracodeRun, restoredRun, observedRun } from "../extensions/shared/ultracode-run.ts";
import { reserveTeamAgent, sendTeamMessage, receiveTeamMessage, ackTeamMessage, TEAM_RPC } from "../extensions/shared/ultracode-team.ts";
const sender = { id: "lead", name: "lead" }, target = () => ({ id: randomUUID(), name: "worker" });
const ledger = (): MessageLedger => ({ revision: 0, messages: [] });
test("Durable messages bound encoded content and reserve a whole broadcast", () => {
 assert.ok(messageBody("🙂".repeat(1023))); assert.ok(!messageBody("🙂".repeat(1024))); assert.ok(!messageBody("\\".repeat(2048))); assert.ok(!messageBody("\u001b[2J"));
 const l = ledger(), id = randomUUID(), t = target();
 assert.equal(enqueueMessages(l, id, sender, [t, t], "x"), undefined); assert.equal(l.messages.length, 0);
 for (let i=0;i<127;i++) assert.ok(enqueueMessages(l,id,sender,[t],"x"));
 assert.equal(enqueueMessages(l,id,sender,[t,target()],"x"),undefined); assert.equal(l.messages.length,127);
 assert.ok(enqueueMessages(l,id,sender,[t],"x")); assert.equal(enqueueMessages(l,id,sender,[t],"x"),undefined);
});
test("Durable offers are one-shot and only the exact current recipient acknowledges", () => {
 const l=ledger(), runId=randomUUID(), to=target(), m=enqueueMessages(l,runId,sender,[to],"hello")![0], ref={runId,id:m.id};
 assert.equal(offerMessage(l,runId,"lead",ref),undefined); assert.equal(offerMessage(l,randomUUID(),to.id,ref),undefined);
 assert.equal(acknowledgeMessage(l,runId,to.id,ref),false); assert.ok(offerMessage(l,runId,to.id,ref));
 assert.equal(offerMessage(l,runId,to.id,ref),undefined); assert.equal(cancelMessage(l,"lead",m.id),false);
 assert.equal(acknowledgeMessage(l,runId,"lead",ref),false); assert.equal(acknowledgeMessage(l,runId,to.id,ref),true);
 const revision=l.revision; assert.equal(acknowledgeMessage(l,runId,to.id,ref),true); assert.equal(l.revision,revision);
});
test("Durable restore preserves ambiguity and immutable provenance without replay", () => {
 const l=ledger(), runId=randomUUID(), to=target(), m=enqueueMessages(l,runId,sender,[to],"hello")![0], actors=new Set(["lead",to.id]);
 offerMessage(l,runId,to.id,{runId,id:m.id}); const saved=restoredMessages(l,actors)!;
 assert.equal(saved.messages[0].state,"unknown"); assert.equal(offerMessage(saved,runId,to.id,{runId,id:m.id}),undefined);
 assert.equal(validMessageTransition(m,{...m,body:"other"}),false); assert.equal(validMessageTransition({...m,state:"received"},m),false);
 assert.equal(restoredMessages({...l,messages:[...l.messages,...l.messages]},actors),undefined);
 assert.equal(restoredMessages(l,new Set(["lead"])),undefined);
 const retry=enqueueMessages(saved,randomUUID(),sender,[to],"hello",m.id)![0]; assert.equal(retry.retryOf,m.id); assert.notEqual(retry.id,m.id);
 assert.equal(enqueueMessages(saved,runId,to,[sender],"hello",m.id),undefined); assert.equal(enqueueMessages(saved,runId,sender,[to],"changed",m.id),undefined);
 assert.equal(saved.messages[0].state,"unknown");
});
test("Durable cancellation never withdraws an offer or another actor's message", () => {
 const l=ledger(), runId=randomUUID(), to=target(), m=enqueueMessages(l,runId,sender,[to],"hello")![0];
 assert.equal(cancelMessage(l,to.id,m.id),false); assert.equal(cancelMessage(l,"lead",m.id),true);
 assert.equal(offerMessage(l,runId,to.id,{runId,id:m.id}),undefined); assert.equal(cancelMessage(l,"lead",m.id),false);
});
async function fixture(changed: (value:any)=>void=()=>{}) {
 const saved:any[]=[]; const run=new UltracodeRun(s=>{changed(s);saved.push(s);},()=>{},()=>0); await run.begin(DEFAULT_BUDGET); run.anchorRequest("request");
 const session={}; setUltracodeRun(session,run); setMessageAccess(session, async()=>true); const a=(await reserveTeamAgent(session,"worker","task"))!, lease=randomUUID();
 await a.attach(async()=>{},"worker",lease,async()=>true); const id=run.snapshot()!.team![0].id;
 return {run,session,a,lease,id,saved};
}
const ask=async(a:any,r:any)=>JSON.parse((await a.relay({type:"extension_ui_request",method:"input",title:TEAM_RPC,id:"rpc",placeholder:JSON.stringify(r)})).value);
test("Durable sender identity and destination lease are rooted in attached scopes", async()=>{
 const f=await fixture();
 assert.equal(await sendTeamMessage(f.session,"call",[{name:"worker",grantLease:f.lease}],"hello"),undefined);
 f.run.admitTool("wrong",undefined,"send_message"); assert.equal(await sendTeamMessage(f.session,"wrong",[{name:"worker",grantLease:randomUUID()}],"hello"),undefined);
 f.run.admitTool("call",undefined,"send_message"); const receipt=(await sendTeamMessage(f.session,"call",[{name:"worker",grantLease:f.lease}],"hello"))!;
 assert.ok(receipt); assert.equal(f.saved.at(-1).messageLedger.messages[0].state,"pending");
 assert.equal(await sendTeamMessage(f.session,"call",[{name:"worker",grantLease:f.lease}],"hello"),undefined);
 const ref={runId:receipt.runId,id:receipt.deliveries[0].id}; assert.equal(await receiveTeamMessage(f.session,ref),undefined);
 const offered=await ask(f.a,{op:"offer",ref}); assert.equal(offered.ok,true); assert.equal(offered.offered.to,f.id);
 assert.equal((await ask(f.a,{op:"offer",ref})).ok,false); assert.equal((await ask(f.a,{op:"ack",ref})).ok,true);
 assert.equal(f.saved.at(-1).messageLedger.messages[0].state,"received"); await f.run.stop();
});
test("Durable lost persistence refuses publication and closes admission", async()=>{
 let fail=false; const f=await fixture(s=>{if(fail&&s.messageLedger?.messages.length)throw Error("disk");});
 f.run.admitTool("call",undefined,"send_message");fail=true;
 assert.equal(await sendTeamMessage(f.session,"call",[{name:"worker",grantLease:f.lease}],"hello"),undefined);
 assert.equal(f.run.snapshot()!.reason,"recording");assert.equal(f.saved.some(s=>s.messageLedger?.messages.length),false);await f.run.stop();
});
test("Durable messages refuse stale branches and old scopes after explicit resume", async()=>{
 const f=await fixture();f.run.setMessageAuthority(()=>false);f.run.admitTool("call",undefined,"send_message");
 assert.equal(await sendTeamMessage(f.session,"call",[{name:"worker",grantLease:f.lease}],"hello"),undefined);
 f.run.setMessageAuthority(()=>true);f.run.admitTool("send",undefined,"send_message");const r=(await sendTeamMessage(f.session,"send",[{name:"worker",grantLease:f.lease}],"hello"))!;
 const ref={runId:r.runId,id:r.deliveries[0].id};await ask(f.a,{op:"offer",ref});await f.run.stop();
 assert.equal(f.run.snapshot()!.messageLedger!.messages[0].state,"unknown");assert.ok(await f.run.resume(f.run.snapshot()!,DEFAULT_BUDGET));
 assert.equal((await ask(f.a,{op:"ack",ref})).ok,false);assert.equal(await ackTeamMessage(f.session,ref),false);await f.run.stop();
});
test("Durable pending deliveries prevent a misleading completed workflow", async()=>{
 const f=await fixture();f.run.admitTool("call",undefined,"send_message");await sendTeamMessage(f.session,"call",[{name:"worker",grantLease:f.lease}],"hello");
 await f.run.stop("completed");assert.equal(f.run.snapshot()!.status,"interrupted");assert.equal(f.run.snapshot()!.reason,"messages");
});

test("Durable read admission pages metadata and cancellation cannot withdraw an offer",async()=>{
 const f=await fixture();
 for(let i=0;i<9;i++){f.run.admitTool(`s${i}`,undefined,"send_message");await sendTeamMessage(f.session,`s${i}`,[{name:"worker",grantLease:f.lease}],"body");f.run.result(`s${i}`,false);}
 assert.equal(f.run.messages("lead","read",{}),undefined);f.run.admitTool("read",undefined,"team_messages");const page=f.run.messages("lead","read",{})!;
 assert.equal(page.total,9);assert.equal(page.next,8);assert.equal(page.messages.length,8);assert.equal(page.messages[0].body,undefined);
 assert.equal(f.run.messages("lead","read",{}),undefined);const id=page.messages[0].id!;
 f.run.admitTool("get",undefined,"team_messages");assert.equal(f.run.messages("lead","get",{id})!.messages[0].body,"body");
 f.run.admitTool("cancel",undefined,"team_messages");assert.equal(f.run.messages("lead","cancel",{id,cancel:true})!.messages[0].state,"canceled");
 const second=page.messages[1].id!;await ask(f.a,{op:"offer",ref:{runId:page.runId,id:second}});
 f.run.admitTool("late",undefined,"team_messages");assert.equal(f.run.messages("lead","late",{id:second,cancel:true}),undefined);await f.run.stop();
});
test("Durable failed receipt persistence retains unknown instead of a false received state",async()=>{
 let fail=false;const f=await fixture(s=>{if(fail&&s.messageLedger?.messages.some((m:any)=>m.state==="received"))throw Error("disk");});
 f.run.admitTool("send",undefined,"send_message");const r=(await sendTeamMessage(f.session,"send",[{name:"worker",grantLease:f.lease}],"hello"))!,ref={runId:r.runId,id:r.deliveries[0].id};
 await ask(f.a,{op:"offer",ref});fail=true;assert.equal((await ask(f.a,{op:"ack",ref})).ok,false);
 assert.equal(f.run.snapshot()!.messageLedger!.messages[0].state,"unknown");assert.equal(f.run.snapshot()!.reason,"recording");await f.run.stop();
});
test("Durable operator resend atomically cancels only the prior pending offer",()=>{
 const l=ledger(),runId=randomUUID(),to=target(),old=enqueueMessages(l,runId,sender,[to],"hello")![0];
 const next=enqueueMessages(l,runId,sender,[to],"hello",old.id)![0];assert.equal(l.messages[0].state,"canceled");assert.equal(next.retryOf,old.id);
 assert.equal(offerMessage(l,runId,to.id,{runId,id:old.id}),undefined);assert.ok(offerMessage(l,runId,to.id,{runId,id:next.id}));
});
test("Durable delta fold rejects changed content, removed history and invalid recipient provenance",async()=>{
 const f=await fixture();f.run.admitTool("send",undefined,"send_message");const r=(await sendTeamMessage(f.session,"send",[{name:"worker",grantLease:f.lease}],"hello"))!,ref={runId:r.runId,id:r.deliveries[0].id};
 const start=f.run.snapshot()!,m=start.messageLedger!.messages[0];await ask(f.a,{op:"offer",ref});const offered=f.run.snapshot()!;
 const entry=(data:any)=>({type:"custom",customType:"sepia-ultracode-run-v1",data});
 const delta=(record:any,revision=offered.messageLedger!.revision)=>{const {messageLedger,...base}=offered;return {...base,messageRevision:revision,messageCount:1,messageDelta:[record]};};
 assert.equal(observedRun([entry(start),entry(delta(offered.messageLedger!.messages[0]))])!.messageLedger!.messages[0].state,"unknown");
 for(const corrupt of [{...m,body:"changed"},{...m,to:randomUUID()},{...m,retryOf:randomUUID()}])assert.equal(observedRun([entry(start),entry(delta(corrupt))])!.reason,"recording");
 assert.equal(observedRun([entry(start),entry({...delta(m),messageCount:0,messageDelta:[]})])!.reason,"recording");
 const forged={...m,id:randomUUID(),state:"received"};assert.equal(observedRun([entry(start),entry({...delta(forged),messageCheckpoint:true,messageCount:2})])!.reason,"recording");
 assert.equal(restoredRun({...start,messageLedger:{revision:1,messages:[{...m,body:"x".repeat(4097)}]}}),undefined);await f.run.stop();
});

test("Durable private bodies reach only sender and the receiving participant after receipt",async()=>{
 const f=await fixture(),other=(await reserveTeamAgent(f.session,"other","task"))!,lease=randomUUID();await other.attach(async()=>{},"other",lease,async()=>true);
 const otherId=f.run.snapshot()!.team![1].id;f.run.admitTool("send",undefined,"send_message");const r=(await sendTeamMessage(f.session,"send",[{name:"worker",grantLease:f.lease}],"private body"))!,id=r.deliveries[0].id,ref={runId:r.runId,id};
 f.run.admitTool("list",otherId,"team_messages");assert.equal(f.run.messages(otherId,"list",{})!.total,0);
 f.run.admitTool("steal",otherId,"team_messages");assert.equal(f.run.messages(otherId,"steal",{id}),undefined);
 for(const state of ["pending","offered"]){if(state==="offered")await ask(f.a,{op:"offer",ref});f.run.admitTool(state,f.id,"team_messages");assert.equal(f.run.messages(f.id,state,{id})!.messages[0].body,undefined);}
 await ask(f.a,{op:"ack",ref});f.run.admitTool("received",f.id,"team_messages");assert.equal(f.run.messages(f.id,"received",{id})!.messages[0].body,"private body");await f.run.stop();
});
test("Durable parent relay rechecks a revoked recipient before handing out a body",async()=>{
 const f=await fixture();let allowed=true;const child=(await reserveTeamAgent(f.session,"revoked","task"))!,lease=randomUUID();await child.attach(async()=>{},"revoked",lease,async()=>allowed);
 f.run.admitTool("send",undefined,"send_message");const r=(await sendTeamMessage(f.session,"send",[{name:"revoked",grantLease:lease}],"private body"))!,ref={runId:r.runId,id:r.deliveries[0].id};
 assert.equal((await ask(child,{op:"tool",id:"read",name:"team_messages"})).ok,true);allowed=false;
 assert.equal((await ask(child,{op:"messages",id:"read",action:{id:ref.id}})).ok,false);assert.equal((await ask(child,{op:"offer",ref})).ok,false);
 assert.equal(f.run.snapshot()!.messageLedger!.messages[0].state,"pending");await f.run.stop();
});

test("Durable root relay withholds a reply when its branch changes during the final grant wait",async()=>{
 for(const broken of ["branch","throw"]){const f=await fixture();let checks=0,release!:()=>void,reached!:()=>void;const held=new Promise<void>(r=>release=r),waiting=new Promise<void>(r=>reached=r);
  const child=(await reserveTeamAgent(f.session,"delayed","task"))!,lease=randomUUID();await child.attach(async()=>{},"delayed",lease,async()=>{if(++checks===2){reached();await held;if(broken==="throw")throw Error("grant lookup failed");}return true;});
  f.run.admitTool("send",undefined,"send_message");const r=(await sendTeamMessage(f.session,"send",[{name:"delayed",grantLease:lease}],"held body"))!,ref={runId:r.runId,id:r.deliveries[0].id};
  const receiving=ask(child,{op:"offer",ref});await waiting;if(broken==="branch")f.run.setMessageAuthority(()=>false);release();assert.deepEqual(await receiving,{ok:false});await f.run.stop();
 }
});


test("Durable message authorization is rechecked after admitted reads", async () => {
 const f = await fixture();
 try {
  assert.equal(f.run.admitTool("send", undefined, "send_message"), true);
  const delivery = await sendTeamMessage(f.session, "send", [{ name: "worker", grantLease: f.lease }], "private finding");
  assert.ok(delivery); f.run.result("send", false);
  const id = delivery.deliveries[0].id;
  assert.equal(f.run.admitTool("read", undefined, "team_messages"), true);
  f.run.setMessageAuthority(() => false);
  assert.equal(f.run.messages("lead", "read", { id }), undefined);
  f.run.setMessageAuthority(() => true);
  assert.equal(f.run.messages("lead", "read", { id }), undefined, "refused admission is consumed");
  assert.equal(f.run.admitTool("current-read", undefined, "team_messages"), true);
  assert.equal(f.run.messages("lead", "current-read", { id })?.messages[0].body, "private finding");
 } finally { await f.run.stop(); }
});
