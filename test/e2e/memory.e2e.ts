import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";

// Keep the terminal in canonical mode. Only the failing step number leaves the
// driver. Neither the transcript nor the displayed confirmation goes to a log.
const terminal = String.raw`
import os, pty, re, select, subprocess, sys, time

binary, session, action = sys.argv[1:]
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
    item = ('launch · Decision', '[5, 17)', '"after review"')
    if action == "add":
        answer("2", "Session memory", "0/32", "2) Add")
        answer("launch", "Topic name")
        answer("2", "What does this excerpt record?", "2) Decision")
        answer("2", "Choose a user message", "2) ", "Ship after review.")
        answer("3", "Choose an excerpt", "3) Exact phrase")
        answer("after review", "Enter text that occurs exactly once")
        answer(None, "Save this excerpt?", *item, approval="Save")
        read_until(b"Memory saved.")
    elif action in ("publish", "withdraw"):
        answer("3", "Session memory", "3) launch", "4) Project memory")
        if action == "publish":
            answer("4", "Saved excerpt", "4) Share with project", *item)
            answer(None, "Share this excerpt", "strict/", *item, approval="Save")
        else:
            answer("4", "Saved excerpt", "4) Stop sharing", *item)
            answer(None, "Stop sharing this excerpt?", *item, approval="Delete")
        read_until(b"Project memory updated.")
    elif action == "edit":
        answer("3", "Session memory", "1/32", "3) launch")
        answer("2", "Saved excerpt", "2) Edit", *item)
        answer("3", "What does this excerpt record?", "3) Requirement")
        answer("2", "Choose a user message", "Ship after review.")
        answer("4", "Choose an excerpt", "4) Range")
        answer("0 4", "Start and end in UTF-16 units")
        answer(None, "Replace this excerpt?", "Before", "After", *item, "launch · Requirement", '"Ship"', approval="Save")
        read_until(b"Memory saved.")
    elif action in ("read", "delete"):
        if action == "delete":
            item = ('launch · Requirement', '[0, 4)', '"Ship"')
        answer("3", "Session memory", "1/32", "3) launch")
        answer("1" if action == "read" else "3", "Saved excerpt", "1) Close", "3) Delete", *item)
        if action == "delete":
            answer(None, "Delete this topic from this branch?", *item, approval="Delete")
            read_until(b"Topic deleted.")
    else:
        assert action == "empty"
        answer("1", "Session memory", "· 0/32", "1) Close", "2) Add", absent="3) launch")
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
