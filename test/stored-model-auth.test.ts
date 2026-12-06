import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, symlinkSync, renameSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { createModels, createProvider, type CredentialStore } from "@earendil-works/pi-ai";
import { StoredModelAuth } from "../supervisor/stored-model-auth.ts";
const initial = { type: "oauth", access: "synthetic-access", refresh: "synthetic-refresh", expires: 0 };
function fixture(value: unknown) {
 const agent = mkdtempSync(join(tmpdir(), "sepia-bound-auth-")), file = join(agent, "auth.json");
 const write = (credential: unknown) => writeFileSync(file, JSON.stringify({ fixture: credential }), { mode: 0o600 }); write(value);
 return { agent, file, write };
}
function deferred() { let resolve!: () => void; const promise = new Promise<void>(yes => { resolve = yes; }); return { promise, resolve }; }
function engine(store: CredentialStore, refresh: () => Promise<any>) {
 const models = createModels({ credentials: store, authContext: { env: async () => { throw new Error("ambient env must not be used"); }, fileExists: async () => { throw new Error("ambient file must not be used"); } } });
 models.setProvider(createProvider({ id: "fixture", name: "Fixture", models: [], api: { stream: () => { throw new Error("not a streaming test"); }, streamSimple: () => { throw new Error("not a streaming test"); } }, auth: { oauth: { name: "Synthetic", login: async () => initial as any, refresh, toAuth: async credential => ({ apiKey: credential.access }) } } }));
 return models;
}
it("stored auth binds one account, rejects external replacement and never revives", async () => {
 const f = fixture({ type: "api_key", key: "SYNTHETIC_KEY_A" }); const auth = new StoredModelAuth(f.agent, "fixture", "fixture");
 assert.deepEqual(await auth.resolve(AbortSignal.timeout(100)), { apiKey: "SYNTHETIC_KEY_A" });
 f.write({ type: "api_key", key: "SYNTHETIC_KEY_B" }); assert.equal(auth.live(), false);
 await assert.rejects(auth.resolve(AbortSignal.timeout(100)), /^Error: SEPIA_SESSION_AUTH_REFUSED$/);
 f.write({ type: "api_key", key: "SYNTHETIC_KEY_A" }); assert.equal(auth.live(), false);
});
it("stored auth keeps keys literal and refuses linked, malformed and missing stores", async () => {
 const f = fixture({ type: "api_key", key: "!echo SYNTHETIC" }); assert.deepEqual(await new StoredModelAuth(f.agent, "fixture", "fixture").resolve(AbortSignal.timeout(100)), { apiKey: "!echo SYNTHETIC" });
 writeFileSync(f.file, "{"); assert.throws(() => new StoredModelAuth(f.agent, "fixture", "fixture"));
 f.write({type:"api_key",key:"SYNTHETIC_VALID_LINK_TARGET"}); renameSync(f.file, f.file + ".held"); symlinkSync(f.file + ".held", f.file); assert.throws(() => new StoredModelAuth(f.agent, "fixture", "fixture"));
 unlinkSync(f.file); assert.throws(() => new StoredModelAuth(f.agent, "fixture", "fixture"));
});
it("stored OAuth refresh persists a private rotation and keeps the same session binding", async () => {
 const f = fixture(initial); let calls = 0;
 const auth = new StoredModelAuth(f.agent, "fixture", "fixture", store => engine(store, async () => { calls++; return { ...initial, access: "rotated-synthetic", refresh: "rotated-refresh", expires: Date.now() + 3600000 }; }));
 assert.deepEqual(await auth.resolve(AbortSignal.timeout(1000)), { apiKey: "rotated-synthetic" });
 assert.equal(auth.live(), true); assert.equal(JSON.parse(readFileSync(f.file,"utf8")).fixture.access, "rotated-synthetic");
 await auth.resolve(AbortSignal.timeout(1000)); assert.equal(calls, 1);
});
it("cancelled OAuth waits for its rotating write before provider settlement", async () => {
 const f = fixture(initial), entered = deferred(), release = deferred(), cancel = new AbortController();
 const auth = new StoredModelAuth(f.agent, "fixture", "fixture", store => engine(store, async () => { entered.resolve(); await release.promise; return { ...initial, access: "rotated-synthetic", expires: Date.now() + 3600000 }; }));
 const resolving = auth.resolve(cancel.signal); await entered.promise; cancel.abort(); await assert.rejects(resolving, /SEPIA_SESSION_AUTH_REFUSED/);
 let settled = false; const closing = auth.settled().then(() => { settled = true; }); await Promise.resolve(); assert.equal(settled, false);
 release.resolve(); await closing; assert.equal(auth.live(), true); assert.equal(JSON.parse(readFileSync(f.file,"utf8")).fixture.access, "rotated-synthetic");
});

it("OAuth refuses replacement during refresh and preserves the new private account",async()=>{
 const f=fixture(initial),entered=deferred(),release=deferred();
 const auth=new StoredModelAuth(f.agent,"fixture","fixture",store=>engine(store,async()=>{entered.resolve();await release.promise;return {...initial,access:"stale-rotation",expires:Date.now()+3600000};}));
 const work=auth.resolve(AbortSignal.timeout(1000));await entered.promise;
 f.write({...initial,access:"external-replacement"});release.resolve();
 await assert.rejects(work,/SEPIA_SESSION_AUTH_REFUSED/);await auth.settled();
 assert.equal(JSON.parse(readFileSync(f.file,"utf8")).fixture.access,"external-replacement");assert.equal(auth.live(),false);
});
it("stored auth rejects invalid credentials and oversized rotating writes",async()=>{
 for(const value of [{type:"api_key",key:""},{type:"api_key",key:"SYNTHETIC",env:{TOKEN:"SYNTHETIC"}},{...initial,access:"x".repeat(16385)},{...initial,expires:null},{...initial,extra:"x".repeat(65536)}]){const f=fixture(value);assert.throws(()=>new StoredModelAuth(f.agent,"fixture","fixture"));}
 const f=fixture(initial),auth=new StoredModelAuth(f.agent,"fixture","fixture",store=>engine(store,async()=>({...initial,access:"SYNTHETIC",extra:"x".repeat(65536),expires:Date.now()+3600000})));
 await assert.rejects(auth.resolve(AbortSignal.timeout(1000)));await auth.settled();assert.deepEqual(JSON.parse(readFileSync(f.file,"utf8")).fixture,initial);
});

it("stored auth decodes GUI literal escaping once without executing or expanding raw values",async()=>{
 const {literalKey}=await import("../extensions/shared/provider-store.ts");
 for(const key of ["!synthetic", "$synthetic", "$!synthetic", "$$synthetic", "normal$key"]){
  const f=fixture({type:"api_key",key:literalKey(key)}),auth=new StoredModelAuth(f.agent,"fixture","fixture");
  assert.deepEqual(await auth.resolve(AbortSignal.timeout(100)),{apiKey:key});
 }
 const f=fixture({type:"api_key",key:"$NOT_EXPANDED"});assert.deepEqual(await new StoredModelAuth(f.agent,"fixture","fixture").resolve(AbortSignal.timeout(100)),{apiKey:"$NOT_EXPANDED"});
});
it("concurrent requests share one bounded OAuth rotation under the SDK store lock",async()=>{
 const f=fixture(initial);let refreshes=0;
 const auth=new StoredModelAuth(f.agent,"fixture","fixture",store=>engine(store,async()=>{refreshes++;await new Promise(yes=>setTimeout(yes,20));return {...initial,access:"concurrent-rotation",expires:Date.now()+3600000};}));
 const results=await Promise.all(Array.from({length:8},()=>auth.resolve(AbortSignal.timeout(3000))));await auth.settled();
 assert.equal(refreshes,1);assert.equal(auth.live(),true);assert.ok(results.every(result=>result.apiKey==="concurrent-rotation"));
});
