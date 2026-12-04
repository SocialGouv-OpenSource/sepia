import assert from "node:assert/strict";
import { it } from "node:test";
import * as engine from "../extensions/permissions/engine.ts";
import { render, text, joined, presentationOf, MAX_PRESENTATION } from "../extensions/shared/presentation.ts";
import { runClassifierPresented } from "../extensions/permissions/classifier.ts";
import { DEFAULT_CONFIG } from "../extensions/permissions/config.ts";
import { parseVerdict, parseVerdictPresented } from "../extensions/permissions/classifier-prompt.ts";

it("keeps the engine's English decision while offering a French reason from its identity", () => {
	const env = { cwd: "/synthetic/workspace", home: "/synthetic/home", ruleBase: "/synthetic/workspace", workspaceRoots: ["/synthetic/workspace"], readableRoots: [], protectedPaths: [] };
	const rules = { allow: [], ask: [], deny: [] };
	const call = { toolName: "remote", input: { note: "reason.shell {reason}" } };
	const before = engine.decide("default", call, { readOnly: true, openWorld: true }, rules, env);
	assert.deepEqual(before, { action: "ask", reason: "Reaches external systems", suggestedRule: "remote" });
	assert.equal(typeof (engine as Record<string, unknown>).decidePresented, "function", "the permission reason has no structured presentation");
	const shown = engine.decidePresented("default", call, { readOnly: true, openWorld: true }, rules, env);
	assert.deepEqual(shown.decision, before);
	assert.equal(render("en", shown.presentation), "Reaches external systems");
	assert.equal(render("fr", shown.presentation), "Accède à des systèmes externes");
});

it("localizes classifier-owned outcomes while preserving model-written reasons even when they equal an owned English fallback", async () => {
	const registry = { getAvailableOfType: async () => [{ id: "judge" }], classify: async () => ({ stopReason: "stop", answers: { block: { type: "bool", probability: 0.91 } } }), find: () => undefined, hasConfiguredAuth: () => false };
	const ctx = { modelRegistry: registry, sessionManager: { getSessionId: () => "synthetic-session" } };
	const config = { ...DEFAULT_CONFIG.classifier, models: ["synthetic/judge"], useSessionModel: false };
	const input = { cwd: "/synthetic", userMessages: [], recentActions: [], action: { tool: "synthetic", input: {} }, delegated: false };
	const typed = await runClassifierPresented(ctx as never, config, input);
	assert.deepEqual(typed.outcome, { kind: "verdict", model: "synthetic/judge", verdict: { decision: "block", reason: "classifier probability of a policy violation: 0.91" } });
	assert.equal(render("fr", typed.presentation), "probabilité d’une violation de la politique selon le classifieur : 0.91");
	const unavailable = await runClassifierPresented(ctx as never, { ...config, models: ["bad-ref"] }, input);
	assert.deepEqual(unavailable.outcome, { kind: "unavailable", reason: "bad-ref: not a provider/id reference" });
	assert.match(render("fr", unavailable.presentation), /référence incorrecte/);
	const absent = parseVerdictPresented('{"decision":"block"}')!;
	const authored = parseVerdictPresented('{"decision":"block","reason":"no reason given"}')!;
	assert.equal(render("fr", absent.reason), "aucune raison donnée");
	assert.equal(render("fr", authored.reason), "no reason given");
	assert.deepEqual(parseVerdict('{"decision":"block"}'), parseVerdict('{"decision":"block","reason":"no reason given"}'));
});

it("keeps literal model and user text literal in nested owned reasons, without interpreting a key or placeholder", () => {
	assert.equal(render("fr", "reason.external"), "reason.external");
	const model = "reason.external {rule} <script> à\nSame model text";
	const shown = text("reason.mayDeniedFile", { rule: "read({reason})", reason: joined([text("reason.shell"), model], "; ") });
	assert.equal(render("en", shown), `May reach a file that rule read({reason}) denies: Shell command; ${model}`);
	assert.equal(render("fr", shown), `Peut atteindre un fichier interdit par la règle read({reason}) : Commande shell; ${model}`);
	assert.deepEqual(presentationOf(shown), shown);
	assert.equal(presentationOf({ key: "model.notOwned", params: {} }), undefined);
	assert.equal(presentationOf({ key: "reason.unknown", params: {} }), undefined);
	assert.equal(presentationOf({ key: "reason.external", params: {}, extra: true }), undefined);
	assert.equal(presentationOf({ key: "reason.external", params: { hidden: "literal" } }), undefined);
	assert.equal(presentationOf({ key: "reason.deniedRule", params: {} }), undefined);
	assert.equal(presentationOf({ list: Array(257).fill("literal"), separator: "" }), undefined);
	assert.equal(presentationOf("x".repeat(MAX_PRESENTATION + 1)), undefined);
	let deep: unknown = "literal";
	for (let index = 0; index < 26; index++) deep = { lower: deep };
	assert.equal(presentationOf(deep), undefined);
});

it("bounds nested nodes, blocks, separators and parameter records independently of text size",()=>{
 for(const value of [null,[],Infinity,{list:["a"],separator:"x".repeat(33)},{list:[null],separator:""},{block:null},{block:{header:"a",body:3,footer:""}},{block:{header:"a",body:"b",footer:"",extra:1}},{key:"reason.external",params:[]},{key:"reason.external",params:Object.fromEntries(Array.from({length:33},(_,i)=>[`a${i}`,"a"]))}])assert.equal(presentationOf(value),undefined);
 assert.equal(presentationOf({list:Array.from({length:256},()=>({list:Array(9).fill("a"),separator:""})),separator:""}),undefined);
});
