/**
 * A scripted provider whose model keeps a prompt cache of 12 s, so that pi 1.5.2's cache warmer
 * (on by default, "idle"; a refresh 2 s after each request, and only where it pays for itself, which
 * its price makes it) refreshes it while a tool runs: pi then writes that spending as an entry of
 * its own (`entry_appended`, an entry of type `usage`), not as an answer. Its first answer calls bash
 * for EVAL_WARM_SLEEP seconds, its second ends the run; a warming request (one output token at most)
 * takes no step. Every answer it serves, a warming included, appends its usage to
 * `<SEPIA_FAKE_SCRIPT>.served.jsonl`, as `test/eval-served-provider.ts` does, `warm` saying which.
 */
import { appendFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";

interface Stream {
	result(): Promise<{ usage?: { input?: unknown; output?: unknown; cacheRead?: unknown; cacheWrite?: unknown; totalTokens?: unknown; cost?: { total?: unknown } } }>;
}
type Provider = Record<string, unknown> & { stream: (...args: unknown[]) => Stream; streamSimple: (...args: unknown[]) => Stream };

export default function (pi: ExtensionAPI): void {
	const script = process.env.SEPIA_FAKE_SCRIPT;
	if (!script) return;
	const log = `${script}.served.jsonl`;
	// pi warms only where it pays: a price, with writing the cache dearer than reading it, makes it pay.
	const faux = fauxProvider({ provider: "warm", models: [{ id: "main", cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 1_000_000 } }] });
	for (const model of faux.models as { promptCache?: unknown }[]) model.promptCache = { short: 12 };
	let step = 0;
	const respond = (_context: unknown, options: { maxTokens?: number } | undefined) => {
		if (options?.maxTokens === 1) return fauxAssistantMessage("w");
		step++;
		if (step === 1) return fauxAssistantMessage([fauxToolCall("bash", { command: `sleep ${process.env.EVAL_WARM_SLEEP ?? "8"}; echo slept` })], { stopReason: "toolUse" });
		return fauxAssistantMessage("Done.");
	};
	faux.setResponses(Array.from({ length: 50 }, () => respond));
	const counted = (stream: Stream, warm: boolean): Stream => {
		stream.result().then(
			(message) => {
				const usage = message.usage;
				appendFileSync(log, `${JSON.stringify({ pid: process.pid, warm, input: usage?.input, output: usage?.output, cacheRead: usage?.cacheRead, cacheWrite: usage?.cacheWrite, totalTokens: usage?.totalTokens, cost: usage?.cost?.total })}\n`);
			},
			() => appendFileSync(log, `${JSON.stringify({ pid: process.pid, failed: true })}\n`),
		);
		return stream;
	};
	const provider = faux.provider as unknown as Provider;
	const isWarm = (args: unknown[]) => (args[2] as { maxTokens?: number } | undefined)?.maxTokens === 1;
	pi.registerProvider({ ...provider, stream: (...args: unknown[]) => counted(provider.stream(...args), isWarm(args)), streamSimple: (...args: unknown[]) => counted(provider.streamSimple(...args), isWarm(args)) } as never);
}
