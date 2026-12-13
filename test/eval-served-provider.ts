/**
 * The fake provider of the end-to-end tests, counting what it serves: every answer it gives, in
 * every process that loads it (a print session, the agents it starts, the classifier of auto
 * mode), appends its usage to `<SEPIA_FAKE_SCRIPT>.served.jsonl`: each count, the total and the cost.
 * What a test of the eval runner holds the arm of a print session to: a spending the arm says whole
 * is what was served, count by count.
 */
import { appendFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import fakeProvider from "./fixtures/fake-provider.ts";

interface Stream {
	result(): Promise<{ usage?: { input?: unknown; output?: unknown; cacheRead?: unknown; cacheWrite?: unknown; totalTokens?: unknown; cost?: { total?: unknown } } }>;
}
type Provider = Record<string, unknown> & { stream: (...args: unknown[]) => Stream; streamSimple: (...args: unknown[]) => Stream };

export default function (pi: ExtensionAPI): void {
	const script = process.env.SEPIA_FAKE_SCRIPT;
	if (!script) return;
	const log = `${script}.served.jsonl`;
	const counted = (stream: Stream): Stream => {
		stream.result().then(
			(message) => {
				const usage = message.usage;
				appendFileSync(log, `${JSON.stringify({ pid: process.pid, input: usage?.input, output: usage?.output, cacheRead: usage?.cacheRead, cacheWrite: usage?.cacheWrite, totalTokens: usage?.totalTokens, cost: usage?.cost?.total })}\n`);
			},
			() => appendFileSync(log, `${JSON.stringify({ pid: process.pid, failed: true })}\n`),
		);
		return stream;
	};
	const counting = new Proxy(pi, {
		get(target, key) {
			if (key === "registerProvider") {
				return (provider: Provider) =>
					target.registerProvider({ ...provider, stream: (...args: unknown[]) => counted(provider.stream(...args)), streamSimple: (...args: unknown[]) => counted(provider.streamSimple(...args)) } as never);
			}
			const value = Reflect.get(target, key) as unknown;
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	fakeProvider(counting);
}
