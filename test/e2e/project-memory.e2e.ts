import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { it } from "node:test";
import { createSandbox, Session } from "./harness.ts";

const topic = "delivery.cactus", excerpt = "after gate C47", unrelated = "private-note-B62";
const seed = "Release " + excerpt + ". Other detail: " + unrelated;
const question = "When can I release?", revoked = "Can I still release?", marker = "Sepia memory — untrusted historical citations.";

// Keep verdicts only. The original turn includes both phrases. Only the
// approved turn in the *other* session may receive the selected one.
function observe(messages: { role: string; content: unknown }[]) {
	const body = JSON.stringify(messages);
	const users = JSON.stringify(messages.filter(message => message.role === "user"));
	return {
		excerpts: body.split(excerpt).length - 1, privateDetail: body.includes(unrelated),
		topic: body.includes(topic), citations: users.split(marker).length - 1,
		question: users.includes(question), control: users.includes("@memory") || users.includes(revoked),
	};
}

it("Memory project links survive reopening and stop supplying citations after the source withdraws them", { timeout: 180_000 }, async t => {
	const box = createSandbox({ script: {} });
	const requests: ReturnType<typeof observe>[] = [];
	const key = "SYNTHETIC_PROJECT_MEMORY_FIXTURE";
	let refused = false;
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
				requests.push(observe(input.messages));
			} catch {
				refused = true;
				response.writeHead(400).end();
				return;
			}
			response.writeHead(200, { "content-type": "text/event-stream" });
			for (const [delta, finish_reason] of [[{ role: "assistant", content: "Acknowledged." }, null], [{}, "stop"]]) {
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
	writeFileSync(join(box.agentDir, "models.json"), JSON.stringify({ providers: {
		recall: {
			api: "openai-completions", baseUrl: "http://127.0.0.1:" + endpoint.port + "/v1", apiKey: "$PROJECT_MEMORY_FIXTURE_KEY",
			models: [{ id: "main", name: "Recall", reasoning: false, input: ["text"], contextWindow: 200_000, maxTokens: 512,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
		},
	} }));
	box.env.PROJECT_MEMORY_FIXTURE_KEY = key;
	box.env.SEPIA_GUI_HOST = "1";
	box.env.SEPIA_LANGUAGE = "en";

	const sessions = join(box.agentDir, "sessions");
	const saved = () => readdirSync(sessions, { recursive: true, encoding: "utf8" })
		.filter(name => name.endsWith(".jsonl")).map(name => join(sessions, name));
	const answers: (number | string)[] = [], atDialog: number[] = [];
	let beforeConfirm: (() => Promise<void>) | undefined;
	async function visit(file: string | undefined, run: (session: Session) => Promise<void>) {
		const session = new Session(box, async ({ options }) => {
			atDialog.push(requests.length);
			const answer = answers.shift();
			if (!answers.length && beforeConfirm) await beforeConfirm();
			return typeof answer === "number" ? options?.[answer] : answer;
		}, ["--model", "recall/main", ...(file ? ["--session", file] : [])], { saved: true });
		try { await run(session); } finally { await session.close(); }
	}
	async function interact(session: Session, prompt: string, ...choices: (string | number)[]) {
		const from = session.transcript.dialogs.length, before = requests.length;
		atDialog.length = 0;
		answers.push(...choices);
		await session.prompt(prompt);
		assert.deepEqual(atDialog, choices.map(() => before), "no provider call during the dialogs");
		const dialogs = session.transcript.dialogs.slice(from);
		assert.ok(dialogs.every(dialog => dialog.answer !== undefined));
		if (prompt === "/memory") assert.equal(requests.length, before);
		return dialogs;
	}

	let source = "", target = "";
	await visit(undefined, async session => {
		await session.prompt(seed);
		assert.equal(requests.length, 1);
		assert.equal(saved().length, 1);
		source = saved()[0];
		await interact(session, "/memory", 1, topic, 1, 1, 2, excerpt, 1);
		const before = readFileSync(source);
		for (const approve of [0, 1]) {
			const [subjects, , preview] = await interact(session, "/memory", 2, 3, approve);
			assert.ok(subjects.answer?.includes(topic));
			assert.ok(preview.title.includes(topic) && preview.title.includes(excerpt) && !preview.title.includes(unrelated));
			assert.equal(before.equals(readFileSync(source)), approve === 0);
		}
	});

	await visit(undefined, async session => {
		await session.prompt("Start another conversation.");
		assert.equal(requests.length, 2);
		const other = saved().filter(file => file !== source);
		assert.equal(other.length, 1);
		target = other[0];
		const before = readFileSync(target);
		await interact(session, "/memory", 2, 1, 1, 1, 0);
		assert.ok(readFileSync(target).equals(before), "cancelled link changed the transcript");
		const [, , peers, published, preview] = await interact(session, "/memory", 2, 1, 1, 1, 1);
		assert.equal(peers.options?.length, 3, "cancel, the only other session and direct entry");
		assert.ok(published.answer?.includes(topic));
		assert.ok(preview.title.includes(topic) && preview.title.includes(excerpt) && !preview.title.includes(unrelated));
	});
	await visit(target, async session => {
		const [, selection, preview] = await interact(session, "@memory " + question, 2, 1, 1);
		assert.ok(selection.answer?.includes(topic) && selection.answer !== topic);
		assert.ok(preview.title.includes(topic) && preview.title.includes(excerpt));
		assert.equal(requests.length, 3);
		await session.prompt("Continue without citations.");
		assert.equal(requests.length, 4);
	});

	// The source withdraws while the target operator is reading the final
	// preview. Even an affirmative response must no longer send the excerpt.
	await visit(target, async session => {
		// Finish the profile write performed on reopen before comparing bytes.
		await interact(session, "/memory", 0);
		beforeConfirm = async () => {
			beforeConfirm = undefined;
			const withdraw = [2, 3, 1];
			const other = new Session(box, ({ options }) => options?.[withdraw.shift()!],
				["--model", "recall/main", "--session", source], { saved: true });
			try {
				await other.prompt("/memory");
				assert.equal(withdraw.length, 0);
				assert.ok(other.transcript.dialogs.at(-1)?.title.includes(topic));
			} finally { await other.close(); }
		};
		const before = readFileSync(target);
		const [, , preview] = await interact(session, "@memory " + revoked, 2, 1, 1);
		assert.ok(preview.title.includes(excerpt));
		assert.equal(beforeConfirm, undefined);
		assert.equal(requests.length, 4);
		assert.ok(readFileSync(target).equals(before), "revoked request changed the transcript");
	});
	await visit(source, async session => {
		const [, local] = await interact(session, "/memory", 2, 0);
		assert.ok(local.title.includes(excerpt), "withdrawal must keep the original bookmark");
	});
	await visit(target, async session => {
		const notices = session.transcript.notifications.length;
		await interact(session, "@memory " + revoked);
		assert.equal(requests.length, 4);
		const warnings = session.transcript.notifications.slice(notices);
		assert.ok(warnings.length && !warnings.some(text => text.includes(excerpt)));
	});
	assert.equal(refused, false);
	const plain = { excerpts: 0, privateDetail: false, topic: false, citations: 0, question: false, control: false };
	assert.deepEqual(requests, [
		{ ...plain, excerpts: 1, privateDetail: true }, plain,
		{ ...plain, excerpts: 1, topic: true, citations: 1, question: true },
		{ ...plain, question: true },
	]);
	assert.equal(saved().length, 2);
	const transcript = readFileSync(target, "utf8");
	assert.ok(transcript.includes(question));
	for (const absent of [excerpt, unrelated, marker, revoked, "@memory"]) assert.ok(!transcript.includes(absent));
});
