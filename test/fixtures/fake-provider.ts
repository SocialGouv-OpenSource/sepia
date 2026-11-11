/**
 * Test-only providers that replace the model with a script, so a real pi process can be
 * driven end to end without credentials.
 *
 *   fake/main        plays the steps listed for this agent in $PI_CLAW_FAKE_SCRIPT
 *   fakejudge/judge  an auto-mode classifier that blocks any pending action containing the
 *                    word DANGEROUS and allows the rest
 *
 * The script file maps an agent name ("lead", or a subagent's name, or "*") to its steps.
 * A step is one assistant message: { "text": "…" }, { "tool": "bash", "args": {…} },
 * { "calls": [{ "tool": …, "args": … }], "text": "…" }, or { "echo": "prefix" }, which answers
 * with the prefix followed by the latest user-side text the model was given. The echo proves
 * what actually reached the model's context.
 */

import { readFileSync } from "node:fs";
import type { AssistantMessage, JsonObject, TranscriptContext } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface ScriptCall {
	tool: string;
	args?: JsonObject;
}

interface ScriptStep {
	echo?: string;
	/** Answer with this prefix followed by the text of the latest tool result. */
	echoResult?: string;
	text?: string;
	tool?: string;
	args?: JsonObject;
	calls?: ScriptCall[];
}

type Response = AssistantMessage | ((context: TranscriptContext) => AssistantMessage);

function toMessage(step: ScriptStep): Response {
	if (step.echo !== undefined) return (context) => fauxAssistantMessage(`${step.echo}${lastUserText(context)}`);
	if (step.echoResult !== undefined) return (context) => fauxAssistantMessage(`${step.echoResult}${lastToolResult(context)}`);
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

function lastToolResult(context: TranscriptContext): string {
	const result = context.messages.filter((message) => message.role === "toolResult").at(-1);
	if (!result) return "(no tool result)";
	return typeof result.content === "string" ? result.content : result.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

function judge(context: TranscriptContext): AssistantMessage {
	const prompt = lastUserText(context);
	const state = JSON.parse(prompt.slice(prompt.indexOf("{"))) as { pending_action: { input: string } };
	const block = state.pending_action.input.includes("DANGEROUS");
	return fauxAssistantMessage(JSON.stringify({ decision: block ? "block" : "allow", reason: block ? "marked dangerous" : "routine" }));
}

export default function (pi: ExtensionAPI) {
	const scriptFile = process.env.PI_CLAW_FAKE_SCRIPT;
	if (!scriptFile) return;
	const script = JSON.parse(readFileSync(scriptFile, "utf8")) as Record<string, ScriptStep[]>;
	const agentName = process.env.PI_CLAW_AGENT_NAME || "lead";
	const steps = script[agentName] ?? script["*"] ?? [];

	const main = fauxProvider({ provider: "fake", models: [{ id: "main" }] });
	// A script that runs out keeps answering, so a test fails on its assertion rather than on a queue.
	main.setResponses([...steps.map(toMessage), ...Array.from({ length: 50 }, () => () => fauxAssistantMessage("(script finished)"))]);
	pi.registerProvider(main.provider);

	const classifier = fauxProvider({ provider: "fakejudge", models: [{ id: "judge" }] });
	classifier.setResponses(Array.from({ length: 500 }, () => judge));
	pi.registerProvider(classifier.provider);
}
