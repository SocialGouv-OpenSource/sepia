import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, unlinkSync } from "node:fs";
import { recallPrefix } from "../../extensions/shared/recall-options.ts";

// Keep the terminal in canonical mode. Only the failing step number leaves the
// driver. Neither the transcript nor the displayed confirmation goes to a log.
const terminal = String.raw`
import os, pty, re, select, subprocess, sys, time

binary, session, action = sys.argv[1:4]
# The topic of the excerpt: the driver's own name, or one its scenario chooses.
topic = sys.argv[4] if len(sys.argv) > 4 else "launch"
master, slave = pty.openpty()
child = subprocess.Popen([binary, "self", "memory", "--session", session],
                         stdin=slave, stdout=slave, stderr=subprocess.DEVNULL)
os.close(slave)
deadline = time.monotonic() + 50
step = 10

def remaining():
    return max(0, deadline - time.monotonic())

def read_until(marker):
    data = b""
    while marker not in data:
        if len(data) >= 16384 or not select.select([master], [], [], remaining())[0]:
            raise TimeoutError()
        chunk = os.read(master, 2048)
        if not chunk:
            raise EOFError()
        data += chunk
    return data.replace(b"\r\n", b"\n").decode("utf-8")

def answer(reply, *expected, approval=None, absent=None):
    global step
    step += 1
    text = read_until(b"Your answer > ")
    assert all(part in text for part in expected)
    assert absent is None or absent not in text
    if approval:
        match = re.search(r"^  Type ([1-9][0-9]{5}) to confirm “" + approval + r"”$", text, re.M)
        assert match and "\n  2) " not in text
        reply = match.group(1)
    line = (reply + "\n").encode("ascii")
    count = os.write(master, line)
    assert count == len(line)

try:
    item = (topic + ' · Decision', '[5, 17)', '"after review"')
    if action == "add":
        answer("2", "Session memory", "0/32", "2) Add")
        answer(topic, "Topic name")
        answer("2", "What does this excerpt record?", "2) Decision")
        answer("2", "Choose a user message", "2) ", "Ship after review.")
        answer("3", "Choose an excerpt", "3) Exact phrase")
        answer("after review", "Enter text that occurs exactly once")
        answer(None, "Save this excerpt?", *item, approval="Save")
        read_until(b"Memory saved.")
    elif action in ("publish", "withdraw"):
        answer("3", "Session memory", "3) " + topic, "4) Project memory")
        if action == "publish":
            answer("4", "Saved excerpt", "4) Share with project", *item)
            answer(None, "Share this excerpt", "strict/", *item, approval="Save")
        else:
            answer("4", "Saved excerpt", "4) Stop sharing", *item)
            answer(None, "Stop sharing this excerpt?", *item, approval="Delete")
        read_until(b"Project memory updated.")
    elif action == "edit":
        answer("3", "Session memory", "1/32", "3) " + topic)
        answer("2", "Saved excerpt", "2) Edit", *item)
        answer("3", "What does this excerpt record?", "3) Requirement")
        answer("2", "Choose a user message", "Ship after review.")
        answer("4", "Choose an excerpt", "4) Range")
        answer("0 4", "Start and end in UTF-16 units")
        answer(None, "Replace this excerpt?", "Before", "After", *item, topic + " · Requirement", '"Ship"', approval="Save")
        read_until(b"Memory saved.")
    elif action in ("read", "delete"):
        if action == "delete":
            item = (topic + ' · Requirement', '[0, 4)', '"Ship"')
        answer("3", "Session memory", "1/32", "3) " + topic)
        answer("1" if action == "read" else "3", "Saved excerpt", "1) Close", "3) Delete", *item)
        if action == "delete":
            answer(None, "Delete this topic from this branch?", *item, approval="Delete")
            read_until(b"Topic deleted.")
    elif action == "shared":
        # A publication outlives a resume: the topic offers "Stop sharing", never "Share with project".
        answer("3", "Session memory", "1/32", "3) " + topic)
        answer("1", "Saved excerpt", "1) Close", "4) Stop sharing", *item, absent="Share with project")
    else:
        assert action == "empty"
        answer("1", "Session memory", "· 0/32", "1) Close", "2) Add", absent="3) " + topic)
    step = 20
    status = child.wait(timeout=remaining())
    assert status == 0
except Exception:
    sys.exit(step)
finally:
    if child.poll() is None:
        child.terminate()
        try:
            child.wait(timeout=4)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait(timeout=2)
    os.close(master)
`;

it("Memory strict CLI confirms a cited excerpt on a real terminal and retains each change across launches", { timeout: 410_000 }, async t => {
	const binary = process.env.SEPIA_TEST_PUBLIC_CARRIER, cgroup = process.env.SEPIA_TEST_CGROUP;
	if (!binary || !cgroup) {
		t.skip("requires the strict public carrier and an owned cgroup");
		return;
	}
	const root = mkdtempSync(join(tmpdir(), "sepia-memory-cli-"));
	const data = join(root, "data/sepia"), project = join(root, "project");
	for (const dir of [project, join(data, "agent")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	writeFileSync(join(project, "seed.txt"), "selected workspace\n");

	const key = "SYNTHETIC_MEMORY_PROVIDER_KEY";
	let calls = 0;
	const provider = createServer((request, response) => {
		calls++;
		request.resume();
		request.on("end", () => {
			if (calls !== 1 || request.headers.authorization !== "Bearer " + key) {
				response.writeHead(400).end();
				return;
			}
			response.writeHead(200, { "content-type": "text/event-stream" });
			for (const [delta, finish_reason] of [[{ role: "assistant", content: "Review scheduled." }, null], [{}, "stop"]]) {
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
	const address = provider.address();
	assert.ok(address && typeof address !== "string");
	const model = {
		provider: "fixture", id: "main", name: "Fixture", api: "openai-completions",
		baseUrl: "http://127.0.0.1:" + address.port + "/v1", reasoning: false, input: ["text"],
		contextWindow: 8192, maxTokens: 128, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	};
	writeFileSync(join(data, "sandbox.json"), JSON.stringify({
		version: 1, cgroup, projects: [{ path: project, selection: ["seed.txt"] }], provider: { model, credential: "fixture" },
	}), { mode: 0o600 });
	writeFileSync(join(data, "agent/auth.json"), JSON.stringify({ fixture: { type: "api_key", key } }), { mode: 0o600 });
	const env = { HOME: root, XDG_DATA_HOME: join(root, "data"), SEPIA_SANDBOX: "required", SEPIA_LANGUAGE: "en", PATH: "/no/ambient/programs" };
	const seed = spawn(binary, ["--mode", "json", "-p", "--", "Ship after review."], {
		cwd: project, env, stdio: ["ignore", "pipe", "ignore"], timeout: 60_000, killSignal: "SIGKILL",
	});
	let out = "";
	seed.stdout.setEncoding("utf8").on("data", (chunk: string) => {
		if (out.length + chunk.length > (1 << 20)) seed.kill("SIGKILL");
		else out += chunk;
	});
	assert.equal((await once(seed, "close"))[0], 0, "create the saved session");
	assert.equal(calls, 1);
	let trailer;
	try { trailer = JSON.parse(out.trimEnd().split("\n").at(-1)!); }
	catch { assert.fail("missing strict CLI result"); }
	assert.ok(trailer?.type === "sepia_result" && trailer.status === "completed" && trailer.exit === 0);
	assert.ok(typeof trailer.session === "string" && /^[a-f0-9-]{36}\.jsonl$/.test(trailer.session));

	for (const action of ["add", "read", "publish", "withdraw", "edit", "delete", "empty"]) {
		const driver: ChildProcess = spawn("/usr/bin/python3", ["-I", "-B", "-c", terminal, binary, trailer.session, action], {
			cwd: project, env, stdio: "ignore", timeout: 62_000, killSignal: "SIGKILL",
		});
		const step: number | null = (await once(driver, "close"))[0];
		assert.equal(step, 0, "self memory " + action + " (11–17: dialogue, 20: launcher exit)");
		assert.equal(calls, 1, "self memory " + action + " must not contact the provider");
	}
});

/** Counters and verdicts on a provider request: the model, the user messages, whether the last of
 * them is the operator's prompt alone, and how many times a marker of memory stands anywhere in the
 * request — the one every recall carries, and the topic, which no turn of the conversation writes. */
function seen(body: string, expected: string, topic: string) {
	const input = JSON.parse(body);
	const users: any[] = input.messages.filter((message: any) => message.role === "user");
	const text = (message: any) => typeof message.content === "string" ? message.content
		: (message.content ?? []).filter((part: any) => part.type === "text").map((part: any) => part.text).join("");
	const last = users.at(-1);
	const parts: string[] = Array.isArray(last?.content) ? last.content.map((part: any) => part.type) : ["text"];
	return {
		model: input.model as string, users: users.length, lastIsPrompt: text(last) === expected && parts.length === 1 && parts[0] === "text",
		recalls: body.split(recallPrefix).length - 1, notes: body.split(topic).length - 1,
	};
}

it("A GUI session that shares a topic keeps its identifier, its publication and its memory when the strict print resumes it, and the resume recalls nothing", { timeout: 300_000 }, async t => {
	const binary = process.env.SEPIA_TEST_PUBLIC_CARRIER, cgroup = process.env.SEPIA_TEST_CGROUP;
	if (!binary || !cgroup || !process.env.SEPIA_TEST_PUBLIC_CONTROLLER) {
		t.skip("requires the strict public carrier, the native controller and an owned cgroup");
		return;
	}
	const root = mkdtempSync(join(tmpdir(), "sepia-memory-resume-"));
	const data = join(root, "data/sepia"), project = join(root, "project");
	for (const dir of [project, join(data, "agent")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	writeFileSync(join(project, "seed.txt"), "selected workspace\n");

	const key = "SYNTHETIC_MEMORY_RESUME_KEY";
	const prompts = ["Ship after review.", "Continue the review."];
	// The topic is the operator's to choose: a name no turn, no file of the project and no prompt of pi's holds.
	const topic = "resume-probe.q7x4";
	const requests: ReturnType<typeof seen>[] = [];
	const provider = createServer((request, response) => {
		let body = "";
		request.setEncoding("utf8").on("data", (chunk: string) => { body += chunk; });
		request.on("end", () => {
			let answer: ReturnType<typeof seen>;
			try {
				if (body.length > (2 << 20)) throw new Error();
				answer = seen(body, prompts[requests.length], topic);
				requests.push(answer);
				if (request.headers.authorization !== "Bearer " + key || answer.model !== "main") throw new Error();
			} catch {
				response.writeHead(400).end();
				return;
			}
			response.writeHead(200, { "content-type": "text/event-stream" });
			for (const [delta, finish_reason] of [[{ role: "assistant", content: "Review scheduled." }, null], [{}, "stop"]]) {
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
	const address = provider.address();
	assert.ok(address && typeof address !== "string");
	const model = {
		provider: "fixture", id: "main", name: "Fixture", api: "openai-completions",
		baseUrl: "http://127.0.0.1:" + address.port + "/v1", reasoning: false, input: ["text"],
		contextWindow: 8192, maxTokens: 128, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	};
	writeFileSync(join(data, "sandbox.json"), JSON.stringify({
		version: 1, cgroup, projects: [{ path: project, selection: ["seed.txt"] }], provider: { model, credential: "fixture" },
	}), { mode: 0o600 });
	const auth = join(data, "agent/auth.json");
	writeFileSync(auth, JSON.stringify({ fixture: { type: "api_key", key } }), { mode: 0o600 });
	const env = { HOME: root, XDG_DATA_HOME: join(root, "data"), SEPIA_SANDBOX: "required", SEPIA_LANGUAGE: "en", PATH: "/no/ambient/programs" };
	async function until<T>(p: Promise<T>, child?: ChildProcess): Promise<T> {
		let timer: ReturnType<typeof setTimeout>;
		try { return await Promise.race([p, new Promise<T>((_, no) => { timer = setTimeout(() => { child?.kill("SIGKILL"); no(new Error("public bootstrap deadline")); }, 45000); })]); } finally { clearTimeout(timer!); }
	}
	const start = (args: string[]) => {
		const child = spawn(binary, args, { cwd: project, env: { ...env, NODE_OPTIONS: "--require /no/ambient/code.cjs" }, stdio: ["ignore", "pipe", "pipe"] });
		let out = "", err = "";
		child.stdout!.on("data", (chunk: Buffer) => { out += chunk; });
		child.stderr!.on("data", (chunk: Buffer) => { err += chunk; });
		const done = once(child, "close");
		t.after(() => child.kill("SIGKILL"));
		return { child, done, out: () => out, err: () => err };
	};
	const memory = (file: string, action: string): ChildProcess => spawn("/usr/bin/python3", ["-I", "-B", "-c", terminal, binary, file, action, topic], {
		cwd: project, env, stdio: "ignore", timeout: 62_000, killSignal: "SIGKILL",
	});

	// One turn in the GUI: the transcript is created there, by the name the GUI gives it.
	const setupAuth = readFileSync(auth);
	unlinkSync(auth);
	const gui = start(["self", "gui"]);
	const url = await until((async () => {
		for (let i = 0; i < 800; i++) {
			const found = gui.out().match(/http:\/\/127\.0\.0\.1:\d+\/#[-_A-Za-z0-9]+/);
			if (found) return new URL(found[0]);
			if (gui.child.exitCode !== null) throw new Error(gui.err());
			await new Promise<void>(resolve => setTimeout(resolve, 25));
		}
		throw new Error("GUI did not announce");
	})(), gui.child);
	const post = async (route: string, body: any, guiKey?: string) => {
		const response = await fetch(url.origin + "/api/" + route, {
			method: "POST", headers: { Origin: url.origin, "Content-Type": "application/json", ...(guiKey ? { "X-Sepia-Key": guiKey } : {}) }, body: JSON.stringify(body),
		});
		return { status: response.status, body: await response.json() as any };
	};
	const login = await post("key", { code: url.hash.slice(1) });
	assert.equal(login.status, 200);
	writeFileSync(auth, setupAuth, { mode: 0o600 });
	const made = await post("new", { path: project }, login.body.key);
	assert.equal(made.status, 201, JSON.stringify(made.body));
	assert.equal((await post("command", { thread: made.body.id, command: { type: "prompt", message: prompts[0] } }, login.body.key)).status, 200);
	for (let i = 0; i < 400; i++) {
		const state = await post("command", { thread: made.body.id, command: { type: "get_state" } }, login.body.key);
		if (state.body.data?.isStreaming === false && requests.length === 1) break;
		await new Promise<void>(resolve => setTimeout(resolve, 25));
	}
	assert.deepEqual(requests, [{ model: "main", users: 1, lastIsPrompt: true, recalls: 0, notes: 0 }]);
	assert.equal((await post("end", { thread: made.body.id }, login.body.key)).status, 200);
	gui.child.kill("SIGTERM");
	await until(gui.done, gui.child);

	// The operator cites an excerpt of that turn and shares it with the project.
	const slot = join(data, "sandbox-v1/slots", createHash("sha256").update(project).digest("hex"));
	const files = readdirSync(join(slot, "data"));
	assert.equal(files.length, 1, JSON.stringify(files));
	const file = files[0]!;
	assert.match(file, /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z_[0-9a-f-]{36}\.jsonl$/);
	const path = join(slot, "data", file);
	const memoryTurn = async (action: string) => {
		const step: number | null = (await once(memory(file, action), "close"))[0];
		assert.equal(step, 0, "self memory " + action + " (11–17: dialogue, 20: launcher exit)");
		assert.equal(requests.length, 1, "self memory " + action + " must not contact the provider");
	};
	await memoryTurn("add");
	await memoryTurn("publish");
	await memoryTurn("shared");

	// What the transcript holds before the resume: a session header, and records of both kinds of memory.
	const before = readFileSync(path);
	const held = (text: string) => ({ topics: text.split("sepia-task-memory-v1").length - 1, decisions: text.split("sepia-project-memory-v1").length - 1 });
	const had = held(before.toString("utf8"));
	assert.match(JSON.parse(before.toString("utf8").split("\n")[0]!).id ?? "", /^[a-f0-9-]{36}$/);
	assert.ok(had.topics >= 1 && had.decisions >= 1, JSON.stringify(had));

	// The strict print resumes that transcript under the name the GUI gave it.
	const resumed = start(["--mode", "json", "-p", "--session", file, "--", prompts[1]]);
	assert.equal((await until(resumed.done, resumed.child))[0], 0, resumed.err());
	const trailer = JSON.parse(resumed.out().trimEnd().split("\n").at(-1)!);
	assert.deepEqual([trailer.type, trailer.status, trailer.exit, trailer.session], ["sepia_result", "completed", 0, file]);
	// The resumed turn is the first turn's text as history, then the operator's prompt and nothing else: no recall, no note.
	assert.deepEqual(requests[1], { model: "main", users: 2, lastIsPrompt: true, recalls: 0, notes: 0 });

	// The same session in the same file: every byte it held stands first, as it stood (its header with it), and the resume wrote nothing of memory: no new link, no new publication, no withdrawal.
	const after = readFileSync(path);
	assert.ok(after.length > before.length && after.subarray(0, before.length).equals(before), "the transcript grew by append alone");
	assert.deepEqual(held(after.toString("utf8")), had);
	assert.deepEqual(readdirSync(join(slot, "data")), [file]);

	// The publication is still the operator's to stop in the resumed session.
	const step: number | null = (await once(memory(file, "shared"), "close"))[0];
	assert.equal(step, 0, "self memory shared, after the print resume");
	assert.equal(requests.length, 2);
});
