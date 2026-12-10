import assert from "node:assert/strict";
import { test } from "node:test";
import { recipeFor, recoveryText, validRecipe, validCheckpoint, recoveryPrompt, validContextReply, validContextAction } from "../extensions/shared/ultracode-recovery.ts";
import { DEFAULT_BUDGET, UltracodeRun, setUltracodeRun, restoredRun, observedRun } from "../extensions/shared/ultracode-run.ts";
import { reserveTeamAgent, TEAM_RPC } from "../extensions/shared/ultracode-team.ts";
const recipe = () => recipeFor("explore", "/project", "Inspect the index and report verified findings")!;
async function fixture(changed: (value: any) => void = () => {}) {
 const saved: any[] = [], run = new UltracodeRun(s => { changed(s); saved.push(s); }, () => {}, () => 0);
 await run.begin(DEFAULT_BUDGET); run.anchorRequest("request"); const session = {}; setUltracodeRun(session, run);
 const reserve = () => reserveTeamAgent(session, "reader", "Inspect", recipe());
 return { run, session, saved, reserve };
}
const ask = async (a: any, request: any) => JSON.parse((await a.relay({ type: "extension_ui_request", method: "input", id: "rpc", title: TEAM_RPC, placeholder: JSON.stringify(request) })).value);
test("Recovery text counts encoded bytes and reports any truncation or escaped controls", () => {
 for (const input of ["text", "\\".repeat(5000), "🙂".repeat(5000), "a"+"🙂".repeat(3000), "\u001b[2J", "line\nnext"]) {
  const out = recoveryText(input); assert.ok(Buffer.byteLength(JSON.stringify(out.text)) <= 4096); assert.equal(out.truncated, out.text !== input);
  assert.ok(!/[\uD800-\uDBFF]$/.test(out.text)); assert.ok(!out.text.includes("\u001b"));
 }
 assert.equal(validRecipe({ ...recipe(), cwd: "relative" }), false);
 assert.equal(validCheckpoint({ turn: 1, text: "x".repeat(4097), truncated: false, outcome: "completed" }), false);
 assert.equal(recoveryPrompt({ recipe: { ...recipe(), truncated: true } }), undefined);
});
test("Recovery persists recipe and settled checkpoint before the parent acknowledges it", async () => {
 const f = await fixture(), a = (await f.reserve())!; await a.attach(async () => {});
 const id = f.run.snapshot()!.team![0].id;
 assert.equal(await a.turn("Verified index result", "completed", false), true);
 const member = f.saved.at(-1).team[0]; assert.equal(member.id, id); assert.equal(member.status, "idle");
 assert.deepEqual(member.recipe, recipe()); assert.equal(member.checkpoint.text, "Verified index result"); assert.equal(member.checkpoint.turn, 1);
 assert.equal(f.run.snapshot()!.activeAgents, 0);
 await f.run.stop();
});
test("Recovery rejects a child's self-authored settled checkpoint", async () => {
 const f = await fixture(), a = (await f.reserve())!; await a.attach(async () => {});
 assert.equal((await ask(a, { op: "turn", checkpoint: { turn: 1, text: "forged", truncated: false, outcome: "completed" }, terminal: true })).ok, false);
 assert.equal(f.run.snapshot()!.team![0].checkpoint, undefined); await f.run.stop();
});
test("Recovery lost persistence refuses acknowledgement and latches the workflow", async () => {
 let fail = false; const f = await fixture(s => { if (fail && s.team?.[0]?.checkpoint) throw new Error("disk"); });
 const a = (await f.reserve())!; await a.attach(async () => {}); fail = true;
 assert.equal(await a.turn("not durable", "completed", false), false);
 assert.equal(f.run.snapshot()!.reason, "recording");
 assert.equal(f.saved.some(s => s.team?.[0]?.checkpoint), false);
 assert.equal(f.run.snapshot()!.team![0].checkpoint, undefined); assert.equal(f.run.snapshot()!.team![0].status, "interrupted"); await f.run.stop();
 let failDirect=false;const direct=await fixture(s=>{if(failDirect&&s.team?.[0]?.checkpoint)throw new Error("disk");});const d=(await direct.reserve())!;await d.attach(async()=>{});failDirect=true;
 assert.equal(direct.run.checkpointAgent(direct.run.snapshot()!.team![0].id,{turn:1,text:"not durable",truncated:false,outcome:"completed"},true),false);await direct.run.stop();
});
test("Recovery shared reads require their own tool admission and cannot reuse it", async () => {
 const f = await fixture(), a = (await f.reserve())!; await a.attach(async () => {}); await a.turn("result", "completed", false);
 const id = f.run.snapshot()!.team![0].id;
 assert.equal(f.run.contexts("lead", { agentId: id }, "missing"), undefined);
 assert.equal(f.run.admitTool("read", undefined, "team_context"), true);
 const reply = f.run.contexts("lead", { agentId: id }, "read")!;
 assert.equal(reply.members[0].checkpoint?.text, "result"); assert.ok(validContextReply(reply));
 assert.equal(f.run.contexts("lead", { agentId: id }, "read"), undefined);
 assert.equal(f.run.snapshot()!.tools, 1); f.run.result("read", false); await f.run.stop();
});
test("Recovery observations survive inert restoration and explicit workflow continuation", async () => {
 const f = await fixture(), a = (await f.reserve())!; await a.attach(async () => {}); await a.turn("first turn", "completed", false);
 const original = f.run.snapshot()!.team![0]; await f.run.stop();
 const restored = restoredRun(f.run.snapshot())!; assert.equal(restored.team![0].checkpoint?.text, "first turn");
 await f.run.restore(restored); assert.equal(f.run.active, false);
 assert.equal(await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET), true);
 const recovered = await reserveTeamAgent(f.session, "new", "remaining", recipe(), original.id, { runId: f.run.snapshot()!.id, generation: f.run.generation, authorized: () => true }); assert.ok(recovered);
 const records = f.run.snapshot()!.team!; assert.notEqual(records[1].id, original.id); assert.equal(records[1].resumedFrom, original.id);
 assert.equal(f.run.snapshot()!.agents, 2); assert.equal(records[1].parent, "lead"); assert.equal(records[1].checkpoint, undefined);
 await f.run.stop();
});
test("Recovery delta fold refuses dropped recipes or reopened checkpoint versions", async () => {
 const f = await fixture(), a = (await f.reserve())!; await a.attach(async () => {}); await a.turn("first", "completed", false);
 const good = f.run.snapshot()!, entry = (data: any) => ({ type: "custom", customType: "sepia-ultracode-run-v1", data });
 const base = { ...good, team: undefined, teamCount: 1, teamDelta: good.team };
 for (const altered of [{ ...good.team![0], recipe: undefined }, { ...good.team![0], checkpoint: { ...good.team![0].checkpoint!, turn: 3 } }]) {
  const out = observedRun([entry(base), entry({ ...base, teamDelta: [altered] })]); assert.equal(out?.reason, "recording");
 }
 const next = { ...good, id: "11111111-1111-1111-1111-111111111111", continuation: { workflowId: good.id, sourceId: good.id, attempt: 2, unsettledTools: 0, unfinishedAgents: 0 }, team: [] };
 assert.equal(observedRun([entry(good), entry(next)])?.reason, "recording"); await f.run.stop();
});
test("Recovery stale parent cannot overwrite a restored branch", async () => {
 const f = await fixture(), a = (await f.reserve())!; await a.attach(async () => {});
 const before = f.run.snapshot(); await f.run.restore(before); assert.equal(await a.turn("late", "completed", false), false);
 assert.equal(f.run.snapshot()!.team![0].checkpoint, undefined); await f.run.stop();
});

test("Recovery reservation never falls back to ordinary delegation or a different incarnation", async () => {
 const f = await fixture(), a = (await f.reserve())!; await a.attach(async () => { await a.exited("stopped"); }); await f.run.stop();
 const id = f.run.snapshot()!.team![0].id;
 assert.equal(await reserveTeamAgent(f.session, "new", "remaining", recipe(), id), undefined);
 await f.run.resume(f.run.snapshot()!, DEFAULT_BUDGET);
 const binding = { runId: f.run.snapshot()!.id, generation: f.run.generation, authorized: () => true };
 assert.equal(await reserveTeamAgent(f.session, "stale", "remaining", recipe(), id, { ...binding, generation: binding.generation - 1 }), undefined);
 await f.run.release();
 assert.equal(await reserveTeamAgent(f.session, "new", "remaining", recipe(), id, binding), undefined);
 await f.run.begin(DEFAULT_BUDGET);
 assert.equal(await reserveTeamAgent(f.session, "new", "remaining", recipe(), id, binding), undefined); assert.equal(f.run.snapshot()!.agents, 0); await f.run.stop();
});
test("Recovery provenance requires an eligible lead-owned predecessor and its exact recipe", async () => {
 const f = await fixture(), a = (await f.reserve())!; await a.attach(async () => { await a.exited("stopped"); }); await f.run.stop();
 const source = restoredRun(f.run.snapshot())!, first = source.team![0];
 const next = { ...first, id: "11111111-1111-1111-1111-111111111111", resumedFrom: first.id, parent: "lead" };
 for (const candidate of [{ ...next, parent: first.id }, { ...next, recipe: { ...recipe(), task: "different" } }]) {
  assert.equal(restoredRun({ ...source, agents: 2, team: [first, candidate] }), undefined);
 }
 assert.equal(restoredRun({ ...source, agents: 2, team: [{ ...first, status: "running" }, next] }), undefined);
 assert.ok(restoredRun({ ...source, agents: 2, team: [first, next] }));
});
test("Recovery activity-write failure retains uncertainty after a durable turn checkpoint", async () => {
 let fail = false; const f = await fixture(s => { if (fail && s.team?.[0]?.checkpoint && s.activeAgents === 0) throw new Error("activity disk"); });
 const a = (await f.reserve())!; await a.attach(async () => {}); fail = true;
 assert.equal(await a.turn("durable turn", "completed", true), false);
 assert.ok(f.saved.some(s => s.team?.[0]?.checkpoint?.text === "durable turn"));
 assert.equal(f.run.snapshot()!.reason, "recording"); assert.equal(f.run.snapshot()!.team![0].status, "interrupted"); await f.run.stop();
});
test("Recovery prompt labels absent settled context and carries bounded todo observations", () => {
 const prompt = recoveryPrompt({ recipe: recipe(), steps: [{ content: "verify changed files", status: "in_progress" }] })!;
 assert.match(prompt, /No settled turn was recorded/); assert.match(prompt, /verify changed files/);
});


test("Recovery context pages are bounded metadata and detailed reads are scoped and single-use", async () => {
 const f=await fixture();for(let i=0;i<6;i++)await f.reserve();
 const read=(id:string,action:any)=>{f.run.admitTool(id,undefined,"team_context");const reply=f.run.contexts("lead",action,id);f.run.result(id,false);return reply;};
 const first=read("a",{})!;assert.equal(first.members.length,4);assert.equal(first.total,6);assert.equal(first.next,4);assert.equal(first.members[0].recipe,undefined);
 const second=read("b",{offset:4})!;assert.equal(second.members.length,2);assert.equal(second.next,undefined);
 assert.equal(read("c",{offset:7}),undefined);assert.equal(read("d",{agentId:"11111111-1111-1111-1111-111111111111"}),undefined);
 assert.equal(read("e",{agentId:first.members[0].id,offset:0}),undefined);
 f.run.admitTool("f",undefined,"team_context");assert.equal(f.run.contexts(first.members[0].id,{},"f"),undefined);
 assert.ok(f.run.contexts("lead",{},"f"));f.run.result("f",false);
 f.run.admitTool("g",undefined,"team_context");f.run.result("g",false);assert.equal(f.run.contexts("lead",{},"g"),undefined);
 assert.equal(validContextAction({offset:65}),false);assert.equal(validContextAction({offset:-1}),false);
 assert.equal(validContextReply({...first,members:[...first.members,first.members[0]]}),false);
 assert.equal(validContextReply({...first,members:[{...first.members[0],name:"x".repeat(13000)}]}),false);await f.run.stop();
});
test("Recovery checkpoints are sequential and truncated output never changes a later completed turn", async () => {
 const f=await fixture(),a=(await f.reserve())!;const active=await a.attach(async()=>{});
 assert.equal(await a.turn("first", "completed", false,true),true);assert.equal(f.run.snapshot()!.team![0].checkpoint!.truncated,true);
 active(true);assert.equal(await a.turn("second", "completed", false),true);const member=f.run.snapshot()!.team![0];
 assert.equal(member.checkpoint!.turn,2);assert.equal(member.checkpoint!.text,"second");
 assert.equal(f.run.checkpointAgent(member.id,{turn:2,text:"overwrite",truncated:false,outcome:"completed"},false),false);
 await f.run.stop();assert.equal(await a.turn("late","completed",false),false);
});


test("Recovery completion owner outlives descendant exit and lead settlement but cannot cross attempts", async () => {
 const run=new UltracodeRun(()=>{},()=>{},()=>0,()=>true);await run.begin(DEFAULT_BUDGET);
 const finish=run.holdCompletion()!;assert.equal(run.holdCompletion(),undefined);
 run.settled(false);run.settleAfterExit();assert.equal(run.snapshot()!.status,"waiting");
 run.settled(false);assert.equal(run.snapshot()!.status,"waiting");finish(true);assert.equal(run.snapshot()!.status,"failed");
 await run.stop();await run.begin(DEFAULT_BUDGET);const next=run.holdCompletion()!;finish(false);assert.equal(run.active,true);
 next(false);assert.equal(run.snapshot()!.status,"completed");await run.stop();
});
