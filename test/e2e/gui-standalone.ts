/** The carried GUI, started through piStart and opened through its printed one-time code. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { setTimeout } from "node:timers/promises";
import { packageUnderTest, piStart } from "../pi-under-test.ts";
import { createSandbox, FAKE_PROVIDER, type SandboxOptions } from "./harness.ts";
import type { RecordData } from "../../gui/dialogs.ts";

export async function waitFor<T>(read: () => T | undefined, message: string, timeout = 60_000): Promise<T> {
	const deadline = Date.now() + timeout;
	while (Date.now() < deadline) { const value = read(); if (value !== undefined) return value; await setTimeout(20); }
	throw new Error(message);
}

/** `linkedData`: the data root is a link to a folder beside it, as a home or an XDG_DATA_HOME reached through a link is. */
export function carriedFixture(options: SandboxOptions = { script: { lead: [{ echo: "Reply: " }] } }, sharedAgent = false, linkedData = false) {
	const sandbox = createSandbox(options);
	const root = path.dirname(sandbox.project);
	const data = path.join(root, "data");
	if (linkedData) { mkdirSync(path.join(root, "data-behind-a-link")); symlinkSync(path.join(root, "data-behind-a-link"), data); }
	const agent = sharedAgent ? path.join(data, "sepia", "agent") : sandbox.agentDir;
	mkdirSync(path.join(agent, "sepia"), { recursive: true });
	writeFileSync(path.join(agent, "sepia/permissions.json"), JSON.stringify(options.permissions ?? {}));
	const observations = path.join(root, "observations.jsonl");
	const extension = path.join(root, "observe.ts");
	// The script path is host configuration inside this test-owned extension. Production
	// still clears every inherited SEPIA_* variable before creating a lead.
	writeFileSync(extension, `import { appendFileSync } from 'node:fs';
import fake from ${JSON.stringify(FAKE_PROVIDER)};
export default function(pi) {
  fake(pi, ${JSON.stringify(path.join(root, "script.json"))});
  pi.on('session_start', async (_event, ctx) => {
    await ctx.modelRegistry.refresh({ allowNetwork: false });
    const model = ctx.modelRegistry.find('fake', 'main');
    if (!model || !(await pi.setModel(model))) throw new Error('Could not select fake/main in the carried GUI fixture');
  });
  appendFileSync(${JSON.stringify(observations)}, JSON.stringify({pid:process.pid,exec:process.execPath,args:process.argv,cwd:process.cwd(),offline:process.env.PI_OFFLINE,team:process.env.SEPIA_AGENT_NAME??null,cache:process.env.JITI_FS_CACHE,nodeCache:process.env.NODE_DISABLE_COMPILE_CACHE,bash:process.env.BASH_ENV??null,agent:process.env.PI_CODING_AGENT_DIR})+'\\n');
}
`);
	writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ extensions: [extension], defaultProvider: "fake", defaultModel: "main", enableInstallTelemetry: false }));
	// These carried-session assertions use French dialog choices and console diagnostics.
	const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: root, TMPDIR: process.env.TMPDIR, LANG: "C.UTF-8", SEPIA_LANGUAGE: "fr", PI_OFFLINE: "1", XDG_DATA_HOME: data, SEPIA_AGENT_NAME: "inherited-team", SEPIA_ONLINE: "1", BASH_ENV: "$(false)", ...(sharedAgent ? {} : { PI_CODING_AGENT_DIR: agent }) };
	const pkg = packageUnderTest(env);
	const store = path.dirname(pkg);
	const observed = () => existsSync(observations) ? readFileSync(observations, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as RecordData) : [];
	const ownPids = new Set<number>();
	function control(args: string[]) {
		const invocation = piStart(args);
		return spawnSync(invocation.program, invocation.args, { cwd: sandbox.project, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000, killSignal: "SIGKILL" });
	}
	async function start(launcher = piStart().program) {
		const invocation = piStart(["self", "gui", "--port", "0"]);
		const began = performance.now();
		const child = spawn(launcher, invocation.args, { cwd: sandbox.project, env, stdio: ["ignore", "pipe", "pipe"] });
		let output = "", errors = "";
		child.stdout.on("data", (part) => { output += String(part); }); child.stderr.on("data", (part) => { errors += String(part); });
		const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
		let failure: Error | undefined;
		child.on("error", (error) => { failure = error; });
		let closed: { code: number | null; signal: NodeJS.Signals | null } | undefined; void ended.then((result) => { closed = result; });
		try {
			const url = await waitFor(() => { if (failure || closed) throw new Error(`GUI startup ${JSON.stringify(closed)}: ${failure?.message ?? errors}`); return output.match(/http:\/\/127\.0\.0\.1:\d+\/#[-\w]+/)?.[0]; }, "GUI prints no bootstrap URL");
			const startupMs = performance.now() - began;
			const origin = new URL(url).origin;
			const bootstrap = new URL(url).hash.slice(1);
			const post = (route: string, data: unknown = {}, headers: Record<string, string> = {}) => fetch(`${origin}/api/${route}`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...headers }, body: JSON.stringify(data), signal: AbortSignal.timeout(60_000) });
			assert.equal((await post("new", {}, { "X-Sepia-Key": bootstrap })).status, 403);
			const exchange = await post("key", { code: bootstrap }); assert.equal(exchange.status, 200);
			const { key } = await exchange.json() as { key: string }; assert.notEqual(key, bootstrap);
			assert.equal((await post("key", { code: bootstrap })).status, 403);
			const api = (route: string, data: unknown = {}, headers: Record<string, string> = {}) => post(route, data, { "X-Sepia-Key": key, ...headers });
			async function newThread() { const response = await api("new", { path: sandbox.project }); const body = await response.json() as RecordData; assert.equal(response.status, 201, JSON.stringify(body)); for (const observation of observed()) ownPids.add(Number(observation.pid)); return String(body.id); }
			async function command(thread: string, command: RecordData) { const response = await api("command", { thread, command }); const body = await response.json() as RecordData; assert.equal(response.status, 200, JSON.stringify(body)); return body.data as RecordData; }
			async function events(thread: string) {
				const response = await api("events", { thread }); assert.equal(response.status, 200);
				const reader = response.body!.getReader();
				const records: RecordData[] = []; let buffer = ""; const decoder = new TextDecoder(); let ending = false;
				const reading = (async () => { try { for (;;) { const chunk = await reader.read(); if (chunk.done) return; buffer += decoder.decode(chunk.value, { stream: true }); let i; while ((i = buffer.indexOf("\n")) >= 0) { records.push(JSON.parse(buffer.slice(0, i))); buffer = buffer.slice(i + 1); } } } catch (error) { if (!ending) throw error; } })();
				return { records, until: (predicate: (record: RecordData) => boolean) => waitFor(() => records.find(predicate), "No expected GUI event"), async close() { ending = true; await reader.cancel(); await reading; } };
			}
			async function stop(signal: NodeJS.Signals = "SIGTERM") { if (!closed) child.kill(signal); return ended; }
			return { child, origin, key, api, post, newThread, command, events, stop, ended, startupMs, output: () => output, errors: () => errors };
		} catch (error) { child.kill("SIGKILL"); await ended; throw error; }
	}
	async function cleanup() {
		for (const row of observed()) ownPids.add(Number(row.pid));
		for (const pid of ownPids) { try { process.kill(pid, "SIGCONT"); process.kill(pid, "SIGKILL"); } catch {} }
	}
	return { root, data, agent, env, pkg, store, sandbox, observed, start, control, cleanup };
}

export type CarriedGui = Awaited<ReturnType<ReturnType<typeof carriedFixture>["start"]>>;
export function dialogs(record: RecordData): RecordData[] { return (record.type === "snapshot" || record.type === "dialogs") ? record.dialogs as RecordData[] : []; }
