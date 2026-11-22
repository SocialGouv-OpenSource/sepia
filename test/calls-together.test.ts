/**
 * Calls of one message, decided together before any of them runs. A decision looked at the
 * files as they were: it holds only as long as nothing moves them, and a question keeps every
 * call of the message waiting while another agent of the session goes on working.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { countsAgents } from "../extensions/shared/state.ts";
import { files, type Handler, type Loaded, load, place } from "./loaded-permissions.ts";

/** The calls of one message as pi decides them: each one in turn, none ended before the last is decided. */
async function together(loaded: Loaded, calls: [string, Record<string, unknown>][]): Promise<{ refused: string | undefined; asked: boolean }[]> {
	const outcomes: { refused: string | undefined; asked: boolean }[] = [];
	const ids = calls.map((_call, index) => `together-${Math.random()}-${index}`);
	for (const [index, [toolName, input]] of calls.entries()) {
		const before = loaded.dialogs.length;
		const result = (await (loaded.handlers.get("tool_call") as Handler)({ toolName, toolCallId: ids[index], input }, loaded.ctx())) as { block?: boolean; reason?: string } | undefined;
		outcomes.push({ refused: result?.block ? (result.reason ?? "") : undefined, asked: loaded.dialogs.length > before });
	}
	for (const [index, [toolName]] of calls.entries()) await (loaded.handlers.get("tool_execution_end") as Handler)({ toolName, toolCallId: ids[index] }, loaded.ctx());
	return outcomes;
}

describe("a call that needs an answer, behind one of the same message that was let through", () => {
	const withAFileOutside = (): string => {
		const { project, root } = place();
		files(project, { "notes.txt": "notes\n", "src/app.ts": "export {};\n" });
		writeFileSync(path.join(root, "outside.txt"), "outside\n");
		return project;
	};
	const OUTSIDE = { path: "../outside.txt" };

	it("is asked about as ever while this session is the only one at work", async () => {
		const project = withAFileOutside();
		const loaded = await load(project, "acceptEdits");
		const [first, second] = await together(loaded, [["read", { path: "notes.txt" }], ["read", OUTSIDE]]);
		assert.deepEqual([first.refused, first.asked], [undefined, false]);
		assert.equal(second.asked, true);
	});

	it("is sent back to come alone while an agent of the session is at work: the files may move before the answer", async () => {
		const project = withAFileOutside();
		const loaded = await load(project, "acceptEdits");
		let agents = 1;
		countsAgents((loaded.ctx() as { sessionManager: object }).sessionManager, () => agents);
		// A read let through, then a read that is a question: the first would run after the answer.
		const [first, second] = await together(loaded, [["read", { path: "notes.txt" }], ["read", OUTSIDE]]);
		assert.deepEqual([first.refused, first.asked], [undefined, false]);
		assert.equal(second.asked, false, "no question is put");
		assert.match(second.refused ?? "", /Other agents are at work on the same files.*a message of its own/s);
		// A write let through counts as a read does, and the call sent alone is asked about.
		const [, behindAWrite] = await together(loaded, [["write", { path: "src/new.ts", content: "export {};\n" }], ["read", OUTSIDE]]);
		assert.match(behindAWrite.refused ?? "", /Other agents are at work/);
		const [alone] = await together(loaded, [["read", OUTSIDE]]);
		assert.equal(alone.asked, true);
		// A call that needs no answer is not held back, and two that need one are asked in turn.
		const quick = await together(loaded, [["read", { path: "notes.txt" }], ["read", { path: "src/app.ts" }]]);
		assert.deepEqual(quick.map((outcome) => [outcome.refused, outcome.asked]), [[undefined, false], [undefined, false]]);
		const asked = await together(loaded, [["read", OUTSIDE], ["read", { path: "../outside.txt", offset: 1 }]]);
		assert.deepEqual(asked.map((outcome) => outcome.asked), [true, true]);
		// Once the agent has ended, the session is alone again.
		agents = 0;
		const [, after] = await together(loaded, [["read", { path: "notes.txt" }], ["read", OUTSIDE]]);
		assert.equal(after.asked, true);
	});
});

describe("a call decided with another of the same message that may change the files", () => {
	it("is held to a rule on a name for a folder that is not there yet: the other call may have made it, or a link to it, by the time this one runs", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/*kubeconfig*)"] }) });
		files(project, { "deploy/kubeconfigs/prod.yaml": "KUBE\n", "notes.txt": "notes\n" });
		const loaded = await load(project, "bypass");
		// The link is not there when both calls are decided; it is by the time the second runs.
		const [link, read] = await together(loaded, [["bash", { command: "ln -s deploy d" }], ["read", { path: "d/kubeconfigs/prod.yaml" }]]);
		assert.equal(link.refused, undefined);
		assert.match(read.refused ?? "", /Denied by rule read\(\*\*\/\*kubeconfig\*\)/);
		const [, cat] = await together(loaded, [["bash", { command: "ln -s deploy d" }], ["bash", { command: "cat d/kubeconfigs/prod.yaml" }]]);
		assert.match(cat.refused ?? "", /Denied by rule/);
		// Behind a call that changes nothing, and alone, a folder that is not there holds nothing to read.
		const [, behindARead] = await together(loaded, [["read", { path: "notes.txt" }], ["read", { path: "d/kubeconfigs/prod.yaml" }]]);
		assert.equal(behindARead.refused, undefined);
		const [alone] = await together(loaded, [["read", { path: "d/kubeconfigs/prod.yaml" }]]);
		assert.equal(alone.refused, undefined);
	});
});

