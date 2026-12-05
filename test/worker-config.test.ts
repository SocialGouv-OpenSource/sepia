import assert from "node:assert/strict";
import { it } from "node:test";
import { workerConfiguration } from "../supervisor/worker-config.ts";
import type { Api, Model } from "@earendil-works/pi-ai";
const model = (): Model<Api> => ({ id: "main", name: "Main", provider: "local", api: "openai-completions", baseUrl: "https://HOST_ENDPOINT_INVALID", headers: { authorization: "SYNTHETIC_KEY" }, reasoning: false, input: ["text"], contextWindow: 8192, maxTokens: 128, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } });
it("worker configuration projects only public model metadata and fixed runtime code", () => {
 const source = model(); const result = workerConfiguration([source], "local/main");
 const settings = JSON.parse(result.settings); const catalog = JSON.parse(result.broker);
 assert.equal(settings.defaultProvider, "local"); assert.equal(settings.defaultModel, "main");
 assert.deepEqual(settings.packages, ["/opt/sepia/pkg"]); assert.deepEqual(settings.extensions, ["/opt/sepia/pkg/bin/broker-provider.mjs"]);
 assert.equal(settings.enableInstallTelemetry, false); assert.equal(settings.enableAnalytics, false);
 assert.equal(catalog.models[0].baseUrl, "http://sepia.invalid"); assert.equal(catalog.models[0].maxTokens, 128);
 assert.doesNotMatch(JSON.stringify(result), /HOST_ENDPOINT|SYNTHETIC_KEY|authorization/);
 source.name = "changed"; source.cost.input = 7; assert.equal(catalog.models[0].name, "Main"); assert.equal(catalog.models[0].cost.input, 1);
});
it("worker configuration refuses unbounded or inconsistent model catalogs", () => {
 const source = model(); assert.throws(() => workerConfiguration([], "local/main")); assert.throws(() => workerConfiguration([source], "other/model")); assert.throws(() => workerConfiguration([source, source], "local/main"));
 assert.throws(() => workerConfiguration(Array.from({ length: 65 }, (_, i) => ({ ...source, id: "m" + i })), "local/m0"));
 for (const change of [{ provider: "other/path" }, { provider: "" }, { id: "a\n" }, { id: "x".repeat(257) }, { api: "unknown" }, { name: "x".repeat(257) }, { reasoning: "yes" }, { contextWindow: 0 }, { maxTokens: 10_000_001 }, { input: [] }, { input: ["audio"] }, { cost: { input: -1, output: 0, cacheRead: 0, cacheWrite: 0 } }, { cost: { input: NaN, output: 0, cacheRead: 0, cacheWrite: 0 } }]) {
  const changed = { ...source, ...change } as Model<Api>;
  assert.throws(() => workerConfiguration([changed], changed.provider + "/" + changed.id));
 }
});

it("worker configuration rejects token caps outside broker admission",()=>{
 for(const maxTokens of [1,1_000_000])assert.equal(JSON.parse(workerConfiguration([{...model(),maxTokens}],"local/main").broker).models[0].maxTokens,maxTokens);
 assert.throws(()=>workerConfiguration([{...model(),maxTokens:1_000_001}],"local/main"),/SEPIA_WORKER_CONFIG_REFUSED/);
 for(const value of [null,undefined])assert.throws(()=>workerConfiguration([value as any],"local/main"),/SEPIA_WORKER_CONFIG_REFUSED/);
});
