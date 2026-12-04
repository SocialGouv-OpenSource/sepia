import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { AgentGrants, resolvedTarget } from "../extensions/subagents/grants.ts";
import { addProfile, readProfiles } from "../extensions/shared/profiles.ts";
import { leaseAllowed, listGrants, setGrantActive, approveGrant, publishLease } from "../extensions/shared/agent-grants.ts";

async function fixture(run: (f: {grants: AgentGrants; ctx: any; dialogs: string[]; agentDir: string; key: {remote: string}}) => Promise<void>) {
 const agentDir = mkdtempSync(join(tmpdir(), "sepia-model-scope-")); const previous = process.env.PI_CODING_AGENT_DIR;
 process.env.PI_CODING_AGENT_DIR = agentDir;
 try {
  const cwd = join(agentDir, "project"); mkdirSync(cwd);
  assert.equal((await addProfile(agentDir, {name: "Pinned", provider: "remote", model: "small"})).ok, true);
  assert.equal((await addProfile(agentDir, {name: "Provider", provider: "remote"})).ok, true);
  const home = fauxProvider({provider:"home",models:[{id:"main"}]}).models[0];
  const choices = fauxProvider({provider:"remote",models:[{id:"small"},{id:"large"}]}).models;
  const models = [home, ...choices]; const dialogs: string[] = []; const key = {remote: "synthetic-remote"};
  const ctx = {cwd, hasUI: true, model: home, mode: "rpc", sessionManager: {getBranch: () => []},
   modelRegistry: {getAvailable: () => models, getAll: () => models, hasConfiguredAuth: () => true, getApiKeyAndHeaders: async (model: {provider: string}) => ({ok:true, apiKey: model.provider === "home" ? "synthetic-home" : key.remote})},
   ui: {select: async (title: string, options: string[]) => {dialogs.push(title); return options[0];}, setStatus: () => undefined}};
  const grants = new AgentGrants({appendEntry:() => undefined} as never, ctx as never, {} as never);
  await run({grants, ctx, dialogs, agentDir, key});
 } finally { if(previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous; }
}
it("pins a profile to its resolved model across raw and definition overrides", async () => fixture(async f => {
 const first = await f.grants.prepare({profile:"Pinned"}, {}, f.ctx);
 assert.equal(first.model, "remote/small"); assert.ok(f.dialogs[0].includes("remote/small"));
 await assert.rejects(f.grants.prepare({profile:"Pinned", model:"remote/large"}, {}, f.ctx));
 await assert.rejects(f.grants.prepare({}, {profile:"Pinned", model:"remote/large"}, f.ctx));
 const alias = await f.grants.prepare({profile:"Pinned", model:"small"}, {}, f.ctx);
 const definition = await f.grants.prepare({}, {profile:"Pinned", model:"remote/small"}, f.ctx);
 assert.equal(alias.model, first.model); assert.equal(definition.model, first.model); assert.equal(f.dialogs.length, 1);
 assert.equal(alias.lease.grant?.id, first.lease.grant?.id);
 assert.equal(listGrants(f.agentDir, first.lease.project, first.lease.session).grants[0].model, "remote/small");
}));
it("approves a provider-only profile once for its provider account and discloses that scope", async () => fixture(async f => {
 const [small, large] = await Promise.all([f.grants.prepare({profile:"Provider", model:"remote/small"}, {}, f.ctx), f.grants.prepare({}, {profile:"Provider", model:"remote/large"}, f.ctx)]);
 assert.equal(small.model, "remote/small"); assert.equal(large.model, "remote/large"); assert.equal(f.dialogs.length, 1);
 assert.match(f.dialogs[0], /models of remote|modèles de remote/); assert.ok(!f.dialogs[0].includes("remote/small"));
 assert.equal(small.lease.grant?.id, large.lease.grant?.id);
 const view = listGrants(f.agentDir, small.lease.project, small.lease.session);
 assert.equal(view.grants.length, 1); assert.equal(view.grants[0].model, "*");
 const profiles = readProfiles(f.agentDir).profiles;
 assert.equal(leaseAllowed(f.agentDir, small.lease, small.lease.target, profiles), true);
 assert.equal(leaseAllowed(f.agentDir, large.lease, large.lease.target, profiles), true);
 assert.equal(leaseAllowed(f.agentDir, small.lease, large.lease.target, profiles), false, "one launch remains pinned even when its grant covers multiple models");
 await assert.rejects(f.grants.prepare({profile:"Provider", model:"home/main"}, {}, f.ctx));
 f.key.remote = "synthetic-other-account";
 await f.grants.prepare({profile:"Provider", model:"remote/large"}, {}, f.ctx);
 assert.equal(f.dialogs.length, 2);
}));
it("binds unprofiled consent and revocation to the exact resolved model", async () => fixture(async f => {
 const [small, large] = await Promise.all([f.grants.prepare({model:"remote/small"}, {}, f.ctx), f.grants.prepare({model:"remote/large"}, {}, f.ctx)]);
 const alias = await f.grants.prepare({model:"small"}, {}, f.ctx);
 assert.equal(f.dialogs.length, 2); assert.equal(alias.lease.grant?.id, small.lease.grant?.id);
 assert.notEqual(small.lease.grant?.id, large.lease.grant?.id);
 const view = listGrants(f.agentDir, small.lease.project, small.lease.session);
 assert.deepEqual(view.grants.map(g => g.model).sort(), ["remote/large", "remote/small"]);
 await setGrantActive(f.agentDir, small.lease.project, small.lease.session, small.lease.grant!.id, false, view.revision);
 assert.equal(leaseAllowed(f.agentDir, small.lease, small.lease.target, []), false);
 assert.equal(leaseAllowed(f.agentDir, large.lease, large.lease.target, []), true);
 const inherited = await f.grants.prepare({}, {}, f.ctx);
 assert.equal(inherited.model, "home/main"); assert.equal(inherited.lease.grant, null); assert.equal(f.dialogs.length, 2);
}));

it("refuses persisted contradictory profile leases and regrants", async () => fixture(async f => {
 const profile = readProfiles(f.agentDir).profiles.find(p => p.name === "Pinned")!;
 const model = f.ctx.modelRegistry.getAll().find((m: {id: string}) => m.id === "large");
 const target = {...await resolvedTarget(f.ctx, model, null), profile};
 const grant = await approveGrant(f.agentDir, f.grants.project, f.grants.session, target, "session");
 const lease = {id: randomUUID(), version: 1 as const, project: f.grants.project, session: f.grants.session, target, baseline: "b".repeat(64), grant: {id: grant.id, generation: grant.generation}};
 publishLease(f.agentDir, lease);
 assert.equal(await f.grants.destination(lease.id), false);
 Object.defineProperty(f.grants, "own", {value: lease});
 assert.equal(await f.grants.valid({...f.ctx, model}), false);
 const view = f.grants.view();
 await setGrantActive(f.agentDir, lease.project, lease.session, grant.id, false, view.revision);
 await assert.rejects(f.grants.change({id: grant.id, active: true, revision: f.grants.view().revision}));
 assert.equal(f.grants.view().grants[0].active, false);
}));
