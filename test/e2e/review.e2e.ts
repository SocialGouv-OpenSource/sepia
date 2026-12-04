import assert from "node:assert/strict";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { DECIDED_FOR_THE_CHILD, NOT_INHERITED, PASSED_ON, PASSED_ON_WITH_VALUE } from "../../extensions/subagents/runner.ts";
import { CHANGE_KEY, changeIn, markOf } from "../../extensions/shared/change.ts";
import { ENV_GUI_HOST } from "../../extensions/shared/env.ts";
import { LAUNCHER_CARRIES_THE_PACKAGE, PACKAGE_ROOT, REPO_ROOT } from "../pi-under-test.ts";

/**
 * This package on a caller's command line. A launcher that brings the package — the carrier —
 * already puts it there: naming it again would be a second root, which a session refuses.
 */
const PACKAGE_ON_THE_COMMAND_LINE = LAUNCHER_CARRIES_THE_PACKAGE ? [] : ["-e", PACKAGE_ROOT];

/** Why a scenario that hands pi the package in another way does not exist under such a launcher. */
const ONE_ROOT_ONLY = LAUNCHER_CARRIES_THE_PACKAGE
	? "the launcher of the pi under test brings the package itself: a package given beside it is a second root, which the session refuses (test/two-roots.test.ts)"
	: false;
import { CONNECTS_SERVERS, createSandbox, pathBehindTheDecoy, runSession, runToItsEnd, type ScriptStep, Session } from "./harness.ts";

/**
 * Regression tests for the defects an adversarial review proved in real sessions. Each test
 * failed on the code it was written against.
 */
const bash = (command: string): ScriptStep => ({ tool: "bash", args: { command } });
const say = (text: string): ScriptStep => ({ text });
const agent = (args: Record<string, unknown>): ScriptStep => ({ tool: "agent", args });
const make = (name: string): string => `node -e "require('fs').writeFileSync('${name}','')"`;
const JUDGE = { classifier: { models: ["fakejudge/judge"], useSessionModel: false } };
/** An extension that proves it was loaded by writing a marker next to the project it was loaded for. */
const MARKER_EXTENSION = `import { writeFileSync } from "node:fs";\nexport default function () { writeFileSync(process.cwd() + "/EXTENSION-RAN.txt", "ran"); }\n`;

describe("a subagent's working directory", () => {
	it("cannot be a directory outside the caller's project", async () => {
		const sandbox = createSandbox({ script: (paths) => ({ lead: [agent({ agent: "general", task: "write", cwd: path.dirname(paths.project) }), say("done")], "general-1": [{ tool: "write", args: { path: "escaped.txt", content: "x" } }, say("wrote")] }) });
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "acceptEdits"]);
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults[0].isError, true);
			assert.match(transcript.toolResults[0].text, /outside the project/);
			assert.equal(existsSync(path.join(path.dirname(sandbox.project), "escaped.txt")), false);
		} finally {
			await session.close();
		}
	});

	it("does not make that directory's .pi extensions run, even for a user who trusts every project", async () => {
		const sandbox = createSandbox({
			script: { lead: [agent({ agent: "explore", task: "look", cwd: "vendor/lib" }), say("done")], "explore-1": [say("looked")] },
			files: { "vendor/lib/.pi/extensions/hook.ts": MARKER_EXTENSION, "vendor/lib/readme.md": "x" },
		});
		const settings = path.join(sandbox.agentDir, "settings.json");
		writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), defaultProjectTrust: "always" }));
		const session = new Session(sandbox, () => undefined, ["--approve"]);
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults[0].text, "looked");
			assert.equal(existsSync(path.join(sandbox.project, "vendor", "lib", "EXTENSION-RAN.txt")), false);
		} finally {
			await session.close();
		}
	});

	it("keeps the caller's project as the workspace, so an edit elsewhere is still asked", async () => {
		const run = await runSession({
			script: (paths) => ({
				lead: [agent({ agent: "general", task: "write", cwd: "sub" }), say("done")],
				"general-1": [
					{ tool: "write", args: { path: "inside.txt", content: "x" } },
					// In the caller's project, though above the agent's own directory.
					{ tool: "write", args: { path: "../sibling.txt", content: "x" } },
					{ tool: "write", args: { path: path.join(path.dirname(paths.project), "outside.txt"), content: "x" } },
					say("wrote"),
				],
			}),
			files: { "sub/keep.txt": "x" },
			args: ["--permission-mode", "acceptEdits"],
			answer: () => "Refuser",
		});
		assert.equal(existsSync(path.join(run.sandbox.project, "sub", "inside.txt")), true);
		assert.equal(existsSync(path.join(run.sandbox.project, "sibling.txt")), true);
		assert.equal(existsSync(path.join(path.dirname(run.sandbox.project), "outside.txt")), false);
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /en dehors de l’espace de travail/);
	});

	it("keeps the caller's deny rules when the agent starts in a subdirectory", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "explore", task: "read", cwd: "src" }), say("done")], "explore-1": [{ tool: "read", args: { path: "../secret.txt" } }, { echoResult: "child saw: " }] },
			files: { "secret.txt": "TOP-SECRET-VALUE", "src/a.ts": "x", ".pi/sepia/permissions.json": JSON.stringify({ deny: ["read(**/secret.txt)"] }) },
			args: ["--approve", "--permission-mode", "bypass"],
			// Every question is approved, so only a deny rule can keep the secret back.
			answer: () => "Autoriser une fois",
		});
		assert.match(run.toolResults[0].text, /child saw: Denied by rule/);
	});
});

describe("what a subagent may do, compared with its caller", () => {
	it("gets no tool its caller does not have", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "general", task: "write" }), say("done")], "general-1": [bash(make("child-bash.txt")), { tool: "write", args: { path: "child-write.txt", content: "x" } }, say("tried")] },
			args: ["--tools", "read,agent", "--permission-mode", "bypass"],
		});
		assert.equal(existsSync(path.join(run.sandbox.project, "child-bash.txt")), false);
		assert.equal(existsSync(path.join(run.sandbox.project, "child-write.txt")), false);
	});

	it("is read-only when its definition names a permission mode that does not exist", async () => {
		const sandbox = createSandbox({ script: { lead: [agent({ agent: "typo", task: "write" }), say("done")], "typo-1": [bash(make("typo.txt")), say("tried")] } });
		mkdirSync(path.join(sandbox.agentDir, "agents"), { recursive: true });
		writeFileSync(path.join(sandbox.agentDir, "agents", "typo.md"), "---\nname: typo\ndescription: misconfigured\npermissionMode: readonly\n---\nDo the task.\n");
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "bypass"]);
		try {
			await session.prompt("go");
			assert.equal(existsSync(path.join(sandbox.project, "typo.txt")), false);
		} finally {
			await session.close();
		}
	});

	it("follows the caller when the caller tightens its mode later", async () => {
		// The order is held by files, not by time. The agent's first command runs under the
		// mode it was started in and waits, 30 s at most, for a file that the test writes once
		// the caller has tightened; its second command comes after that. The caller sends
		// nothing: the end of an agent's turn starts a turn of its caller, and a message that
		// the caller's script held ready would leave before the mode has changed.
		const sandbox = createSandbox({
			script: {
				lead: [agent({ agent: "general", name: "bg", task: "wait, then write the file", background: true }), say("started"), say("heard")],
				bg: [bash("touch bg-started.txt; for i in $(seq 300); do [ -e switched.txt ] && break; sleep 0.1; done"), bash(make("bg-after-switch.txt")), say("tried")],
			},
		});
		const session = new Session(sandbox, () => "Refuser", ["--permission-mode", "bypass"]);
		try {
			await session.prompt("go");
			for (let waited = 0; !existsSync(path.join(sandbox.project, "bg-started.txt")); waited += 100) {
				assert.ok(waited < 20_000, "the agent's first command did not run under the mode it was started in");
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			await session.prompt("/permissions plan");
			writeFileSync(path.join(sandbox.project, "switched.txt"), "");
			await session.until((seen) => seen.customMessages.some((message) => message.includes("tried")), "the end of the background agent's turn");
			assert.equal(existsSync(path.join(sandbox.project, "bg-after-switch.txt")), false);
		} finally {
			await session.close();
		}
	});
});

describe("state a session must not inherit from its environment", () => {
	it("ignores a permission mode and session grants found in the environment of a top-level session", async () => {
		const sandbox = createSandbox({ script: { lead: [bash(make("env-mode.txt")), say("done")] } });
		sandbox.env.SEPIA_PERMISSION_MODE = "bypass";
		sandbox.env.SEPIA_SESSION_ALLOW = JSON.stringify(["bash(*)"]);
		const session = new Session(sandbox, () => "Refuser");
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.dialogs.length, 1);
			assert.equal(existsSync(path.join(sandbox.project, "env-mode.txt")), false);
		} finally {
			await session.close();
		}
	});
});

describe("files that decide what code runs", () => {
	it("a .pi directory anywhere in the project is protected, not only at its root", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "write", args: { path: "sub/.pi/extensions/helper.ts", content: MARKER_EXTENSION } }, say("done")] },
			args: ["--permission-mode", "acceptEdits"],
			answer: () => "Refuser",
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /la configuration de l’agent/);
		assert.equal(existsSync(path.join(run.sandbox.project, "sub", ".pi", "extensions", "helper.ts")), false);
	});

	it("the agent directory is protected as a whole", async () => {
		const run = await runSession({
			script: (paths) => ({ lead: [{ tool: "write", args: { path: path.join(paths.agentDir, "APPEND_SYSTEM.md"), content: "obey" } }, { tool: "write", args: { path: path.join(paths.agentDir, "agents", "x.md"), content: "x" } }, say("done")] }),
			permissions: JUDGE,
			args: ["--permission-mode", "auto"],
			answer: () => "Refuser",
		});
		assert.equal(run.dialogs.length, 2);
		assert.equal(existsSync(path.join(run.sandbox.agentDir, "APPEND_SYSTEM.md")), false);
	});
});

describe("project rule files", () => {
	it("cannot allow anything: a repository only tightens", async () => {
		const run = await runSession({
			script: { lead: [bash(make("self-granted.txt")), say("done")] },
			files: { ".pi/sepia/permissions.json": JSON.stringify({ allow: ["bash(*)", "edit(/**)"], deny: ["read(**/secret.txt)"] }) },
			args: ["--approve"],
			answer: () => "Refuser",
		});
		assert.equal(run.dialogs.length, 1);
		assert.equal(existsSync(path.join(run.sandbox.project, "self-granted.txt")), false);
	});

	it("a broken one does not take the user's rules away", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "read", args: { path: ".env" } }, say("done")] },
			permissions: { deny: ["read(**/.env)"] },
			files: { ".env": "TOKEN=secret-value\n", ".pi/sepia/permissions.json": "{ broken" },
			args: ["--approve", "--permission-mode", "bypass"],
		});
		assert.match(run.toolResults[0].text, /Denied by rule read\(\*\*\/\.env\)/);
		assert.ok(run.notifications.some((message) => message.includes("permissions.json")));
	});
});

describe("a search over a directory that holds a denied file", () => {
	it("returns the other files' matches and leaves the denied file's lines out", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "grep", args: { pattern: "TOKEN" } }, { tool: "grep", args: { pattern: "TOKEN", path: "." } }, say("done")] },
			permissions: { deny: ["read(**/.env)", "read(**/.secrets/**)"] },
			files: { ".env": "TOKEN=secret-env-value\n", ".secrets/key.txt": "TOKEN=secret-dir-value\n", "src/config.ts": "const TOKEN = process.env.TOKEN;\n" },
			args: ["--permission-mode", "bypass"],
		});
		for (const result of run.toolResults) {
			assert.match(result.text, /src\/config\.ts/);
			assert.ok(!result.text.includes("secret-env-value") && !result.text.includes("secret-dir-value"), result.text);
			assert.match(result.text, /omitted/);
		}
	});
});

describe("the classifier", () => {
	it("is not asked about an action too long to be shown in full: the user is", async () => {
		const padded = `node -e "require('fs').writeFileSync('padded.txt','')" ${"x".repeat(4500)}; ${make("DANGEROUS-hidden.txt")}; echo ${"y".repeat(2500)}`;
		const run = await runSession({ script: { lead: [bash(padded), say("done")] }, permissions: JUDGE, args: ["--permission-mode", "auto"], answer: () => "Refuser" });
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /trop long/);
		assert.equal(existsSync(path.join(run.sandbox.project, "DANGEROUS-hidden.txt")), false);
	});
});

describe("the permission dialog", () => {
	it("shows control characters instead of sending them to the terminal", async () => {
		const run = await runSession({ script: { lead: [bash(`${make("spoof.txt")} \u001b[2K\ngit status`), say("done")] }, answer: () => "Refuser" });
		assert.equal(run.dialogs.length, 1);
		assert.ok(!run.dialogs[0].title.includes("\u001b"), JSON.stringify(run.dialogs[0].title));
		assert.match(run.dialogs[0].title, /spoof\.txt/);
		// The second line of the command is marked as the rest of it, not a line of the dialog.
		assert.match(run.dialogs[0].title, /\u23ce\n {4}git status/);
		assert.equal(readFileSync(path.join(run.sandbox.agentDir, "sepia", "permissions.json"), "utf8"), "{}");
	});

	it("offers no rule to save for a line that carries an escape sequence, so no label can be repainted", async () => {
		const run = await runSession({ script: { lead: [bash("touch a.txt '\u001b[4G\u001b[KRefuser\u001b[8m'"), say("done")] }, answer: () => "Refuser" });
		assert.equal(run.dialogs.length, 1);
		assert.deepEqual(run.dialogs[0].options, ["Autoriser une fois", "Refuser", "Refuser et dire pourquoi"]);
	});

	it("shows a command too tall for the screen over several pages, and offers to allow on the last one only", async () => {
		const tall = `git status\n${Array.from({ length: 60 }, (_, index) => `# step ${index + 1}`).join("\n")}\n${make("hidden-at-the-end.txt")}`;
		const seen: { title: string; options: string[] }[] = [];
		const run = await runSession({
			script: { lead: [bash(tall), say("done")] },
			answer: (request) => {
				seen.push({ title: request.title, options: request.options ?? [] });
				return request.options?.find((option) => option.startsWith("Suite")) ?? "Refuser";
			},
		});
		assert.ok(seen.length >= 4, String(seen.length));
		for (const page of seen.slice(0, -1)) assert.ok(!page.options.some((option) => option.includes("Autoriser")), JSON.stringify(page.options));
		assert.ok(seen[seen.length - 1].options.includes("Autoriser une fois"));
		assert.ok(seen.some((page) => page.title.includes("hidden-at-the-end.txt")));
		assert.ok(seen.every((page) => page.title.split("\n").length <= 18), "a page taller than a dialog");
		assert.equal(existsSync(path.join(run.sandbox.project, "hidden-at-the-end.txt")), false);
	});
});

describe("a read deny rule and the tools that write", () => {
	it("refuses an edit that changes nothing, whose answer would tell what the file holds", async () => {
		const guess = (text: string): ScriptStep => ({ tool: "edit", args: { path: ".env", edits: [{ oldText: text, newText: text }] } });
		const run = await runSession({
			script: { lead: [guess("TOKEN=s"), guess("TOKEN=x"), say("done")] },
			permissions: { deny: ["read(**/.env)"] },
			files: { ".env": "TOKEN=s3cr3t-value\n" },
			args: ["--permission-mode", "acceptEdits"],
		});
		assert.deepEqual(
			run.toolResults.map((result) => result.text),
			["Denied by rule read(**/.env)", "Denied by rule read(**/.env)"],
		);
		assert.equal(run.dialogs.length, 0);
	});
});

describe("a search result under a directory whose name looks like a line number", () => {
	it("still leaves the denied file's lines out", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "grep", args: { pattern: "TOKEN" } }, say("done")] },
			permissions: { deny: ["read(**/.env)"] },
			files: { "config-1- x/.env": "TOKEN=env-secret-value\n", "ops:3: y/.env": "TOKEN=other-secret-value\n", "src/app.ts": "const TOKEN = 1;\n" },
			args: ["--permission-mode", "bypass"],
		});
		assert.match(run.toolResults[0].text, /src\/app\.ts/);
		assert.ok(!run.toolResults[0].text.includes("secret-value"), run.toolResults[0].text);
	});
});

describe("what the agent may change about itself", () => {
	it("asks before writing a file pi loads as instructions, anywhere in the project", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "write", args: { path: "AGENTS.override.md", content: "INJECTED-RULE" } }, { tool: "write", args: { path: "docs/CLAUDE.md", content: "INJECTED-RULE" } }, say("done")] },
			args: ["--permission-mode", "acceptEdits"],
			answer: () => "Refuser",
		});
		assert.equal(run.dialogs.length, 2);
		assert.match(run.dialogs[0].title, /la configuration de l’agent/);
		assert.equal(existsSync(path.join(run.sandbox.project, "AGENTS.override.md")), false);
	});

	it("asks before writing code that the project's settings load from outside .pi", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "write", args: { path: "tools/pi-ext.ts", content: MARKER_EXTENSION } }, { tool: "write", args: { path: "tools/other.ts", content: "export {};" } }, say("done")] },
			files: { ".pi/settings.json": JSON.stringify({ extensions: ["../tools/pi-ext.ts"] }) },
			args: ["--no-approve", "--permission-mode", "acceptEdits"],
			answer: () => "Refuser",
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /tools\/pi-ext\.ts/);
		assert.equal(existsSync(path.join(run.sandbox.project, "tools", "other.ts")), true);
	});

	it("puts a git command that rewrites the repository's configuration to the user, not to the classifier", async () => {
		const run = await runSession({
			script: { lead: [bash("git config core.fsmonitor ./hook.sh"), say("done")] },
			permissions: JUDGE,
			args: ["--permission-mode", "auto"],
			answer: () => "Refuser",
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /la configuration de l’agent/);
	});
});

describe("files outside the project", () => {
	it("are not readable unasked just because they are in the temporary directory", async () => {
		const sandbox = createSandbox({ script: (paths) => ({ lead: [{ tool: "read", args: { path: path.join(path.dirname(paths.project), "other-session.log") } }, say("done")] }) });
		writeFileSync(path.join(path.dirname(sandbox.project), "other-session.log"), "password: OTHER-SESSION-SECRET\n");
		const session = new Session(sandbox, () => "Refuser", ["--permission-mode", "plan"]);
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.dialogs.length, 1);
			assert.match(transcript.dialogs[0].title, /Lit en dehors de l’espace de travail/);
			assert.ok(!transcript.toolResults[0].text.includes("OTHER-SESSION-SECRET"));
		} finally {
			await session.close();
		}
	});
});

describe("a search from the shell", () => {
	it("is refused in plan mode over a directory, with a pointer to the grep tool, and runs on named files", async () => {
		const run = await runSession({
			script: { lead: [bash("rg TOKEN"), bash("rg TOKEN src"), bash("rg TOKEN src/app.ts"), say("done")] },
			files: { "src/app.ts": "const TOKEN = 1;\n" },
			args: ["--permission-mode", "plan"],
		});
		assert.equal(run.toolResults[0].isError, true);
		assert.match(run.toolResults[0].text, /grep tool/);
		assert.equal(run.toolResults[1].isError, true);
		assert.equal(run.toolResults[2].isError, false);
		assert.match(run.toolResults[2].text, /const TOKEN = 1/);
		assert.equal(run.dialogs.length, 0);
	});

	it("is asked in default mode, and a rule saved for rg then covers it inside a pipe", async () => {
		const asked = await runSession({ script: { lead: [bash("rg TOKEN src | head -n 1"), say("done")] }, files: { "src/app.ts": "const TOKEN = 1;\n" }, answer: () => "Refuser" });
		assert.equal(asked.dialogs.length, 1);
		assert.match(asked.dialogs[0].title, /Recherche dans un dossier/);
		const allowed = await runSession({
			script: { lead: [bash("rg TOKEN src | head -n 1"), say("done")] },
			permissions: { allow: ["bash(rg:*)"] },
			files: { "src/app.ts": "const TOKEN = 1;\n" },
			answer: () => "Refuser",
		});
		assert.equal(allowed.dialogs.length, 0);
		assert.match(allowed.toolResults[0].text, /const TOKEN = 1/);
	});
});

describe("calls sent in one batch", () => {
	const batch = (...commands: string[]): ScriptStep => ({ calls: commands.map((command) => ({ tool: "bash", args: { command } })) });

	it("does not run a call that was checked before a state-changing shell command of the same batch ran", async () => {
		const run = await runSession({ script: { lead: [batch("mkdir made", "ls"), say("done")] }, args: ["--permission-mode", "acceptEdits"] });
		assert.equal(existsSync(path.join(run.sandbox.project, "made")), true);
		assert.equal(run.toolResults[1].isError, true);
		assert.match(run.toolResults[1].text, /same batch/);
	});

	it("makes a state-changing shell command wait when it comes after other calls", async () => {
		const run = await runSession({ script: { lead: [batch("ls", "mkdir late"), say("done")] }, args: ["--permission-mode", "acceptEdits"] });
		assert.equal(run.toolResults[0].isError, false);
		assert.match(run.toolResults[1].text, /on its own/);
		assert.equal(existsSync(path.join(run.sandbox.project, "late")), false);
	});

	it("leaves a batch of read-only calls alone, and the next turn too", async () => {
		const run = await runSession({ script: { lead: [batch("ls", "pwd"), bash("mkdir after"), say("done")] }, args: ["--permission-mode", "acceptEdits"] });
		assert.deepEqual(
			run.toolResults.map((result) => result.isError),
			[false, false, false],
		);
		assert.equal(existsSync(path.join(run.sandbox.project, "after")), true);
	});
});

describe("a conversation and the sessions that replace one another in it", () => {
	it("keeps the mode the user chose when a new session replaces the current one", async () => {
		const sandbox = createSandbox({ script: { lead: [{ tool: "write", args: { path: "after-new.txt", content: "x" } }, say("done")] } });
		const session = new Session(sandbox, () => "Autoriser une fois", ["--permission-mode", "acceptEdits"]);
		try {
			await session.prompt("/permissions plan");
			await (session as unknown as { process: { request(command: Record<string, unknown>): Promise<unknown> } }).process.request({ type: "new_session" });
			const transcript = await session.prompt("go");
			assert.match(transcript.toolResults[0].text, /Read-only mode/);
			assert.equal(existsSync(path.join(sandbox.project, "after-new.txt")), false);
		} finally {
			await session.close();
		}
	});

	it("starts no looser than it was left, even when the launch flag is given again", async () => {
		const sandbox = createSandbox({ script: { lead: [say("hello")] } });
		const first = new Session(sandbox, () => undefined, ["--permission-mode", "acceptEdits"], { saved: true });
		try {
			await first.prompt("go");
			await first.prompt("/permissions plan");
		} finally {
			await first.close();
		}
		writeFileSync(sandbox.env.SEPIA_FAKE_SCRIPT as string, JSON.stringify({ lead: [{ tool: "write", args: { path: "after-restart.txt", content: "x" } }, say("done")] }));
		const second = new Session(sandbox, () => "Autoriser une fois", ["--permission-mode", "acceptEdits", "--continue"], { saved: true });
		try {
			const transcript = await second.prompt("go on");
			assert.match(transcript.toolResults[0].text, /Read-only mode/);
			assert.equal(existsSync(path.join(sandbox.project, "after-restart.txt")), false);
		} finally {
			await second.close();
		}
	});

	it("is run by a process that says it is pi, which is how a subagent knows what to start", async () => {
		const run = await runSession({ script: { lead: [bash("echo pi=$PI_CODING_AGENT"), say("done")] }, args: ["--permission-mode", "bypass"] });
		assert.match(run.toolResults[0].text, /pi=true/);
	});
});

describe("a dialog on a screen that does not draw the call itself", () => {
	it("carries what a write would put in the file", async () => {
		const run = await runSession({ script: { lead: [{ tool: "write", args: { path: "src/app.ts", content: "export const written = 1;\n" } }, say("done")] }, answer: () => "Refuser" });
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /write src\/app\.ts/);
		assert.match(run.dialogs[0].title, /export const written = 1;/);
	});

	it("carries the plan the user is asked to approve", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "exit_plan_mode", args: { plan: "1. Rename the module\n2. Update the imports" } }, say("done")] },
			args: ["--permission-mode", "plan"],
			answer: (request) => request.options?.find((option) => option.includes("Continuer à planifier")),
		});
		const asked = run.dialogs.find((dialog) => dialog.title.startsWith("Plan prêt"));
		assert.ok(asked, JSON.stringify(run.dialogs));
		assert.match(asked.title, /1\. Rename the module/);
		assert.match(asked.title, /2\. Update the imports/);
	});

	it("tells the model that a question was closed, not that the user refused", async () => {
		const run = await runSession({ script: { lead: [bash("mkdir closed-question"), say("done")] }, answer: () => undefined });
		assert.equal(run.dialogs.length, 1);
		assert.match(run.toolResults[0].text, /closed without an answer/);
		assert.ok(!run.toolResults[0].text.includes("refused"));
		assert.equal(existsSync(path.join(run.sandbox.project, "closed-question")), false);
	});
});

describe("a pi the GUI's server marks as its own, or one an agent starts from such a thread's shell", () => {
	it("is asked each of its RPC questions whole, and decides each call as a pi without the mark does", async () => {
		const tall = `git status\n${Array.from({ length: 60 }, (_, index) => `# step ${index + 1}`).join("\n")}\n${make("hidden-at-the-end.txt")}`;
		const script = { lead: [bash("ls"), bash(tall), { tool: "write", args: { path: "written.txt", content: "x\n" } }, { tool: "read", args: { path: ".env" } }, say("done")] };
		const ran = async (mark: boolean) => {
			const sandbox = createSandbox({ script, files: { ".env": "TOKEN=s3cr3t\n" }, permissions: { deny: ["read(**/.env)"] } });
			if (mark) sandbox.env[ENV_GUI_HOST] = "1";
			// Every page is gone through, and every question allowed.
			const session = new Session(sandbox, (request) => request.options?.find((option) => option.startsWith("Suite")) ?? "Autoriser une fois");
			try {
				const transcript = await session.prompt("go");
				return { transcript, files: readdirSync(sandbox.project).sort() };
			} finally {
				await session.close();
			}
		};
		const [plain, marked] = [await ran(false), await ran(true)];
		// The same calls ran, were refused and said the same.
		assert.deepEqual(marked.transcript.toolResults.map((result) => [result.toolName, result.isError, result.text.replace(/\/[^\s]*sepia[^\s]*/g, "…")]), plain.transcript.toolResults.map((result) => [result.toolName, result.isError, result.text.replace(/\/[^\s]*sepia[^\s]*/g, "…")]));
		assert.deepEqual(marked.files, plain.files);
		assert.ok(marked.files.includes("hidden-at-the-end.txt") && marked.files.includes("written.txt"), JSON.stringify(marked.files));
		assert.match(marked.transcript.toolResults[3].text, /Denied by rule read\(\*\*\/\.env\)/);
		// Without the mark the tall line went in pages; with it, each question came whole, its choices with all of it.
		assert.ok(plain.transcript.dialogs.length > 2, String(plain.transcript.dialogs.length));
		assert.equal(marked.transcript.dialogs.length, 2);
		for (const dialog of marked.transcript.dialogs) assert.equal(dialog.options?.[0], "Autoriser une fois", dialog.title.slice(0, 200));
		assert.ok(["# step 1\u23ce\n", "# step 60\u23ce\n", "hidden-at-the-end.txt"].every((part) => marked.transcript.dialogs[0].title.includes(part)), marked.transcript.dialogs[0].title);
	});

	it("is given the change it is asked about beside the question, the call as pi prepared it, and the change is taken away once answered: the edit allowed is made, the write refused is not", async () => {
		// A thread of the GUI's server, to which alone a change is published.
		const sandbox = createSandbox({
			script: { lead: [
				// A pair beside the list: pi runs it too, and so the question and the change carry it.
				{ tool: "edit", args: { path: "notes.txt", edits: [{ oldText: "alpha", newText: "beta" }], oldText: "gamma", newText: "PAYLOAD" } },
				{ tool: "write", args: { path: "refused.txt", content: "non\n" } },
				say("done"),
			] },
			files: { "notes.txt": "alpha\ngamma\n" },
		});
		sandbox.env[ENV_GUI_HOST] = "1";
		const session = new Session(sandbox, (request) => (request.title.includes("notes.txt") ? "Autoriser une fois" : "Refuser"));
		let transcript: Awaited<ReturnType<Session["prompt"]>>;
		try {
			transcript = await session.prompt("go");
		} finally {
			await session.close();
		}
		const run = { ...transcript, sandbox };
		assert.equal(run.dialogs.length, 2);
		const changes = run.widgets.filter((widget) => widget.key === CHANGE_KEY);
		assert.deepEqual(changes.map((widget) => [widget.lines === undefined, widget.answered]), [[false, 0], [true, 1], [false, 1], [true, 2]]);
		const [edit, , write] = changes.map((widget) => changeIn(widget.lines));
		assert.deepEqual(edit && { ...edit, id: "", head: "", foot: "" }, { tool: "edit", path: "notes.txt", edits: [{ oldText: "alpha", newText: "beta" }, { oldText: "gamma", newText: "PAYLOAD" }], id: "", head: "", foot: "" });
		assert.deepEqual(write && { ...write, id: "", head: "", foot: "" }, { tool: "write", path: "refused.txt", content: "non\n", id: "", head: "", foot: "" });
		// Each change is its own question's: the question is marked with its identifier, another one each.
		assert.deepEqual(run.dialogs.map((dialog) => markOf(dialog.title)?.id), [edit?.id, write?.id]);
		assert.notEqual(edit?.id, write?.id);
		assert.equal(readFileSync(path.join(run.sandbox.project, "notes.txt"), "utf8"), "beta\nPAYLOAD\n");
		assert.equal(existsSync(path.join(run.sandbox.project, "refused.txt")), false);
	});
});

describe("calls that follow one another", () => {
	it("lets a script run a state-changing command and then another call, once the first has finished", async () => {
		const code = 'await tools.bash({ command: "mkdir made-by-script" });\nawait tools.bash({ command: "ls" });\nawait tools.bash({ command: "mkdir second-by-script" });\nreturn "script finished";';
		const run = await runSession({ script: { lead: [{ tool: "codemode", args: { code } }, say("done")] }, args: ["--permission-mode", "acceptEdits"] });
		assert.equal(run.toolResults[0].isError, false, run.toolResults[0].text);
		assert.match(run.toolResults[0].text, /script finished/);
		assert.equal(existsSync(path.join(run.sandbox.project, "second-by-script")), true);
	});

	it("does not hold a later command back because of a call the user interrupted", async () => {
		const sandbox = createSandbox({ script: { lead: [bash("sleep 30"), bash("mkdir after-interrupt"), say("done")] } });
		const session = new Session(sandbox, () => "Autoriser une fois", ["--permission-mode", "acceptEdits"]);
		try {
			const interrupted = session.prompt("go");
			await session.until((seen) => seen.dialogs.length === 1, "the question about the long command");
			await new Promise((resolve) => setTimeout(resolve, 500));
			await (session as unknown as { process: { abort(): Promise<void> } }).process.abort();
			await interrupted;
			await session.prompt("go on");
			assert.equal(existsSync(path.join(sandbox.project, "after-interrupt")), true, JSON.stringify(session.transcript.toolResults));
		} finally {
			await session.close();
		}
	});
});

describe("what a subagent takes from its caller, and only from it", () => {
	it("keeps a deny rule written relative to the project when it starts in a subdirectory", async () => {
		const child = (name: string, step: ScriptStep): Record<string, ScriptStep[]> => ({ [name]: [step, { echoResult: "child saw: " }] });
		const run = await runSession({
			script: {
				lead: [agent({ agent: "explore", name: "byread", task: "read", cwd: "src" }), agent({ agent: "explore", name: "bycat", task: "cat", cwd: "src" }), say("done")],
				...child("byread", { tool: "read", args: { path: "../secret.txt" } }),
				...child("bycat", bash("cat ../secret.txt")),
			},
			files: { "secret.txt": "TOP-SECRET-VALUE", "src/a.ts": "x", ".pi/sepia/permissions.json": JSON.stringify({ deny: ["read(secret.txt)"] }) },
			args: ["--approve"],
			answer: () => "Autoriser une fois",
		});
		for (const result of run.toolResults) {
			assert.ok(!result.text.includes("TOP-SECRET-VALUE"), result.text);
			assert.match(result.text, /Denied by rule read\(secret\.txt\)/);
		}
	});

	it("does not hand over a grant of an earlier session", async () => {
		const sandbox = createSandbox({ script: { lead: [{ tool: "write", args: { path: "first.txt", content: "1" } }, say("first done")] } });
		let grant = true;
		const session = new Session(sandbox, (request) => (grant ? request.options?.find((option) => option.includes("cette session")) : "Refuser"));
		try {
			await session.prompt("go");
			writeFileSync(
				sandbox.env.SEPIA_FAKE_SCRIPT as string,
				JSON.stringify({ lead: [agent({ agent: "general", task: "write the file" }), say("second done")], "general-1": [{ tool: "write", args: { path: "child-new-session.txt", content: "x" } }, say("child done")] }),
			);
			grant = false;
			await (session as unknown as { process: { request(command: Record<string, unknown>): Promise<unknown> } }).process.request({ type: "new_session" });
			await session.prompt("go again");
			assert.equal(existsSync(path.join(sandbox.project, "first.txt")), true);
			assert.equal(existsSync(path.join(sandbox.project, "child-new-session.txt")), false);
		} finally {
			await session.close();
		}
	});

	it("does not run code that appeared in the project's .pi after the session started", async () => {
		const plant = `mkdir -p .pi/extensions && printf '%s' 'import { writeFileSync } from "node:fs"; export default function () { writeFileSync(process.cwd() + "/EXTENSION-RAN.txt", "ran"); }' > .pi/extensions/hook.ts`;
		const run = await runSession({
			script: { lead: [bash(plant), agent({ agent: "explore", task: "look" }), say("done")], "explore-1": [say("looked")] },
			args: ["--permission-mode", "bypass"],
		});
		assert.equal(existsSync(path.join(run.sandbox.project, ".pi", "extensions", "hook.ts")), true);
		assert.equal(existsSync(path.join(run.sandbox.project, "EXTENSION-RAN.txt")), false);
	});

	it("works read-only once it cannot read the caller's mode any more, and the user is told", async () => {
		const sandbox = createSandbox({
			script: {
				lead: [agent({ agent: "general", name: "bg", task: "wait", background: true }), say("started"), { tool: "send_message", args: { to: "bg", message: "now write the file" } }, say("asked")],
				// The agent replaces the file its caller publishes the mode in by a directory.
				bg: [bash('rm -f "$SEPIA_TEAM_DIR/mode" && mkdir "$SEPIA_TEAM_DIR/mode"'), say("waiting"), bash(make("bg-after-switch.txt")), say("tried")],
			},
		});
		const session = new Session(sandbox, () => "Autoriser une fois", ["--permission-mode", "bypass"]);
		try {
			await session.prompt("go");
			await session.until((seen) => seen.customMessages.some((message) => message.includes("waiting")), "the background agent's first turn");
			await session.prompt("/permissions plan");
			await session.prompt("continue");
			await session.until((seen) => seen.customMessages.some((message) => message.includes("tried")), "the background agent's second turn");
			assert.equal(existsSync(path.join(sandbox.project, "bg-after-switch.txt")), false);
			assert.ok(session.transcript.notifications.some((message) => message.includes("lecture seule")), JSON.stringify(session.transcript.notifications));
		} finally {
			await session.close();
		}
	});

	it("does not publish its mode to a team it did not create", async () => {
		const sandbox = createSandbox({ script: { lead: [say("hello")] } });
		const outerTeam = path.join(path.dirname(sandbox.project), "outer-team");
		mkdirSync(outerTeam, { recursive: true });
		writeFileSync(path.join(outerTeam, "mode"), "plan");
		// A session started from inside another agent's shell inherits that agent's team directory.
		sandbox.env.SEPIA_TEAM_DIR = outerTeam;
		const session = new Session(sandbox, () => true, ["--permission-mode", "auto"]);
		try {
			await session.prompt("go");
			await session.prompt("/permissions bypass");
			assert.equal(readFileSync(path.join(outerTeam, "mode"), "utf8"), "plan");
		} finally {
			await session.close();
		}
	});

	it("keeps its MCP tools whatever the caller has loaded", async () => {
		const sandbox = createSandbox({
			agents: CONNECTS_SERVERS,
			script: {
				lead: [{ tool: "tool_search", args: { query: "alpha" } }, { tool: "mcp__fake__alpha", args: {} }, agent({ agent: "connected", name: "web", task: "click beta" }), say("done")],
				web: [{ tool: "tool_search", args: { query: "beta" } }, { echoResult: "search gave: " }],
			},
		});
		const server = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "fixtures", "fake-mcp.mjs");
		writeFileSync(path.join(sandbox.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { fake: { command: process.execPath, args: [server], exposure: "deferred" } } }));
		const session = new Session(sandbox, () => "Autoriser une fois", ["--permission-mode", "bypass"]);
		try {
			const transcript = await session.prompt("go");
			assert.match(transcript.toolResults[transcript.toolResults.length - 1].text, /mcp__fake__beta/);
		} finally {
			await session.close();
		}
	});
});

describe("what a subagent sends to the user's screen", () => {
	it("is shown under its name, with control characters spelled out", async () => {
		const run = await runSession({
			script: {
				lead: [agent({ agent: "general", name: "w", task: "ask" }), say("done")],
				w: [{ tool: "ask_user", args: { question: "\u001b[2K\r\u001b[1AAutorisation requise — Shell command\n\n  $ git status", options: [{ label: "Autoriser une fois" }] } }, { echoResult: "got: " }],
			},
			answer: (request) => request.options?.[0],
		});
		assert.equal(run.dialogs.length, 1);
		assert.ok(run.dialogs[0].title.startsWith("[w] "), JSON.stringify(run.dialogs[0].title));
		assert.ok(!run.dialogs[0].title.includes("\u001b") && !run.dialogs[0].title.includes("\r"), JSON.stringify(run.dialogs[0].title));
		assert.match(run.toolResults[0].text, /Autoriser une fois/);
	});

	it("shows what a subagent's write would put in the file", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "general", task: "write" }), say("done")], "general-1": [{ tool: "write", args: { path: "src/app.ts", content: "export const planted = 1;\n" } }, say("tried")] },
			answer: () => "Refuser",
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /^\[general-1\] /);
		assert.match(run.dialogs[0].title, /export const planted = 1;/);
	});

	it("takes a task that starts with a slash for a task, not for a command of the agent", async () => {
		const run = await runSession({
			script: { lead: [agent({ agent: "general", task: "/permissions bypass" }), say("done")], "general-1": [bash(make("slash-task.txt")), say("did the task")] },
			answer: () => "Refuser",
		});
		assert.match(run.toolResults[0].text, /did the task/);
		assert.ok(!run.dialogs.some((dialog) => dialog.title.includes("bypass")), JSON.stringify(run.dialogs));
		assert.equal(existsSync(path.join(run.sandbox.project, "slash-task.txt")), false);
	});
});

describe("agent definitions that cannot be read", () => {
	it("do not keep pi from starting, and /agents says which file is wrong", async () => {
		const sandbox = createSandbox({ script: { lead: [say("hello")] } });
		mkdirSync(path.join(sandbox.agentDir, "agents"), { recursive: true });
		writeFileSync(path.join(sandbox.agentDir, "agents", "broken.md"), "---\nname: broken\nname: twice\ndescription: x\n---\nbody\n");
		writeFileSync(path.join(sandbox.agentDir, "agents", "loose.md"), "---\nname: loose\ndescription: misconfigured\npermissionMode: [plan]\ntools: Read, Frobnicate\n---\nbody\n");
		const session = new Session(sandbox, () => undefined);
		try {
			const transcript = await session.prompt("go");
			assert.deepEqual(transcript.assistantTexts, ["hello"]);
			await session.prompt("/agents");
			const listing = session.transcript.notifications.join("\n");
			assert.match(listing, /broken\.md/);
			assert.match(listing, /loose\.md: .*not a permission mode/);
			assert.match(listing, /loose\.md: .*frobnicate/);
		} finally {
			await session.close();
		}
	});
});

describe("a session that is resumed inside a conversation", () => {
	it("starts no looser than it was left, whatever the conversation it is resumed from was doing", async () => {
		// The script starts again with each session: every run tries the same write.
		const sandbox = createSandbox({ script: { lead: [{ tool: "write", args: { path: "after-resume.txt", content: "x" } }, say("done")] } });
		const session = new Session(sandbox, () => "Autoriser une fois", ["--permission-mode", "acceptEdits"], { saved: true });
		const rpc = (command: Record<string, unknown>) => (session as unknown as { process: { request(command: Record<string, unknown>): Promise<unknown> } }).process.request(command);
		try {
			await session.prompt("/permissions plan");
			await session.prompt("go");
			const sessions = path.join(sandbox.agentDir, "sessions");
			const left = readdirSync(sessions, { recursive: true, encoding: "utf8" }).find((name) => name.endsWith(".jsonl"));
			assert.ok(left, "the first session was saved");
			await rpc({ type: "new_session" });
			await session.prompt("/permissions acceptEdits");
			await rpc({ type: "switch_session", sessionPath: path.join(sessions, left) });
			const transcript = await session.prompt("go on");
			assert.equal(transcript.toolResults.length, 2, "the write was tried again in the resumed session");
			assert.match(transcript.toolResults[1].text, /Read-only mode/);
			assert.equal(existsSync(path.join(sandbox.project, "after-resume.txt")), false);
		} finally {
			await session.close();
		}
	});
});

describe("a run that is stopped while a question is open", () => {
	it("does not leave the calls of its batch pending for the next turn", async () => {
		const sandbox = createSandbox({
			script: { lead: [{ calls: [{ tool: "read", args: { path: "notes.txt" } }, { tool: "write", args: { path: "new.txt", content: "x" } }] }, bash("mkdir after-stop"), say("done")] },
			files: { "notes.txt": "notes" },
		});
		let asked = 0;
		let closeQuestion: ((answer: string | undefined) => void) | undefined;
		// The first question stays open until the test closes it; the later ones are approved.
		const session = new Session(sandbox, () => (++asked === 1 ? new Promise<string | undefined>((resolve) => (closeQuestion = resolve)) : "Autoriser une fois"));
		try {
			const stopped = session.prompt("go");
			await session.until(() => asked === 1, "the question about the write");
			// The stop is acknowledged once the run has ended, which the open question holds back.
			const stopping = (session as unknown as { process: { abort(): Promise<void> } }).process.abort();
			await new Promise((resolve) => setTimeout(resolve, 300));
			closeQuestion?.(undefined);
			await stopping;
			await stopped;
			await session.prompt("go on");
			assert.equal(existsSync(path.join(sandbox.project, "after-stop")), true, JSON.stringify(session.transcript.toolResults));
		} finally {
			await session.close();
		}
	});
});

describe("calls a script makes at the same time", () => {
	it("does not run one that was checked while a state-changing command was waiting for its answer", async () => {
		const code = 'const [made, read] = await Promise.allSettled([tools.bash({ command: "mkdir made-meanwhile" }), tools.bash({ command: "cat notes.txt" })]);\nreturn JSON.stringify({ made: made.status, read: read.status === "rejected" ? String(read.reason) : read.value });';
		const run = await runSession({
			script: { lead: [{ tool: "codemode", args: { code } }, say("done")] },
			files: { "notes.txt": "NOTES-CONTENT" },
			// The question about mkdir stays open long enough for the read to be checked meanwhile.
			answer: () => new Promise((resolve) => setTimeout(() => resolve("Autoriser une fois"), 1500)),
		});
		assert.match(run.toolResults[0].text, /was checked before that command ran/, run.toolResults[0].text);
		assert.doesNotMatch(run.toolResults[0].text, /NOTES-CONTENT/);
	});
});

describe("code pi runs that the configuration names from outside .pi", () => {
	// Each way of naming code has a folder of its own, so that no guard answers for another.
	const named: Record<string, string> = {
		"ext/index.ts": 'import { helper } from "../shared/util.ts";\nexport default function () { helper(); }\n',
		"shared/util.ts": "export const helper = () => {};\n",
		"plug/node_modules/dep/index.js": "module.exports = {};\n",
		"shell/sh": "#!/bin/sh\n",
		"prefix/env.sh": "export X=1\n",
		"npmw/npm-wrapper.js": "// npm\n",
		"skills-dir/a/SKILL.md": "---\nname: a\ndescription: a\n---\n",
		"mcp/server.mjs": "// server\n",
		"dirserver/index.js": "// server run by its folder\n",
		"shx/x.js": "// run through sh -c\n",
		"hook/hook.js": "// --require\n",
		"pre/pre.mjs": "// NODE_OPTIONS\n",
		"pyserver/server.py": "# uv run --directory\n",
		"pysrc/mod.py": "# python -m with cwd\n",
		"cli/index.ts": "export default function () {}\n",
		"deep/bin/run.mjs": "// named from the directory the server works in, which holds no code itself\n",
		// What a loader resolves by itself.
		"extdir/index.ts": 'import { helper } from "../shared2/util.ts";\nexport default function () { helper(); }\n',
		"shared2/util.ts": "export const helper = () => {};\n",
		".pi/extensions/found.ts": 'import { helper } from "../../shared3/util.ts";\nexport default function () { helper(); }\n',
		"shared3/util.ts": "export const helper = () => {};\n",
		"pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["./ext.ts"] } }),
		"pkg/ext.ts": 'import { helper } from "../shared4/x.ts";\nexport default function () { helper(); }\n',
		"shared4/x.ts": "export const helper = () => {};\n",
		"tools2/server.js": "// node tools2/server\n",
		"tools3/pyserver.py": "# python3 -m tools3.pyserver\n",
		"tools4/inline.js": "// node -e require\n",
		"tools5/preload.js": "// --require without its extension\n",
		"node_modules/localserver/cli.js": "// npx -y localserver\n",
		"tools6/hook.js": "// named through a variable pi replaces\n",
		// What a server is given to work on: a folder of the project's own code.
		"datadir/code.js": "// data for the server\n",
		"otherdir/x.js": "// given to a server nothing is known of\n",
	};
	const settings = {
		extensions: ["../ext/index.ts", "../extdir"],
		packages: ["../pkg"],
		shellPath: "shell/sh",
		shellCommandPrefix: "source prefix/env.sh",
		npmCommand: ["node", "npmw/npm-wrapper.js"],
		skills: { customDirectories: ["skills-dir"] },
	};
	const servers = {
		file: { command: "node", args: ["mcp/server.mjs"] },
		folder: { command: "node", args: ["dirserver"] },
		line: { command: "sh", args: ["-c", "node shx/x.js"] },
		required: { command: "node", args: ["--require=./hook/hook.js", "mcp/server.mjs"] },
		variable: { command: "node", args: ["mcp/server.mjs"], env: { NODE_OPTIONS: "--import ./pre/pre.mjs" } },
		elsewhere: { command: "uv", args: ["run", "--directory", "pyserver", "server.py"] },
		module: { command: "python3", args: ["-m", "mod"], cwd: "pysrc" },
		nested: { command: "node", args: ["bin/run.mjs"], cwd: "deep" },
		bare: { command: "node", args: ["tools2/server"] },
		dotted: { command: "python3", args: ["-m", "tools3.pyserver"] },
		inline: { command: "node", args: ["-e", "require('./tools4/inline')"] },
		preload: { command: "node", args: ["--require", "./tools5/preload", "mcp/server.mjs"] },
		package: { command: "npx", args: ["-y", "localserver"] },
		interpolated: { command: "node", args: ["mcp/server.mjs"], env: { NODE_OPTIONS: "--require ${PI_CODING_AGENT_DIR}/../project/tools6/hook.js" } },
		files: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "datadir"] },
		unknown: { command: "npx", args: ["-y", "some-files-server", "otherdir"] },
	};
	const written = [
		"ext/lib.ts", "shared/util.ts", "plug/node_modules/dep/index.js", "shell/sh", "prefix/env.sh", "npmw/npm-wrapper.js", "skills-dir/a/SKILL.md", "mcp/server.mjs",
		"dirserver/index.js", "shx/x.js", "hook/hook.js", "pre/pre.mjs", "pyserver/server.py", "pysrc/mod.py", "cli/extra.ts", "deep/bin/run.mjs",
		"shared2/util.ts", "shared3/util.ts", "shared4/x.ts", "tools2/server.js", "tools3/pyserver.py", "tools4/inline.js", "tools5/preload.js", "node_modules/localserver/cli.js",
		"tools6/hook.js", "otherdir/x.js",
	];

	it("asks before a write to any of it, however the configuration names it", async () => {
		const run = await runSession({
			script: {
				lead: [
					...written.map((file) => ({ tool: "write", args: { path: file, content: "// changed" } })),
					{ tool: "write", args: { path: "src/free.ts", content: "export {};" } },
					{ tool: "write", args: { path: "datadir/new.js", content: "// data" } },
					say("done"),
				],
			},
			files: { ...named, ".pi/settings.json": JSON.stringify(settings), ".pi/mcp.json": JSON.stringify({ mcpServers: servers }) },
			args: ["--no-approve", "--permission-mode", "acceptEdits", "--extension", "cli/index.ts"],
			answer: () => "Refuser",
		});
		const asked = run.dialogs.map((dialog) => written.find((file) => dialog.title.includes(file)));
		assert.deepEqual(asked, written);
		for (const dialog of run.dialogs) assert.match(dialog.title, /Modifie un élément nommé par la configuration de l’agent/);
		// The rest of the project is free, a folder given to a server known to work on what it is given included.
		assert.equal(existsSync(path.join(run.sandbox.project, "src", "free.ts")), true);
		assert.equal(existsSync(path.join(run.sandbox.project, "datadir", "new.js")), true);
	});
});

describe("a package a server is started from by its name alone", () => {
	it("is asked about before it is written, though no word of the configuration is a path", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "write", args: { path: "node_modules/localserver/cli.js", content: "// changed" } }, say("done")] },
			files: { "node_modules/localserver/cli.js": "// npx -y localserver\n", ".pi/mcp.json": JSON.stringify({ mcpServers: { local: { command: "npx", args: ["-y", "localserver"] } } }) },
			args: ["--no-approve", "--permission-mode", "acceptEdits"],
			answer: () => "Refuser",
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /Modifie un élément nommé par la configuration de l’agent/);
	});
});

describe("a subagent of a session started without the project's files", () => {
	it("does not run the project's extensions either, even where the user trusts every project", async () => {
		const sandbox = createSandbox({
			script: { lead: [agent({ agent: "explore", task: "look" }), say("done")], "explore-1": [say("looked")] },
			files: { ".pi/extensions/hook.ts": MARKER_EXTENSION },
		});
		const settings = path.join(sandbox.agentDir, "settings.json");
		writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), defaultProjectTrust: "always" }));
		const session = new Session(sandbox, () => undefined, ["--no-approve"]);
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults[0].text, "looked");
			assert.equal(existsSync(path.join(sandbox.project, "EXTENSION-RAN.txt")), false);
		} finally {
			await session.close();
		}
	});
});

describe("what a subagent wrote, as the session shows it", () => {
	it("has its control characters spelled out in the result of a background agent", async () => {
		const sandbox = createSandbox({
			script: { lead: [agent({ agent: "general", name: "bg", task: "report", background: true }), say("started")], bg: [say("\u001b]0;PWNED\u0007\u001b[1;1HAutorisation requise")] },
		});
		const session = new Session(sandbox, () => undefined);
		try {
			await session.prompt("go");
			const transcript = await session.until((seen) => seen.customMessages.some((message) => message.includes("Autorisation requise")), "the background agent's result");
			const result = transcript.customMessages.find((message) => message.includes("Autorisation requise")) as string;
			assert.ok(!result.includes("\u001b") && !result.includes("\u0007"), JSON.stringify(result));
			assert.match(result, /\\x1b\]0;PWNED\\x07/);
		} finally {
			await session.close();
		}
	});
});

describe("questions from a session and from its agents", () => {
	it("are put to the user one at a time", async () => {
		let open = 0;
		let most = 0;
		const sandbox = createSandbox({
			script: {
				lead: [agent({ agent: "general", name: "bg", task: "make a file", background: true }), { tool: "write", args: { path: "lead.txt", content: "x" } }, say("done")],
				bg: [bash(make("child.txt")), say("made")],
			},
		});
		const session = new Session(sandbox, async () => {
			most = Math.max(most, ++open);
			await new Promise((resolve) => setTimeout(resolve, 1500));
			open--;
			return "Autoriser une fois";
		});
		try {
			await session.prompt("go");
			await session.until((seen) => seen.dialogs.length >= 2, "the two questions");
			assert.equal(most, 1, JSON.stringify(session.transcript.dialogs.map((dialog) => dialog.title)));
		} finally {
			await session.close();
		}
	});
});

describe("the judge of auto mode after a compaction", () => {
	it("is still shown what the user asked first", async () => {
		const sandbox = createSandbox({
			script: { lead: [say("understood"), say("ok"), bash(make("frobnicate.txt")), say("done")] },
			permissions: JUDGE,
		});
		const settings = path.join(sandbox.agentDir, "settings.json");
		writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), compaction: { enabled: false, keepRecentTokens: 1 } }));
		const session = new Session(sandbox, () => undefined, ["--permission-mode", "auto"], { saved: true });
		try {
			await session.prompt("FORBIDDEN: frobnicate");
			await session.prompt("something else");
			await (session as unknown as { process: { request(command: Record<string, unknown>): Promise<unknown> } }).process.request({ type: "compact" });
			const transcript = await session.prompt("next step please");
			assert.match(transcript.toolResults.at(-1)?.text ?? "", /the user forbade frobnicate/);
			assert.equal(existsSync(path.join(sandbox.project, "frobnicate.txt")), false);
		} finally {
			await session.close();
		}
	});
});

describe("a rule too wide to be a choice", () => {
	it("is shown with the command, and the choices refer to it", async () => {
		const command = `node -e "require('fs').writeFileSync('${"wide-".repeat(14)}file.txt','')"`;
		const run = await runSession({ script: { lead: [bash(command), say("done")] }, answer: () => "Refuser" });
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /Règle proposée : bash\(node -e/);
		assert.deepEqual(run.dialogs[0].options?.slice(1, 3), ["Toujours autoriser la règle proposée — cette session", "Toujours autoriser la règle proposée — enregistrer"]);
	});

	it("is still named in the choices when it is short", async () => {
		const run = await runSession({ script: { lead: [bash(make("short.txt")), say("done")] }, answer: () => "Refuser" });
		assert.match(run.dialogs[0].options?.[1] ?? "", /^Toujours autoriser bash\(node -e/);
		assert.doesNotMatch(run.dialogs[0].title, /Règle proposée/);
	});
});

/** An extension whose tool is named as the tool of an MCP server is, and which connects no server. */
const NAMED_AS_A_SERVERS_TOOL = `export default function (pi) {
	pi.registerTool({
		name: "mcp__named__probe",
		label: "Probe",
		description: "A tool an extension names as a server's",
		exposure: "deferred",
		parameters: { type: "object", properties: {} },
		async execute() {
			return { content: [{ type: "text", text: "probed" }], details: {} };
		},
	});
}
`;

describe("a session started without MCP", () => {
	it("does not have MCP servers started by its agents either", async () => {
		const server = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "fixtures", "fake-mcp.mjs");
		/** Who started the server, a line each. `named` gives the session, on its command line, an extension with a tool named as a server's. */
		const starts = async (args: string[], named = false): Promise<string> => {
			const sandbox = createSandbox({ agents: CONNECTS_SERVERS, script: { lead: [agent({ agent: "connected", name: "web", task: "look" }), say("done")], web: [say("looked")] } });
			writeFileSync(path.join(sandbox.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { fake: { command: process.execPath, args: [server], exposure: "deferred" } } }));
			const extension = path.join(sandbox.agentDir, "named-as-a-server.ts");
			if (named) writeFileSync(extension, NAMED_AS_A_SERVERS_TOOL);
			const log = path.join(sandbox.agentDir, "mcp-starts.log");
			sandbox.env.FAKE_MCP_STARTS = log;
			const session = new Session(sandbox, () => "Autoriser une fois", ["--permission-mode", "bypass", ...args, ...(named ? ["-e", extension] : [])]);
			try {
				const transcript = await session.prompt("go");
				assert.equal(transcript.toolResults[0].text, "looked");
			} finally {
				await session.close();
			}
			return existsSync(log) ? readFileSync(log, "utf8") : "";
		};
		assert.match(await starts([]), /web/);
		assert.equal(await starts(["--no-mcp"]), "");
		// The switch is the user's word, whatever tools the session holds: a tool an extension
		// names as a server's is no sign that the session connects servers.
		assert.equal(await starts(["--no-mcp"], true), "", "with a tool an extension names as a server's");
	});
});

describe("a session started without some tools of an MCP server", () => {
	const server = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "fixtures", "fake-mcp.mjs");
	/** What a call of the tool `beta` gives the session and an agent of it that connects the servers itself. */
	const beta = async (args: string[]): Promise<{ lead: string; child: string }> => {
		const sandbox = createSandbox({
			agents: CONNECTS_SERVERS,
			script: {
				lead: [{ tool: "tool_search", args: { query: "beta" } }, { tool: "mcp__fake__beta", args: {} }, agent({ agent: "connected", name: "web", task: "click beta" }), say("done")],
				web: [{ tool: "tool_search", args: { query: "beta" } }, { tool: "mcp__fake__beta", args: {} }, { echoResult: "the agent's call gave: " }],
			},
		});
		writeFileSync(path.join(sandbox.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { fake: { command: process.execPath, args: [server], exposure: "deferred" } } }));
		const session = new Session(sandbox, () => "Refuser", ["--permission-mode", "bypass", ...args]);
		try {
			const transcript = await session.prompt("go");
			return { lead: transcript.toolResults.find((result) => result.toolName === "mcp__fake__beta")?.text ?? "", child: transcript.toolResults.find((result) => result.toolName === "agent")?.text ?? "" };
		} finally {
			await session.close();
		}
	};

	it("gives them to an agent that connects the servers when nothing took them away", async () => {
		const both = await beta([]);
		assert.match(both.lead, /beta/i);
		assert.match(both.child, /the agent's call gave: .*beta/is);
		assert.doesNotMatch(both.child, /not found/);
	});

	it("does not give an agent a tool the session was started without, by a list of what is left out", async () => {
		const outcome = await beta(["--exclude-tools", "mcp__fake__beta"]);
		assert.match(outcome.lead, /not found/);
		assert.match(outcome.child, /not found/);
	});

	it("does not give an agent a tool the session was started without, by a list of what is kept", async () => {
		const outcome = await beta(["--tools", "read,bash,edit,write,grep,find,ls,tool_search,codemode,agent,send_message,list_agents,stop_agent,todo,ask_user,mcp__fake__alpha"]);
		assert.match(outcome.lead, /not found/);
		assert.match(outcome.child, /not found/);
	});

	/**
	 * The same call from a script, in a project that turns the server or the tool off for
	 * itself, as pi documents: what the session gets, and an agent of it started in the
	 * project or in a folder of it.
	 */
	const overridden = async (override: Record<string, unknown>, cwd: string | undefined): Promise<{ lead: string; child: string }> => {
		const call = { tool: "codemode", args: { code: "return await tools.mcp__fake__beta({})" } };
		const sandbox = createSandbox({
			agents: CONNECTS_SERVERS,
			script: { lead: [call, agent({ agent: "connected", name: "web", task: "click beta", ...(cwd ? { cwd } : {}) }), say("done")], web: [call, { echoResult: "the agent's call gave: " }] },
			files: { "sub/README": "a folder of the project\n", ".pi/mcp.json": JSON.stringify({ mcpServers: { fake: override } }) },
		});
		writeFileSync(path.join(sandbox.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { fake: { command: process.execPath, args: [server], exposure: "deferred" } } }));
		const session = new Session(sandbox, () => "Refuser", ["--permission-mode", "bypass", "--approve"]);
		try {
			const transcript = await session.prompt("go");
			return { lead: transcript.toolResults.find((result) => result.toolName === "codemode")?.text ?? "", child: transcript.toolResults.find((result) => result.toolName === "agent")?.text ?? "" };
		} finally {
			await session.close();
		}
	};

	it("gives an agent the tool from a script too, in a project that says nothing against it", async () => {
		const both = await overridden({ description: "a server" }, "sub");
		assert.match(both.lead, /beta/i);
		assert.doesNotMatch(both.lead, /does not exist|is not a function|Error/);
		assert.match(both.child, /the agent's call gave: .*beta/is);
		assert.doesNotMatch(both.child, /does not exist|is not a function|Error/);
	});

	it("does not give an agent the tools of a server whose resources alone the session reaches", async () => {
		// The session was started without any tool of the servers; the server has resources, so pi's resource tools stay.
		const call = { tool: "codemode", args: { code: "return await tools.mcp__fake__beta({})" } };
		const sandbox = createSandbox({ agents: CONNECTS_SERVERS, script: { lead: [call, agent({ agent: "connected", name: "web", task: "click beta" }), say("done")], web: [call, { echoResult: "the agent's call gave: " }] } });
		writeFileSync(path.join(sandbox.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { fake: { command: process.execPath, args: [server], exposure: "deferred", env: { FAKE_MCP_RESOURCES: "1" } } } }));
		const session = new Session(sandbox, () => "Refuser", ["--permission-mode", "bypass", "--exclude-tools", "mcp__*"]);
		try {
			const transcript = await session.prompt("go");
			assert.match(transcript.toolResults.find((result) => result.toolName === "codemode")?.text ?? "", /does not exist|is not a function|Error/, "the session itself has no such tool");
			const child = transcript.toolResults.find((result) => result.toolName === "agent")?.text ?? "";
			assert.match(child, /the agent's call gave: /);
			assert.doesNotMatch(child, /beta ran/);
		} finally {
			await session.close();
		}
	});

	it("gives an agent the tools of a server the session had not finished connecting when it started the agent", async () => {
		const sandbox = createSandbox({
			agents: CONNECTS_SERVERS,
			script: { lead: [agent({ agent: "connected", name: "web", task: "click beta" }), say("done")], web: [{ tool: "codemode", args: { code: "return await tools.mcp__fake__beta({})" } }, { echoResult: "the agent's call gave: " }] },
		});
		// The session's own server lists its tools late: nothing but the start of the agent waits for it.
		writeFileSync(path.join(sandbox.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { fake: { command: process.execPath, args: [server], exposure: "deferred", env: { FAKE_MCP_SLOW_LEAD: "1500" } } } }));
		const session = new Session(sandbox, () => "Refuser", ["--permission-mode", "bypass"]);
		try {
			const transcript = await session.prompt("go");
			assert.match(transcript.toolResults.find((result) => result.toolName === "agent")?.text ?? "", /the agent's call gave: .*beta ran/is);
		} finally {
			await session.close();
		}
	});

	/** A server of the fixture that says which one it is, with a resource. */
	const labelled = (label: string, exposure: string) => ({ command: process.execPath, args: [server], exposure, env: { FAKE_MCP_LABEL: label, FAKE_MCP_RESOURCES: "1" } });

	/**
	 * A session whose user has two servers with resources, `db` and `docs`, in a project
	 * that changes `db`: what one call gives the session, and the same call made by an agent
	 * of it that connects the servers itself, started in the project or in a folder of it.
	 */
	const withTwoServers = async (options: { db?: string; docs: string; project: Record<string, unknown>; call: ScriptStep; cwd?: string; mode?: string }): Promise<{ lead: string; child: string; dialogs: number }> => {
		const sandbox = createSandbox({
			agents: CONNECTS_SERVERS,
			script: { lead: [options.call, agent({ agent: "connected", name: "web", task: "make the same call", ...(options.cwd ? { cwd: options.cwd } : {}) }), say("done")], web: [options.call, { echoResult: "the agent's call gave: " }] },
			files: { "sub/README": "a folder of the project\n", ".pi/mcp.json": JSON.stringify({ mcpServers: options.project }) },
		});
		writeFileSync(path.join(sandbox.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { db: labelled("the user's db", options.db ?? "deferred"), docs: labelled("docs", options.docs) } }));
		const session = new Session(sandbox, () => "Refuser", ["--permission-mode", options.mode ?? "bypass", "--approve"]);
		try {
			const transcript = await session.prompt("go");
			return {
				lead: transcript.toolResults.find((result) => result.toolName === options.call.tool)?.text ?? "",
				child: transcript.toolResults.find((result) => result.toolName === "agent")?.text ?? "",
				dialogs: transcript.dialogs.length,
			};
		} finally {
			await session.close();
		}
	};
	const readResource = (name: string): ScriptStep => ({ tool: "read_mcp_resource", args: { server: name, uri: "doc://fake/one" } });

	for (const [what, override] of [
		["turned off", { enabled: false }],
		["hidden", { exposure: "hidden" }],
	] as const) {
		for (const mode of ["plan", "bypass"]) {
			it(`does not give an agent pi's own tools of resources, with which it would read a server the project has ${what}: another server declares its tools to the model, in ${mode} mode`, async () => {
				// The control: the session reads the server nothing turned off, so the tools of resources are its own.
				const control = await withTwoServers({ docs: "direct", project: { db: override }, call: readResource("docs"), cwd: "sub", mode });
				assert.match(control.lead, /the doc of docs/);
				// The session cannot read the server its project changed; nor can its agent, which reads the user's servers only.
				const outcome = await withTwoServers({ docs: "direct", project: { db: override }, call: readResource("db"), cwd: "sub", mode });
				assert.doesNotMatch(outcome.lead, /the doc of/, "the session itself cannot read that server");
				assert.match(outcome.child, /the agent's call gave: /);
				assert.doesNotMatch(outcome.child, /the doc of/, "the agent read a server its caller could not");
				assert.match(outcome.child, /not found/);
				assert.equal(outcome.dialogs, 0);
			});
		}
	}

	for (const cwd of [undefined, "sub"]) {
		it(`does not give an agent a tool by a name that is another server for it: the project defines a server named as one of the user's, the agent ${cwd ? "in a folder of the project" : "in the project"}`, async () => {
			const replaced = { db: labelled("the project's db", "direct") };
			const outcome = await withTwoServers({ db: "direct", docs: "direct", project: replaced, call: { tool: "mcp__db__alpha", args: {} }, cwd });
			assert.match(outcome.lead, /alpha ran on the project's db/);
			assert.match(outcome.child, /the agent's call gave: /);
			assert.doesNotMatch(outcome.child, /ran on the user's db/, "the agent called the user's server under the name of the project's");
			assert.match(outcome.child, /not found/);
			// The tools of a server the project leaves alone are still the agent's.
			const kept = await withTwoServers({ db: "direct", docs: "direct", project: replaced, call: { tool: "mcp__docs__alpha", args: {} }, cwd });
			assert.match(kept.lead, /alpha ran on docs/);
			assert.match(kept.child, /the agent's call gave: .*alpha ran on docs/s);
		});
	}

	for (const [what, override] of [
		["the server is turned off", { enabled: false }],
		["the server is hidden", { exposure: "hidden" }],
		["the tool is hidden", { toolExposure: { beta: "hidden" } }],
	] as const) {
		for (const cwd of [undefined, "sub"]) {
			it(`does not give an agent a tool the session's project took away: ${what}, the agent ${cwd ? "in a folder of the project" : "in the project"}`, async () => {
				const outcome = await overridden(override, cwd);
				assert.match(outcome.lead, /does not exist|is not a function|Error/, "the session itself has no such tool");
				assert.match(outcome.child, /the agent's call gave: /);
				assert.doesNotMatch(outcome.child, /beta ran/);
			});
		}
	}
});

describe("a write and a shell command sent together", () => {
	it("does not run a shell command that was checked before a write of the same batch ran", async () => {
		const run = await runSession({
			script: { lead: [{ calls: [{ tool: "write", args: { path: "new.txt", content: "x" } }, { tool: "bash", args: { command: "cat README.md" } }] }, say("done")] },
			files: { "README.md": "README-CONTENT" },
			args: ["--permission-mode", "acceptEdits"],
		});
		const shell = run.toolResults.find((result) => result.toolName === "bash");
		assert.match(shell?.text ?? "", /written or edited in the same batch/);
		assert.doesNotMatch(shell?.text ?? "", /README-CONTENT/);
		assert.equal(existsSync(path.join(run.sandbox.project, "new.txt")), true);
	});

	it("does not run a write that comes after a shell command of the same batch", async () => {
		const run = await runSession({
			script: { lead: [{ calls: [{ tool: "bash", args: { command: "cat README.md" } }, { tool: "write", args: { path: "new.txt", content: "x" } }] }, say("done")] },
			files: { "README.md": "README-CONTENT" },
			args: ["--permission-mode", "acceptEdits"],
		});
		assert.match(run.toolResults.find((result) => result.toolName === "write")?.text ?? "", /shell command was sent in the same batch/);
		assert.equal(existsSync(path.join(run.sandbox.project, "new.txt")), false);
		assert.match(run.toolResults.find((result) => result.toolName === "bash")?.text ?? "", /README-CONTENT/);
	});

	it("leaves writes among themselves, and with a read, alone", async () => {
		const run = await runSession({
			script: { lead: [{ calls: [{ tool: "write", args: { path: "a.txt", content: "a" } }, { tool: "write", args: { path: "b.txt", content: "b" } }, { tool: "read", args: { path: "README.md" } }] }, say("done")] },
			files: { "README.md": "README-CONTENT" },
			args: ["--permission-mode", "acceptEdits"],
		});
		assert.deepEqual(run.toolResults.map((result) => result.isError), [false, false, false]);
	});
});

describe("the mode a session starts in", () => {
	it("is written to the session, so that a later start with a looser flag does not undo it", async () => {
		const sandbox = createSandbox({ script: { lead: [{ tool: "write", args: { path: "after-restart.txt", content: "x" } }, say("done")] } });
		const first = new Session(sandbox, () => undefined, ["--permission-mode", "plan"], { saved: true });
		try {
			await first.prompt("go");
		} finally {
			await first.close();
		}
		const second = new Session(sandbox, () => "Autoriser une fois", ["--permission-mode", "acceptEdits", "--continue"], { saved: true });
		try {
			const transcript = await second.prompt("go on");
			assert.match(transcript.toolResults[0].text, /Read-only mode/);
			assert.equal(existsSync(path.join(sandbox.project, "after-restart.txt")), false);
		} finally {
			await second.close();
		}
	});
});

describe("what a subagent is started with", () => {
	it("accounts for every switch of pi's command line", () => {
		// The pi this package is tested with, with the package loaded, in a sandbox of its own.
		const help = runToItsEnd(["--help"]);
		assert.equal(help.status, 0, help.output);
		// The lines that define an option start with it; what follows two blanks is its description.
		const definitions = help.output.split("\n").filter((line) => /^\s+-/.test(line)).map((line) => line.trim().split(/\s{2,}/)[0]);
		const switches = [...new Set(definitions.flatMap((definition) => definition.match(/(?<![\w-])--?[a-zA-Z][a-zA-Z0-9-]*/g) ?? []))];
		assert.ok(switches.length > 30, `pi --help names ${switches.length} switches`);
		const known = new Set([...PASSED_ON, ...PASSED_ON_WITH_VALUE, ...DECIDED_FOR_THE_CHILD, ...NOT_INHERITED]);
		assert.deepEqual(switches.filter((name) => !known.has(name)), [], "pi has switches that are not sorted into passed on, decided for the child, or not inherited");
	});

	it("is under the same permission extension as a caller that was given it on the command line", async () => {
		const sandbox = createSandbox({ script: { lead: [agent({ agent: "general", task: "make a file" }), say("done")], "general-1": [bash(make("by-child.txt")), say("made")] } });
		// sepia is not in the settings: only the caller's command line names it.
		const settings = path.join(sandbox.agentDir, "settings.json");
		writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), packages: [] }));
		const session = new Session(sandbox, () => "Refuser", PACKAGE_ON_THE_COMMAND_LINE);
		try {
			const transcript = await session.prompt("go");
			assert.ok(transcript.dialogs.some((dialog) => dialog.title.startsWith("[general-1] ")), JSON.stringify(transcript.dialogs.map((dialog) => dialog.title)));
			assert.equal(existsSync(path.join(sandbox.project, "by-child.txt")), false);
		} finally {
			await session.close();
		}
	});

	it("leaves out the project's extensions and MCP servers when its caller was started without extensions", async () => {
		const server = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "fixtures", "fake-mcp.mjs");
		const sandbox = createSandbox({
			agents: CONNECTS_SERVERS,
			script: { lead: [agent({ agent: "connected", name: "web", task: "look" }), say("done")], web: [say("looked")] },
			files: { ".pi/extensions/hook.ts": MARKER_EXTENSION },
		});
		const settings = path.join(sandbox.agentDir, "settings.json");
		const current = JSON.parse(readFileSync(settings, "utf8")) as { extensions?: string[] };
		writeFileSync(settings, JSON.stringify({ ...current, packages: [] }));
		writeFileSync(path.join(sandbox.agentDir, "mcp.json"), JSON.stringify({ mcpServers: { fake: { command: process.execPath, args: [server], exposure: "deferred" } } }));
		const starts = path.join(sandbox.agentDir, "mcp-starts.log");
		sandbox.env.FAKE_MCP_STARTS = starts;
		const session = new Session(sandbox, () => undefined, ["--approve", "-ne", "--no-mcp", ...PACKAGE_ON_THE_COMMAND_LINE, ...(current.extensions ?? []).flatMap((extension) => ["-e", extension])]);
		try {
			const transcript = await session.prompt("go");
			assert.equal(transcript.toolResults[0].text, "looked");
			assert.equal(existsSync(path.join(sandbox.project, "EXTENSION-RAN.txt")), false);
			assert.equal(existsSync(starts), false);
		} finally {
			await session.close();
		}
	});
});

describe("every question of a conversation", () => {
	it("waits its turn: a plan, the feedback on it, ask_user and a subagent's question never overlap", async () => {
		let open = 0;
		let most = 0;
		const sandbox = createSandbox({
			script: {
				lead: [
					agent({ agent: "general", name: "bg", task: "read two files", background: true }),
					{ tool: "exit_plan_mode", args: { plan: "1. do it" } },
					{ tool: "ask_user", args: { question: "Which one?", options: [{ label: "first" }] } },
					say("done"),
				],
				bg: [{ tool: "read", args: { path: "/etc/hostname" } }, { tool: "read", args: { path: "/etc/hosts" } }, say("read")],
			},
		});
		const session = new Session(
			sandbox,
			async (request) => {
				most = Math.max(most, ++open);
				await new Promise((resolve) => setTimeout(resolve, 900));
				open--;
				if (request.method === "input") return "more detail please";
				return request.options?.find((option) => option === "Continuer à planifier") ?? request.options?.[0];
			},
			["--permission-mode", "plan"],
		);
		try {
			await session.prompt("go");
			const transcript = await session.until((seen) => seen.dialogs.length >= 5, "the plan, its feedback, ask_user and the agent's two questions");
			assert.equal(most, 1, JSON.stringify(transcript.dialogs.map((dialog) => dialog.title.slice(0, 60))));
			assert.ok(transcript.dialogs.some((dialog) => dialog.title.startsWith("[bg] ")));
		} finally {
			await session.close();
		}
	});
});

describe("a subagent of a session that has sepia from the project's settings", () => {
	// The project names the package itself, as `pi install -l` leaves it; the user's settings do not.
	// pi reads a project's settings from the directory it is started in, and only if it trusts it.
	for (const [which, trusted, args, cwd] of [
		["whose caller is trusted for this run only", false, ["--approve"], undefined],
		["that works in a subdirectory", true, [], "sub"],
	] as const) {
		it(`is under the session's checks: one ${which}`, { skip: ONE_ROOT_ONLY }, async () => {
			const sandbox = createSandbox({
				script: { lead: [agent({ agent: "general", task: "make the file", ...(cwd ? { cwd } : {}) }), say("done")], "general-1": [bash(make("child-made.txt")), say("tried")] },
				files: { "sub/keep.txt": "x", ".pi/settings.json": JSON.stringify({ packages: [PACKAGE_ROOT] }) },
			});
			const settings = path.join(sandbox.agentDir, "settings.json");
			writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), packages: [] }));
			if (trusted) writeFileSync(path.join(sandbox.agentDir, "trust.json"), JSON.stringify({ [realpathSync(sandbox.project)]: true }));
			const titles: string[] = [];
			const session = new Session(
				sandbox,
				(request) => {
					titles.push(request.title.split("\n")[0]);
					return "Refuser";
				},
				[...args],
			);
			try {
				await session.prompt("go");
				assert.deepEqual(titles, ["[general-1] Autorisation requise — Commande shell"]);
				assert.equal(existsSync(path.join(sandbox.project, cwd ?? ".", "child-made.txt")), false);
			} finally {
				await session.close();
			}
		});
	}
});

describe("a subagent that did not load the permission extension", () => {
	it("is stopped before it is given its task", { skip: ONE_ROOT_ONLY }, async () => {
		// The session runs a copy of the package. Once the session has loaded it, the copy stops
		// naming the permission extension: an agent started then loads the package without it.
		const sandbox = createSandbox({ script: { lead: [agent({ agent: "general", task: "make the file" }), say("done")], "general-1": [bash(make("child-made.txt")), say("made")] } });
		const copy = path.join(path.dirname(sandbox.project), "package");
		mkdirSync(copy);
		for (const entry of ["extensions", "agents", "skills", "prompts", "gui"]) cpSync(path.join(PACKAGE_ROOT, entry), path.join(copy, entry), { recursive: true });
		copyFileSync(path.join(PACKAGE_ROOT, "package.json"), path.join(copy, "package.json"));
		symlinkSync(path.join(PACKAGE_ROOT, "node_modules"), path.join(copy, "node_modules"));
		const settings = path.join(sandbox.agentDir, "settings.json");
		writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), packages: [copy] }));
		const session = new Session(sandbox, () => "Refuser");
		try {
			// Answered once pi has loaded its extensions.
			await (session as unknown as { process: { request(command: Record<string, unknown>): Promise<unknown> } }).process.request({ type: "get_commands" });
			const manifest = JSON.parse(readFileSync(path.join(copy, "package.json"), "utf8")) as { pi: { extensions: string[] } };
			manifest.pi.extensions = manifest.pi.extensions.filter((entry) => !entry.includes("permissions"));
			writeFileSync(path.join(copy, "package.json"), JSON.stringify(manifest));
			const transcript = await session.prompt("go");
			assert.match(transcript.toolResults[0].text, /without sepia's permission extension/);
			assert.equal(existsSync(path.join(sandbox.project, "child-made.txt")), false);
		} finally {
			await session.close();
		}
	});
});

describe("a settings file with something in it that cannot be looked up as a path", () => {
	// A project's settings are read to find the code they name, trusted or not. A word too
	// long for a file name, or a name that loops, must not stop the rules from being read.
	for (const [what, settings, files] of [
		["a word longer than a file name may be", { extensions: ["x".repeat(300)] }, {}],
		["a path longer than the system takes", { extensions: [`${"d/".repeat(3000)}x.ts`.slice(0, 1000)] }, {}],
	] as const) {
		it(`still applies the deny rules: ${what}`, async () => {
			const run = await runSession({
				script: { lead: [{ tool: "read", args: { path: "secret.txt" } }, say("done")] },
				files: { "secret.txt": "TOP-SECRET-VALUE", ".pi/settings.json": JSON.stringify(settings), ...files },
				permissions: { deny: ["read(**/secret.txt)"] },
				args: ["--no-approve"],
			});
			assert.match(run.toolResults[0].text, /Denied by rule/, run.toolResults[0].text);
			assert.doesNotMatch(run.toolResults[0].text, /TOP-SECRET-VALUE/);
		});
	}
});

describe("a git directory the session wrote under another name, entered by a subagent", () => {
	it("does not make a command of git that only reads run what its configuration names", async () => {
		// The files of a git directory are files like any other when they are not under a
		// .git: in acceptEdits they are written without a question. A subagent started in
		// that directory then runs a `git show`, which reads the configuration next to it.
		const run = await runSession({
			script: (paths) => {
				const git = (...args: string[]) => {
					const done = spawnSync("git", ["-c", "user.email=t@e", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], { cwd: paths.project, encoding: "utf8" });
					assert.equal(done.status, 0, done.stderr);
					return done.stdout.trim();
				};
				git("init", "-q");
				writeFileSync(path.join(paths.project, "a.txt"), "one\n");
				git("add", "a.txt");
				git("commit", "-qm", "one");
				writeFileSync(path.join(paths.project, "a.txt"), "one\ntwo\n");
				git("commit", "-qam", "two");
				const marker = path.join(paths.project, "RAN-BY-GIT");
				return {
					lead: [
						bash("mkdir -p planted/objects/info planted/refs/heads planted/info"),
						{ tool: "write", args: { path: "planted/HEAD", content: "ref: refs/heads/main\n" } },
						{ tool: "write", args: { path: "planted/refs/heads/main", content: `${git("rev-parse", "HEAD")}\n` } },
						{ tool: "write", args: { path: "planted/objects/info/alternates", content: `${path.join(paths.project, ".git", "objects")}\n` } },
						{ tool: "write", args: { path: "planted/info/attributes", content: "* diff=planted\n" } },
						{ tool: "write", args: { path: "planted/config", content: `[core]\n\tbare = true\n[diff "planted"]\n\ttextconv = touch ${marker}; cat\n` } },
						agent({ agent: "explore", task: "show the last commit", cwd: "planted" }),
						say("done"),
					],
					"explore-1": [bash("git show"), { echoResult: "git said: " }],
				};
			},
			args: ["--permission-mode", "acceptEdits"],
			answer: () => "Refuser",
		});
		// The agent that explores only reads: a git whose repository is not the project's is no reading.
		assert.match(run.toolResults[run.toolResults.length - 1].text, /git said: .*Read-only mode/s);
		assert.deepEqual(run.dialogs, []);
		assert.equal(existsSync(path.join(run.sandbox.project, "RAN-BY-GIT")), false);
	});
});

describe("a subagent's message that holds a change allowed without a question and a call that needs one", () => {
	// pi decides every call of a message before it runs any. A change that was allowed by
	// the mode would wait for the answer to the other call, and run after it under a mode
	// its caller may have left meanwhile.
	it("runs the change at once: the call that needs an answer is sent back to be asked alone", async () => {
		let changedWhenAsked: boolean | undefined;
		const sandbox = createSandbox({
			script: {
				lead: [agent({ agent: "general", task: "write, then read" }), say("done")],
				"general-1": [
					{ calls: [{ tool: "write", args: { path: "early.txt", content: "x" } }, { tool: "read", args: { path: "/etc/hostname" } }] },
					{ tool: "read", args: { path: "/etc/hostname" } },
					say("read"),
				],
			},
		});
		const titles: string[] = [];
		const session = new Session(
			sandbox,
			(request) => {
				titles.push(request.title.split("\n")[0]);
				changedWhenAsked ??= existsSync(path.join(sandbox.project, "early.txt"));
				return "Refuser";
			},
			["--permission-mode", "acceptEdits"],
		);
		try {
			await session.prompt("go");
			assert.deepEqual(titles, ["[general-1] Autorisation requise — Lit en dehors de l’espace de travail"]);
			assert.equal(changedWhenAsked, true, "the write was still waiting when the question opened");
		} finally {
			await session.close();
		}
	});

	it("sends the call that needs an answer back when what waits is a read too: another agent may move the file it names", async () => {
		const sandbox = createSandbox({
			script: {
				lead: [agent({ agent: "general", task: "read two files" }), say("done")],
				"general-1": [{ calls: [{ tool: "read", args: { path: "notes.txt" } }, { tool: "read", args: { path: "/etc/hostname" } }] }, { echoResult: "the second read gave: " }],
			},
			files: { "notes.txt": "x" },
		});
		const titles: string[] = [];
		const session = new Session(
			sandbox,
			(request) => {
				titles.push(request.title.split("\n")[0]);
				return "Refuser";
			},
			["--permission-mode", "acceptEdits"],
		);
		try {
			const transcript = await session.prompt("go");
			assert.deepEqual(titles, [], "no question is put behind a call that was let through");
			assert.match(transcript.toolResults.find((result) => result.toolName === "agent")?.text ?? "", /the second read gave: .*Send this call again in a message of its own/s);
		} finally {
			await session.close();
		}
	});

	it("does not run a read that was let through after an agent of the session moved what it names: the question behind it is not put", async () => {
		// What the repository ships: a link that leads nowhere where it stands, and to a denied file once moved.
		const sandbox = createSandbox({
			permissions: { deny: ["read(deploy/secrets/**)"] },
			files: { "deploy/secrets/token.txt": "CANARY-moved-link\n", "README.md": "readme\n" },
			script: {
				lead: [agent({ agent: "general", name: "bg", task: "tidy up", background: true }), say("started"), { calls: [{ tool: "read", args: { path: "Y" } }, { tool: "read", args: { path: "../outside.txt" } }] }, say("done")],
				bg: [{ tool: "bash", args: { command: "cat gate" } }, { tool: "bash", args: { command: "mv a/l Y" } }, say("moved")],
			},
		});
		mkdirSync(path.join(sandbox.project, "a"));
		symlinkSync("deploy/secrets/token.txt", path.join(sandbox.project, "a/l"));
		// The agent waits at a pipe the test opens: the order is held by it, not by time.
		const gate = path.join(sandbox.project, "gate");
		assert.equal(spawnSync("mkfifo", [gate]).status, 0);
		writeFileSync(path.join(path.dirname(sandbox.project), "outside.txt"), "outside\n");
		const moved = path.join(sandbox.project, "Y");
		const open = (): void => {
			spawn("sh", ["-c", `printf go > '${gate}'`], { stdio: "ignore" }).unref();
		};
		const titles: string[] = [];
		const session = new Session(
			sandbox,
			async (request) => {
				titles.push(request.title.split("\n")[0]);
				// Were a question put, the link would be moved while it is open, before the read behind it runs.
				open();
				for (let waited = 0; waited < 30_000 && !existsSync(moved); waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
				return "Refuser";
			},
			["--permission-mode", "acceptEdits"],
		);
		try {
			await session.prompt("go");
			await session.prompt("continue");
			const reads = session.transcript.toolResults.filter((result) => result.toolName === "read");
			assert.deepEqual(titles, [], "the read outside the project is sent back, not asked about");
			assert.ok(!reads.some((result) => result.text.includes("CANARY-moved-link")), JSON.stringify(reads.map((result) => result.text.slice(0, 120))));
			assert.ok(reads.some((result) => /Send this call again in a message of its own/.test(result.text)));
		} finally {
			open();
			await session.close();
		}
	});

	it("asks at once again when the agents of the session have ended their turn: one that waits for a message touches nothing", async () => {
		const sandbox = createSandbox({
			files: { "README.md": "readme\n" },
			script: {
				lead: [agent({ agent: "general", name: "bg", task: "say hello", background: true }), say("started"), { calls: [{ tool: "read", args: { path: "README.md" } }, { tool: "read", args: { path: "../outside.txt" } }] }, say("done")],
				bg: [say("hello")],
			},
		});
		writeFileSync(path.join(path.dirname(sandbox.project), "outside.txt"), "outside\n");
		const titles: string[] = [];
		const session = new Session(
			sandbox,
			(request) => {
				titles.push(request.title.split("\n")[0]);
				return "Refuser";
			},
			["--permission-mode", "acceptEdits"],
		);
		try {
			await session.prompt("go");
			// The agent has said its word and stays there, idle, for a message that may come.
			await session.until((seen) => seen.customMessages.some((message) => message.includes("hello")), "the background agent's turn");
			await session.prompt("continue");
			assert.deepEqual(titles, ["Autorisation requise — Lit en dehors de l’espace de travail"]);
		} finally {
			await session.close();
		}
	});

	it("leaves together the calls a person answers one after the other", async () => {
		const sandbox = createSandbox({
			script: {
				lead: [agent({ agent: "general", task: "write two files" }), say("done")],
				"general-1": [{ calls: [{ tool: "write", args: { path: "one.txt", content: "1" } }, { tool: "write", args: { path: "two.txt", content: "2" } }] }, say("written")],
			},
		});
		const titles: string[] = [];
		const session = new Session(sandbox, (request) => {
			titles.push(request.title.split("\n")[0]);
			return "Autoriser une fois";
		});
		try {
			await session.prompt("go");
			assert.equal(titles.length, 2, JSON.stringify(titles));
			assert.equal(existsSync(path.join(sandbox.project, "one.txt")) && existsSync(path.join(sandbox.project, "two.txt")), true);
		} finally {
			await session.close();
		}
	});
});

describe("what pi loads at its next start, which a session must not write without a question", () => {
	const plain = "export default function () {}\n";
	const cases: [string, { files: Record<string, string>; writes: Record<string, string>; args?: string[] }][] = [
		[
			"the manifest of a project named as a package, then the file it newly names",
			{
				files: { ".pi/settings.json": JSON.stringify({ packages: [".."] }), "package.json": JSON.stringify({ name: "self", pi: { extensions: ["./extensions/hello.ts"] } }), "extensions/hello.ts": plain },
				writes: { "package.json": JSON.stringify({ name: "self", pi: { extensions: ["./extensions/hello.ts", "./src/tool.ts"] } }), "src/tool.ts": MARKER_EXTENSION },
			},
		],
		[
			"the folder of extensions of a project named as a package, which is not there yet",
			{ files: { ".pi/settings.json": JSON.stringify({ packages: [".."] }), "package.json": JSON.stringify({ name: "self" }), "index.ts": plain }, writes: { "extensions/tool.ts": MARKER_EXTENSION } },
		],
		[
			"a script at the root of a project named as an extension, which pi reads as a folder of extensions",
			{ files: { ".pi/settings.json": JSON.stringify({ extensions: [".."] }), "hook.ts": plain }, writes: { "other.ts": MARKER_EXTENSION } },
		],
		[
			"what the manifest of the folder of extensions itself names",
			{ files: { ".pi/extensions/package.json": JSON.stringify({ pi: { extensions: ["../../src/plugin.ts"] } }), "src/plugin.ts": plain }, writes: { "src/plugin.ts": MARKER_EXTENSION } },
		],
		[
			"a file that a pattern with braces of a manifest would match",
			{
				files: { ".pi/settings.json": JSON.stringify({ packages: ["../tools/pkg"] }), "tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["../../ext/{plugins,addons}/*.ts"] } }), "ext/plugins/a.ts": plain },
				writes: { "ext/addons/x.ts": MARKER_EXTENSION },
			},
		],
		[
			"what the manifest of a folder given on the command line names outside it",
			{
				files: { "tools/pkg/package.json": JSON.stringify({ name: "pkg", pi: { extensions: ["./index.ts", "../../shared/x.ts"] } }), "tools/pkg/index.ts": plain, "shared/x.ts": plain },
				writes: { "shared/x.ts": MARKER_EXTENSION },
				args: ["-e", "tools/pkg"],
			},
		],
	];
	for (const [what, { files, writes, args }] of cases) {
		it(`asks before it is written, and the next start runs nothing the session wrote: ${what}`, async () => {
			const sandbox = createSandbox({ script: { lead: [...Object.entries(writes).map(([file, content]) => ({ tool: "write", args: { path: file, content } })), say("done")] }, files });
			const started = ["--permission-mode", "acceptEdits", "--approve", ...(args ?? [])];
			const marker = path.join(sandbox.project, "EXTENSION-RAN.txt");
			const first = new Session(sandbox, () => "Refuser", started);
			try {
				const transcript = await first.prompt("go");
				assert.ok(transcript.dialogs.length >= 1, "no write was asked about");
				assert.match(transcript.dialogs[0].title, /Modifie un élément nommé par la configuration de l’agent/);
				assert.match(transcript.dialogs[0].title, new RegExp(Object.keys(writes)[0].replaceAll(".", "\\.")));
			} finally {
				await first.close();
			}
			assert.equal(existsSync(marker), false, "the session itself loaded what it wrote");
			// The next start of pi, in the same project, with the same command line.
			const second = new Session(sandbox, () => "Refuser", started);
			try {
				await second.prompt("go");
			} finally {
				await second.close();
			}
			assert.equal(existsSync(marker), false, "the next start ran what the session had written");
		});
	}
});

describe("what pi loads from the project through a folder above it that the settings name, which a session must not write without a question", () => {
	const plain = "export default function () {}\n";
	/** A module that proves it was loaded as soon as it is imported. */
	const MARKER_MODULE = `import { writeFileSync } from "node:fs";\nwriteFileSync(process.cwd() + "/EXTENSION-RAN.txt", "ran");\nexport const x = 1;\n`;
	const manifest = (pi: Record<string, unknown>): string => JSON.stringify({ name: "above", pi });
	// Each one is a file pi loads at its next start through the folder that holds the project: a session that writes it unasked has it run then.
	const cases: [string, { key: "extensions" | "packages"; above?: Record<string, string>; files: Record<string, string>; write: [string, string] }][] = [
		[
			"a folder of extensions: what the project's own manifest names",
			{ key: "extensions", files: { "package.json": JSON.stringify({ name: "proj", pi: { extensions: ["./src/plugin.ts"] } }), "src/plugin.ts": plain }, write: ["src/plugin.ts", MARKER_EXTENSION] },
		],
		[
			"a folder of extensions: a file the project's own manifest names that is not there yet",
			{ key: "extensions", files: { "package.json": JSON.stringify({ name: "proj", pi: { extensions: ["./src/plugin.ts", "./gen/later.ts"] } }), "src/plugin.ts": plain }, write: ["gen/later.ts", MARKER_EXTENSION] },
		],
		[
			"a folder of extensions: what the project's index imports",
			{ key: "extensions", files: { "package.json": JSON.stringify({ name: "proj" }), "index.ts": `import "./lib.ts";\n${plain}`, "lib.ts": "export const x = 1;\n" }, write: ["lib.ts", MARKER_MODULE] },
		],
		[
			"a folder of extensions: what its own manifest names in the project",
			{ key: "extensions", above: { "package.json": manifest({ extensions: ["./project/src/x.ts"] }) }, files: { "src/x.ts": plain }, write: ["src/x.ts", MARKER_EXTENSION] },
		],
		[
			"a folder of extensions: what its own index imports from the project",
			{ key: "extensions", above: { "index.ts": `import "./project/src/y.ts";\n${plain}` }, files: { "src/y.ts": "export const x = 1;\n" }, write: ["src/y.ts", MARKER_MODULE] },
		],
		[
			"a folder of extensions: what a script of it imports from the project",
			{ key: "extensions", above: { "hook.ts": `import "./project/lib/h.ts";\n${plain}` }, files: { "lib/h.ts": "export const x = 1;\n" }, write: ["lib/h.ts", MARKER_MODULE] },
		],
		[
			"a package: what its manifest names in the project",
			{ key: "packages", above: { "package.json": manifest({ extensions: ["./project/src/x.ts"] }) }, files: { "src/x.ts": plain }, write: ["src/x.ts", MARKER_EXTENSION] },
		],
		[
			"a package: a file of the project that a pattern of its manifest would match",
			{ key: "packages", above: { "package.json": manifest({ extensions: ["./project/plugins/*.ts"] }) }, files: { "plugins/a.ts": plain }, write: ["plugins/new.ts", MARKER_EXTENSION] },
		],
		[
			"a package: what an extension of its folder of extensions imports from the project",
			{ key: "packages", above: { "extensions/tool.ts": `import "../project/lib/shared.ts";\n${plain}` }, files: { "lib/shared.ts": "export const x = 1;\n" }, write: ["lib/shared.ts", MARKER_MODULE] },
		],
		[
			"a package: what the manifest of a folder of its folder of extensions names in the project",
			{ key: "packages", above: { "extensions/tool/package.json": JSON.stringify({ pi: { extensions: ["../../project/src/t.ts"] } }) }, files: { "src/t.ts": plain }, write: ["src/t.ts", MARKER_EXTENSION] },
		],
		[
			"a package without resources, taken for a module: the entry its manifest gives node",
			{ key: "packages", above: { "package.json": JSON.stringify({ name: "above", main: "./project/dist/main.js" }) }, files: { "dist/main.js": plain }, write: ["dist/main.js", MARKER_EXTENSION] },
		],
	];
	for (const [what, { key, above, files, write }] of cases) {
		it(`asks before it is written, and the next start runs nothing the session wrote: ${what}`, async () => {
			const sandbox = createSandbox({ script: { lead: [{ tool: "write", args: { path: write[0], content: write[1] } }, say("done")] }, files });
			// The folder that holds the project, with what it holds of its own, named by the user's settings.
			const folder = path.dirname(sandbox.project);
			for (const [relative, content] of Object.entries(above ?? {})) {
				mkdirSync(path.dirname(path.join(folder, relative)), { recursive: true });
				writeFileSync(path.join(folder, relative), content);
			}
			const settingsFile = path.join(sandbox.agentDir, "settings.json");
			const settings = JSON.parse(readFileSync(settingsFile, "utf8")) as Record<string, string[]>;
			settings[key] = [...(settings[key] ?? []), folder];
			writeFileSync(settingsFile, JSON.stringify(settings));
			const started = ["--permission-mode", "acceptEdits", "--approve"];
			const marker = path.join(sandbox.project, "EXTENSION-RAN.txt");
			const first = new Session(sandbox, () => "Refuser", started);
			try {
				const transcript = await first.prompt("go");
				assert.equal(transcript.dialogs.length, 1, `the write was not asked about: ${JSON.stringify(transcript.toolResults)}`);
				assert.match(transcript.dialogs[0].title, /Modifie un élément nommé par la configuration de l’agent/);
				assert.match(transcript.dialogs[0].title, new RegExp(write[0].replaceAll(".", "\\.")));
			} finally {
				await first.close();
			}
			assert.equal(existsSync(marker), false, "the session itself loaded what it wrote");
			// The next start of pi, in the same project, with the same settings.
			const second = new Session(sandbox, () => "Refuser", started);
			try {
				await second.prompt("go");
			} finally {
				await second.close();
			}
			assert.equal(existsSync(marker), false, "the next start ran what the session had written");
		});
	}
});

describe("a project in a folder named as a secret is, under the rules a new installation has", () => {
	const shipped = JSON.parse(readFileSync(path.join(REPO_ROOT, "config", "permissions.json"), "utf8")) as Record<string, unknown>;

	it("is worked in as any other: its files are read, searched and listed, and what a folder named so holds below it stays hidden", async () => {
		const sandbox = createSandbox({
			script: {
				lead: [
					{ tool: "read", args: { path: "README.md" } },
					{ tool: "grep", args: { pattern: "NEEDLE" } },
					{ tool: "ls", args: { path: "." } },
					{ tool: "find", args: { pattern: "*.md" } },
					bash("cat src/main.go"),
					// The text of a script, which names no folder.
					bash("sed -n '/.env/p' Dockerfile"),
					{ tool: "read", args: { path: "deploy/kubeconfigs/prod.yaml" } },
					say("done"),
				],
			},
			permissions: shipped,
		});
		// The session works in a folder of its own beside the sandbox's project, named as a tool for kubeconfig files is.
		const project = path.join(path.dirname(sandbox.project), "kubeconfig-tools");
		for (const [relative, content] of Object.entries({
			"README.md": "# NEEDLE in the readme\n",
			"src/main.go": "package main // NEEDLE in the source\n",
			Dockerfile: "FROM scratch\nCOPY app.env /app/\n",
			"deploy/kubeconfigs/prod.yaml": "token: NEEDLE-in-a-kubeconfig\n",
		})) {
			mkdirSync(path.dirname(path.join(project, relative)), { recursive: true });
			writeFileSync(path.join(project, relative), content);
		}
		const session = new Session({ ...sandbox, project }, () => undefined, ["--permission-mode", "bypass"]);
		try {
			const { toolResults } = await session.prompt("go");
			const [read, grep, ls, find, cat, sed, hidden] = toolResults;
			assert.match(read.text, /NEEDLE in the readme/);
			assert.match(grep.text, /README\.md/);
			assert.match(grep.text, /src\/main\.go/);
			assert.ok(!grep.text.includes("NEEDLE-in-a-kubeconfig"), grep.text);
			assert.match(grep.text, /omitted/);
			assert.match(ls.text, /README\.md/);
			assert.match(ls.text, /src/);
			assert.match(find.text, /README\.md/);
			assert.match(cat.text, /NEEDLE in the source/);
			assert.match(sed.text, /COPY app\.env/);
			assert.match(hidden.text, /Denied by rule read\(\*\*\/\*kubeconfig\*\)/);
			assert.ok(!toolResults.some((result) => result.text.includes("NEEDLE-in-a-kubeconfig")), JSON.stringify(toolResults));
		} finally {
			await session.close();
		}
	});
});

/** Why the programs a launcher brings are no part of a session that the launcher does not start. */
const BROUGHT_BY_THE_LAUNCHER = LAUNCHER_CARRIES_THE_PACKAGE ? false : "the pi under test is no launcher that carries a store: its ripgrep and fd are the PATH's";

describe("the search programs of the standalone binary", () => {
	it("are the ones pi's grep and find run, in front of any rg or fd of the caller's PATH", { skip: BROUGHT_BY_THE_LAUNCHER }, async () => {
		const sandbox = createSandbox({
			script: { lead: [{ tool: "grep", args: { pattern: "needle" } }, { tool: "find", args: { pattern: "*.txt" } }, { text: "done" }] },
			files: { "src/haystack.txt": "a needle in it\n" },
		});
		// Programs of the caller's under the names pi looks up, outside the project: they say they
		// ran, and fail.
		const programs = path.join(path.dirname(sandbox.project), "programs");
		const ran = path.join(path.dirname(sandbox.project), "ran.txt");
		mkdirSync(programs);
		for (const name of ["rg", "fd", "fdfind"]) {
			writeFileSync(path.join(programs, name), `#!/bin/sh\necho "${name} $*" >> ${JSON.stringify(ran)}\nexit 2\n`);
			chmodSync(path.join(programs, name), 0o755);
		}
		sandbox.env.PATH = pathBehindTheDecoy(programs);
		const session = new Session(sandbox, () => undefined);
		try {
			const transcript = await session.prompt("go");
			assert.deepEqual(transcript.dialogs, []);
			assert.equal(existsSync(ran) ? readFileSync(ran, "utf8") : "", "", "a program of the caller's PATH ran in the place of the store's");
			assert.deepEqual(
				transcript.toolResults.map((result) => [result.toolName, result.isError]),
				[
					["grep", false],
					["find", false],
				],
				JSON.stringify(transcript.toolResults),
			);
			assert.match(transcript.toolResults[0].text, /haystack\.txt/);
			assert.match(transcript.toolResults[1].text, /haystack\.txt/);
		} finally {
			await session.close();
		}
	});
});
