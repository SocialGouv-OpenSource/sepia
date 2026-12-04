import assert from "node:assert/strict";
import { it } from "node:test";
import { createSandbox, Session } from "./harness.ts";
import type { AgentProcess } from "../../extensions/subagents/runner.ts";

it("the session harness accepts settlement before a prompt acknowledgement", { timeout: 15_000 }, async () => {
	const session = new Session(createSandbox({ script: { lead: [{ text: "ordering witness" }] } }), () => undefined, [], { settleMs: 750 });
	// Delay only delivery of the real acknowledgement to the harness. Keep the
	// real pi process, event decoder and settlement callback in the experiment.
	const child = (session as unknown as { process: AgentProcess }).process;
	const options = (child as unknown as { options: { onSettled(): void } }).options;
	let observed!: () => void;
	const settled = new Promise<void>((resolve) => { observed = resolve; });
	const onSettled = options.onSettled;
	options.onSettled = () => { onSettled(); if (session.transcript.assistantTexts.includes("ordering witness")) observed(); };
	const prompt = child.prompt.bind(child);
	child.prompt = async (text) => {
		const answer = await prompt(text);
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([settled, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("real settlement was not observed")), 5_000); })]);
		} finally { clearTimeout(timer); }
		return answer;
	};
	try {
		await session.prompt("Complete the ordering witness.");
		assert.ok(session.transcript.assistantTexts.includes("ordering witness"));
	} finally { await session.close(); }
});
