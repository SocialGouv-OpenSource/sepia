// An idle checkpoint records file effects, without author metadata. Establish
// who wrote each file from the synthetic model turns and the operator dialogs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { startBrowser } from "./browser.ts";

type Turn = {
	model: string;
	messages: { role: string; content: unknown; tool_call_id?: string }[];
	tools: { function: { name: string } }[];
};
type Call = { name: string; args: Record<string, string> };
const task = "Create the separate delegated file";
const shell = "printf 'shell change\\n' > /project/shell.txt && printf 'shell completed\\n'";

// Each success must come back as the tool result for the corresponding
// request, not simply as text somewhere in the inherited context.
function responseFor(step: number, turn: Turn): Call | string {
	const { model, messages, tools } = turn;
	const call = (name: string, args: Call["args"]) => {
		assert.ok(tools.some((tool) => tool.function.name === name));
		return { name, args };
	};
	const result = (id: string, match: RegExp) => {
		const last = messages.findLast((message) => message.role === "tool");
		assert.ok(last?.tool_call_id === id && match.test(JSON.stringify(last.content)));
	};
	switch (step) {
		case 1:
			assert.equal(model, "main");
			return call("bash", { command: shell });
		case 2:
			assert.equal(model, "main");
			result("writers_1", /shell completed/);
			return call("agent", { agent: "general", name: "peer", task, model: "delegate/writer" });
		case 3:
			assert.equal(model, "writer");
			assert.ok(JSON.stringify(messages.findLast((message) => message.role === "user")?.content).includes(task));
			return call("write", { path: "/project/agent.txt", content: "delegated change\n" });
		case 4:
			assert.equal(model, "writer");
			result("writers_3", /successfully wrote/i);
			return "Delegated write completed";
		case 5:
			assert.equal(model, "main");
			result("writers_2", /Delegated write completed/);
			return "Both writers completed";
		default:
			throw new Error("unexpected model turn");
	}
}

it("the strict GUI restores shell and delegated changes from one worker independently", { timeout: 240_000 }, async (t) => {
	const binary = process.env.SEPIA_TEST_PUBLIC_CARRIER;
	const cgroup = process.env.SEPIA_TEST_CGROUP;
	if (!binary || !cgroup) {
		t.skip("requires the immutable public carrier and an owned cgroup");
		return;
	}
	const root = mkdtempSync(join(tmpdir(), "sepia-checkpoint-writers-"));
	const data = join(root, "data/sepia");
	const project = join(root, "project");
	for (const dir of [project, join(data, "agent")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	writeFileSync(join(project, "shell.txt"), "initial value\n");
	const originalIntact = () => {
		assert.equal(readFileSync(join(project, "shell.txt"), "utf8"), "initial value\n");
		assert.equal(existsSync(join(project, "agent.txt")), false);
	};

	let turns = 0;
	let failedAt = 0;
	const provider = createServer((request, response) => {
		let body = "";
		request.setEncoding("utf8").on("data", (chunk: string) => {
			body += chunk;
			if (body.length > 4 << 20) request.destroy();
		});
		request.on("end", () => {
			const step = ++turns;
			try {
				const input: Turn = JSON.parse(body);
				const reply = responseFor(step, input);
				const delta = typeof reply === "string" ? { role: "assistant", content: reply } : {
					role: "assistant", tool_calls: [{
						index: 0, id: "writers_" + step, type: "function",
						function: { name: reply.name, arguments: JSON.stringify(reply.args) },
					}],
				};
				response.writeHead(200, { "content-type": "text/event-stream" });
				for (const [part, finish] of [[delta, null], [{}, typeof reply === "string" ? "stop" : "tool_calls"]]) {
					response.write("data: " + JSON.stringify({
						id: "local", object: "chat.completion.chunk", created: 1, model: input.model,
						choices: [{ index: 0, delta: part, finish_reason: finish }],
					}) + "\n\n");
				}
				response.end("data: [DONE]\n\n");
			} catch {
				failedAt ||= step;
				response.writeHead(400);
				response.end("Unexpected synthetic writer turn");
			}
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
		version: 1, cgroup, projects: [{ path: project, selection: ["shell.txt"] }], provider: { model, credential: "fixture" },
	}), { mode: 0o600 });
	// Separate synthetic providers ensure that access to the child model
	// requires explicit GUI consent as well as approval of the write.
	writeFileSync(join(data, "agent/models.json"), JSON.stringify({ providers: {
		delegate: { api: model.api, baseUrl: model.baseUrl, models: [{ ...model, provider: "delegate", id: "writer", name: "Writer" }] },
	} }), { mode: 0o600 });
	writeFileSync(join(data, "agent/auth.json"), JSON.stringify({
		fixture: { type: "api_key", key: "SYNTHETIC_LEAD" },
		delegate: { type: "api_key", key: "SYNTHETIC_PEER" },
	}), { mode: 0o600 });

	const gui = spawn(binary, ["self", "gui"], {
		cwd: project, stdio: ["ignore", "pipe", "pipe"], timeout: 220_000,
		env: { HOME: root, XDG_DATA_HOME: join(root, "data"), SEPIA_SANDBOX: "required", SEPIA_LANGUAGE: "en", PATH: "/no/ambient/programs" },
	});
	let out = "";
	gui.stdout.setEncoding("utf8").on("data", (chunk: string) => { out += chunk; });
	gui.stderr.resume();
	const closed = once(gui, "close");
	t.after(() => { if (gui.exitCode === null && gui.signalCode === null) gui.kill("SIGKILL"); });
	let url = "";
	for (let i = 0; i < 1200 && !url && gui.exitCode === null; i++) {
		url = out.match(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/)?.[0] ?? "";
		if (!url) await sleep(50);
	}
	assert.ok(url, "strict GUI did not start");
	const browser = await startBrowser(join(root, "browser"), "en");
	t.after(() => browser.close());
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
	await action("Confirm activation");
	await title("Checkpoints enabled");
	await action("Close");

	// Keep the session open across both effects. Each permission is given
	// only when the expected step has reached its own prompt.
	await click(".fgroup:not(.private) .ghead .gacts button:first-child");
	await browser.until('!document.querySelector("#message").disabled');
	await browser.evaluate('document.querySelector("#message").value = "Prepare two independent changes"; document.querySelector("#composer").requestSubmit(); true');
	const waitForTurn = async (expression: string, step: number) => {
		const deadline = Date.now() + 60_000;
		while (!(await browser.evaluate<boolean>(expression))) {
			assert.equal(failedAt, 0, "unexpected tool result on turn " + failedAt);
			assert.ok(Date.now() < deadline, "missing GUI event for writer turn " + step);
			await sleep(50);
		}
		assert.equal(turns, step);
	};
	const approve = async (step: number, name: string, prefix: string, choice: string) => {
		await waitForTurn('!document.querySelector("#question").hidden && document.querySelector("#question h3")?.textContent.includes(' + JSON.stringify(name) + ")", step);
		assert.ok(await browser.evaluate<boolean>('document.querySelector("#question h3").textContent.startsWith(' + JSON.stringify(prefix) + ")"));
		await click("#question button", choice);
	};
	await approve(1, "shell.txt", "Approval required", "Allow once");
	await approve(2, "delegate/writer", "Agent provider access", "Allow for this session");
	await approve(3, "agent.txt", "[peer]", "Allow once");
	await waitForTurn('document.querySelector("#messages").textContent.includes("Both writers completed")', 5);
	await click("#session-menu-label");
	await click("#end");
	await browser.until('document.querySelector("#session-actions-anchor").hidden');

	const slots = join(data, "sandbox-v1/slots");
	const ids = readdirSync(slots);
	assert.equal(ids.length, 1);
	const workspace = join(slots, ids[0]!, "control/workspace");
	const current = (file: string) => join(workspace, "current", file);
	const shellText = () => readFileSync(current("shell.txt"), "utf8");
	const agentText = () => readFileSync(current("agent.txt"), "utf8");
	assert.equal(readFileSync(join(workspace, "previous/shell.txt"), "utf8"), "initial value\n");
	assert.equal(existsSync(join(workspace, "previous/agent.txt")), false);
	assert.equal(shellText(), "shell change\n");
	assert.equal(agentText(), "delegated change\n");
	originalIntact();

	await menu();
	const preview = async (paths: string[]) => {
		await title("Workspace checkpoint");
		assert.equal(await browser.evaluate('document.querySelectorAll("#picker pre.diff").length'), paths.length);
		const names = await browser.evaluate<string[]>('[...document.querySelectorAll("#picker input[type=checkbox]")].map(b => b.getAttribute("aria-label")).sort()');
		assert.deepEqual(names, paths);
	};
	const select = async (path: string) => {
		await click('#picker input[type=checkbox][aria-label="' + path + '"]');
		await action("Restore selection…");
		await title("Restore this selection in the private workspace?");
		assert.equal(await browser.evaluate('document.querySelectorAll("#picker .task-change").length'), 1);
		assert.equal(await browser.evaluate('document.querySelector("#picker .task-change .diff").textContent'), path);
	};
	const confirm = async () => {
		await action("Confirm restoration");
		await title("Selection restored");
		originalIntact();
		await action("Refresh preview");
	};
	await preview(["agent.txt", "shell.txt"]);
	const diff = await browser.evaluate<string>('document.querySelector("#picker").textContent');
	assert.match(diff, /-shell change\n\+initial value/);
	assert.match(diff, /-delegated change/);
	await select("shell.txt");
	// Consent can take longer than the GUI folder activity debounce.
	const policyDirectory = () => statSync(join(data, "agent/sepia"), { bigint: true }).ctimeNs;
	const before = policyDirectory();
	await sleep(5500);
	assert.equal(policyDirectory(), before, "late folder activity invalidated the pending review");
	assert.equal(shellText(), "shell change\n");
	await confirm();
	assert.equal(shellText(), "initial value\n");
	assert.equal(agentText(), "delegated change\n");
	await preview(["agent.txt"]);
	await select("agent.txt");
	assert.equal(agentText(), "delegated change\n");
	await confirm();
	await browser.until('document.querySelector("#picker").textContent.includes("No file changes remain to restore.")');
	assert.equal(shellText(), "initial value\n");
	assert.equal(existsSync(current("agent.txt")), false);
	assert.equal(turns, 5);
	assert.equal(failedAt, 0);
	await browser.close();
	gui.kill("SIGTERM");
	await closed;
});
