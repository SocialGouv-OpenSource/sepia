// Public, packaged strict launcher only. Exercise the same private checkpoint
// from the CLI and the folder menu, including a policy change during review.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { startBrowser } from "./browser.ts";

it("strict public checkpoints require confirmation and retain unselected files across GUI and CLI", { timeout: 300_000 }, async (t) => {
	const binary = process.env.SEPIA_TEST_PUBLIC_CARRIER;
	const cgroup = process.env.SEPIA_TEST_CGROUP;
	if (!binary || !cgroup) {
		t.skip("requires the immutable public carrier and an owned cgroup");
		return;
	}
	const root = mkdtempSync(join(tmpdir(), "sepia-checkpoints-"));
	const data = join(root, "data/sepia");
	const project = join(root, "project");
	for (const dir of [project, join(data, "agent")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	const original = join(project, "seed.txt");
	writeFileSync(original, "before\n");

	const edits = [["seed.txt", "after\n"], ["added.txt", "created\n"], ["sibling.txt", "sibling edit\n"]] as const;
	let calls = 0;
	const provider = createServer((request, response) => {
		request.resume();
		request.on("end", () => {
			const edit = edits[calls++];
			const delta = edit ? {
				role: "assistant", tool_calls: [{
					index: 0, id: "checkpoint_call_" + calls, type: "function",
					function: { name: "write", arguments: JSON.stringify({ path: "/project/" + edit[0], content: edit[1] }) },
				}],
			} : { role: "assistant", content: "Checkpoint fixture complete" };
			response.writeHead(200, { "content-type": "text/event-stream" });
			for (const [part, finish] of [[delta, null], [{}, edit ? "tool_calls" : "stop"]]) {
				response.write("data: " + JSON.stringify({
					id: "local", object: "chat.completion.chunk", created: 1, model: "main",
					choices: [{ index: 0, delta: part, finish_reason: finish }],
				}) + "\n\n");
			}
			response.end("data: [DONE]\n\n");
		});
	});
	provider.listen(0, "127.0.0.1");
	await once(provider, "listening");
	t.after(async () => {
		provider.closeAllConnections();
		await new Promise<void>((resolve) => provider.close(() => resolve()));
	});
	const endpoint = provider.address();
	assert.ok(endpoint && typeof endpoint !== "string");
	const model = {
		provider: "fixture", id: "main", name: "Fixture", api: "openai-completions",
		baseUrl: "http://127.0.0.1:" + endpoint.port + "/v1", reasoning: false, input: ["text"],
		contextWindow: 32_000, maxTokens: 256, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	};
	writeFileSync(join(data, "sandbox.json"), JSON.stringify({
		version: 1, cgroup, projects: [{ path: project, selection: ["seed.txt"] }], provider: { model, credential: "fixture" },
	}), { mode: 0o600 });
	const auth = join(data, "agent/auth.json");
	writeFileSync(auth, JSON.stringify({ fixture: { type: "api_key", key: "SYNTHETIC_CHECKPOINT_FIXTURE" } }), { mode: 0o600 });

	const start = (args: string[]) => {
		const child = spawn(binary, args, {
			cwd: project, stdio: ["ignore", "pipe", "pipe"],
			env: { HOME: root, XDG_DATA_HOME: join(root, "data"), SEPIA_SANDBOX: "required", SEPIA_LANGUAGE: "en", PATH: "/no/ambient/programs" },
			timeout: args[1] === "gui" ? 280_000 : 60_000,
		});
		let out = "";
		child.stdout.setEncoding("utf8").on("data", (chunk: string) => { out += chunk; });
		child.stderr.resume();
		const done = once(child, "close");
		t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); });
		return { child, done, output: () => out };
	};
	const cli = async (args: string[], expected = 0) => {
		const run = start(["self", "checkpoints", ...args]);
		const [code] = await run.done;
		assert.equal(code, expected, "self checkpoints " + args[0]);
		return expected === 78 ? undefined : JSON.parse(run.output());
	};
	assert.equal((await cli(["review"])).enabled, false);
	await cli(["enable"], 78);
	assert.equal((await cli(["enable", "--confirm"])).status, "enabled");
	assert.equal((await cli(["review"])).pair, "");
	assert.equal((await cli(["disable", "empty", "--confirm"])).status, "disabled");
	const slots = join(data, "sandbox-v1/slots");
	const [id] = readdirSync(slots);
	assert.ok(id);
	const control = join(slots, id, "control");
	const current = (name: string) => join(control, "workspace/current", name);
	const previous = join(control, "workspace/previous");
	const contents = (name: string) => readFileSync(current(name), "utf8");

	const gui = start(["self", "gui"]);
	let url = "";
	for (let i = 0; i < 1200 && !url && gui.child.exitCode === null; i++) {
		url = gui.output().match(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/)?.[0] ?? "";
		if (!url) await sleep(50);
	}
	assert.ok(url, "strict GUI did not start");
	const browser = await startBrowser(join(root, "browser"), "en");
	t.after(() => browser.close());
	// The wide layout exposes folder actions without opening the sheet.
	await browser.viewport(1440, 900);
	await browser.navigate(url);
	const click = async (selector: string, label?: string) => {
		const query = "[...document.querySelectorAll(" + JSON.stringify(selector) + ")].find(b => !b.disabled && b.getClientRects().length" +
			(label ? " && b.textContent.trim() === " + JSON.stringify(label) : "") + ")";
		await browser.until("!!" + query);
		await browser.evaluate(query + ".click(); true");
	};
	const action = (label: string) => click("#picker button", label);
	const title = (label: string) => browser.until('document.querySelector("#picker h3")?.textContent === ' + JSON.stringify(label));
	const menu = async () => {
		await click(".fgroup:not(.private) .ghead .gacts button:last-child");
		await click('[role="menuitem"]', "Workspace checkpoint");
	};
	await menu();
	await action("Enable checkpoints…");
	assert.equal(existsSync(join(control, "checkpoint-mode-v1")), false);
	await action("Confirm activation");
	await title("Checkpoints enabled");
	await action("Close");

	// The draft becomes a real strict session on submission. Keep it open
	// until the CLI has observed the exclusive workspace lease.
	await click(".fgroup:not(.private) .ghead .gacts button:first-child");
	await browser.until('!document.querySelector("#message").disabled');
	await browser.evaluate('document.querySelector("#message").value = "Prepare the checkpoint edits"; document.querySelector("#composer").requestSubmit(); true');
	for (const [name] of edits) {
		await browser.until('!document.querySelector("#question").hidden && document.querySelector("#question h3")?.textContent.includes(' + JSON.stringify(name) + ")");
		await click("#question button", "Allow once");
	}
	await browser.until('document.querySelector("#messages").textContent.includes("Checkpoint fixture complete")');
	assert.equal((await cli(["review"], 80)).status, "busy");
	await click("#session-menu-label");
	await click("#end");
	await browser.until('document.querySelector("#session-actions-anchor").hidden');
	assert.equal(calls, edits.length + 1);
	for (const [name, content] of edits) assert.equal(contents(name), content);
	assert.equal(readFileSync(join(previous, "seed.txt"), "utf8"), "before\n");
	assert.equal(readFileSync(original, "utf8"), "before\n");

	// No operator action needs model access. The human's original changes
	// independently of the two private images.
	unlinkSync(auth);
	writeFileSync(original, "human\n");
	const initial = await cli(["review"]);
	const paths = (rows: { path: string }[]) => rows.map((row) => row.path).sort();
	assert.deepEqual(paths(initial.changes), ["added.txt", "seed.txt", "sibling.txt"]);
	assert.match(initial.changes.find((row: { path: string }) => row.path === "seed.txt").diff, /-after\n\+before/);
	await cli(["restore", initial.revision], 78);

	await menu();
	await browser.until('document.querySelectorAll("#picker pre.diff").length === 3');
	assert.equal(await browser.evaluate('[...document.querySelectorAll("#picker button")].find(b => b.textContent === "Restore selection…").disabled'), true);
	const chooseSeed = async () => {
		await click('#picker input[type=checkbox][aria-label="seed.txt"]');
		await action("Restore selection…");
		await title("Restore this selection in the private workspace?");
		assert.equal(await browser.evaluate('document.querySelectorAll("#picker .task-change").length'), 1);
		assert.match(await browser.evaluate<string>('document.querySelector("#picker .task-change").textContent'), /seed\.txt/);
		assert.equal(contents("seed.txt"), "after\n");
	};
	await chooseSeed();
	const rules = join(project, ".pi/sepia");
	mkdirSync(rules, { recursive: true });
	const policy = join(rules, "permissions.json");
	writeFileSync(policy, JSON.stringify({ deny: ["read(sibling.txt)"] }));
	await action("Confirm restoration");
	await title("Action unconfirmed");
	assert.match(await browser.evaluate<string>('document.querySelector("#picker").textContent'), /The files or permissions changed/);
	assert.equal(contents("seed.txt"), "after\n");
	await action("Refresh preview");
	await browser.until('document.querySelectorAll("#picker pre.diff").length === 2');
	const redacted = await browser.evaluate<string>('document.querySelector("#picker").textContent');
	assert.match(redacted, /1 file cannot be previewed or restored/);
	assert.doesNotMatch(redacted, /sibling/);
	await chooseSeed();
	await action("Confirm restoration");
	await title("Selection restored");
	assert.equal(contents("seed.txt"), "before\n");
	assert.equal(contents("added.txt"), "created\n");
	assert.equal(contents("sibling.txt"), "sibling edit\n");

	unlinkSync(policy);
	assert.equal((await cli(["restore", initial.revision, "--confirm=" + initial.changes[0].id], 82)).status, "conflict");
	const latest = await cli(["review"]);
	assert.deepEqual(paths(latest.changes), ["added.txt", "sibling.txt"]);
	const ids = latest.changes.map((row: { id: string }) => row.id);
	const restored = await cli(["restore", latest.revision, "--confirm=" + ids.join(",")]);
	assert.equal(restored.status, "restored");
	assert.deepEqual(restored.restored, ids);
	assert.equal(existsSync(current("added.txt")), false);
	assert.equal(existsSync(current("sibling.txt")), false);
	assert.equal((await cli(["disable", initial.pair, "--confirm"], 82)).status, "conflict");
	await action("Refresh preview");
	await browser.until('document.querySelector("#picker").textContent.includes("No file changes remain to restore.")');
	await action("Disable checkpoints…");
	assert.equal(existsSync(previous), true);
	await action("Confirm deactivation");
	await title("Checkpoints disabled");
	assert.equal((await cli(["review"])).enabled, false);
	assert.equal(existsSync(previous), false);
	assert.equal(contents("seed.txt"), "before\n");
	assert.equal(readFileSync(original, "utf8"), "human\n");
	assert.equal(existsSync(join(project, "added.txt")), false);
	assert.equal(existsSync(join(project, "sibling.txt")), false);
	assert.equal(calls, edits.length + 1);
	await browser.close();
	gui.child.kill("SIGTERM");
	await gui.done;
});
