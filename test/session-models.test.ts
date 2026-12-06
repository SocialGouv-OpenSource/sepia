import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { approveGrant, authorityFingerprint, listGrants, setGrantActive, type GrantLease } from "../extensions/shared/agent-grants.ts";
import { StoredModelAuth } from "../supervisor/stored-model-auth.ts";
import { sessionModels } from "../supervisor/session-models.ts";
import type { ModelAdapter } from "../supervisor/model-channel.ts";
const model = { provider: "fixture", id: "primary", name: "Fixture", api: "openai-completions" as const, baseUrl: "https://private-endpoint.invalid/v1", reasoning: false, input: ["text" as const], contextWindow: 8192, maxTokens: 128, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const key = "SYNTHETIC_SESSION_KEY";
function fixture() {
 const agent = mkdtempSync(join(tmpdir(), "sepia-session-models-")), project = join(agent, "project"), session = randomUUID();
 const write = (value: string) => writeFileSync(join(agent, "auth.json"), JSON.stringify({ fixture: { type: "api_key", key: value } }), { mode: 0o600 }); write(key);
 const auth = new StoredModelAuth(agent, "fixture", "fixture");
 return { agent, project, session, auth, write, primary: { model, auth, profile: null }, native: { program: "/synthetic/controller", cgroup: "/sys/fs/cgroup/owned" } };
}
async function grant(f: ReturnType<typeof fixture>) {
 const target = { profile: null, provider: model.provider, model: "fixture/secondary", authority: authorityFingerprint(model.provider, model.baseUrl, { ok: true, apiKey: key }) };
 const approved = await approveGrant(f.agent, f.project, f.session, target, "session");
 const lease: GrantLease = { id: randomUUID(), version: 1, project: f.project, session: f.session, baseline: target.authority, target, grant: { id: approved.id, generation: approved.generation } };
 return { lease, approved };
}
const request = (name = "fixture/primary") => ({ model: name, messages: [{ role: "user", content: "synthetic request" }], maxTokens: 12 });
const consume = async (events: AsyncIterable<unknown>) => { for await (const _event of events) { /* Synthetic fixture only. */ } };
it("session model catalog contains no private authority and captures its trusted adapter", async () => {
 const f = fixture(); let calls = 0;
 const adapter = (authority: any): ModelAdapter => { assert.equal(authority.apiKey, key); assert.equal(authority.model.baseUrl, model.baseUrl); return () => { calls++; return { settled: Promise.resolve(), events: (async function* () { yield { type: "done" }; })() }; }; };
 const options = { ...f, adapter }; const policy = sessionModels(options);
 options.adapter = () => { throw new Error("retargeted"); };
 assert.doesNotMatch(JSON.stringify(policy.configuration), /SYNTHETIC_SESSION_KEY|private-endpoint/);
 const operation = policy.models.get("fixture/primary")!(request(), AbortSignal.timeout(1000)); await Promise.all([operation.settled, consume(operation.events)]); assert.equal(calls, 1);
 assert.throws(() => policy.models.get("fixture/primary")!(request("fixture/other"), AbortSignal.timeout(100)), /SEPIA_SESSION_MODEL_REFUSED/);
 policy.revoke(); assert.throws(() => policy.models.get("fixture/primary")!(request(), AbortSignal.timeout(100)), /SEPIA_SESSION_MODEL_REFUSED/);
});
it("session grants cannot cross sessions or revive an issued generation", async () => {
 const f = fixture(), g = await grant(f); let calls = 0;
 const delegate = { model: { ...model, id: "secondary" }, auth: f.auth, profile: null, grant: g.lease };
 const options = { ...f, delegates: [delegate], adapter: (): ModelAdapter => () => { calls++; return { settled: Promise.resolve(), events: (async function* () {})() }; } };
 assert.throws(() => sessionModels({ ...options, session: randomUUID() }), /SEPIA_SESSION_MODEL_REFUSED/);
 const policy = sessionModels(options); const run = policy.models.get("fixture/secondary")!(request("fixture/secondary"), AbortSignal.timeout(1000)); await run.settled; assert.equal(calls, 1);
 await setGrantActive(f.agent, f.project, f.session, g.approved.id, false, listGrants(f.agent, f.project, f.session).revision);
 await setGrantActive(f.agent, f.project, f.session, g.approved.id, true, listGrants(f.agent, f.project, f.session).revision);
 assert.throws(() => policy.models.get("fixture/secondary")!(request("fixture/secondary"), AbortSignal.timeout(1000)), /SEPIA_SESSION_MODEL_REFUSED/); assert.equal(calls, 1);
});
for (const reason of ["credential", "grant"] as const) it(`session policy aborts active provider work after ${reason} revocation`, { timeout: 5000 }, async () => {
 const f = fixture(), g = await grant(f); let started!: () => void; const began = new Promise<void>(yes => { started = yes; }); let observed = false;
 const adapter = (): ModelAdapter => (_request, signal) => {
  const settled = new Promise<void>(yes => { signal.addEventListener("abort", () => { observed = true; yes(); }, { once: true }); }); started();
  return { settled, events: (async function* () { await settled; })() };
 };
 const policy = sessionModels({ ...f, delegates: [{ model: { ...model, id: "secondary" }, auth: f.auth, profile: null, grant: g.lease }], adapter });
 const run = policy.models.get("fixture/secondary")!(request("fixture/secondary"), AbortSignal.timeout(3000)); await began;
 const revokedAt=Date.now();
 if (reason === "credential") f.write("SYNTHETIC_REPLACEMENT");
 else await setGrantActive(f.agent, f.project, f.session, g.approved.id, false, listGrants(f.agent, f.project, f.session).revision);
 await assert.rejects(run.settled,/SEPIA_SESSION_MODEL_REFUSED/); assert.equal(observed, true); assert.ok(Date.now()-revokedAt<1000,"revocation waited for the request deadline"); policy.revoke();
});

it("session policy rejects a grant as primary, a foreign classifier and missing delegate authority",async()=>{
 const f=fixture(),g=await grant(f);
 assert.throws(()=>sessionModels({...f,primary:{...f.primary,grant:g.lease}}));
 assert.throws(()=>sessionModels({...f,classifier:{...f.primary,model:{...model,id:"forged"}},classifierRef:"fixture/judge"}));
 assert.throws(()=>sessionModels({...f,delegates:[{...f.primary,model:{...model,id:"secondary"}}]}));
 const foreign=await approveGrant(f.agent,"/foreign",f.session,g.lease.target,"project");
 assert.throws(()=>sessionModels({...f,delegates:[{...f.primary,model:{...model,id:"secondary"},grant:{...g.lease,project:"/foreign",grant:{id:foreign.id,generation:foreign.generation}}}]}));
});
it("session policy binds live metadata and rechecks resolved authority before any provider call",async()=>{
 const f=fixture(),g=await grant(f);let live=true,calls=0;
 const adapter=():ModelAdapter=>()=>{calls++;return {settled:Promise.resolve(),events:(async function*(){})()};};
 const p=sessionModels({...f,primary:{...f.primary,live:()=>live},delegates:[{model:{...model,id:"secondary",headers:{"X-Retarget":"SYNTHETIC"}},auth:f.auth,profile:null,grant:g.lease}],adapter});
 const cancelled=new AbortController();cancelled.abort();assert.throws(()=>p.models.get("fixture/primary")!(request(),cancelled.signal));
 const denied=p.models.get("fixture/secondary")!(request("fixture/secondary"),AbortSignal.timeout(1000));await assert.rejects(denied.settled);assert.equal(calls,0);
 live=false;assert.throws(()=>p.models.get("fixture/primary")!(request(),AbortSignal.timeout(1000)));p.revoke();
});
