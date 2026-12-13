/**
 * What pi writes as the error of an answer the provider refused, made by pi's own stream functions
 * (@earendil-works/pi-ai/api/*) against answers of this script's own: Bedrock through the AWS SDK
 * against a server on the loopback, Google through @google/genai, and Codex, OpenAI Completions,
 * OpenAI Responses and Anthropic through the fetch pi hands them, each given the answer in place of
 * the network. Prints one JSON object, a case's name to the `errorMessage` pi wrote and the `api` it
 * saved with it, so that the recogniser of a refusal is held on what pi writes and not on a text
 * written from memory.
 *
 * Run in a process of its own, with an environment of the caller's (the AWS SDK reads its
 * configuration from the environment and the home directory).
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { stream as bedrockStream } from "@earendil-works/pi-ai/api/bedrock-converse-stream";
import { stream as googleStream } from "@earendil-works/pi-ai/api/google-generative-ai";
import { stream as anthropicStream } from "@earendil-works/pi-ai/api/anthropic-messages";
import { stream as codexStream } from "@earendil-works/pi-ai/api/openai-codex-responses";
import { stream as completionsStream } from "@earendil-works/pi-ai/api/openai-completions";
import { stream as responsesStream } from "@earendil-works/pi-ai/api/openai-responses";

type Answer = { status: number; headers?: Record<string, string>; body: string };

const context = { messages: [{ role: "user" as const, content: "hi", timestamp: 0 }] };

function model(api: string, provider: string, baseUrl: string) {
	return { id: "m", name: "m", api, provider, baseUrl, reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1000, maxTokens: 100 } as never;
}

/** What pi saved of an answer that ended on an error: its message, and the API that wrote it. */
type Written = { api: string; text: string };

async function errorOf(events: AsyncIterable<unknown> & { result(): Promise<{ stopReason: string; errorMessage?: string; api: string }> }): Promise<Written> {
	for await (const _ of events) {
		// The events are drained: the answer is the stream's result.
	}
	const answer = await events.result();
	if (answer.stopReason !== "error" || typeof answer.errorMessage !== "string") throw new Error(`pi did not end the answer on an error: ${answer.stopReason}`);
	return { api: answer.api, text: answer.errorMessage };
}

/**
 * Bedrock through the AWS SDK's own HTTP handler, against a server that gives the answer; signed
 * with credentials of no one (`AWS_BEDROCK_SKIP_AUTH`), or, with `credentials: "none"`, by the SDK's
 * own chain, which finds none in this process's environment and home.
 */
async function bedrock(answer: Answer, credentials: "skipped" | "none" = "skipped"): Promise<Written> {
	const server = createServer((request: IncomingMessage, response: ServerResponse) => {
		request.resume();
		request.on("end", () => {
			response.writeHead(answer.status, { "content-type": "application/json", ...answer.headers });
			response.end(answer.body);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	try {
		const { port } = server.address() as AddressInfo;
		const env = { ...(credentials === "skipped" ? { AWS_BEDROCK_SKIP_AUTH: "1" } : {}), AWS_REGION: "us-east-1", AWS_BEDROCK_FORCE_HTTP1: "1" };
		return await errorOf(bedrockStream(model("bedrock-converse-stream", "amazon-bedrock", `http://127.0.0.1:${port}`), context as never, { env, maxRetries: 0 } as never) as never);
	} finally {
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
	}
}

/** Google through @google/genai, whose requests go through the global fetch. */
async function google(answer: Answer): Promise<Written> {
	const real = globalThis.fetch;
	globalThis.fetch = (async () => new Response(answer.body, { status: answer.status, headers: { "content-type": "text/event-stream", ...answer.headers } })) as typeof fetch;
	try {
		return await errorOf(googleStream(model("google-generative-ai", "google", "http://127.0.0.1:9/v1beta"), context as never, { apiKey: "test-key", maxRetries: 0 } as never) as never);
	} finally {
		globalThis.fetch = real;
	}
}

/** A token of the shape Codex reads its account from: three parts, the claim in the second. */
const codexToken = ["e30", Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "account" } })).toString("base64url"), "sig"].join(".");

/** A fetch that answers every request with the answer. */
function answering(answer: Answer): typeof globalThis.fetch {
	return (async () => new Response(answer.body, { status: answer.status, headers: { "content-type": "application/json", ...answer.headers } })) as typeof globalThis.fetch;
}

/** Codex through the fetch pi hands its SSE transport; `retries` lets pi read a Retry-After. */
async function codex(answer: Answer, retries: { maxRetries: number; maxRetryDelayMs?: number } = { maxRetries: 0 }): Promise<Written> {
	return await errorOf(codexStream(model("openai-codex-responses", "openai-codex", "http://127.0.0.1:9"), context as never, { apiKey: codexToken, fetch: answering(answer), transport: "sse", ...retries } as never) as never);
}

/** OpenAI Responses through the fetch pi hands the OpenAI SDK. */
async function responses(answer: Answer): Promise<Written> {
	return await errorOf(responsesStream(model("openai-responses", "openai", "http://127.0.0.1:9/v1"), context as never, { apiKey: "test-key", fetch: answering(answer), maxRetries: 0 } as never) as never);
}

/** OpenAI Completions through the fetch pi hands the OpenAI SDK. */
async function completions(answer: Answer, retries: { maxRetries: number; maxRetryDelayMs?: number } = { maxRetries: 0 }): Promise<Written> {
	return await errorOf(completionsStream(model("openai-completions", "opencode-go", "http://127.0.0.1:9/v1"), context as never, { apiKey: "test-key", fetch: answering(answer), ...retries } as never) as never);
}

/** Anthropic through the fetch pi hands its own SSE reader. */
async function anthropic(answer: Answer): Promise<Written> {
	return await errorOf(anthropicStream(model("anthropic-messages", "anthropic", "http://127.0.0.1:9"), context as never, { apiKey: "test-key", fetch: answering(answer), maxRetries: 0 } as never) as never);
}

const sse = (event: string, data: unknown) => ({ status: 200, headers: { "content-type": "text/event-stream" }, body: `event: ${event}\ndata: ${JSON.stringify(data)}\n\n` });

const written: Record<string, Written> = {
	"bedrock unmodelled 403 by name": await bedrock({ status: 403, headers: { "x-amzn-errortype": "UnrecognizedClientException:http://internal.amazon.com/coral/com.amazon.coral.service/" }, body: JSON.stringify({ message: "The security token included in the request is invalid." }) }),
	"bedrock unmodelled 403 expired": await bedrock({ status: 403, headers: { "x-amzn-errortype": "ExpiredTokenException" }, body: JSON.stringify({ message: "The security token included in the request is expired" }) }),
	"bedrock gateway 403 without a name": await bedrock({ status: 403, body: JSON.stringify({ message: "blocked by gateway WAF" }) }),
	"bedrock gateway 400 without a name": await bedrock({ status: 400, body: JSON.stringify({ message: "billing tag is not supported" }) }),
	"bedrock modelled 403": await bedrock({ status: 403, headers: { "x-amzn-errortype": "AccessDeniedException" }, body: JSON.stringify({ message: "You don't have access to the model with the specified model ID." }) }),
	"bedrock modelled 429": await bedrock({ status: 429, headers: { "x-amzn-errortype": "ThrottlingException" }, body: JSON.stringify({ message: "Too many requests, please wait before trying again." }) }),
	"bedrock unmodelled 400": await bedrock({ status: 400, headers: { "x-amzn-errortype": "UnknownOperationException" }, body: JSON.stringify({ message: "billing tag is not supported" }) }),
	"bedrock modelled 400": await bedrock({ status: 400, headers: { "x-amzn-errortype": "ValidationException" }, body: JSON.stringify({ message: "billing tag is not supported for this model" }) }),
	"google http 429": await google({ status: 429, headers: { "content-type": "application/json" }, body: JSON.stringify({ error: { code: 429, message: "Resource has been exhausted", status: "RESOURCE_EXHAUSTED" } }) }),
	"google stream 429": await google({ status: 200, body: JSON.stringify({ error: { code: 429, message: "Resource has been exhausted", status: "RESOURCE_EXHAUSTED" } }) }),
	"google stream 403": await google({ status: 200, body: JSON.stringify({ error: { code: 403, message: "Permission denied", status: "PERMISSION_DENIED" } }) }),
	"google stream 401": await google({ status: 200, body: JSON.stringify({ error: { code: 401, message: "Request had invalid authentication credentials.", status: "UNAUTHENTICATED" } }) }),
	"google stream 400": await google({ status: 200, body: JSON.stringify({ error: { code: 400, message: "quota exceeded? no: 429 is a word here", status: "INVALID_ARGUMENT" } }) }),
	"google stream 500": await google({ status: 200, body: JSON.stringify({ error: { code: 500, message: "Internal error", status: "INTERNAL" } }) }),
	"codex usage limit reached": await codex({ status: 429, body: JSON.stringify({ error: { code: "usage_limit_reached", message: "The usage limit has been reached", plan_type: "plus", resets_at: Math.floor(Date.now() / 1000) + 900 } }) }),
	"codex usage not included": await codex({ status: 403, body: JSON.stringify({ error: { code: "usage_not_included", plan_type: "free" } }) }),
	"codex 429 without a code": await codex({ status: 429, body: JSON.stringify({ error: { message: "" } }) }),
	"codex 400": await codex({ status: 400, body: JSON.stringify({ error: { code: "invalid_request_error", message: "unknown field billing in metadata" } }) }),
	"bedrock without credentials": await bedrock({ status: 200, body: "{}" }, "none"),
	"bedrock unmodelled 403 signature": await bedrock({ status: 403, headers: { "x-amzn-errortype": "InvalidSignatureException" }, body: JSON.stringify({ message: "The request signature we calculated does not match the signature you provided." }) }),
	"bedrock modelled 400 quoting a limit": await bedrock({ status: 400, headers: { "x-amzn-errortype": "ValidationException" }, body: JSON.stringify({ message: "Invalid field 'available balance' in tool schema" }) }),
	"bedrock gateway 429 without a name": await bedrock({ status: 429, body: JSON.stringify({ message: "rate limited by gateway" }) }),
	"google http 429 array": await google({ status: 429, headers: { "content-type": "application/json" }, body: JSON.stringify([{ error: { code: 429, message: "Resource has been exhausted", status: "RESOURCE_EXHAUSTED" } }]) }),
	"google http 401 array": await google({ status: 401, headers: { "content-type": "application/json" }, body: JSON.stringify([{ error: { code: 401, message: "API key not valid", status: "UNAUTHENTICATED" } }]) }),
	"google http 400 array quoting a limit": await google({ status: 400, headers: { "content-type": "application/json" }, body: JSON.stringify([{ error: { code: 400, message: "Invalid value: 'quota exceeded' not allowed", status: "INVALID_ARGUMENT" } }]) }),
	"google stream 429 with a status of words": await google({ status: 200, body: JSON.stringify({ error: { code: 429, message: "Rate limit", status: "Too Many Requests" } }) }),
	"google stream 400 with a status of words quoting a limit": await google({ status: 200, body: JSON.stringify({ error: { code: 400, message: "Bad request: field 'available balance' invalid. {see docs}", status: "Bad Request" } }) }),
	"codex 403 naming no usage limit": await codex({ status: 403, body: JSON.stringify({ error: { code: "forbidden", message: "Access denied" } }) }),
	"codex 400 starting with a status": await codex({ status: 400, body: JSON.stringify({ error: { code: "invalid_request_error", message: "429 tokens requested exceed the context window" } }) }),
	"codex 400 starting with a status and a colon": await codex({ status: 400, body: JSON.stringify({ error: { code: "invalid_request_error", message: "401: field max_tokens out of range" } }) }),
	"codex 400 starting with a quota code": await codex({ status: 400, body: JSON.stringify({ error: { code: "invalid_request_error", message: "insufficient_quota: is not a valid value for field reason" } }) }),
	"codex 401 of an expired token": await codex({ status: 401, body: JSON.stringify({ error: { code: "token_expired", message: "Provided authentication token is expired." } }) }),
	"codex failed event of an exhausted quota": await codex(sse("response.failed", { type: "response.failed", response: { status: "failed", error: { code: "insufficient_quota", message: "You exceeded your current quota" } } })),
	"completions 429": await completions({ status: 429, body: JSON.stringify({ error: { message: "slow down", type: "rate_limit_error" } }) }),
	"completions 429 without a body": await completions({ status: 429, body: "" }),
	"completions 429 asking for a delay past the bound": await completions({ status: 429, headers: { "retry-after": "120" }, body: JSON.stringify({ error: { message: "slow down" } }) }, { maxRetries: 1, maxRetryDelayMs: 1000 }),
	"responses 429": await responses({ status: 429, body: JSON.stringify({ error: { message: "slow down", type: "rate_limit_error" } }) }),
	"completions 429 of a gateway in words": await completions({ status: 429, headers: { "content-type": "text/plain" }, body: "Too Many Requests" }),
	"completions stream error starting with a status": await completions({ status: 200, headers: { "content-type": "text/event-stream" }, body: `data: ${JSON.stringify({ error: { message: "429 tokens requested exceed the context window" } })}\n\n` }),
	"responses error event starting with a status": await responses(sse("error", { type: "error", code: "invalid_request_error", message: "401: field max_tokens out of range" })),
	"codex 400 whose message is its usage-limit sentence": await codex({ status: 400, body: JSON.stringify({ error: { code: "invalid_request_error", message: "You have hit your ChatGPT usage limit (plus plan)." } }) }),
	"codex 400 whose message is pi's missing-key sentence": await codex({ status: 400, body: JSON.stringify({ error: { code: "invalid_request_error", message: "No API key for provider: openai-codex" } }) }),
	"completions stream error starting with a prefixed status": await completions({ status: 200, headers: { "content-type": "text/event-stream" }, body: `data: ${JSON.stringify({ error: { message: "OpenAI API error (429): quoted from a log" } })}\n\n` }),
	"codex 400 quoting a limit": await codex({ status: 400, body: JSON.stringify({ error: { code: "invalid_request_error", message: "Invalid 'messages[2].content': 'Monthly usage limit reached' exceeds maximum length" } }) }),
	"codex 429 asking for a delay past the bound": await codex({ status: 429, headers: { "retry-after": "120" }, body: JSON.stringify({ error: { message: "slow down" } }) }, { maxRetries: 1, maxRetryDelayMs: 1000 }),
	"codex 503 asking for a delay past the bound": await codex({ status: 503, headers: { "retry-after": "120" }, body: JSON.stringify({ error: { message: "unavailable" } }) }, { maxRetries: 1, maxRetryDelayMs: 1000 }),
	"responses failed event of an invalid request quoting a limit": await responses(sse("response.failed", { type: "response.failed", response: { status: "failed", error: { code: "invalid_request_error", message: "Invalid field available balance" } } })),
	"responses failed event of a rate limit": await responses(sse("response.failed", { type: "response.failed", response: { status: "failed", error: { code: "rate_limit_exceeded", message: "Rate limit reached" } } })),
	"responses error event of an exhausted quota": await responses(sse("error", { type: "error", code: "insufficient_quota", message: "You exceeded your current quota" })),
	"responses error record of a rate limit, no event named": await responses({ status: 200, headers: { "content-type": "text/event-stream" }, body: `data: ${JSON.stringify({ type: "error", code: "rate_limit_exceeded", message: "Rate limit reached" })}\n\n` }),
	"responses failed event of an exhausted quota": await responses(sse("response.failed", { type: "response.failed", response: { status: "failed", error: { code: "insufficient_quota", message: "You exceeded your current quota" } } })),
	"responses error event quoting a limit": await responses(sse("error", { type: "error", code: "server_error", message: "Internal error handling quota exceeded template" })),
	"anthropic error event of an invalid request quoting a limit": await anthropic(sse("error", { type: "error", error: { type: "invalid_request_error", message: "Invalid prompt: quota exceeded is not valid JSON" } })),
	"anthropic error event of a spent balance": await anthropic(sse("error", { type: "error", error: { type: "billing_error", message: "Your credit balance is too low" } })),
	"anthropic error event of a rate limit": await anthropic(sse("error", { type: "error", error: { type: "rate_limit_error", message: "slow down" } })),
	"anthropic error event of a refused key": await anthropic(sse("error", { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } })),
};

process.stdout.write(`${JSON.stringify(written)}\n`);
