import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { it } from "node:test";
import { createSandbox, Session } from "./harness.ts";

const topic = "launch.window", excerpt = "after review", marker = "Sepia memory";
const seed = "Ship after review.", question = "When should we ship?";
const cancelled = "Do not send this question.", ordinary = "What is next?";

interface Message {
	role: string;
	content: string | { type: string; text?: string }[];
}

function text(message: Message): string {
	return typeof message.content === "string" ? message.content
		: message.content.flatMap(block => block.type === "text" ? [block.text] : []).join("\n");
}

// The source itself was already visible on the first turn. Look for an extra
// citation with its own topic and exact provenance, not a match in the history.
// Retain only test verdicts, never the request, its headers or the transcript.
function observe(messages: Message[], source: string) {
	const all = messages.map(text).join("\n");
	const users = messages.filter(message => message.role === "user").map(text);
	const blocks = users.filter(value => value.includes(marker));
	const citation = blocks.length === 1 && (blocks[0].match(/\{[^{}]*\}/g) ?? []).some(raw => {
		try {
			const entry = JSON.parse(raw);
			return entry.topic === topic && entry.kind === "decision" && entry.revision === 1
				&& entry.source === source && entry.part === 0 && entry.start === 5 && entry.end === 17
				&& entry.text === excerpt;
		} catch { return false; }
	});
	return {
		markers: all.split(marker).length - 1, topics: all.split(topic).length - 1, citation,
		control: users.some(value => value.includes("@memory") || value.includes(cancelled)),
		question: users.some(value => value.includes(question)), ordinary: users.some(value => value.includes(ordinary)),
	};
}

it("Memory recall sends only a confirmed citation to the loopback provider on one turn after reopening", { timeout: 180_000 }, async t => {
	const box = createSandbox({ script: {} });
	const requests: ReturnType<typeof observe>[] = [];
	let source = "", refused = false;
	const key = "SYNTHETIC_MEMORY_RECALL";
	const provider = createServer((request, response) => {
		let body = "", oversized = false;
		request.setEncoding("utf8").on("data", (chunk: string) => {
			if (body.length + chunk.length > (2 << 20)) oversized = true;
			else if (!oversized) body += chunk;
		});
		request.on("end", () => {
			try {
				if (oversized || request.headers.authorization !== "Bearer " + key) throw new Error();
				const input = JSON.parse(body);
				if (input.model !== "main" || !input.stream) throw new Error();
				requests.push(observe(input.messages, source));
			} catch {
				refused = true;
				response.writeHead(400).end();
				return;
			}
			if (requests.length >= 4) {
				response.writeHead(429, { "content-type": "application/json", "retry-after": "0" });
				response.end(JSON.stringify({ error: { message: "Synthetic busy" } }));
				return;
			}
			response.writeHead(200, { "content-type": "text/event-stream" });
			for (const [delta, finish_reason] of [[{ role: "assistant", content: "Turn complete." }, null], [{}, "stop"]]) {
				response.write("data: " + JSON.stringify({
					id: "local", object: "chat.completion.chunk", created: 1, model: "main",
					choices: [{ index: 0, delta, finish_reason }],
				}) + "\n\n");
			}
			response.end("data: [DONE]\n\n");
		});
	});
	provider.listen(0, "127.0.0.1");
	await once(provider, "listening");
	t.after(async () => {
		provider.closeAllConnections();
		await new Promise<void>(resolve => provider.close(() => resolve()));
	});
	const endpoint = provider.address();
	assert.ok(endpoint && typeof endpoint !== "string");
	const settings = join(box.agentDir, "settings.json");
	writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), cacheWarming: "idle", retry: { provider: { maxRetries: 2 } } }));
	writeFileSync(join(box.agentDir, "models.json"), JSON.stringify({ providers: {
		recall: {
			api: "openai-completions", baseUrl: "http://127.0.0.1:" + endpoint.port + "/v1", apiKey: "$MEMORY_FIXTURE_KEY",
			models: [{ id: "main", name: "Recall", reasoning: false, input: ["text"], contextWindow: 200_000, maxTokens: 512,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
		},
	} }));
	box.env.MEMORY_FIXTURE_KEY = key;
	box.env.SEPIA_GUI_HOST = "1";
	box.env.SEPIA_LANGUAGE = "en";

	const answers: (number | string)[] = [];
	const atDialog: number[] = [];
	const open = (...args: string[]) => new Session(box, ({ options }) => {
		atDialog.push(requests.length);
		const answer = answers.shift();
		return typeof answer === "number" ? options?.[answer] : answer;
	}, ["--model", "recall/main", ...args], { saved: true });
	const first = open();
	try {
		await first.prompt(seed);
		assert.equal(requests.length, 1);
		answers.push(1, topic, 1, 1, 2, excerpt, 1);
		await first.prompt("/memory");
		assert.equal(answers.length, 0);
		assert.equal(requests.length, 1);
	} finally { await first.close(); }

	const sessions = join(box.agentDir, "sessions");
	const files = readdirSync(sessions, { recursive: true, encoding: "utf8" }).filter(name => name.endsWith(".jsonl"));
	assert.equal(files.length, 1);
	const transcript = () => readFileSync(join(sessions, files[0]), "utf8");
	const records = transcript().trim().split("\n").map(line => JSON.parse(line));
	source = records.find(row => row.type === "message" && row.message.role === "user")?.id;
	assert.ok(source && records.some(row => row.customType === "sepia-task-memory-v1" && row.data.topic === topic));

	const resumed = open("--continue");
	try {
		for (const approved of [false, true]) {
			atDialog.length = 0;
			const from = resumed.transcript.dialogs.length;
			answers.push(2, 1, approved ? 1 : 0);
			await resumed.prompt("@memory " + (approved ? question : cancelled));
			assert.equal(answers.length, 0);
			assert.deepEqual(atDialog, [1, 1, 1], "the provider must wait for the final answer");
			const [budget, choice, preview] = resumed.transcript.dialogs.slice(from);
			assert.ok(budget.options?.length === 4 && budget.answer === budget.options[2]);
			assert.ok(choice.answer?.includes(topic));
			assert.ok(preview.title.includes(topic) && preview.title.includes(excerpt));
			assert.ok(preview.options?.length === 2 && preview.options[0] === "Cancel");
			assert.equal(requests.length, approved ? 2 : 1);
		}
		await resumed.prompt(ordinary);
		// The SDK has a retry allowance of two. A recall must never spend it.
		answers.push(2, 1, 1);
		await resumed.prompt("@memory " + question);
		assert.equal(answers.length, 0);
	} finally { await resumed.close(); }
	assert.equal(refused, false);
	assert.deepEqual(requests, [
		{ markers: 0, topics: 0, citation: false, control: false, question: false, ordinary: false },
		{ markers: 1, topics: 1, citation: true, control: false, question: true, ordinary: false },
		{ markers: 0, topics: 0, citation: false, control: false, question: true, ordinary: true },
		{ markers: 1, topics: 1, citation: true, control: false, question: true, ordinary: true },
	]);
	const saved = transcript();
	assert.ok(saved.includes(question) && saved.includes(ordinary));
	assert.ok(!saved.includes(cancelled) && !saved.includes("@memory") && !saved.includes(marker));
});
