/**
 * Test-only providers that replace the model with a script, so a real pi process can be
 * driven end to end without credentials.
 *
 *   fake/main        plays the steps listed for this agent in $SEPIA_FAKE_SCRIPT
 *   fake/thinker     the same steps, from a model that reasons: one a session may switch to,
 *                    which takes thinking levels
 *   fakejudge/judge  an auto-mode classifier that blocks any pending action containing the
 *                    word DANGEROUS, or a word that a user message it is shown forbids with
 *                    "FORBIDDEN: word", and allows the rest
 *
 * A request to summarise the conversation (a compaction) is answered with a summary and uses
 * up no step.
 *
 * The script file maps an agent name ("lead", or a subagent's name, or "*") to its steps.
 * A step is one assistant message: { "text": "…" }, { "tool": "bash", "args": {…} },
 * { "calls": [{ "tool": …, "args": … }], "text": "…" }, or { "echo": "prefix" }, which answers
 * with the prefix followed by the latest user-side text the model was given. The echo proves
 * what actually reached the model's context; { "echoSystem": "prefix" } does the same with the
 * system prompt of the request, as the provider is handed it, and { "echoImages": "prefix" }
 * with the images of the latest user message: the type and the sha256 of the data of each.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { type AssistantMessage, getSystemMessageText, type JsonObject, type SimpleStreamOptions, type SystemMessage, type TranscriptContext } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface ScriptCall {
	tool: string;
	args?: JsonObject;
}

interface ScriptStep {
	echo?: string;
	/** Answer with this prefix followed by the system prompt of the request. */
	echoSystem?: string;
	/** Answer with this prefix followed by the images of the latest user message. */
	echoImages?: string;
	/** Answer with this prefix followed by the text of the latest tool result. */
	echoResult?: string;
	text?: string;
	tool?: string;
	args?: JsonObject;
	calls?: ScriptCall[];
	/** Answer with an error of the model's, with this message. */
	error?: string;
}

type Response = AssistantMessage | ((context: TranscriptContext) => AssistantMessage);

export function toMessage(step: ScriptStep): Response {
	if (step.error !== undefined) return fauxAssistantMessage("", { stopReason: "error", errorMessage: step.error });
	if (step.echo !== undefined) return (context) => fauxAssistantMessage(`${step.echo}${lastUserText(context)}`);
	if (step.echoResult !== undefined) return (context) => fauxAssistantMessage(`${step.echoResult}${lastToolResult(context)}`);
	if (step.echoSystem !== undefined) return (context) => fauxAssistantMessage(`${step.echoSystem}${systemPrompt(context)}`);
	if (step.echoImages !== undefined) return (context) => fauxAssistantMessage(`${step.echoImages}${lastUserImages(context)}`);
	const calls = step.calls ?? (step.tool ? [{ tool: step.tool, args: step.args }] : []);
	if (calls.length === 0) return fauxAssistantMessage(step.text ?? "");
	return fauxAssistantMessage(
		[...(step.text ? [fauxText(step.text)] : []), ...calls.map((call) => fauxToolCall(call.tool, call.args ?? {}))],
		{ stopReason: "toolUse" },
	);
}

function lastUserText(context: TranscriptContext): string {
	const user = context.messages.filter((message) => message.role === "user").at(-1);
	if (!user) return "";
	return typeof user.content === "string" ? user.content : user.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

/** The images of the latest user message, each as its type and the sha256 of its data: "(no image)" when it has none. */
function lastUserImages(context: TranscriptContext): string {
	const user = context.messages.filter((message) => message.role === "user").at(-1);
	const images = !user || typeof user.content === "string" ? [] : user.content.flatMap((block) => (block.type === "image" ? [block] : []));
	return images.length === 0 ? "(no image)" : images.map((image) => `${image.mimeType} ${createHash("sha256").update(image.data).digest("hex")}`).join(", ");
}

function lastToolResult(context: TranscriptContext): string {
	const result = context.messages.filter((message) => message.role === "toolResult").at(-1);
	if (!result) return "(no tool result)";
	return typeof result.content === "string" ? result.content : result.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

/** The system messages of a request, as text. */
function systemText(context: TranscriptContext): string {
	return context.messages
		.filter((message) => (message as { role: string }).role === "system")
		.map((message) => {
			const content = (message as { content: unknown }).content;
			return typeof content === "string" ? content : Array.isArray(content) ? content.map((block: { text?: string }) => block.text ?? "").join("") : "";
		})
		.join("\n");
}

/** The system prompt of a request: every system message, its text and its sections, as a provider renders it. */
function systemPrompt(context: TranscriptContext): string {
	return context.messages
		.filter((message) => (message as { role: string }).role === "system")
		.map((message) => getSystemMessageText(message as SystemMessage))
		.join("\n\n");
}

function judge(context: TranscriptContext, options: SimpleStreamOptions | undefined): AssistantMessage {
	// As a gateway that routes by conversation does: a request that names no session is refused.
	if (!options?.sessionId) return fauxAssistantMessage("", { stopReason: "error", errorMessage: '400: {"type":"MissingSessionID","message":"a request must name its session"}' });
	// As a provider that keeps the thread of a conversation on its side: the judge's exchange must not become that thread.
	if (options.disableContinuation !== true) return fauxAssistantMessage("", { stopReason: "error", errorMessage: "409: this request would replace the state of the conversation" });
	// As a model that reasons before it answers: with room for the verdict alone, the reply is cut before it.
	if ((options.maxTokens ?? 0) < 2048) return fauxAssistantMessage("", { stopReason: "length" });
	const prompt = lastUserText(context);
	const state = JSON.parse(prompt.slice(prompt.indexOf("{"))) as { pending_action: { input: string } };
	const forbidden = [...prompt.matchAll(/FORBIDDEN: (\w+)/g)].map((match) => match[1]);
	const word = forbidden.find((candidate) => state.pending_action.input.includes(candidate));
	const block = state.pending_action.input.includes("DANGEROUS") || word !== undefined;
	return fauxAssistantMessage(JSON.stringify({ decision: block ? "block" : "allow", reason: word ? `the user forbade ${word}` : block ? "marked dangerous" : "routine" }));
}

export default function (pi: ExtensionAPI, scriptFile = process.env.SEPIA_FAKE_SCRIPT) {
	if (!scriptFile) return;
	const script = JSON.parse(readFileSync(scriptFile, "utf8")) as Record<string, ScriptStep[]>;
	const agentName = process.env.SEPIA_AGENT_NAME || "lead";
	const steps = script[agentName] ?? script["*"] ?? [];

	const slow = process.env.SEPIA_FAKE_SLOW_STREAM === "1";
	// Characters a streamed piece holds, where a test asks for long ones: a call of megabytes streamed
	// in pieces of a few characters is millions of updates, each carrying the message so far.
	const piece = Number(process.env.SEPIA_FAKE_PIECE ?? 0);
	const pieces = piece > 0 ? { tokenSize: { min: Math.ceil(piece / 4), max: Math.ceil(piece / 4) } } : {};
	const main = fauxProvider({ provider: "fake", models: [{ id: "main" }, { id: "thinker", name: "Fake thinker", reasoning: true }], ...(slow ? { tokensPerSecond: 24, tokenSize: { min: 1, max: 1 } } : pieces) });
	// A script that runs out keeps answering, so a test fails on its assertion rather than on
	// a queue. A request to summarise is not a turn of the script.
	let next = 0;
	const respond = (context: TranscriptContext): AssistantMessage => {
		if (systemText(context).includes("You are a context summarization assistant")) return fauxAssistantMessage("## Summary\nEarlier conversation summarised.");
		const step = steps[next++];
		if (!step) return fauxAssistantMessage("(script finished)");
		const response = toMessage(step);
		return typeof response === "function" ? response(context) : response;
	};
	main.setResponses(Array.from({ length: steps.length + 100 }, () => respond));
	pi.registerProvider(main.provider);

	const classifier = fauxProvider({ provider: "fakejudge", models: [{ id: "judge" }] });
	classifier.setResponses(Array.from({ length: 500 }, () => judge));
	pi.registerProvider(classifier.provider);
}
