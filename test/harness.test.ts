import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { checkedHarness, defaults, fields, groups, limits, readHarness, saveHarness } from "../extensions/shared/harness.ts";
import { harnessCommand } from "../extensions/shared/harness-command.ts";
import todo from "../extensions/todo.ts";
import questions from "../extensions/ask-user.ts";
import lsp from "../extensions/lsp/index.ts";
import web from "../extensions/web/index.ts";
import subagents from "../extensions/subagents/index.ts";
import { load, place } from "./loaded-permissions.ts";

it("bounds every field, rejects foreign keys, missing fields and unknown profiles", async () => {
	const { agentDir } = place();
	assert.deepEqual(readHarness(agentDir), defaults);
	for (const key of fields) {
		const { min, max } = limits[key];
		for (const value of [min - 1, max + 1, min + 0.1, null, "2", true, NaN, Infinity]) {
			assert.equal(checkedHarness({ ...defaults, [key]: value }), undefined);
		}
		for (const value of [min, max]) assert.equal(checkedHarness({ ...defaults, [key]: value })?.[key], value);
	}
	assert.equal(checkedHarness({ ...defaults, extensions: [] }), undefined);
	assert.equal(checkedHarness({ ...defaults, depth: undefined }), undefined);
	assert.equal(await saveHarness(agentDir, defaults, { ...defaults, profile: "pr_" + "X".repeat(22) }), "invalid");
	assert.equal(await saveHarness(agentDir, {}, defaults), "invalid");
});

it("serializes concurrent edits, protects the file and preserves unknown data", async () => {
	const { agentDir } = place();
	const file = join(agentDir, "sepia/harness.json");
	const statuses = await Promise.all([1, 2].map(active => saveHarness(agentDir, defaults, { ...defaults, active })));
	assert.deepEqual(statuses.sort(), ["conflict", "saved"]);
	assert.equal(statSync(file).mode & 0o777, 0o600);
	for (const body of ["{", JSON.stringify({ version: 2, values: defaults }), " ".repeat(4097)]) {
		writeFileSync(file, body);
		assert.equal(readHarness(agentDir), undefined);
		assert.equal(await saveHarness(agentDir, defaults, defaults), "unavailable");
		assert.equal(readFileSync(file, "utf8"), body);
	}
	const other = place();
	symlinkSync(file, join(other.agentDir, "sepia/harness.json"));
	assert.equal(await saveHarness(other.agentDir, defaults, defaults), "unavailable");
});

it("applies the operator timeout and parallel batch limit and clips both shell outputs", async () => {
	const { agentDir, project } = place();
	const values = { ...defaults, shellTimeout: 2500, shellBytes: 4, parallelTools: 1 };
	assert.equal(await saveHarness(agentDir, defaults, values), "saved");
	const loaded = await load(project, "bypass");
	const event = (name: string, data: object) => loaded.handlers.get(name)!(data, loaded.ctx());
	const input = { command: "true", timeout: 20 };
	const first = { toolName: "bash", toolCallId: "a", input };
	assert.equal(await event("tool_call", first), undefined);
	assert.equal(input.timeout, 2.5);
	const second = { ...first, toolCallId: "b", input: { command: "true", timeout: 1 } };
	assert.deepEqual((await event("tool_call", second) as { block: boolean }).block, true);
	const result = await event("tool_result", { ...first, content: [{ type: "text", text: "abc🙂" }], structuredContent: { output: "abc🙂", exit_code: 0 } }) as { content: { text: string }[]; structuredContent: object };
	assert.match(result.content[0].text, /omitted\]\n🙂$/);
	assert.deepEqual(result.structuredContent, { output: "🙂", truncated: true, exit_code: 0 });
	await event("tool_execution_end", first);
	assert.equal(await event("tool_call", second), undefined);
	assert.equal(second.input.timeout, 1);
});

it("can independently disable delegation and web tools at registration", async () => {
	const { agentDir } = place();
	const registered = new Map<string, { parameters: unknown }>();
	const pi = new Proxy({}, { get: (_, key) => key === "registerTool" ? (tool: { name: string; parameters: unknown }) => registered.set(tool.name, tool) : () => undefined }) as ExtensionAPI;
	const values = { ...defaults, depth: 0, todoTool: 0, questionTool: 0, languageTools: 0, searchResults: 0, fetchChars: 12345 };
	assert.equal(await saveHarness(agentDir, defaults, values), "saved");
	subagents(pi); web(pi); todo(pi); questions(pi); lsp(pi);
	for (const name of ["todo", "ask_user", "lsp", "lsp_apply"]) assert.ok(!registered.has(name));
	assert.ok(!registered.has("agent") && !registered.has("web_search"));
	assert.match(JSON.stringify(registered.get("web_fetch")!.parameters), /12345/);
	registered.clear();
	assert.equal(await saveHarness(agentDir, values, { ...defaults, searchResults: 3, fetchChars: 0 }), "saved");
	web(pi);
	assert.ok(!registered.has("web_fetch"));
	assert.match(JSON.stringify(registered.get("web_search")!.parameters), /default 3/);
});

it("stages terminal changes until Save and discards a cancelled draft", async () => {
	const { agentDir } = place();
	let run!: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
	harnessCommand({ registerCommand(name, command) { assert.equal(name, "harness"); run = command.handler; } } as ExtensionAPI);
	const edit = (answers: number[]) => run("", {
		hasUI: true, mode: "tui", sessionManager: { getBranch: () => [] },
		ui: { select: async (_title: string, items: string[]) => items[answers.shift()!], input: async () => "1234", notify() {} },
	} as unknown as ExtensionCommandContext);
	await edit([1, 0]);
	assert.deepEqual(readHarness(agentDir), defaults);
	await edit([1, 0, groups.length + 1]);
	assert.deepEqual(readHarness(agentDir), { ...defaults, shellTimeout: 1234 });
	await edit([groups.length, groups.length + 1]);
	assert.deepEqual(readHarness(agentDir), defaults);
});

it("counts web searches before dispatch and resets the allowance at the next run", async t => {
	const { agentDir } = place();
	await saveHarness(agentDir, defaults, { ...defaults, searchesPerRun: 1 });
	let start!: () => void;
	let search!: () => Promise<unknown>;
	const pi = {
		on(name: string, handler: () => void) { if (name === "agent_start") start = handler; },
		registerTool(tool: { name: string; execute: (id: string, input: { query: string }) => Promise<unknown> }) {
			if (tool.name === "web_search") search = () => tool.execute("a", { query: "example" });
		},
	};
	web(pi as unknown as ExtensionAPI);
	const request = t.mock.method(globalThis, "fetch", async () => new Response('<a class="result__a" href="https://example.test/">Title</a>', { headers: { "content-type": "text/html" } }));
	start();
	await search();
	await assert.rejects(search(), /limit reached/);
	assert.equal(request.mock.callCount(), 1);
	start();
	await search();
	assert.equal(request.mock.callCount(), 2);
});
