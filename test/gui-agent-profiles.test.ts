import assert from "node:assert/strict";
import { it } from "node:test";
import { AGENT_NAME, agentRowsOf } from "../gui/page/bounds.js";
import { ThreadState } from "../gui/thread-state.ts";
import { page } from "./fixtures/gui-page.ts";

it("keeps bounded public profile and model names through agent snapshots and draws both surfaces", async () => {
	const run = { name: "reviewer", agent: "review", status: "running", background: true, profile: "External <review>", model: "provider/reviewer", authority: "private-authority", activity: [] };
	const update = { type: "tool_execution_update", toolCallId: "a", toolName: "agent", args: {}, partialResult: { content: [], details: { runs: [run] } } };
	const state = new ThreadState(); state.take(update);
	const saved = state.snapshot() as { calls: { agents?: { rows: Record<string, unknown>[] } }[] };
	assert.equal(saved.calls[0].agents?.rows[0].profile, run.profile);
	assert.equal(saved.calls[0].agents?.rows[0].model, run.model);
	assert.doesNotMatch(JSON.stringify(saved), /private-authority/);
	const long = agentRowsOf({ runs: [{ ...run, profile: "p".repeat(AGENT_NAME + 5), model: "m".repeat(AGENT_NAME + 5) }] }).rows[0] as unknown as Record<string, unknown>;
	assert.equal(long.profile, "p".repeat(AGENT_NAME) + "…"); assert.equal(long.model, "m".repeat(AGENT_NAME) + "…");
	const invalid = agentRowsOf({ runs: [{ ...run, profile: 42, model: { key: "private" } }] }).rows[0];
	assert.equal(invalid.profile, undefined); assert.equal(invalid.model, undefined);
	const p = await page(); p.snapshot();
	const started = { type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "a", name: "agent", arguments: {} }] } };
	p.event(started);
	p.event(update); await new Promise(resolve => setTimeout(resolve, 50));
	for (const id of ["messages", "agents"]) { assert.ok(p.element(id).textContent.includes(run.profile), id); assert.ok(p.element(id).textContent.includes(run.model), id); }
	const words = await p.module("words.js") as { useLanguage(language: string): void }; words.useLanguage("en");
	await new Promise(resolve => setTimeout(resolve, 50));
	assert.match(p.element("agents").textContent, /Profile: External <review>/);
	// The transcript follows its thread anew after a language change; its replay supplies the rows.
	p.snapshot([], [started], saved); await new Promise(resolve => setTimeout(resolve, 50));
	for (const id of ["messages", "agents"]) { assert.match(p.element(id).textContent, /Profile: External <review>/); assert.match(p.element(id).textContent, /Model: provider\/reviewer/); }
	p.event({ ...update, partialResult: { content: [], details: { runs: [{ ...run, model: "provider/changed" }] } } });
	await new Promise(resolve => setTimeout(resolve, 50));
	assert.match(p.element("agents").textContent, /Model: provider\/changed/);
});
