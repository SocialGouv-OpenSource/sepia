/**
 * The pi the sessions of this suite start is the one test/pi-under-test.ts gives. With another
 * launcher named in the environment, a run to its end, a run in print mode, a session over RPC
 * a terminal and an isolated transcript all go through it: that is what lets a gate run the suite through another
 * launcher. A subagent is started as node on the script of its session's process
 * (extensions/subagents/runner.ts). With the launcher of this repository that script is the
 * launcher, and the subagent goes through it again: that is held here. With another launcher
 * named in the environment, only "the same node on the same script" is held: a launcher that
 * is no node script, or that does not stay the script of the process, is not the script a
 * subagent is started on, and a gate run through it does not exercise it for subagents. The
 * test says so in a diagnostic of its output. And a line of a session finds the decoy of the
 * run for the name `pi` in front of a folder its test put on the PATH.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { LAUNCHER_CARRIES_THE_PACKAGE, piStart, REPO_ROOT, shellLine } from "../pi-under-test.ts";
import { createSandbox, pathBehindTheDecoy, Session } from "./harness.ts";

describe("the pi a session of the suite starts", () => {
	it("goes through the launcher the environment names: to its end, in print mode, over RPC and on a terminal", () => {
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-launcher-"));
		const starts = path.join(place, "starts.log");
		// A launcher that writes down what it is started with, then is the pi under test.
		const launcher = path.join(place, "launcher");
		const backingDirectory = mkdtempSync(path.join(os.tmpdir(), "sepia-census-backing-"));
		const backing = path.join(backingDirectory, "launcher");
		writeFileSync(backing, `#!/bin/sh\nexec ${piStart().line} "$@"\n`);
		chmodSync(backing, 0o755);
		writeFileSync(launcher, `#!/bin/sh\nprintf '%s\\n' "$*" >> ${shellLine([starts])}\nexec ${shellLine([backing])} "$@"\n`);
		chmodSync(launcher, 0o755);
		const run = spawnSync(process.execPath, [path.join(REPO_ROOT, "test", "fixtures", "sessions-of-the-suite.ts")], {
			encoding: "utf8",
			env: { ...process.env, SEPIA_PI_UNDER_TEST: launcher, SEPIA_LEASE_CENSUS_DIRECTORY: place, SEPIA_LEASE_CENSUS_TARGETS: JSON.stringify([backing, piStart().program]) },
			timeout: 150_000,
			killSignal: "SIGKILL",
		});
		assert.equal(`${run.status}: ${run.stdout.trim()}`, "0: ran", run.stderr);
		assert.deepEqual(readFileSync(starts, "utf8").split("\n").filter(Boolean), [
			"--help",
			"--mode json -p --no-session --model fake/main go",
			"--mode rpc --no-session --model fake/main",
			"--model fake/main --no-session",
			"--mode json -p --session /session/current.jsonl --session-dir /session --model fake/main census",
			...(LAUNCHER_CARRIES_THE_PACKAGE ? ["self path"] : []),
			"--mode rpc --no-mcp --session /session/current.jsonl --session-dir /session --model fake/main",
			"--mode rpc --model fake/main --permission-mode bypass --no-session",
			"--mode json -p --no-session --model fake/main --permission-mode acceptEdits -- census evaluation",
		]);
	});

	it("starts a subagent as it was started itself: the same node on the same script, which with the launcher of this repository is that launcher and not pi's own entry", async (t) => {
		const sandbox = createSandbox({ script: { lead: [{ tool: "agent", args: { agent: "explore", task: "look" } }, { text: "done" }], "explore-1": [{ text: "looked" }] } });
		const root = path.dirname(sandbox.project);
		// An extension that writes down how each pi of the session was started.
		const seen = path.join(root, "processes.jsonl");
		const probe = path.join(root, "says-how-it-was-started.ts");
		writeFileSync(
			probe,
			[
				'import { appendFileSync } from "node:fs";',
				"export default function (pi: { on(event: string, handler: () => void): void }) {",
				'\tpi.on("session_start", () => {',
				`\t\tappendFileSync(${JSON.stringify(seen)}, \`\${JSON.stringify({ agent: process.env.SEPIA_AGENT_NAME ?? "lead", argv: process.argv, execPath: process.execPath, title: process.title, isPi: process.env.PI_CODING_AGENT })}\\n\`);`,
				"\t});",
				"}",
				"",
			].join("\n"),
		);
		const settings = path.join(sandbox.agentDir, "settings.json");
		const current = JSON.parse(readFileSync(settings, "utf8")) as { extensions: string[] };
		writeFileSync(settings, JSON.stringify({ ...current, extensions: [...current.extensions, probe] }));
		const session = new Session(sandbox, () => undefined);
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults[0]?.text, "looked");
		} finally {
			await session.close();
		}
		const processes = readFileSync(seen, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { agent: string; argv: string[]; execPath: string; title: string; isPi: string });
		const lead = processes.find((process) => process.agent === "lead");
		const child = processes.find((process) => process.agent !== "lead");
		assert.ok(lead && child, JSON.stringify(processes));
		assert.deepEqual([child.title, child.isPi, lead.title, lead.isPi], ["pi", "true", "pi", "true"]);
		assert.deepEqual(child.argv.slice(0, 2), [lead.execPath, lead.argv[1]], "a subagent runs the node and the script of its session");
		assert.deepEqual(child.argv.slice(2, 5), ["--mode", "rpc", "--no-session"]);
		// The script of a pi started through the launcher of this repository is that launcher: the subagent goes through it.
		if (process.env.SEPIA_PI_UNDER_TEST === undefined) assert.equal(lead.argv[1], piStart().program);
		else t.diagnostic(`SEPIA_PI_UNDER_TEST names another launcher (${JSON.stringify(piStart().program)}): the start of a subagent is not held to it. This test holds that a subagent runs the node and the script of its session, which was ${JSON.stringify(lead.argv[1])} here`);
	});

	it("finds the decoy of the run for the name pi on a line of a session, and not a program of that name in a folder its test put in front of the PATH", async () => {
		const decoy = process.env.SEPIA_BARE_PI_DECOY;
		assert.ok(decoy, "this run does not go through scripts/scratch.mjs: it has no decoy for the name pi");
		// A project whose bin folder holds a program named pi, in front of the programs of the machine.
		const sandbox = createSandbox({ script: { lead: [{ tool: "bash", args: { command: "command -v pi" } }, { text: "done" }] }, files: { "bin/pi": "#!/bin/sh\necho 'the pi of the project ran'\n" } });
		chmodSync(path.join(sandbox.project, "bin", "pi"), 0o755);
		sandbox.env.PATH = pathBehindTheDecoy(path.join(sandbox.project, "bin"));
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			const transcript = await session.prompt("go");
			assert.deepEqual(transcript.dialogs, []);
			assert.equal(transcript.toolResults[0]?.text.trim(), path.join(decoy, "pi"));
		} finally {
			await session.close();
		}
	});
});
