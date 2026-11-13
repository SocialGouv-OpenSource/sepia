/**
 * pi-claw inside a program that embeds pi (a desktop app): several conversations live in one
 * process, and that process is not pi.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { isPiTerminal } from "../extensions/shared/env.ts";
import { startingMode } from "../extensions/shared/modes.ts";
import { enterSession, leaveSession } from "../extensions/shared/state.ts";
import { type AgentExit, AgentProcess, loadedPermissions, type ProcessFacts, piInvocation } from "../extensions/subagents/runner.ts";

describe("how a subagent's pi is started", () => {
	const args = ["--mode", "rpc"];
	const pi: ProcessFacts = { script: "/opt/pi/dist/cli.js", scriptExists: true, execPath: "/usr/bin/node", electron: false, runAsNode: false, isPi: true, title: "pi" };

	it("is the running pi again, by its runtime and its entry point", () => {
		assert.deepEqual(piInvocation(args, pi), { command: "/usr/bin/node", args: ["/opt/pi/dist/cli.js", ...args] });
	});

	it("is the running executable for a compiled pi", () => {
		const compiled: ProcessFacts = { ...pi, script: "/$bunfs/root/pi", scriptExists: false, execPath: "/home/u/.pi/agent/install/pi" };
		assert.deepEqual(piInvocation(args, compiled), { command: "/home/u/.pi/agent/install/pi", args });
		assert.deepEqual(piInvocation(args, { ...compiled, script: undefined }), { command: "/home/u/.pi/agent/install/pi", args });
	});

	it("is the pi on PATH when this process is a program that embeds pi, not pi itself", () => {
		const app: ProcessFacts = { script: "/opt/app/apps/desktop", scriptExists: true, execPath: "/opt/app/node_modules/electron/dist/electron", electron: true, runAsNode: false, isPi: false, title: "electron" };
		assert.deepEqual(piInvocation(args, app), { command: "pi", args });
		// Packaged: no script at all.
		assert.deepEqual(piInvocation(args, { ...app, script: undefined, scriptExists: false, execPath: "/opt/app/pi-gui" }), { command: "pi", args });
		// Started from inside a pi shell, the app inherits the variable pi sets on itself.
		assert.deepEqual(piInvocation(args, { ...app, isPi: true }), { command: "pi", args });
		// Another kind of host, on plain node.
		assert.deepEqual(piInvocation(args, { ...pi, script: "/srv/host/server.js", isPi: false }), { command: "pi", args });
	});

	it("still takes Electron running as plain node, with pi's own entry point, for pi", () => {
		assert.deepEqual(piInvocation(args, { ...pi, execPath: "/opt/electron", electron: true, runAsNode: true }), { command: "/opt/electron", args: ["/opt/pi/dist/cli.js", ...args] });
	});

	it("says where it looked when the program to start is not on PATH", async () => {
		const exit = await new Promise<AgentExit>((resolve) => {
			new AgentProcess({
				command: "pi-claw-no-such-program",
				args,
				cwd: process.cwd(),
				env: { PATH: "/nowhere/bin" },
				onMessage: () => {},
				onUiRequest: async () => undefined,
				onSettled: () => {},
				onExit: resolve,
			}).start();
		});
		assert.match(exit.error?.message ?? "", /"pi-claw-no-such-program" was not found on PATH \(\/nowhere\/bin\)/);
	});
});

describe("a subagent that is under the session's checks", () => {
	it("registered the permissions command of this very package", () => {
		const root = mkdtempSync(path.join(os.tmpdir(), "pi-claw-loaded-"));
		const own = path.join(root, "package");
		mkdirSync(path.join(own, "extensions", "permissions"), { recursive: true });
		writeFileSync(path.join(own, "extensions", "permissions", "index.ts"), "");
		const from = (base: string) => ({ name: "permissions", path: path.join(base, "extensions", "permissions", "index.ts") });
		assert.equal(loadedPermissions([], own), false);
		assert.equal(loadedPermissions([{ name: "agents", path: path.join(own, "extensions", "subagents", "index.ts") }], own), false);
		assert.equal(loadedPermissions([from("/elsewhere")], own), false);
		assert.equal(loadedPermissions([from(`${own}-other`)], own), false);
		assert.equal(loadedPermissions([{ name: "agents", path: "" }, from(own)], own), true);
		// Another extension registers a command of the same name: pi numbers them, whichever comes first.
		const numbered = (name: string, base: string) => ({ ...from(base), name });
		assert.equal(loadedPermissions([numbered("permissions:1", "/elsewhere"), numbered("permissions:2", own)], own), true);
		assert.equal(loadedPermissions([numbered("permissions:1", own), numbered("permissions:2", "/elsewhere")], own), true);
		assert.equal(loadedPermissions([numbered("permissions:1", "/elsewhere"), numbered("permissions:2", "/elsewhere")], own), false);
		assert.equal(loadedPermissions([numbered("permissions:x", own), numbered("mypermissions", own), numbered("permissions2", own)], own), false);
		// The same package, under another spelling of its path.
		symlinkSync(own, path.join(root, "link"));
		assert.equal(loadedPermissions([from(path.join(root, "link"))], own), true);
	});
});

describe("state that outlives a session, one conversation at a time", () => {
	const manager = (file?: string) => ({ getSessionFile: () => file });

	it("is the same across a reload of the session", () => {
		const session = manager("/sessions/reload.jsonl");
		const state = enterSession({ reason: "startup" }, session);
		state.mode = "plan";
		leaveSession({ reason: "reload" }, session);
		assert.equal(enterSession({ reason: "reload" }, session), state);
		// Each extension enters on its own: both get the one object.
		assert.equal(enterSession({ reason: "reload" }, session), state);
	});

	it("follows the conversation into the session that replaces it, once", () => {
		const before = manager("/sessions/old.jsonl");
		const state = enterSession({ reason: "startup" }, before);
		state.mode = "acceptEdits";
		leaveSession({ reason: "new" }, before);
		const after = manager("/sessions/new.jsonl");
		assert.equal(enterSession({ reason: "new", previousSessionFile: "/sessions/old.jsonl" }, after), state);
		// Nobody else can claim it afterwards.
		const stranger = enterSession({ reason: "resume", previousSessionFile: "/sessions/old.jsonl" }, manager("/sessions/other.jsonl"));
		assert.notEqual(stranger, state);
		assert.equal(stranger.mode, undefined);
	});

	it("follows a conversation that is not saved to a file", () => {
		const before = manager();
		const state = enterSession({ reason: "startup" }, before);
		state.sessionAllow = ["bash(make:*)"];
		leaveSession({ reason: "new" }, before);
		assert.equal(enterSession({ reason: "new" }, manager()), state);
	});

	it("is not shared by two conversations of one process", () => {
		const first = enterSession({ reason: "startup" }, manager("/sessions/thread-1.jsonl"));
		const second = enterSession({ reason: "startup" }, manager("/sessions/thread-2.jsonl"));
		first.mode = "bypass";
		first.sessionAllow = ["bash(rm:*)"];
		first.teamDir = "/tmp/team-1";
		assert.notEqual(second, first);
		assert.deepEqual(second, { mode: undefined, sessionAllow: [], teamDir: undefined });
	});

	it("is not picked up by a conversation that merely starts while another is being replaced", () => {
		const replaced = manager();
		const state = enterSession({ reason: "startup" }, replaced);
		state.mode = "bypass";
		leaveSession({ reason: "new" }, replaced);
		assert.notEqual(enterSession({ reason: "startup" }, manager("/sessions/unrelated.jsonl")), state);
		// Its real successor still finds it.
		assert.equal(enterSession({ reason: "new" }, manager()), state);
	});

	it("ends with the session when nothing replaces it", () => {
		const ended = manager("/sessions/quit.jsonl");
		const state = enterSession({ reason: "startup" }, ended);
		state.mode = "auto";
		leaveSession({ reason: "quit" }, ended);
		assert.notEqual(enterSession({ reason: "resume", previousSessionFile: "/sessions/quit.jsonl" }, manager("/sessions/later.jsonl")), state);
		assert.notEqual(enterSession({ reason: "startup" }, ended), state);
	});
});

describe("the mode a session starts in", () => {
	it("is what was asked for at launch, or else the configured default", () => {
		assert.equal(startingMode("auto", "default", undefined), "auto");
		assert.equal(startingMode(undefined, "acceptEdits", undefined), "acceptEdits");
	});

	it("is never looser than the mode the session was left in, even when a launch flag is replayed at every start", () => {
		assert.equal(startingMode("acceptEdits", "default", "plan"), "plan");
		assert.equal(startingMode("bypass", "default", "default"), "default");
		assert.equal(startingMode(undefined, "auto", "plan"), "plan");
	});

	it("is not loosened by what a session file says", () => {
		assert.equal(startingMode("plan", "default", "bypass"), "plan");
		assert.equal(startingMode(undefined, "default", "bypass"), "default");
	});
});

describe("whether the user's screen shows the session's own tool calls", () => {
	const terminal = { isPi: true, electron: false, tui: true, subagent: false };

	it("does in pi's terminal interface", () => {
		assert.equal(isPiTerminal(terminal), true);
	});

	it("does not when pi is driven by another program, embedded in one, or is a subagent", () => {
		assert.equal(isPiTerminal({ ...terminal, tui: false }), false);
		assert.equal(isPiTerminal({ ...terminal, isPi: false }), false);
		assert.equal(isPiTerminal({ ...terminal, electron: true }), false);
		assert.equal(isPiTerminal({ ...terminal, subagent: true }), false);
	});
});
