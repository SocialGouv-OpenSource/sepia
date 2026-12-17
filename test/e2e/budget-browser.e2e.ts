// Real packaged strict GUI and its own client. Stop at thread creation, before
// the composer's first prompt, so both budget updates and polling must be free.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { startBrowser } from "./browser.ts";

it("strict Chromium reviews session limits, saves only on confirmation and invalidates a stale choice", { timeout: 60_000 }, async (t) => {
	const binary = process.env.SEPIA_TEST_PUBLIC_CARRIER;
	const cgroup = process.env.SEPIA_TEST_CGROUP;
	if (!binary || !cgroup) {
		t.skip("requires the immutable public carrier and an owned cgroup");
		return;
	}
	const root = mkdtempSync(join(tmpdir(), "sepia-budget-panel-"));
	const data = join(root, "data/sepia");
	const project = join(root, "project");
	for (const dir of [project, join(data, "agent/sepia")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	writeFileSync(join(project, "seed.txt"), "before\n");
	const defaults = (maxTokens: number) => {
		const file = join(data, "agent/sepia/provider-budget.json");
		writeFileSync(file + ".next", JSON.stringify({ version: 1, maxTokens, maxMicroUsd: 200_000 }), { mode: 0o600 });
		renameSync(file + ".next", file);
	};
	defaults(100_000);

	let calls = 0;
	const provider = createServer((request, response) => {
		calls++;
		request.resume();
		response.writeHead(400).end();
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
		contextWindow: 32_000, maxTokens: 256, cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1.25 },
	};
	writeFileSync(join(data, "sandbox.json"), JSON.stringify({
		version: 1, cgroup, projects: [{ path: project, selection: ["seed.txt"] }], provider: { model, credential: "fixture" },
	}), { mode: 0o600 });
	writeFileSync(join(data, "agent/auth.json"), JSON.stringify({
		fixture: { type: "api_key", key: "SYNTHETIC_BUDGET_FIXTURE" },
	}), { mode: 0o600 });

	const gui = spawn(binary, ["self", "gui"], {
		cwd: project, stdio: ["ignore", "pipe", "pipe"],
		env: { HOME: root, XDG_DATA_HOME: join(root, "data"), SEPIA_SANDBOX: "required", SEPIA_LANGUAGE: "en", PATH: "/no/ambient/programs" },
		timeout: 55_000,
	});
	let output = "";
	gui.stdout.setEncoding("utf8").on("data", (chunk: string) => { output += chunk; });
	gui.stderr.resume();
	const closed = once(gui, "close");
	t.after(() => { if (gui.exitCode === null && gui.signalCode === null) gui.kill("SIGKILL"); });
	let url = "";
	for (let i = 0; i < 400 && !url && gui.exitCode === null; i++) {
		url = output.match(/http:\/\/127\.0\.0\.1:\d+\/#[\w-]+/)?.[0] ?? "";
		if (!url) await sleep(50);
	}
	assert.ok(url, "strict GUI did not start");
	const browser = await startBrowser(join(root, "browser"), "en");
	t.after(() => browser.close());
	await browser.viewport(1440, 900);
	await browser.navigate(url);
	const element = (selector: string) => "document.querySelector(" + JSON.stringify(selector) + ")";
	const click = async (selector: string) => {
		const button = element(selector);
		await browser.until("!!" + button + "?.getClientRects().length && !" + button + ".disabled", 8_000);
		await browser.evaluate(button + ".click(); true");
	};
	const waitFor = (selector: string, text: string) =>
		browser.until(element("#budget-panel " + selector) + "?.textContent.includes(" + JSON.stringify(text) + ")", 8_000);
	const limits = () => browser.evaluate(`(async () => {
		const { api } = await import("/api.js");
		const { selectedThread } = await import("/threads.js");
		const { calls, limits } = await (await api("budget", { thread: selectedThread() })).json();
		return { calls, ...limits };
	})()`);

	await click(".fgroup:not(.private) .ghead .gacts button:first-child");
	await browser.until('!document.querySelector("#message").disabled', 8_000);
	assert.equal(await browser.evaluate('document.querySelector("#budget-panel").hidden'), true);
	assert.equal(await browser.evaluate(`(async () => {
		const { startThread, select } = await import("/threads.js");
		const { foldersNow } = await import("/panel.js");
		const [project] = foldersNow().folders;
		const made = await startThread({ folder: project.id }, AbortSignal.timeout(20_000));
		return select(made.id, made.name);
	})()`), true);
	if (!await browser.evaluate('document.querySelector("#rail-toggle").getAttribute("aria-pressed") === "true"')) await click("#rail-toggle");
	await waitFor("summary", "0 calls");
	await click("#budget-panel summary");
	await waitFor(".budget-view", "Next main model call");
	await waitFor(".budget-view", "0.064512 USD");
	assert.equal(await browser.evaluate('document.querySelector(".budget-alert").textContent'), "");
	const initial = { calls: 0, maxTokens: 100_000, maxMicroUsd: 200_000 };
	assert.deepEqual(await limits(), initial);

	await browser.evaluate(`document.querySelector(".budget-tokens").value = "60000";
		document.querySelector(".budget-cost").value = "0.010001"; true`);
	await click(".budget-review");
	await waitFor(".budget-decision", "0.010001 USD");
	await waitFor(".budget-decision", "These limits cannot be raised or removed");
	assert.deepEqual(await limits(), initial);
	await click(".budget-cancel");
	assert.deepEqual(await limits(), initial);
	await click(".budget-review");
	await click(".budget-confirm");
	await waitFor(".budget-status", "Limits saved for this session.");
	await waitFor('.budget-alert[role="status"]', "Cost · Not enough for the next full reservation.");
	assert.equal(await browser.evaluate('document.querySelector(".budget-tokens").value + document.querySelector(".budget-cost").value'), "");
	assert.deepEqual(await limits(), { calls: 0, maxTokens: 60_000, maxMicroUsd: 10_001 });

	// The host lowers its ceiling during review. A live poll must revoke the
	// pending decision, preserve the tighter local cost cap and announce exhaustion.
	await browser.evaluate('document.querySelector(".budget-tokens").value = "50000"; true');
	await click(".budget-review");
	await waitFor(".budget-confirm", "Confirm limits");
	defaults(0);
	await waitFor(".budget-alert", "Tokens · Budget exhausted.");
	await waitFor(".budget-status", "The budget changed. Review the current limits again.");
	assert.equal(await browser.evaluate('document.querySelector(".budget-confirm") === null'), true);
	assert.deepEqual(await limits(), { calls: 0, maxTokens: 0, maxMicroUsd: 10_001 });

	await click("#session-menu-label");
	await click("#end");
	await browser.until('document.querySelector("#budget-panel").hidden', 8_000);
	await browser.close();
	gui.kill("SIGTERM");
	await closed;
	assert.equal(calls, 0);
});
