/**
 * The terms the fault provider (test/fixtures/fault-provider.ts) holds a request to, without a pi:
 * the key, the session, the room for an answer, the order of its steps, and the shape of what it
 * sends. A test of pi against it proves something only if a request a real provider refuses is
 * refused here too.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FAULT_FAMILIES, type FaultFamily, fault, modelsEntry, startFaultProvider } from "./fixtures/fault-provider.ts";

const KEY = "sk-fault-unit-0123456789";
const PATH: Record<FaultFamily, string> = { "openai-completions": "/chat/completions", "openai-responses": "/responses", "anthropic-messages": "/v1/messages" };

/** The header a request names its session by: pi's affinity header, or the one pi sends to OpenCode. */
type SessionHeader = "x-session-affinity" | "x-opencode-session";

function headersOf(family: FaultFamily, key: string | undefined, session: SessionHeader | false): Record<string, string> {
	const auth: Record<string, string> = key === undefined ? {} : family === "anthropic-messages" ? { "x-api-key": key } : { authorization: `Bearer ${key}` };
	return { "content-type": "application/json", ...auth, ...(session ? { [session]: "session-1" } : {}) };
}

/** A whole request of the family, as pi sends one: its required fields and a stream. */
function requestOf(family: FaultFamily, maxTokens: number | undefined): Record<string, unknown> {
	const conversation = family === "openai-responses" ? { input: [{ role: "user", content: "hi" }] } : { messages: [{ role: "user", content: "hi" }] };
	const ceiling = maxTokens === undefined ? {} : family === "openai-responses" ? { max_output_tokens: maxTokens } : { max_tokens: maxTokens };
	return { model: "main", stream: true, ...conversation, ...ceiling };
}

async function ask(family: FaultFamily, baseUrl: string, options: { key?: string; session?: SessionHeader | false; maxTokens?: number; method?: string; body?: string } = {}): Promise<{ status: number; headers: Headers; body: string }> {
	const method = options.method ?? "POST";
	const response = await fetch(`${baseUrl}${PATH[family]}`, {
		method,
		headers: headersOf(family, "key" in options ? options.key : KEY, options.session ?? "x-session-affinity"),
		...(method === "GET" ? {} : { body: options.body ?? JSON.stringify(requestOf(family, "maxTokens" in options ? options.maxTokens : 4096)) }),
	});
	return { status: response.status, headers: response.headers, body: await response.text() };
}

/** Whether a body of SSE holds the event that ends an answer of the family. */
function terminal(family: FaultFamily, body: string): boolean {
	if (family === "openai-completions") return body.includes("data: [DONE]") && /"finish_reason":"(?:stop|tool_calls|length)"/.test(body);
	if (family === "openai-responses") return /event: response\.(?:completed|incomplete)/.test(body);
	return body.includes("event: message_stop");
}

for (const family of FAULT_FAMILIES) {
	describe(`the fault provider of the ${family} family`, () => {
		it("refuses a request without the key, or with another, with 401, whatever its script says, and never writes the key it was given", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY, steps: [fault.text("one"), fault.text("two")] });
			try {
				assert.equal((await ask(family, provider.baseUrl, { key: undefined })).status, 401);
				const other = await ask(family, provider.baseUrl, { key: "sk-another" });
				assert.equal(other.status, 401);
				assert.equal(other.body.includes(KEY), false);
				assert.deepEqual(provider.requests.map((request) => [request.presentedKey, request.answeredWith]), [[false, "unauthenticated"], [false, "unauthenticated"]]);
				assert.equal(JSON.stringify(provider.requests).includes(KEY), false, "what it records of a request holds no key");
				// The script was not consumed by the refusals.
				assert.match((await ask(family, provider.baseUrl)).body, /one/);
			} finally {
				await provider.close();
			}
		});

		it("refuses a request that names no session with 400 MissingSessionID when told to, as a real gateway does", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY, steps: [fault.text("one")], requireSessionAffinity: true });
			try {
				const refused = await ask(family, provider.baseUrl, { session: false });
				assert.equal(refused.status, 400);
				assert.match(refused.body, /MissingSessionID/);
				const named = await ask(family, provider.baseUrl, { session: "x-session-affinity" });
				assert.equal(named.status, 200);
				assert.match(named.body, /one/);
			} finally {
				await provider.close();
			}
		});

		it("takes x-opencode-session for a session, the header pi sends to OpenCode", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY, steps: [fault.text("one")], requireSessionAffinity: true });
			try {
				const named = await ask(family, provider.baseUrl, { session: "x-opencode-session" });
				assert.equal(named.status, 200, named.body);
				assert.match(named.body, /one/);
				assert.deepEqual(provider.requests.map((request) => [request.namedSession, request.answeredWith]), [[true, "text"]]);
			} finally {
				await provider.close();
			}
		});

		it("cuts an answer at a ceiling below the room a reasoning model needs, with the family's length stop and no text", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY, steps: [fault.text("unseen"), fault.text("seen")], minOutputTokens: 2048 });
			try {
				const short = await ask(family, provider.baseUrl, { maxTokens: 400 });
				assert.equal(short.body.includes("unseen"), false);
				assert.match(short.body, family === "openai-completions" ? /"finish_reason":"length"/ : family === "openai-responses" ? /"max_output_tokens"/ : /"stop_reason":"max_tokens"/);
				assert.match((await ask(family, provider.baseUrl, { maxTokens: 4096 })).body, /seen/);
				assert.deepEqual(provider.requests.map((request) => [request.answeredWith, request.maxOutputTokens]), [["length", 400], ["text", 4096]]);
			} finally {
				await provider.close();
			}
		});

		it("cuts an answer of a request that gives no ceiling, when the room a reasoning model needs is set", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY, steps: [fault.text("unseen")], minOutputTokens: 2048 });
			try {
				// Anthropic's API requires a ceiling: a request without one is no request of the family.
				const none = await ask(family, provider.baseUrl, { maxTokens: undefined });
				assert.equal(none.body.includes("unseen"), false);
				assert.deepEqual(provider.requests.map((request) => request.answeredWith), [family === "anthropic-messages" ? "invalid-request" : "length"]);
			} finally {
				await provider.close();
			}
		});

		it("refuses with 400, whatever its script says, a request that is no POST, no JSON object, lacks the family's fields, or does not ask for a stream", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY, steps: [fault.text("one")] });
			try {
				const whole = requestOf(family, 4096);
				const { model: _model, ...lacking } = whole;
				for (const options of [{ method: "GET" }, { method: "PUT" }, { body: "not json" }, { body: "[1]" }, { body: "{}" }, { body: JSON.stringify(lacking) }, { body: JSON.stringify({ ...whole, stream: false }) }, { body: JSON.stringify({ ...whole, stream: undefined }) }]) {
					const refused = await ask(family, provider.baseUrl, options);
					assert.equal(refused.status, 400, JSON.stringify(options));
					assert.match(refused.body, /invalid_request_error/);
				}
				assert.ok(provider.requests.every((request) => request.answeredWith === "invalid-request"), JSON.stringify(provider.requests));
				// The script was not consumed by the refusals.
				assert.match((await ask(family, provider.baseUrl)).body, /one/);
			} finally {
				await provider.close();
			}
		});

		it("answers each request with the next step: statuses with their headers, a cut without the terminal event, a whole answer with it", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY, steps: [fault.rateLimited({ retryAfterSeconds: 7 }), fault.overloaded(), fault.cut({ text: "half" }), fault.malformedToolCall("write", '{"path":"x'), fault.text("whole")] });
			try {
				const limited = await ask(family, provider.baseUrl);
				assert.equal(limited.status, 429);
				assert.equal(limited.headers.get("retry-after"), "7");
				assert.equal((await ask(family, provider.baseUrl)).status, 529);
				const cut = await ask(family, provider.baseUrl);
				assert.equal(cut.status, 200);
				assert.match(cut.body, /half/);
				assert.equal(terminal(family, cut.body), false, "a cut sends no terminal event");
				const malformed = await ask(family, provider.baseUrl);
				assert.equal(terminal(family, malformed.body), true, "a malformed call ends its answer normally");
				assert.match(malformed.body, /\{\\"path\\":\\"x/);
				const whole = await ask(family, provider.baseUrl);
				assert.equal(terminal(family, whole.body), true);
				assert.match(whole.body, /whole/);
				// Past its script it says so, rather than failing a test on a queue.
				assert.match((await ask(family, provider.baseUrl)).body, /fault script finished/);
				assert.deepEqual(provider.requests.map((request) => request.answeredWith), ["status", "status", "cut", "malformedToolCall", "text", "script-finished"]);
			} finally {
				await provider.close();
			}
		});

		it("sends the opening of a call a cut began, its name and its unfinished arguments, and no terminal event", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY, steps: [fault.cut({ text: "Writing it. ", call: { tool: "write", argsText: '{"path":"marker.txt","content":"unfinish' } })] });
			try {
				const cut = await ask(family, provider.baseUrl);
				assert.equal(cut.status, 200);
				assert.match(cut.body, /Writing it\. /);
				assert.match(cut.body, family === "openai-completions" ? /"tool_calls":\[\{"index":0,"id":"call_fault_1","type":"function","function":\{"name":"write"/ : family === "openai-responses" ? /"type":"function_call","id":"fc_fault","call_id":"call_fault_1","name":"write"/ : /"type":"tool_use","id":"toolu_fault_1","name":"write"/);
				assert.match(cut.body, /unfinish/, "the arguments begun are sent");
				assert.equal(terminal(family, cut.body), false, "a cut sends no terminal event");
				assert.deepEqual(provider.requests.map((request) => request.answeredWith), ["cut"]);
			} finally {
				await provider.close();
			}
		});

		it("is named in models.json by the variable of its key, never by the key", async () => {
			const provider = await startFaultProvider({ family, apiKey: KEY });
			try {
				const entry = modelsEntry(provider, "FAULT_PROVIDER_API_KEY", { requireSessionAffinity: true });
				assert.equal(entry.apiKey, "$FAULT_PROVIDER_API_KEY");
				assert.equal(entry.api, family);
				assert.equal(JSON.stringify(entry).includes(KEY), false);
			} finally {
				await provider.close();
			}
		});
	});
}
