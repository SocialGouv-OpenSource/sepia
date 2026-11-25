import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readlinkSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { request } from "node:http";
import { describe, it } from "node:test";
import { ThreadChild } from "../../gui/child.ts";
import type { RecordData } from "../../gui/dialogs.ts";
import { PAGE } from "../../gui/server.ts";
import { LAUNCHER_CARRIES_THE_PACKAGE, piStart } from "../pi-under-test.ts";
import { pathBehindTheDecoy } from "./harness.ts";
import { carriedFixture, dialogs, waitFor } from "./gui-standalone.ts";

const ONLY_CARRIED = LAUNCHER_CARRIES_THE_PACKAGE ? false : "the checkout launcher has no carrier-owned GUI";

describe("the carried GUI server and its independently verified children", { skip: ONLY_CARRIED, timeout: 180_000 }, () => {
	it("refuses system GUI and malformed options before extracting any store", () => {
		const f = carriedFixture();
		for (const args of [["--pi=system", "self", "gui"], ["--pi=system-untested", "self", "gui"], ["self", "gui", "--port", "65536"], ["self", "gui", "--bind", "0.0.0.0"]]) {
			const run = f.control(args); assert.equal(run.status, 2, run.stderr); assert.match(run.stderr, /gui/); assert.equal(existsSync(f.store), false);
		}
	});

	it("runs the carried server and two isolated children with hostile PATH, assets, idle GC and clean shutdown", async (t) => {
		const f = carriedFixture({ script: { lead: [{ echo: "Reply: " }, { echoSystem: "SYSTEM:" }] } }, true);
		writeFileSync(path.join(f.agent, "AGENTS.md"), "GUI shared agent instructions.\n");
		const decoys = path.join(f.root, "decoys"); mkdirSync(decoys);
		const mark = path.join(f.root, "decoy-starts");
		for (const name of ["node", "pi"]) writeFileSync(path.join(decoys, name), `#!/bin/sh\necho ${name} >> '${mark}'\nexit 97\n`, { mode: 0o700 });
		f.env.PATH = pathBehindTheDecoy(decoys);
		assert.equal(existsSync(f.store), false);
		const gui = await f.start();
		try {
			assert.equal(readlinkSync(`/proc/${gui.child.pid}/exe`), path.join(f.store, "node"));
			const argv = readFileSync(`/proc/${gui.child.pid}/cmdline`, "utf8").split("\0");
			assert.equal(argv[1], path.join(f.pkg, "gui/server.ts"));
			assert.deepEqual(f.observed(), []);
			assert.equal(f.control(["self", "gc"]).status, 1); assert.equal(existsSync(f.store), true);
			// Every file of the page, its modules each by the path the others import it at.
			assert.ok(PAGE.has("/dom.js") && PAGE.has("/extensions/shared/visible.ts"), [...PAGE.keys()].join(", "));
			for (const route of PAGE.keys()) {
				const response = await fetch(gui.origin + route); assert.equal(response.status, 200, route);
				const source = await response.text(); assert.ok(source.length > 0);
				if (route.endsWith("visible.ts")) {
					const module = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
					assert.equal(module.printable("A\u{e0001}\u{e0100}\u061c\u2028😀"), "A\\u{e0001}\\u{e0100}\\u061c\\u2028😀");
				}
			}
			for (const route of ["/pkg/package.json", "/MANIFEST.json", "/extensions/permissions/index.ts"]) assert.equal((await fetch(gui.origin + route)).status, 404);
			assert.equal((await gui.post("new")).status, 403);
			// node's fetch sends the Host of the address whatever it is given: a forged Host goes by http.request.
			for (const headers of [{ Origin: "https://unrelated.invalid" }, { Host: "rebind.invalid" }, { "Sec-Fetch-Site": "cross-site" }] as Record<string, string>[]) {
				const status = await new Promise<number>((resolve, reject) => {
					const sent = request(`${gui.origin}/api/new`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json", ...headers } }, (answer) => { answer.resume(); answer.on("end", () => resolve(answer.statusCode!)); });
					sent.on("error", reject); sent.end("{}");
				});
				assert.equal(status, 403, JSON.stringify(headers));
			}
			assert.deepEqual(f.observed(), []);
			const portHex = Number(new URL(gui.origin).port).toString(16).toUpperCase().padStart(4, "0");
			assert.match(readFileSync(`/proc/${gui.child.pid}/net/tcp`, "utf8"), new RegExp(`0100007F:${portHex}\\s+00000000:0000\\s+0A`));
			const began = performance.now(); const first = await gui.newThread();
			t.diagnostic(`fresh server ${gui.startupMs.toFixed(0)} ms; verified thread ${(performance.now() - began).toFixed(0)} ms`);
			const stream = await gui.events(first);
			try {
				await gui.command(first, { type: "prompt", message: "first conversation" }); await stream.until((record) => record.type === "message_end" && JSON.stringify(record.message).includes("Reply: first conversation"));
				await stream.until((record) => record.type === "agent_settled");
				await gui.command(first, { type: "prompt", message: "instructions" });
				const system = JSON.stringify((await stream.until((record) => record.type === "message_end" && (record.message as RecordData)?.role === "assistant" && JSON.stringify(record.message).includes("SYSTEM:"))).message);
				assert.match(system, /GUI shared agent instructions/);
				assert.equal(system.split("This pi installation is configured by sepia").length - 1, 1);
			} finally { await stream.close(); }
			const second = await gui.newThread(); assert.notEqual(first, second);
			assert.deepEqual((await gui.command(second, { type: "get_messages" })).messages, []);
			const rows = f.observed(); assert.equal(rows.length, 2); assert.notEqual(rows[0].pid, rows[1].pid);
			for (const row of rows) {
				assert.equal(row.exec, path.join(f.store, "node"));
				const args = row.args as string[]; assert.equal(args[1], path.join(f.pkg, "bin/pi-store"));
				assert.deepEqual(args.filter((word, i) => args[i - 1] === "-e"), [f.pkg]);
				assert.equal(row.cwd, f.sandbox.project); assert.equal(row.agent, f.agent);
				assert.equal(row.offline, "1"); assert.equal(row.team, null); assert.equal(row.bash, null); assert.equal(row.cache, "0"); assert.equal(row.nodeCache, "1");
				assert.ok(args.includes("--no-mcp")); assert.ok(!args.includes("--permission-mode")); assert.ok(!args.includes("--no-session"));
				// A thread's session is saved in the server's own folder of the agent directory, a file of it each.
				const sessions = args[args.indexOf("--session-dir") + 1];
				assert.equal(path.dirname(sessions), path.join(String(row.agent), "sepia", "gui-sessions"));
				assert.equal(path.dirname(args[args.indexOf("--session") + 1]), sessions);
			}
			assert.equal(existsSync(mark), false);
			assert.equal((await gui.api("end", { thread: second })).status, 200);
			assert.deepEqual(await gui.stop("SIGINT"), { code: 130, signal: null });
			for (const row of rows) assert.throws(() => process.kill(Number(row.pid), 0), { code: "ESRCH" });
			const again = await f.start(); t.diagnostic(`extracted server ${again.startupMs.toFixed(0)} ms`);
			assert.deepEqual(await again.stop(), { code: 143, signal: null });
			assert.equal(f.control(["self", "gc"]).status, 0); assert.equal(existsSync(f.store), false);
		} finally { await gui.stop(); await f.cleanup(); }
	});

	it("runs the carried server and a thread from a data root reached through a link", async () => {
		const f = carriedFixture(undefined, false, true);
		const gui = await f.start();
		try {
			assert.equal(readFileSync(`/proc/${gui.child.pid}/cmdline`, "utf8").split("\0")[1], path.join(f.pkg, "gui/server.ts"));
			const thread = await gui.newThread();
			assert.deepEqual((await gui.command(thread, { type: "get_messages" })).messages, []);
			assert.deepEqual(await gui.stop(), { code: 143, signal: null });
			assert.equal(f.control(["self", "gc"]).status, 0); assert.equal(existsSync(f.store), false);
		} finally { await gui.stop(); await f.cleanup(); }
	});

	it("keeps real consent across reconnect and allows one write while refusing the next", async () => {
		const f = carriedFixture({ script: { lead: [{ tool: "bash", args: { command: "touch allowed.txt" } }, { tool: "bash", args: { command: "touch refused.txt" } }, { text: "done" }] } });
		const gui = await f.start();
		try {
			const thread = await gui.newThread(); const stream = await gui.events(thread);
			assert.equal(f.observed()[0].agent, f.agent);
			await gui.command(thread, { type: "prompt", message: "go" });
			const first = dialogs(await stream.until((r) => dialogs(r).length > 0))[0];
			const forged = { thread, response: { type: "extension_ui_response", id: first.id, value: "Autoriser une fois" } };
			assert.equal((await gui.post("answer", forged)).status, 403);
			assert.equal((await gui.api("answer", forged, { Origin: "https://unrelated.invalid" })).status, 403);
			assert.equal(existsSync(path.join(f.sandbox.project, "allowed.txt")), false); await stream.close();
			const reconnect = await gui.events(thread);
			try {
				assert.deepEqual(dialogs(await reconnect.until((r) => r.type === "snapshot")), [first]);
				const answer = (q: RecordData, value: string) => gui.api("answer", { thread, response: { type: "extension_ui_response", id: q.id, value } });
				assert.equal((await answer(first, "Autoriser une fois")).status, 200);
				const second = dialogs(await reconnect.until((r) => dialogs(r).some((q) => q.id !== first.id)))[0];
				assert.equal(existsSync(path.join(f.sandbox.project, "allowed.txt")), true);
				assert.equal((await answer(second, "Refuser")).status, 200); await reconnect.until((r) => r.type === "agent_settled");
				assert.equal(existsSync(path.join(f.sandbox.project, "refused.txt")), false); assert.equal((await answer(first, "Autoriser une fois")).status, 409);
			} finally { await reconnect.close(); }
		} finally { await gui.stop(); await f.cleanup(); }
	});

	it("honors plan configuration and changes mode only through the package question", async () => {
		const f = carriedFixture({ permissions: { defaultMode: "plan" }, script: { lead: [{ tool: "bash", args: { command: "touch planned.txt" } }, { text: "done" }] } });
		const gui = await f.start();
		try {
			const thread = await gui.newThread(); const stream = await gui.events(thread);
			try {
				assert.match(JSON.stringify(await stream.until((r) => r.type === "snapshot")), /⏸ plan/);
				for (const command of [{ type: "bash", command: "touch planned.txt" }, { type: "prompt", message: "/mode acceptEdits" }, { type: "prompt", message: "/permissions acceptEdits" }, { type: "prompt", message: "/reload" }]) assert.equal((await gui.api("command", { thread, command })).status, 403);
				await gui.command(thread, { type: "prompt", message: "go" }); await stream.until((r) => r.type === "agent_settled" || dialogs(r).length > 0);
				assert.equal(existsSync(path.join(f.sandbox.project, "planned.txt")), false); assert.ok(!stream.records.some((r) => dialogs(r).length));
				const change = gui.command(thread, { type: "prompt", message: "/permissions" });
				const question = dialogs(await stream.until((r) => dialogs(r).length > 0))[0];
				const value = (question.options as string[]).find((text) => text.startsWith("acceptEdits ")); assert.ok(value);
				assert.equal((await gui.api("answer", { thread, response: { type: "extension_ui_response", id: question.id, value } })).status, 200); await change;
			} finally { await stream.close(); }
		} finally { await gui.stop(); await f.cleanup(); }
	});

	it("keeps an independently locked child after abrupt server death", async () => {
		const f = carriedFixture(); const gui = await f.start();
		let pid = 0;
		try {
			await gui.newThread(); pid = Number(f.observed()[0].pid); process.kill(pid, "SIGSTOP");
			assert.deepEqual(await gui.stop("SIGKILL"), { code: null, signal: "SIGKILL" });
			assert.equal(f.control(["self", "gc"]).status, 1); assert.equal(existsSync(f.store), true);
			process.kill(pid, "SIGKILL");
			await waitFor(() => { const run = f.control(["self", "gc"]); return run.status === 0 ? true : undefined; }, "child releases its independent hold");
			assert.equal(existsSync(f.store), false);
		} finally { if (pid) { try { process.kill(pid, "SIGCONT"); process.kill(pid, "SIGKILL"); } catch {} } await gui.stop(); await f.cleanup(); }
	});

	it("refuses changed stores at GUI startup and at each new thread", async () => {
		for (const kind of ["modified", "missing", "extra", "link"]) {
			const f = carriedFixture(); const gui = await f.start();
			try {
				const asset = path.join(f.pkg, "gui/page/app.js"); const folder = path.dirname(asset); chmodSync(folder, 0o755);
				if (kind === "modified") { chmodSync(asset, 0o644); writeFileSync(asset, "changed\n"); }
				if (kind === "missing" || kind === "link") { renameSync(asset, path.join(f.root, "saved-app.js")); if (kind === "link") symlinkSync(path.join(f.root, "saved-app.js"), asset); }
				if (kind === "extra") writeFileSync(path.join(folder, "unexpected.js"), "extra\n");
				// The thread's carrier refuses the store and ends: the cause is said on the server's console.
				const refused = await gui.api("new", { path: f.sandbox.project }); assert.equal(refused.status, 502); assert.match(await refused.text(), /Pi s’est arrêté : rien ne montre qu’il a chargé les permissions de ce paquet/);
				assert.deepEqual(await (await gui.api("threads")).json(), { threads: [] });
				await waitFor(() => gui.errors().includes("is not as this binary made it") || undefined, "the carrier's refusal on the server's console");
				await gui.stop();
				// The refusal says what is not started: the interface at `self gui`, pi for pi's words.
				const retry = f.control(["self", "gui"]); assert.equal(retry.status, 65, retry.stderr);
				assert.match(retry.stderr, /the local interface is not started/); assert.doesNotMatch(retry.stderr, /pi is not started/);
				const asPi = f.control(["--version"]); assert.equal(asPi.status, 65, asPi.stderr); assert.match(asPi.stderr, /; pi is not started/);
			} finally { await gui.stop(); await f.cleanup(); }
		}
	});

	it("requires restart after carrier replacement and leaves established threads alive", async () => {
		for (const replace of [false, true]) {
			const f = carriedFixture(); const launcher = path.join(f.root, "carrier with spaces"); copyFileSync(piStart().program, launcher); chmodSync(launcher, 0o755);
			const gui = await f.start(launcher);
			try {
				const thread = await gui.newThread(); renameSync(launcher, launcher + ".old");
				if (replace) { copyFileSync(piStart().program, launcher); chmodSync(launcher, 0o755); }
				const response = await gui.api("new", { path: f.sandbox.project }); assert.equal(response.status, 502); assert.match(await response.text(), /Redémarrez l’interface/);
				assert.deepEqual((await gui.command(thread, { type: "get_messages" })).messages, []);
			} finally { await gui.stop(); await f.cleanup(); }
		}
	});

	it("ends a real GUI child with 127 at host-triggered reload and invalidates pending consent", async () => {
		// This child integration uses host-side RPC and a test-owned command. Reload is never
		// added to production HTTP's allowlist. The command retains the real reload context.
		const f = carriedFixture(); const command = path.join(f.root, "reload.ts");
		writeFileSync(command, `export default function(pi) { pi.registerCommand('hold-reload-for-a-test', {description:'Controlled reload',handler:async(_,ctx)=>{ process.once('SIGUSR2',()=>{void ctx.reload();}); await ctx.ui.confirm('Pending consent','Continue?'); }}); }`);
		const records: RecordData[] = [];
		const diagnostics: string[] = [];
		const child = new ThreadChild({ cwd: f.sandbox.project, env: f.env, launch: (args) => piStart(["--pi=embedded", "--", ...args, "-e", command]), emit: (record) => records.push(record), log: (line) => diagnostics.push(line) });
		try {
			await child.trust(f.pkg);
			const peer = (child as unknown as { child: { stdin: { write(text: string): void }; pid: number } }).child;
			peer.stdin.write(JSON.stringify({ id: "host-reload", type: "prompt", message: "/hold-reload-for-a-test" }) + "\n");
			const question = await waitFor(() => child.dialogs.replay()[0], "reload fixture asks consent");
			// Removing the entry from the package manifest need not cause a jiti table miss.
			// The reload hold itself must end the process before pi can drop that extension.
			const manifest = path.join(f.pkg, "package.json");
			const pack = JSON.parse(readFileSync(manifest, "utf8")) as { pi: { extensions: string[] } };
			pack.pi.extensions = pack.pi.extensions.filter((entry) => !entry.includes("permissions"));
			chmodSync(manifest, 0o644); writeFileSync(manifest, JSON.stringify(pack));
			process.kill(peer.pid, "SIGUSR2");
			const exit = await waitFor(() => records.find((record) => record.type === "child_exit"), "reload ends GUI child");
			assert.equal(exit.code, 127); assert.equal(exit.signal, null); assert.deepEqual(child.dialogs.replay(), []);
			await child.stop();
			assert.match(diagnostics.join("\n"), /the store this process runs from is no longer what it verified/);
			assert.throws(() => child.dialogs.answer({ type: "extension_ui_response", id: question.id, confirmed: true }));
			await assert.rejects(child.command({ type: "prompt", message: "must not run" }));
		} finally { await child.stop(); await f.cleanup(); }
	});
});
