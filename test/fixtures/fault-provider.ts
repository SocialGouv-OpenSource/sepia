/**
 * A provider that fails on purpose: a server of the loopback that speaks one API family of pi
 * (openai-completions, openai-responses, anthropic-messages) and answers each request with the
 * next step of its script: an error status (401, 403, 429 with or without Retry-After, 500, 529),
 * a stream cut between two events or in the middle of one, a connection reset in the middle of a
 * stream, a tool call whose arguments are not whole JSON, a stream that never ends, or a normal
 * answer. A retry is one more request, so a sequence of retries is scripted by request index.
 *
 * It keeps the terms a real provider puts on a request, so that a test cannot pass on a request
 * a real one would refuse:
 * - a request that does not present the key the provider was given is refused with 401, whatever
 *   the step: the key is seen to be sent, and what a test asserts of it is not vacuous;
 * - a request that is no POST of a JSON object holding the family's required fields, and asking for
 *   a stream, is refused with 400 invalid_request_error, whatever the step: the family's fields are
 *   `model` and `messages` for openai-completions, `model` and `input` for openai-responses,
 *   `model`, `messages` and `max_tokens` for anthropic-messages, and `stream: true` for each; a
 *   model is a name that is not empty, `messages` and `input` hold something and each of their
 *   entries has the envelope the SDK's request type gives it (`ENTRY`), an output ceiling is a
 *   number (`max_output_tokens` 16 at least);
 * - with `requireSessionAffinity`, a request that names no session is refused with 400
 *   MissingSessionID, as OpenCode's gateway refuses one (CLAUDE.md, Pitfalls): a session is named
 *   by an affinity header of pi's or by `x-opencode-session`, the header pi sends to OpenCode
 *   (ai/src/utils/identity.ts, ai/src/providers/opencode-headers.ts);
 * - with `minOutputTokens`, an answer step of a request whose output ceiling is below it, or that
 *   gives none (the provider's default is then the room it leaves), is cut at the ceiling (a length
 *   stop), as a model that reasons before it answers is. The ceiling is read from the family's own
 *   field: `max_completion_tokens` or `max_tokens` for openai-completions, `max_output_tokens` for
 *   openai-responses, `max_tokens` for anthropic-messages.
 *
 * Nothing of the key is recorded or written: a request says whether it presented the key, never
 * what it presented. A test of leaks gives the provider a key unique to it and looks for that
 * text in what pi wrote.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import type { AddressInfo } from "node:net";

export type FaultFamily = "openai-completions" | "openai-responses" | "anthropic-messages";

export const FAULT_FAMILIES: readonly FaultFamily[] = ["openai-completions", "openai-responses", "anthropic-messages"];

/** A tool call the script makes: its name and its arguments as the text the provider streams. */
export interface ScriptedCall {
	tool: string;
	/** The arguments as streamed: whole JSON for a normal call, anything for a malformed one. */
	argsText: string;
}

export type FaultStep =
	/** A normal answer of text. */
	| { kind: "text"; text: string }
	/** A normal, complete tool call, with optional text before it. */
	| { kind: "toolCall"; call: ScriptedCall; text?: string }
	/** An error status with a body in the family's shape (or the one given), and headers (Retry-After…). */
	| { kind: "status"; status: number; message: string; errorType?: string; code?: string; headers?: Record<string, string> }
	/**
	 * The stream starts, sends some text and/or the start of a tool call, then the server ends the response
	 * cleanly before any terminal event: between two events, or (`midEvent`) in the middle of one.
	 */
	| { kind: "cut"; text?: string; call?: ScriptedCall; midEvent?: boolean }
	/** The stream starts, sends some text, then the connection is destroyed. */
	| { kind: "reset"; text?: string }
	/** A complete stream whose tool call ends normally but whose arguments are not whole JSON. */
	| { kind: "malformedToolCall"; call: ScriptedCall }
	/** The stream starts, sends some text, then nothing more until the client goes away. */
	| { kind: "hang"; text?: string };

/** The steps a test writes, by name. */
export const fault = {
	text: (text: string): FaultStep => ({ kind: "text", text }),
	toolCall: (tool: string, args: Record<string, unknown>, text?: string): FaultStep => ({ kind: "toolCall", call: { tool, argsText: JSON.stringify(args) }, ...(text ? { text } : {}) }),
	unauthorized: (): FaultStep => ({ kind: "status", status: 401, message: "invalid api key", errorType: "authentication_error", code: "invalid_api_key" }),
	forbidden: (): FaultStep => ({ kind: "status", status: 403, message: "this key may not use this model", errorType: "permission_error", code: "forbidden" }),
	/** 429, retryable by pi unless `quota`, whose body names the exhausted quota pi does not retry. */
	rateLimited: (options: { retryAfterSeconds?: number; quota?: boolean } = {}): FaultStep => ({
		kind: "status",
		status: 429,
		message: options.quota ? "You exceeded your current quota (insufficient_quota)" : "Too many requests, slow down",
		errorType: options.quota ? "insufficient_quota" : "rate_limit_error",
		code: options.quota ? "insufficient_quota" : "rate_limit_exceeded",
		...(options.retryAfterSeconds !== undefined ? { headers: { "retry-after": String(options.retryAfterSeconds) } } : {}),
	}),
	serverError: (): FaultStep => ({ kind: "status", status: 500, message: "internal server error", errorType: "api_error", code: "server_error" }),
	overloaded: (): FaultStep => ({ kind: "status", status: 529, message: "Overloaded", errorType: "overloaded_error", code: "overloaded" }),
	cut: (options: { text?: string; call?: ScriptedCall; midEvent?: boolean } = {}): FaultStep => ({ kind: "cut", ...options }),
	reset: (text = "partial "): FaultStep => ({ kind: "reset", text }),
	malformedToolCall: (tool: string, argsText: string): FaultStep => ({ kind: "malformedToolCall", call: { tool, argsText } }),
	hang: (text = "thinking "): FaultStep => ({ kind: "hang", text }),
};

/** What the provider saw of one request. Never the key itself. */
export interface FaultRequest {
	index: number;
	path: string;
	/** The step the request was answered with, or the term that refused it. */
	answeredWith: FaultStep["kind"] | "unauthenticated" | "missing-session" | "invalid-request" | "length" | "wrong-path" | "script-finished";
	/** Whether the request presented the provider's key, in the family's header. */
	presentedKey: boolean;
	/** Whether the request named its session (an affinity header of pi's). */
	namedSession: boolean;
	/** The output ceiling the request asked for, when it gave one. */
	maxOutputTokens: number | undefined;
	/** When the request arrived, by the clock of this process. */
	at: number;
	/** Set once the connection ended before the answer was over: the client went away, or a reset step cut it. */
	clientLeft: boolean;
}

export interface FaultProviderOptions {
	family: FaultFamily;
	/** The key the provider accepts. */
	apiKey: string;
	steps?: FaultStep[];
	/** The model id the provider answers as. */
	model?: string;
	requireSessionAffinity?: boolean;
	minOutputTokens?: number;
}

export interface FaultProvider {
	readonly family: FaultFamily;
	/** The base URL to write in models.json for this family. */
	readonly baseUrl: string;
	readonly requests: readonly FaultRequest[];
	/** Add steps after the ones not yet used. */
	queue(...steps: FaultStep[]): void;
	/** Resolves once `count` requests in all have arrived, or rejects after `timeoutMs`. */
	waitForRequests(count: number, timeoutMs?: number): Promise<void>;
	/** Resolves once a hanging answer has sent what it sends before it waits. */
	waitForHang(timeoutMs?: number): Promise<FaultRequest>;
	close(): Promise<void>;
}

const PATHS: Record<FaultFamily, string> = {
	"openai-completions": "/v1/chat/completions",
	"openai-responses": "/v1/responses",
	"anthropic-messages": "/v1/messages",
};

/** Where a family's base URL points: the OpenAI SDK appends its path to `/v1`, Anthropic's to the root. */
function baseUrlOf(family: FaultFamily, port: number): string {
	return family === "anthropic-messages" ? `http://127.0.0.1:${port}` : `http://127.0.0.1:${port}/v1`;
}

function presentsKey(family: FaultFamily, request: IncomingMessage, apiKey: string): boolean {
	if (family === "anthropic-messages") return request.headers["x-api-key"] === apiKey || request.headers.authorization === `Bearer ${apiKey}`;
	return request.headers.authorization === `Bearer ${apiKey}`;
}

function namesSession(request: IncomingMessage): boolean {
	return ["x-session-affinity", "x-client-request-id", "session_id", "x-session-id", "x-opencode-session"].some((name) => typeof request.headers[name] === "string" && request.headers[name] !== "");
}

const someText = (value: unknown): boolean => typeof value === "string" && value !== "";
/**
 * The type of every item of OpenAI Responses input the SDK declares (`ResponseInputItem` of openai's
 * resources/responses/responses.d.ts:3530): the record fails to compile when the SDK's list and this
 * one differ.
 */
const RESPONSES_ITEM_TYPES: { [K in NonNullable<ResponseInputItem["type"]>]: true } = {
	additional_tools: true, apply_patch_call: true, apply_patch_call_output: true, code_interpreter_call: true, compaction: true, compaction_trigger: true, computer_call: true, computer_call_output: true, configuration_update: true, custom_tool_call: true, custom_tool_call_output: true, file_search_call: true, function_call: true, function_call_output: true, image_generation_call: true, item_reference: true, local_shell_call: true, local_shell_call_output: true, mcp_approval_request: true, mcp_approval_response: true, mcp_call: true, mcp_list_tools: true, message: true, program: true, program_output: true, reasoning: true, shell_call: true, shell_call_output: true, tool_search_call: true, tool_search_output: true, web_search_call: true,
};

const isRecord = (item: unknown): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item);
const isContent = (value: unknown): boolean => typeof value === "string" || Array.isArray(value);
const isText = (value: unknown): boolean => typeof value === "string";

/**
 * Whether an entry of a family's conversation has the envelope the SDK's request type gives it, and
 * no more is asked: an openai-completions message a `role` (`ChatCompletionMessageParam`,
 * completions.d.ts:1423, every member with a role); an anthropic-messages message a `role` and a
 * `content` of text or blocks (`MessageParam`, messages.d.ts:2080); an OpenAI Responses item either a
 * message, without a `type` or of type `message`, with its `role` and `content` (`EasyInputMessage`,
 * `ResponseInputItem.Message` and `ResponseOutputMessage` of responses.d.ts all require both), or an
 * item of another declared `type`, a `function_call` with its `arguments`, `call_id` and `name`
 * (responses.d.ts:2906) and a `function_call_output` with its `output` (responses.d.ts:3610, whose
 * `call_id` the SDK leaves optional).
 */
const ENTRY: Record<FaultFamily, (item: Record<string, unknown>) => boolean> = {
	"openai-completions": (item) => isText(item.role),
	"anthropic-messages": (item) => isText(item.role) && isContent(item.content),
	"openai-responses": (item) => {
		if (item.type === undefined || item.type === "message") return isText(item.role) && isContent(item.content);
		if (typeof item.type !== "string" || !Object.hasOwn(RESPONSES_ITEM_TYPES, item.type)) return false;
		if (item.type === "function_call") return isText(item.arguments) && isText(item.call_id) && isText(item.name);
		if (item.type === "function_call_output") return isContent(item.output);
		return true;
	},
};

/** A conversation of the family that holds something, each entry an object with its envelope (`ENTRY`). */
const someItems = (family: FaultFamily) => (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every((item) => isRecord(item) && ENTRY[family](item));

/**
 * The fields a request of the family must hold, besides `stream: true`, each with the test of its
 * value: a model named, and a conversation that holds something, as pi sends them
 * (ai/src/api/openai-completions.ts:816, openai-responses.ts:366, anthropic-messages.ts:1485).
 */
const REQUIRED: Record<FaultFamily, Record<string, (value: unknown) => boolean>> = {
	"openai-completions": { model: someText, messages: someItems("openai-completions") },
	"openai-responses": { model: someText, input: (value) => someItems("openai-responses")(value) || someText(value) },
	"anthropic-messages": { model: someText, messages: someItems("anthropic-messages"), max_tokens: (value) => typeof value === "number" },
};

/**
 * The fields a request of the family gives its output ceiling in, the first that holds a number
 * deciding: openai-completions sends one of `max_tokens` and `max_completion_tokens`, `max_tokens`
 * for a provider that only takes it (ai/src/api/openai-completions.ts:835-840), and reads them back
 * `max_tokens` first (:1017), as this list does;
 * openai-responses `max_output_tokens` (openai-responses.ts:376); anthropic-messages `max_tokens`
 * (anthropic-messages.ts:1485). Another family's field is no ceiling.
 */
const CEILING_FIELDS: Record<FaultFamily, readonly string[]> = {
	"openai-completions": ["max_tokens", "max_completion_tokens"],
	"openai-responses": ["max_output_tokens"],
	"anthropic-messages": ["max_tokens"],
};

/**
 * The least output ceiling a family takes: OpenAI Responses refuses `max_output_tokens` below 16
 * (the reason pi raises its own to 16, ai/src/api/openai-responses.ts:37). Anthropic takes 0, which
 * only warms the prompt cache (@anthropic-ai/sdk's resources/messages/messages.d.ts:3498); no
 * source here gives a least value for openai-completions.
 */
const LEAST_CEILING: Partial<Record<FaultFamily, number>> = { "openai-responses": 16 };

/** Why a request is no request of the family's, or undefined when it is one. */
function invalidRequest(family: FaultFamily, method: string | undefined, body: unknown): string | undefined {
	if (method !== "POST") return `method ${method} is not allowed: a request is a POST`;
	if (typeof body !== "object" || body === null || Array.isArray(body)) return "the body is no JSON object";
	const fields = body as Record<string, unknown>;
	for (const [field, holds] of Object.entries(REQUIRED[family])) if (!holds(fields[field])) return `the field ${field} is missing or has the wrong type`;
	// The SDKs type a ceiling as a number, or null where it may be left out (`number | null`).
	for (const field of CEILING_FIELDS[family]) {
		const value = fields[field];
		if (value !== undefined && value !== null && typeof value !== "number") return `the field ${field} is no number`;
		const least = LEAST_CEILING[family];
		if (typeof value === "number" && least !== undefined && value < least) return `the field ${field} is below ${least}`;
	}
	if (fields.stream !== true) return "this provider only streams: stream must be true";
	return undefined;
}

function outputCeiling(family: FaultFamily, body: Record<string, unknown>): number | undefined {
	for (const field of CEILING_FIELDS[family]) {
		if (typeof body[field] === "number") return body[field] as number;
	}
	return undefined;
}

/** The body of an error in the shape each family's SDK reads. */
function errorBody(family: FaultFamily, step: Extract<FaultStep, { kind: "status" }>): string {
	if (family === "anthropic-messages") return JSON.stringify({ type: "error", error: { type: step.errorType ?? "api_error", message: step.message } });
	return JSON.stringify({ error: { message: step.message, type: step.errorType ?? "api_error", code: step.code ?? null, param: null } });
}

function sse(response: ServerResponse, event: string | undefined, data: unknown): void {
	response.write(`${event ? `event: ${event}\n` : ""}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`);
}

/** The events of one answer, in order, each a whole SSE event. */
interface Answer {
	/** The events before any terminal one: what a cut or a hang sends. */
	opening: [string | undefined, unknown][];
	/** The events that end the answer. */
	closing: [string | undefined, unknown][];
}

function completionsChunk(model: string, delta: Record<string, unknown>, finish: string | null): unknown {
	return { id: "chatcmpl-fault", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason: finish }] };
}

function completionsAnswer(model: string, text: string | undefined, call: ScriptedCall | undefined, finish: string): Answer {
	const opening: [string | undefined, unknown][] = [[undefined, completionsChunk(model, { role: "assistant", content: "" }, null)]];
	if (text) opening.push([undefined, completionsChunk(model, { content: text }, null)]);
	if (call) {
		opening.push([undefined, completionsChunk(model, { tool_calls: [{ index: 0, id: "call_fault_1", type: "function", function: { name: call.tool, arguments: "" } }] }, null)]);
		opening.push([undefined, completionsChunk(model, { tool_calls: [{ index: 0, function: { arguments: call.argsText } }] }, null)]);
	}
	const closing: [string | undefined, unknown][] = [
		[undefined, completionsChunk(model, {}, finish)],
		[undefined, { id: "chatcmpl-fault", object: "chat.completion.chunk", created: 1, model, choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }],
		[undefined, "[DONE]"],
	];
	return { opening, closing };
}

function responsesUsage(): unknown {
	return { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } };
}

function responsesAnswer(model: string, text: string | undefined, call: ScriptedCall | undefined, incomplete: boolean): Answer {
	const opening: [string | undefined, unknown][] = [["response.created", { type: "response.created", response: { id: "resp_fault", object: "response", model, status: "in_progress", output: [] } }]];
	const closing: [string | undefined, unknown][] = [];
	let index = 0;
	if (text) {
		const item = { type: "message", id: "msg_fault", role: "assistant", status: "in_progress", content: [] };
		opening.push(["response.output_item.added", { type: "response.output_item.added", output_index: index, item }]);
		opening.push(["response.output_text.delta", { type: "response.output_text.delta", output_index: index, item_id: "msg_fault", content_index: 0, delta: text }]);
		// Only the opening of a call is sent by a cut: the text item is closed before the call starts.
		(call ? opening : closing).push(["response.output_item.done", { type: "response.output_item.done", output_index: index, item: { ...item, status: "completed", content: [{ type: "output_text", text, annotations: [] }] } }]);
		index++;
	}
	if (call) {
		const item = { type: "function_call", id: "fc_fault", call_id: "call_fault_1", name: call.tool, arguments: "", status: "in_progress" };
		opening.push(["response.output_item.added", { type: "response.output_item.added", output_index: index, item }]);
		opening.push(["response.function_call_arguments.delta", { type: "response.function_call_arguments.delta", output_index: index, item_id: "fc_fault", delta: call.argsText }]);
		closing.push(["response.output_item.done", { type: "response.output_item.done", output_index: index, item: { ...item, arguments: call.argsText, status: "completed" } }]);
	}
	const terminal = incomplete
		? { type: "response.incomplete", response: { id: "resp_fault", object: "response", model, status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [], usage: responsesUsage() } }
		: { type: "response.completed", response: { id: "resp_fault", object: "response", model, status: "completed", output: [], usage: responsesUsage() } };
	closing.push([terminal.type, terminal]);
	return { opening, closing };
}

function anthropicAnswer(model: string, text: string | undefined, call: ScriptedCall | undefined, stopReason: string): Answer {
	const opening: [string | undefined, unknown][] = [
		["message_start", { type: "message_start", message: { id: "msg_fault", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
	];
	const closing: [string | undefined, unknown][] = [];
	let index = 0;
	if (text) {
		opening.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } }]);
		opening.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text } }]);
		(call ? opening : closing).push(["content_block_stop", { type: "content_block_stop", index }]);
		index++;
	}
	if (call) {
		opening.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use", id: "toolu_fault_1", name: call.tool, input: {} } }]);
		opening.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: call.argsText } }]);
		closing.push(["content_block_stop", { type: "content_block_stop", index }]);
	}
	closing.push(["message_delta", { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 1 } }]);
	closing.push(["message_stop", { type: "message_stop" }]);
	return { opening, closing };
}

/** The answer of a family: `finish` is a normal stop, a tool use, or a length stop. */
function answerOf(family: FaultFamily, model: string, text: string | undefined, call: ScriptedCall | undefined, finish: "stop" | "tool" | "length"): Answer {
	if (family === "openai-completions") return completionsAnswer(model, text, call, finish === "tool" ? "tool_calls" : finish === "length" ? "length" : "stop");
	if (family === "openai-responses") return responsesAnswer(model, text, call, finish === "length");
	return anthropicAnswer(model, text, call, finish === "tool" ? "tool_use" : finish === "length" ? "max_tokens" : "end_turn");
}

function startStream(response: ServerResponse): void {
	response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
}

export async function startFaultProvider(options: FaultProviderOptions): Promise<FaultProvider> {
	const { family, apiKey } = options;
	const model = options.model ?? "main";
	const steps: FaultStep[] = [...(options.steps ?? [])];
	let cursor = 0;
	const requests: FaultRequest[] = [];
	const hangs: FaultRequest[] = [];
	const waiters = new Set<() => void>();
	const wake = () => {
		for (const waiter of waiters) waiter();
	};
	// Responses that never end on their own, ended when the provider closes.
	const open = new Set<ServerResponse>();

	const answer = (request: IncomingMessage, response: ServerResponse, raw: string) => {
		const record: FaultRequest = {
			index: requests.length,
			path: request.url ?? "",
			answeredWith: "script-finished",
			presentedKey: presentsKey(family, request, apiKey),
			namedSession: namesSession(request),
			maxOutputTokens: undefined,
			at: Date.now(),
			clientLeft: false,
		};
		requests.push(record);
		response.on("close", () => {
			if (!response.writableFinished) record.clientLeft = true;
			open.delete(response);
		});
		// Nothing of the body is kept but its output ceiling.
		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			parsed = undefined;
		}
		const body = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
		record.maxOutputTokens = outputCeiling(family, body);
		const refuse = (status: number, step: Extract<FaultStep, { kind: "status" }>, as: FaultRequest["answeredWith"]) => {
			record.answeredWith = as;
			response.writeHead(status, { "content-type": "application/json", ...(step.headers ?? {}) });
			response.end(errorBody(family, step));
		};
		if (record.path.split("?")[0] !== PATHS[family]) {
			refuse(404, { kind: "status", status: 404, message: `no route ${record.path.split("?")[0]} for ${family}` }, "wrong-path");
			return;
		}
		if (!record.presentedKey) {
			refuse(401, fault.unauthorized() as Extract<FaultStep, { kind: "status" }>, "unauthenticated");
			return;
		}
		if (options.requireSessionAffinity && !record.namedSession) {
			refuse(400, { kind: "status", status: 400, message: "a request must name its session", errorType: "MissingSessionID", code: "MissingSessionID" }, "missing-session");
			return;
		}
		const invalid = invalidRequest(family, request.method, parsed);
		if (invalid !== undefined) {
			refuse(400, { kind: "status", status: 400, message: invalid, errorType: "invalid_request_error", code: "invalid_request_error" }, "invalid-request");
			return;
		}
		// A request past the script does not use up a step a test queues later.
		const scripted = cursor < steps.length ? steps[cursor++] : undefined;
		const step: FaultStep = scripted ?? { kind: "text", text: "(fault script finished)" };
		record.answeredWith = scripted ? scripted.kind : "script-finished";
		const write = (events: [string | undefined, unknown][]) => {
			for (const [event, data] of events) sse(response, family === "openai-completions" ? undefined : event, data);
		};
		switch (step.kind) {
			case "status":
				response.writeHead(step.status, { "content-type": "application/json", ...(step.headers ?? {}) });
				response.end(errorBody(family, step));
				return;
			case "text":
			case "toolCall": {
				const ceiling = record.maxOutputTokens;
				const short = options.minOutputTokens !== undefined && (ceiling === undefined || ceiling < options.minOutputTokens);
				if (short) record.answeredWith = "length";
				const call = step.kind === "toolCall" ? step.call : undefined;
				const text = step.text;
				// A model cut at its ceiling while it reasons says nothing yet.
				const whole = short ? answerOf(family, model, undefined, undefined, "length") : answerOf(family, model, text, call, call ? "tool" : "stop");
				startStream(response);
				write(whole.opening);
				write(whole.closing);
				response.end();
				return;
			}
			case "malformedToolCall": {
				const whole = answerOf(family, model, undefined, step.call, "tool");
				startStream(response);
				write(whole.opening);
				write(whole.closing);
				response.end();
				return;
			}
			case "cut": {
				const whole = answerOf(family, model, step.text, step.call, step.call ? "tool" : "stop");
				startStream(response);
				write(whole.opening);
				if (step.midEvent) {
					// Half of the next event, its JSON open: the response then ends cleanly.
					const [event, data] = whole.closing[0];
					const text = typeof data === "string" ? data : JSON.stringify(data);
					response.write(`${event && family !== "openai-completions" ? `event: ${event}\n` : ""}data: ${text.slice(0, Math.ceil(text.length / 2))}`);
				}
				response.end();
				return;
			}
			case "reset": {
				const whole = answerOf(family, model, step.text, undefined, "stop");
				startStream(response);
				write(whole.opening);
				// Flushed first, so the client has started reading when the connection goes.
				setTimeout(() => response.socket?.destroy(), 50);
				return;
			}
			case "hang": {
				const whole = answerOf(family, model, step.text, undefined, "stop");
				startStream(response);
				write(whole.opening);
				open.add(response);
				hangs.push(record);
				wake();
				return;
			}
		}
	};

	const server: Server = createServer((request, response) => {
		let raw = "";
		request.setEncoding("utf8");
		request.on("data", (chunk: string) => {
			raw += chunk;
		});
		request.on("end", () => {
			answer(request, response, raw);
			wake();
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => resolve());
	});
	const port = (server.address() as AddressInfo).port;

	const waitFor = (holds: () => boolean, what: string, timeoutMs: number): Promise<void> =>
		new Promise((resolve, reject) => {
			if (holds()) return resolve();
			const timer = setTimeout(() => {
				waiters.delete(check);
				reject(new Error(`${what} within ${timeoutMs} ms: ${JSON.stringify(requests)}`));
			}, timeoutMs);
			const check = () => {
				if (!holds()) return;
				clearTimeout(timer);
				waiters.delete(check);
				resolve();
			};
			waiters.add(check);
		});

	return {
		family,
		baseUrl: baseUrlOf(family, port),
		requests,
		queue: (...more) => {
			steps.push(...more);
		},
		waitForRequests: (count, timeoutMs = 30_000) => waitFor(() => requests.length >= count, `The ${family} provider did not get ${count} requests`, timeoutMs),
		waitForHang: async (timeoutMs = 30_000) => {
			await waitFor(() => hangs.length > 0, `No answer of the ${family} provider started to hang`, timeoutMs);
			return hangs[hangs.length - 1];
		},
		close: () =>
			new Promise<void>((resolve) => {
				for (const response of open) response.destroy();
				server.closeAllConnections();
				server.close(() => resolve());
			}),
	};
}

/**
 * The provider's entry of models.json: the key given by the name of a variable of the environment
 * (`$NAME`, which pi resolves at the request), never by its value.
 */
export function modelsEntry(provider: FaultProvider, keyVariable: string, options: { model?: string; reasoning?: boolean; maxTokens?: number; requireSessionAffinity?: boolean } = {}): Record<string, unknown> {
	return {
		api: provider.family,
		baseUrl: provider.baseUrl,
		apiKey: `$${keyVariable}`,
		models: [
			{
				id: options.model ?? "main",
				name: `Fault ${provider.family}`,
				reasoning: options.reasoning ?? false,
				input: ["text"],
				// pi caps the output ceiling at what the context leaves after the prompt and the tools'
				// schemas (ai/src/api/simple-options.ts, clampMaxTokensToContext): a window this wide keeps the
				// ceiling at maxTokens, so the minOutputTokens term cuts only a request pi itself made short.
				contextWindow: 200_000,
				maxTokens: options.maxTokens ?? 8192,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				...(options.requireSessionAffinity ? { compat: { sendSessionAffinityHeaders: true } } : {}),
			},
		],
	};
}
