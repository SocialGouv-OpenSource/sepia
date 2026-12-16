// The strict print CLI has no interactive permission channel. Its shell call
// must be blocked and the delegate's relayed question dismissed. Only after
// reopening that same session in the real GUI may the operator consent, once
// per action. The review and all restorations use the public CLI.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

type Message = { role: string; content: unknown; tool_call_id?: string };
type Change = { id: string; path: string; kind: string; diff: string };
const shell = "echo shell-after > /project/seed.txt && echo shell-ok";
const key = "SYNTHETIC_CHECKPOINT_WRITERS";
const prompt = (phase: string) => "Check both writers in " + phase;
const task = (phase: string) => "Create delegated.txt for " + phase;
const done = (phase: string) => "Two writer checks complete in " + phase;

function parse(input: string) {
	try { return JSON.parse(input); }
	catch { assert.fail("Malformed JSON from the synthetic session"); }
}

// Bind each response to the actual tool result, including the child's own
// provider round trip. A parent mentioning a successful delegation is not proof.
function script(phase: "cli" | "gui", step: number, messages: Message[]) {
	const user = messages.findLastIndex((message) => message.role === "user");
	const child = step === 2 || step === 3;
	assert.ok(user >= 0 && JSON.stringify(messages[user].content).includes(child ? task(phase) : prompt(phase)));
	const last = messages.slice(user + 1).findLast((message) => message.role === "tool");
	const id = (name: string) => "call_" + phase + "_" + name;
	const call = (name: string, args: object) => ({
		role: "assistant", tool_calls: [{ index: 0, id: id(name), type: "function", function: { name, arguments: JSON.stringify(args) } }],
	});
	const result = (name: string, expected: RegExp) => {
		assert.ok(last?.tool_call_id === id(name) && expected.test(JSON.stringify(last.content)), "Unexpected " + name + " outcome");
	};
	const report = "delegate " + phase + " checked";
	switch (step) {
		case 0:
			assert.ok(!last);
			return call("bash", { command: shell });
		case 1:
			result("bash", phase === "cli" ? /no interactive session is attached/ : /shell-ok/);
			return call("agent", { agent: "general", name: "writer-" + phase, task: task(phase), model: "fixture/main" });
		case 2:
			assert.ok(!last);
			return call("write", { path: "/project/delegated.txt", content: "child-after\n" });
		case 3:
			result("write", phase === "cli" ? /closed without an answer|no interactive session is attached/ : /successfully wrote/i);
			return { role: "assistant", content: report };
		case 4:
			result("agent", new RegExp(report));
			return { role: "assistant", content: done(phase) };
		default: assert.fail("Unexpected provider call");
	}
}

it("strict CLI refuses unattended writers and restores a confirmed shell edit independently of a delegated file", { timeout: 300_000 }, async (t) => {
	const binary = process.env.SEPIA_TEST_PUBLIC_CARRIER;
	const cgroup = process.env.SEPIA_TEST_CGROUP;
	if (!binary || !cgroup) {
		t.skip("requires the immutable public carrier and an owned cgroup");
		return;
	}
	const root = mkdtempSync(join(tmpdir(), "sepia-writers-"));
	const data = join(root, "data/sepia"), project = join(root, "project");
	for (const dir of [project, join(data, "agent")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	writeFileSync(join(project, "seed.txt"), "before\n");
	const original = () => {
		assert.deepEqual(readdirSync(project), ["seed.txt"]);
		assert.equal(readFileSync(join(project, "seed.txt"), "utf8"), "before\n");
	};

	let phase: "cli" | "gui" = "cli", step = 0;
	let failure = "";
	const provider = createServer((request, response) => {
		let raw = "";
		request.setEncoding("utf8").on("data", (chunk: string) => {
			if (raw.length + chunk.length > (4 << 20)) request.destroy();
			else raw += chunk;
		});
		request.on("end", () => {
			try {
				assert.ok(request.headers.authorization === "Bearer " + key);
				const body = parse(raw);
				assert.ok(body.model === "main" && Array.isArray(body.messages));
				const delta = script(phase, step, body.messages);
				const finish = "tool_calls" in delta ? "tool_calls" : "stop";
				step++;
				response.writeHead(200, { "content-type": "text/event-stream" });
				for (const [part, reason] of [[delta, null], [{}, finish]]) {
					response.write("data: " + JSON.stringify({
						id: "local", object: "chat.completion.chunk", created: 1, model: "main",
						choices: [{ index: 0, delta: part, finish_reason: reason }],
					}) + "\n\n");
				}
				response.end("data: [DONE]\n\n");
			} catch {
				failure ||= "Provider contract failed in " + phase + " at step " + step;
				response.writeHead(400);
				response.end();
			}
		});
	});
	provider.listen(0, "127.0.0.1");
	await once(provider, "listening");
	const active = new Set<() => Promise<void>>();
	t.after(async () => {
		await Promise.all([...active].map((stop) => stop()));
		provider.closeAllConnections();
		await new Promise<void>((resolve) => provider.close(() => resolve()));
	});
	const address = provider.address();
	assert.ok(address && typeof address !== "string");
	const model = {
		provider: "fixture", id: "main", name: "Fixture", api: "openai-completions",
		baseUrl: "http://127.0.0.1:" + address.port + "/v1", reasoning: false, input: ["text"],
		contextWindow: 32_000, maxTokens: 256, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	};
	writeFileSync(join(data, "sandbox.json"), JSON.stringify({
		version: 1, cgroup, projects: [{ path: project, selection: ["seed.txt"] }], provider: { model, credential: "fixture" },
	}), { mode: 0o600 });
	const auth = join(data, "agent/auth.json");
	writeFileSync(auth, JSON.stringify({ fixture: { type: "api_key", key } }), { mode: 0o600 });
	const start = (args: string[]) => {
		const child = spawn(binary, args, {
			cwd: project, stdio: ["ignore", "pipe", "pipe"],
			env: { HOME: root, XDG_DATA_HOME: join(root, "data"), SEPIA_SANDBOX: "required", SEPIA_LANGUAGE: "en", PATH: "/no/ambient/programs" },
			timeout: args[1] === "gui" ? 160_000 : 75_000,
		});
		let out = "";
		child.stdout.setEncoding("utf8").on("data", (chunk: string) => { out += chunk; });
		child.stderr.resume();
		const closed = once(child, "close");
		const stop = async () => {
			if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
			await closed;
		};
		active.add(stop);
		child.once("close", () => active.delete(stop));
		return { child, closed, output: () => out };
	};
	const checkpoint = async (args: string[], expected = 0) => {
		const run = start(["self", "checkpoints", ...args]);
		assert.equal((await run.closed)[0], expected, "self checkpoints " + args[0]);
		return parse(run.output());
	};
	assert.equal((await checkpoint(["enable", "--confirm"])).status, "enabled");
	const slots = join(data, "sandbox-v1/slots"), names = readdirSync(slots);
	assert.equal(names.length, 1);
	const workspace = join(slots, names[0], "control/workspace");
	const current = (name: string) => join(workspace, "current", name);
	const seed = () => readFileSync(current("seed.txt"), "utf8");
	const delegated = current("delegated.txt");

	const cli = start(["--mode", "json", "-p", "--", prompt("cli")]);
	const [exit] = await cli.closed;
	assert.equal(failure, "");
	assert.equal(step, 5);
	assert.equal(exit, 2);
	const events = cli.output().trimEnd().split("\n").map(parse);
	const trailer = events.at(-1);
	assert.deepEqual([trailer.type, trailer.status, trailer.exit, trailer.blocked], ["sepia_result", "blocked", 2, 1]);
	const ends = events.filter((event) => event.type === "tool_execution_end");
	assert.ok(ends.some((event) => event.toolName === "bash" && event.isError));
	assert.ok(ends.some((event) => event.toolName === "agent" && !event.isError));
	assert.ok(cli.output().includes(done("cli")));
	assert.equal(seed(), "before\n");
	assert.equal(existsSync(delegated), false);
	assert.deepEqual((await checkpoint(["review"])).changes, []);
	original();

	phase = "gui";
	step = 0;
	const gui = start(["self", "gui"]);
	let url: URL | undefined;
	for (let i = 0; i < 1200 && gui.child.exitCode === null; i++) {
		const value = gui.output().match(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/)?.[0];
		if (value) { url = new URL(value); break; }
		await sleep(50);
	}
	assert.ok(url, "Strict GUI did not announce");
	const { origin } = url;
	const headers: Record<string, string> = { Origin: origin, "Content-Type": "application/json" };
	const request = async (route: string, data: object, status = 200) => {
		const response = await fetch(origin + "/api/" + route, {
			method: "POST", headers, body: JSON.stringify(data), redirect: "error",
			signal: AbortSignal.timeout(route === "events" ? 90_000 : 30_000),
		});
		assert.equal(response.status, status, "GUI " + route);
		return response;
	};
	const post = async (route: string, data: object, status = 200) => parse(await (await request(route, data, status)).text());
	headers["X-Sepia-Key"] = (await post("key", { code: url.hash.slice(1) })).key;
	const saved = (await post("sessions", {})).groups.flatMap((group: { sessions: { handle: string }[] }) => group.sessions);
	assert.equal(saved.length, 1);
	const thread = (await post("open", { handle: saved[0].handle }, 201)).id;
	const reader = (await request("events", { thread })).body!.getReader();
	const accepted = new Set<string>();
	const watch = async () => {
		let buffer = "";
		const decoder = new TextDecoder();
		for (;;) {
			const next = await reader.read();
			assert.ok(!next.done, "GUI event stream ended before settlement");
			buffer += decoder.decode(next.value, { stream: true });
			const lines = buffer.split("\n");
			buffer = lines.pop()!;
			for (const line of lines) {
				if (!line) continue;
				const event = parse(line);
				assert.ok(event.type !== "child_exit", "Worker exited during consent");
				if (event.type === "agent_settled") return;
				for (const question of event.dialogs ?? []) {
					if (accepted.has(question.id)) continue;
					assert.ok(question.options?.includes("Allow once"), "Expected one-shot consent");
					if (accepted.size === 0) {
						assert.ok(question.title.includes(shell), "Expected only the scripted command");
					} else {
						assert.equal(accepted.size, 1);
						assert.ok(question.title.startsWith("[writer-gui] ") && question.title.includes("delegated.txt"), "Expected the child write");
					}
					// The worker writes to a private tmpfs until session shutdown.
					assert.equal(seed(), "before\n");
					assert.equal(existsSync(delegated), false);
					accepted.add(question.id);
					await post("answer", { thread, response: { type: "extension_ui_response", id: question.id, value: "Allow once" } });
				}
			}
		}
	};
	try {
		await Promise.all([watch(), post("command", { thread, command: { type: "prompt", message: prompt("gui") } })]);
	} finally { await reader.cancel(); }
	assert.equal(failure, "");
	assert.equal(step, 5);
	assert.equal(accepted.size, 2);
	const history = await post("command", { thread, command: { type: "get_messages" } });
	assert.ok(JSON.stringify(history.data).includes(done("cli")), "GUI did not reopen the CLI history");
	assert.ok(JSON.stringify(history.data).includes(done("gui")), "GUI turn did not finish");
	await post("end", { thread });
	gui.child.kill("SIGTERM");
	await gui.closed;

	unlinkSync(auth);
	assert.equal(seed(), "shell-after\n");
	assert.equal(readFileSync(delegated, "utf8"), "child-after\n");
	assert.equal(readFileSync(join(workspace, "previous/seed.txt"), "utf8"), "before\n");
	assert.equal(existsSync(join(workspace, "previous/delegated.txt")), false);
	original();
	const review = await checkpoint(["review"]);
	assert.equal(review.status, "review");
	assert.equal(review.project, project);
	assert.equal(review.blocked, 0);
	const rows: Change[] = review.changes;
	assert.deepEqual(rows.map((row) => [row.path, row.kind]), [["delegated.txt", "delete"], ["seed.txt", "modify"]]);
	const [file, edit] = rows;
	assert.match(file.diff, /-child-after\n/);
	assert.match(edit.diff, /-shell-after\n\+before/);
	assert.notEqual(edit.id, file.id);
	const undo = (revision: string, id: string, exit = 0) => checkpoint(["restore", revision, "--confirm=" + id], exit);
	const first = await undo(review.revision, edit.id);
	assert.equal(first.status, "restored");
	assert.deepEqual(first.restored, [edit.id]);
	assert.equal(seed(), "before\n");
	assert.equal(readFileSync(delegated, "utf8"), "child-after\n");
	assert.equal((await undo(review.revision, file.id, 82)).status, "conflict");
	assert.equal(readFileSync(delegated, "utf8"), "child-after\n");
	const fresh = await checkpoint(["review"]);
	assert.notEqual(fresh.revision, review.revision);
	assert.deepEqual(fresh.changes.map((row: Change) => row.path), ["delegated.txt"]);
	assert.equal((await undo(fresh.revision, fresh.changes[0].id)).status, "restored");
	assert.equal(existsSync(delegated), false);
	assert.equal(seed(), "before\n");
	assert.deepEqual((await checkpoint(["review"])).changes, []);
	assert.equal(step, 5);
	assert.equal(failure, "");
	original();
});
