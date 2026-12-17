// Run the packaged CLI and its actual SDK bridge. Only the HTTP peer is
// scripted. Each launch has its own process, with one shared synthetic session.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { providerCalls } from "../../supervisor/provider-accounting.ts";

type Calls = ReturnType<typeof providerCalls>;
type Message = { role: string; content: unknown; tool_call_id?: string };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const credential = "SYNTHETIC_ACCOUNTING_FIXTURE";
const prompts = ["ledger private prompt", "ledger private resume", "ledger private missing usage", "ledger private rejection"];
const task = "ledger private child task";
const reply = ["", "ledger private delegate reply", "ledger private lead reply", "ledger private resumed reply", "ledger private unmetered reply"];
const diagnostic = "ledger private provider diagnostic";
const prices = { input: 10, output: 20, cacheRead: 2, cacheWrite: 5 };

function parse(text: string) {
	try { return JSON.parse(text); }
	catch { assert.fail("Malformed synthetic protocol record"); }
}

function script(index: number, messages: Message[]) {
	const user = messages.findLast((message) => message.role === "user");
	const expected = index === 1 ? task : prompts[Math.max(0, index - 2)];
	assert.ok(expected && user && JSON.stringify(user.content).includes(expected));
	if (index === 0) {
		const args = { agent: "general", name: "ledgerWriter", task, model: "fixture/main" };
		return { role: "assistant", tool_calls: [{
			index: 0, id: "call_ledger", type: "function", function: { name: "agent", arguments: JSON.stringify(args) },
		}] };
	}
	if (index === 2) {
		const tool = messages.findLast((message) => message.role === "tool");
		assert.ok(tool?.tool_call_id === "call_ledger" && JSON.stringify(tool.content).includes(reply[1]));
	}
	if (index === 3) assert.ok(messages.some((m) => m.role === "assistant" && JSON.stringify(m.content).includes(reply[2])));
	return { role: "assistant", content: reply[index] };
}

// OpenAI prompt_tokens includes cache hits. Use different counts for each
// response, so swapping usage between the lead and its delegate is observable.
function tokens(index: number) {
	const input = 100 + index * 10, output = 7 + index, cacheRead = 2 * index;
	return { input, output, cacheRead, total: input + output + cacheRead };
}

it("strict CLI persists each primary and delegate call before exit and preserves unknown usage on resume", { timeout: 300_000 }, async (t) => {
	const binary = process.env.SEPIA_TEST_PUBLIC_CARRIER;
	const cgroup = process.env.SEPIA_TEST_CGROUP;
	if (!binary || !cgroup) {
		t.skip("requires the immutable public carrier and an owned cgroup");
		return;
	}
	const root = mkdtempSync(join(tmpdir(), "sepia-accounting-"));
	const data = join(root, "data/sepia"), project = join(root, "project"), agent = join(data, "agent");
	for (const dir of [project, agent]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	writeFileSync(join(project, "seed.txt"), "synthetic input\n");

	const binding = () => {
		const { records } = parse(readFileSync(join(agent, "sepia/session-model-bindings.json"), "utf8"));
		assert.equal(records.length, 1);
		const { id, file, project: bound } = records[0];
		assert.ok(bound === project && uuid.test(id) && typeof file === "string" && file.endsWith(".jsonl") && uuid.test(file.slice(0, -6)));
		return { id: String(id), file: String(file) };
	};
	const requests: number[] = [];
	let failure = "";
	const server = createServer((request, response) => {
		const index = requests.length;
		requests.push(0);
		let body = "";
		request.setEncoding("utf8").on("data", (chunk: string) => {
			if (body.length + chunk.length > (4 << 20)) request.destroy();
			else body += chunk;
		});
		request.on("end", () => {
			try {
				assert.ok(request.method === "POST" && request.headers.authorization === "Bearer " + credential);
				const input = parse(body);
				assert.ok(input.model === "main" && input.stream === true && Array.isArray(input.messages));
				const delta = script(index, input.messages);
				// The receipt must already exist before we send the first byte.
				const pending = providerCalls(agent, binding().id);
				assert.equal(pending.length, index + 1);
				const row = pending[index];
				assert.ok(row.state === "pending" && row.usage === null);
				requests[index] = row.id;
				if (index === 5) {
					response.writeHead(400, { "content-type": "application/json" });
					response.end(JSON.stringify({ error: { type: "invalid_request_error", message: diagnostic } }));
					return;
				}
				response.writeHead(200, { "content-type": "text/event-stream" });
				const chunk = (fields: object) => response.write("data: " + JSON.stringify({
					id: "chatcmpl-ledger-" + index, object: "chat.completion.chunk", created: 1, model: "main", ...fields,
				}) + "\n\n");
				chunk({ choices: [{ index: 0, delta, finish_reason: null }] });
				chunk({ choices: [{ index: 0, delta: {}, finish_reason: index === 0 ? "tool_calls" : "stop" }] });
				if (index < 4) {
					const { input, output, cacheRead, total } = tokens(index);
					chunk({ choices: [], usage: {
						prompt_tokens: input + cacheRead, completion_tokens: output, total_tokens: total,
						prompt_tokens_details: { cached_tokens: cacheRead },
					} });
				}
				response.end("data: [DONE]\n\n");
			} catch {
				failure ||= "HTTP contract or pre-dispatch accounting failed at call " + (index + 1);
				if (!response.headersSent) response.writeHead(400);
				response.end();
			}
		});
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(async () => {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});
	const endpoint = server.address();
	assert.ok(endpoint && typeof endpoint !== "string");
	const model = {
		provider: "fixture", id: "main", name: "Synthetic accounting", api: "openai-completions",
		baseUrl: "http://127.0.0.1:" + endpoint.port + "/v1", reasoning: false, input: ["text"],
		contextWindow: 32_000, maxTokens: 256, cost: prices,
	};
	writeFileSync(join(data, "sandbox.json"), JSON.stringify({
		version: 1, cgroup, projects: [{ path: project, selection: ["seed.txt"] }], provider: { model, credential: "fixture" },
	}), { mode: 0o600 });
	writeFileSync(join(agent, "auth.json"), JSON.stringify({ fixture: { type: "api_key", key: credential } }), { mode: 0o600 });

	let session: ReturnType<typeof binding> | undefined;
	let prior: Calls = [];
	for (const [turn, prompt] of prompts.entries()) {
		const args: string[] = ["--mode", "json", "-p", ...(session ? ["--session", session.file] : []), "--", prompt];
		const child = spawn(binary, args, {
			cwd: project, stdio: ["ignore", "pipe", "pipe"], timeout: 65_000,
			env: { HOME: root, XDG_DATA_HOME: join(root, "data"), SEPIA_SANDBOX: "required", SEPIA_LANGUAGE: "en", PATH: "/no/ambient/programs" },
		});
		t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); });
		let out = "", err = "";
		child.stdout.setEncoding("utf8").on("data", (chunk: string) => { out += chunk; });
		child.stderr.setEncoding("utf8").on("data", (chunk: string) => { err += chunk; });
		const exit: unknown = (await once(child, "close"))[0];
		// Read immediately, without a grace period for asynchronous publication.
		const owner = binding();
		const calls = providerCalls(agent, owner.id);
		assert.equal(failure, "");
		assert.equal(requests.length, 3 + turn);
		assert.equal(calls.length, requests.length);
		assert.ok(!session || isDeepStrictEqual(owner, session), "Resume changed host identity");
		session = owner;
		const rejected = turn === 3;
		assert.equal(exit, rejected ? 1 : 0);
		assert.ok(!out.includes(credential) && !err.includes(credential) && !out.includes(diagnostic) && !err.includes(diagnostic));
		const result = parse(out.trimEnd().split("\n").at(-1)!);
		assert.ok(result.type === "sepia_result" && result.session === owner.file && result.exit === exit);
		assert.ok(result.status === (rejected ? "model_error" : "completed"));
		if (!rejected) assert.ok(out.includes(reply[turn + 2]));
		const encoded = JSON.stringify(calls);
		for (const value of [credential, diagnostic, root, model.baseUrl, ...prompts, task, ...reply.slice(1), "ledgerWriter", "call_ledger", "chatcmpl-ledger-"]) {
			assert.ok(!encoded.includes(value), "Private request or response data reached accounting");
		}
		assert.ok(isDeepStrictEqual(calls.slice(0, prior.length), prior), "Resume changed a settled receipt");
		const after = prior.at(-1)?.id;
		assert.ok(isDeepStrictEqual(providerCalls(agent, owner.id, after), calls.slice(prior.length)), "Incorrect incremental read");
		for (const [index, row] of calls.entries()) {
			assert.ok(row.id === requests[index] && row.id > (calls[index - 1]?.id ?? 0));
			assert.ok(row.session === owner.id && row.model === "fixture/main" && row.task === null);
			if (index === 1) assert.ok(row.role === "delegate" && row.agent && uuid.test(row.agent) && row.agent !== owner.id);
			else assert.ok(row.role === "primary" && row.agent === null);
			assert.equal(row.state, index === 5 ? "uncertain" : "completed");
			if (index >= 4) {
				assert.ok(row.usage === null, "Unknown consumption was recorded as free");
				continue;
			}
			const { input, output, cacheRead, total } = tokens(index);
			const usage = row.usage;
			assert.ok(usage);
			assert.deepEqual([usage.input, usage.output, usage.cacheRead, usage.cacheWrite, usage.totalTokens], [input, output, cacheRead, 0, total]);
			const expected = (input * prices.input + output * prices.output + cacheRead * prices.cacheRead) / 1_000_000;
			assert.ok(usage.cost?.source === "estimate" && Math.abs(usage.cost.usd - expected) < 1e-10);
		}
		prior = calls;
	}
});
