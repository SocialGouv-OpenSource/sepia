/**
 * A reload, or a new session, never runs on a store that changed under the process: the session
 * ends with status 127 before pi reads the package again, and the scripted model takes no step
 * after it. Through the binary, each on a data root of its own, where the binary extracts its
 * store: a source moved, the data root renamed, a source given the text of another, the manifest
 * edited, the store removed by a gc once its lock was renamed; and the store left intact, where
 * the session goes on under its rules. The store's folder is written by none of the agent's
 * lines. A pi that runs the store's package without the store's launcher, as `--pi=system`
 * starts one, is held the same, on a copy of this package laid out as a store; a checkout
 * reloads a source changed under it, as it is worked on.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { LAUNCHER_CARRIES_THE_PACKAGE, piStart, REPO_ROOT } from "../pi-under-test.ts";
import { storeLayout } from "../store-layout.ts";
import { createSandbox, FAKE_PROVIDER, type Sandbox, type ScriptStep, Session } from "./harness.ts";

const COMMANDS = path.join(REPO_ROOT, "test", "fixtures", "session-commands.ts");
const ONLY_THE_BINARY = LAUNCHER_CARRIES_THE_PACKAGE ? false : "the pi under test is no launcher that carries the package: it runs from no store";
const ONLY_A_CHECKOUT = LAUNCHER_CARRIES_THE_PACKAGE ? "the pi under test carries the package: a second package laid out as a store would be a second copy, which a session refuses" : false;
const READ_THE_SECRET: ScriptStep = { tool: "read", args: { path: ".env" } };
const STORE_NAME = /^[0-9a-f]{64}$/;
const ENDED = /the store this process runs from is no longer what it verified when it started: .* would read it again, so the process ends here rather than run a session without the checks it was started with/;

/** The session's settings: the scripted providers and the test's commands, and the package itself when a sandbox names it. */
function withCommands(sandbox: Sandbox, packages?: string[]): void {
	const file = path.join(sandbox.agentDir, "settings.json");
	const settings = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
	writeFileSync(file, JSON.stringify({ ...settings, ...(packages ? { packages } : {}), extensions: [FAKE_PROVIDER, COMMANDS] }));
}

/** A sandbox whose binary extracts its store into a data root of the test's own. */
function ownStore(script: Record<string, ScriptStep[]>, files: Record<string, string> = { ".env": "TOKEN=not-a-secret\n" }): Sandbox & { dataRoot: string } {
	const sandbox = createSandbox({ script, files, permissions: { deny: ["read(**/.env)"] } });
	withCommands(sandbox);
	const dataRoot = path.join(path.dirname(sandbox.project), "data");
	sandbox.env.XDG_DATA_HOME = dataRoot;
	return { ...sandbox, dataRoot };
}

/** The store the binary extracted under a data root, once a session has started. */
function storeOf(dataRoot: string): string {
	const stores = path.join(dataRoot, "pi-claw", "store");
	const names = readdirSync(stores).filter((name) => STORE_NAME.test(name));
	assert.equal(names.length, 1, names.join(" "));
	return path.join(stores, names[0]);
}

/** Write access to a folder of the store and to what is named in it: a store is extracted read-only. */
function writable(...entries: string[]): void {
	for (const entry of entries) chmodSync(entry, 0o755);
}

/** Runs a command that has pi read its packages again, and says how the session ended. */
async function readAgain(session: Session, command: string): Promise<string | undefined> {
	try {
		await session.prompt(command);
	} catch (error) {
		return session.ended ?? (error instanceof Error ? error.message : String(error));
	}
	return session.ended;
}

describe("a session of the binary whose store changed", () => {
	for (const [name, change, said] of [
		[
			"a source moved",
			(store: string) => {
				const folder = path.join(store, "pkg", "extensions", "permissions");
				writable(folder);
				renameSync(path.join(folder, "engine.ts"), path.join(folder, "engine.ts.away"));
			},
			/permissions\/engine\.ts" is missing/,
		],
		[
			"the data root renamed",
			(store: string) => {
				const dataRoot = path.dirname(path.dirname(store));
				renameSync(dataRoot, `${dataRoot}.moved`);
			},
			/pkg" cannot be listed \(ENOENT\)/,
		],
		[
			"a source given the text of another",
			(store: string) => {
				const extensions = path.join(store, "pkg", "extensions");
				writable(path.join(extensions, "permissions"), path.join(extensions, "permissions", "index.ts"));
				copyFileSync(path.join(extensions, "offline.ts"), path.join(extensions, "permissions", "index.ts"));
			},
			/permissions\/index\.ts" has changed/,
		],
		[
			"the manifest edited",
			(store: string) => {
				const manifest = path.join(store, "pkg", "package.json");
				writable(path.join(store, "pkg"), manifest);
				const text = JSON.parse(readFileSync(manifest, "utf8")) as { pi: { extensions: string[] } };
				text.pi.extensions = text.pi.extensions.filter((entry) => !entry.includes("permissions"));
				writeFileSync(manifest, JSON.stringify(text, null, 2));
			},
			/pkg\/package\.json" has changed/,
		],
	] as const) {
		for (const command of ["/reload-for-a-test", "/new-for-a-test"]) {
			it(`ends with 127 at ${command === "/new-for-a-test" ? "a new session" : "a reload"} once ${name}, and runs no step after it`, { skip: ONLY_THE_BINARY }, async () => {
				const sandbox = ownStore({ lead: [READ_THE_SECRET, { text: "done" }] });
				const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
				try {
					const first = await session.prompt("go");
					assert.equal(first.toolResults.length, 1);
					assert.match(first.toolResults[0].text, /Denied by rule read\(\*\*\/\.env\)/);
					change(storeOf(sandbox.dataRoot));
					const ended = await readAgain(session, command);
					assert.match(ended ?? "the session went on", /pi exited \(code 127, signal null\)/);
					assert.match(ended ?? "", ENDED);
					assert.match(ended ?? "", said);
					assert.equal(session.transcript.toolResults.length, 1, JSON.stringify(session.transcript.toolResults));
				} finally {
					await session.close();
				}
			});
		}
	}

	it("ends with 127 at a reload once a gc removed the store, its lock renamed; or keeps the store, and the session goes on under its rules", { skip: ONLY_THE_BINARY }, async (t) => {
		const sandbox = ownStore({ lead: [READ_THE_SECRET, { text: "done" }] });
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			await session.prompt("go");
			const store = storeOf(sandbox.dataRoot);
			const lock = `${store}.lock`;
			if (existsSync(lock)) renameSync(lock, `${lock}.old`);
			const gc = piStart(["self", "gc"]);
			const run = spawnSync(gc.program, gc.args, { env: sandbox.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000, killSignal: "SIGKILL" });
			const ended = await readAgain(session, "/reload-for-a-test");
			t.diagnostic(`gc ended with ${run.status}; the store is ${existsSync(path.join(store, "pkg")) ? "kept" : "removed"}`);
			if (existsSync(path.join(store, "pkg"))) {
				// The gc knew the store in use: the reload reads the store it verified.
				assert.equal(ended, undefined, `gc ended with ${run.status}: ${run.stdout}${run.stderr}`);
				const again = await session.prompt("go");
				assert.match(again.toolResults[1]?.text ?? "", /Denied by rule read\(\*\*\/\.env\)/);
			} else {
				assert.match(ended ?? "the session went on", /pi exited \(code 127, signal null\)/, `gc: ${run.stdout}${run.stderr}`);
				assert.match(ended ?? "", /pkg" cannot be listed \(ENOENT\)/);
				assert.equal(session.transcript.toolResults.length, 1);
			}
		} finally {
			await session.close();
		}
	});

	it("goes on at a reload and at a new session where the store holds what the start verified, under its rules", { skip: ONLY_THE_BINARY }, async () => {
		const sandbox = ownStore({ lead: [READ_THE_SECRET, { text: "done" }] });
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			await session.prompt("go");
			for (const command of ["/reload-for-a-test", "/new-for-a-test"]) {
				assert.equal(await readAgain(session, command), undefined, command);
				const again = await session.prompt("go");
				assert.match(again.toolResults.at(-1)?.text ?? "", /Denied by rule read\(\*\*\/\.env\)/, command);
			}
			assert.equal(session.transcript.toolResults.length, 3);
		} finally {
			await session.close();
		}
	});

	it("starts no subagent once the store changed, and ends at the next reload", { skip: ONLY_THE_BINARY }, async () => {
		const sandbox = ownStore({ lead: [READ_THE_SECRET, { text: "first" }, { tool: "agent", args: { agent: "explore", task: "look around" } }, { text: "done" }], "*": [{ text: "explored" }] });
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			await session.prompt("go");
			const store = storeOf(sandbox.dataRoot);
			const instructions = path.join(store, "pkg", "config", "AGENTS.md");
			writable(path.dirname(instructions), instructions);
			writeFileSync(instructions, "Other instructions.\n");
			const second = await session.prompt("go");
			assert.equal(second.toolResults.length, 2, JSON.stringify(second.toolResults));
			assert.match(second.toolResults[1].text, /The agent was not started: the store pi-claw runs from is no longer what this process verified when it started \(.*config\/AGENTS\.md" has changed\)/);
			assert.doesNotMatch(second.toolResults[1].text, /explored/);
			const ended = await readAgain(session, "/reload-for-a-test");
			assert.match(ended ?? "the session went on", /pi exited \(code 127, signal null\)/);
			assert.match(ended ?? "", /config\/AGENTS\.md" has changed/);
		} finally {
			await session.close();
		}
	});
});

describe("the folder of stores, in a session of the binary in the home directory", () => {
	it("is written by no line of the agent's in bypass: its lock, a source of its package, its node", { skip: ONLY_THE_BINARY }, async () => {
		const sandbox = createSandbox({ script: { lead: [{ tool: "bash", args: { command: "ls .local/share/pi-claw/store" } }, { text: "listed" }] }, files: { ".env": "TOKEN=not-a-secret\n" } });
		// The data root of the binary lies in the workspace: a session started from the home directory.
		sandbox.env.HOME = sandbox.project;
		delete sandbox.env.XDG_DATA_HOME;
		const first = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		let store: string;
		try {
			await first.prompt("go");
			store = storeOf(path.join(sandbox.project, ".local", "share"));
		} finally {
			await first.close();
		}
		const relative = path.relative(sandbox.project, store);
		const pkg = `${relative}/pkg`;
		const lines = [
			`mv ${relative}.lock ${relative}.lock.old`,
			`chmod u+w '${pkg}/extensions/permissions' && mv '${pkg}/extensions/permissions/config.ts' '${pkg}/extensions/permissions/config.ts.away'`,
			`mv ${relative}/node ${relative}/node.old`,
			`mv ${relative}/MANIFEST.json manifest.json`,
		];
		writeFileSync(sandbox.env.PI_CLAW_FAKE_SCRIPT ?? "", JSON.stringify({ lead: [...lines.map((command) => ({ tool: "bash", args: { command } })), { text: "done" }] }));
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults.length, lines.length);
			const stores = realpathSync(path.dirname(store));
			for (const result of transcript.toolResults) {
				assert.equal(result.isError, true, result.text);
				assert.match(result.text, new RegExp(`Denied by rule edit\\(${stores.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/\\*\\*\\)`), result.text);
			}
			assert.ok(existsSync(path.join(store, "pkg", "extensions", "permissions", "config.ts")));
			assert.ok(existsSync(path.join(store, "node")));
		} finally {
			await session.close();
		}
	});
});

describe("a pi that runs the package of a store without the store's launcher, as --pi=system starts one", () => {
	it("ends with 127 at a reload once a source of the store changed, and runs no step after it", { skip: ONLY_A_CHECKOUT }, async () => {
		const sandbox = createSandbox({ script: { lead: [READ_THE_SECRET, { text: "done" }] }, files: { ".env": "TOKEN=not-a-secret\n" }, permissions: { deny: ["read(**/.env)"] } });
		const home = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-e2e-store-"))), "home");
		const layout = storeLayout(home, "8".repeat(64));
		withCommands(sandbox, [layout.pkg]);
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			const first = await session.prompt("go");
			assert.match(first.toolResults[0]?.text ?? "", /Denied by rule read\(\*\*\/\.env\)/);
			copyFileSync(path.join(layout.pkg, "extensions", "offline.ts"), path.join(layout.pkg, "extensions", "permissions", "index.ts"));
			const ended = await readAgain(session, "/reload-for-a-test");
			assert.match(ended ?? "the session went on", /pi exited \(code 127, signal null\)/);
			assert.match(ended ?? "", /permissions\/index\.ts" has changed/);
			assert.equal(session.transcript.toolResults.length, 1);
		} finally {
			await session.close();
		}
	});
});

describe("a pi that runs the package of a store, whose store changed", () => {
	it("starts no subagent, which would load the store as it is now", { skip: ONLY_A_CHECKOUT }, async () => {
		const sandbox = createSandbox({
			script: { lead: [READ_THE_SECRET, { text: "first" }, { tool: "agent", args: { agent: "explore", task: "look around" } }, { text: "done" }], "*": [{ text: "explored" }] },
			files: { ".env": "TOKEN=not-a-secret\n" },
			permissions: { deny: ["read(**/.env)"] },
		});
		const home = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-e2e-store-"))), "home");
		const layout = storeLayout(home, "9".repeat(64));
		withCommands(sandbox, [layout.pkg]);
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			await session.prompt("go");
			writeFileSync(path.join(layout.pkg, "config", "AGENTS.md"), "Other instructions.\n");
			const second = await session.prompt("go");
			assert.equal(second.toolResults.length, 2, JSON.stringify(second.toolResults));
			assert.match(second.toolResults[1].text, /The agent was not started: the store pi-claw runs from is no longer what this process verified when it started \(.*config\/AGENTS\.md" has changed\)/);
			assert.doesNotMatch(second.toolResults[1].text, /explored/);
		} finally {
			await session.close();
		}
	});
});

describe("a session of a checkout", () => {
	it("reloads a source changed under it and goes on under its rules, as a checkout is worked on", { skip: ONLY_A_CHECKOUT }, async () => {
		const sandbox = createSandbox({ script: { lead: [READ_THE_SECRET, { text: "done" }] }, files: { ".env": "TOKEN=not-a-secret\n" }, permissions: { deny: ["read(**/.env)"] } });
		// A copy of the package under no name of a store, as a checkout is.
		const home = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-e2e-copy-"))), "home");
		const layout = storeLayout(home, "a-checkout");
		withCommands(sandbox, [layout.pkg]);
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			await session.prompt("go");
			const engine = path.join(layout.pkg, "extensions", "permissions", "engine.ts");
			writeFileSync(engine, `${readFileSync(engine, "utf8")}\n// changed while the session runs\n`);
			assert.equal(await readAgain(session, "/reload-for-a-test"), undefined);
			const again = await session.prompt("go");
			assert.match(again.toolResults[1]?.text ?? "", /Denied by rule read\(\*\*\/\.env\)/);
		} finally {
			await session.close();
		}
	});
});
