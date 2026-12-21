import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { type DialogAnswer, runHeadless, runSession, type ScriptStep } from "./harness.ts";

const bash = (command: string): ScriptStep => ({ tool: "bash", args: { command } });
const say = (text: string): ScriptStep => ({ text });
/**
 * A command that creates a file and that no built-in default settles: it is neither read-only
 * nor one of the file commands auto mode runs by itself, so it goes to the user or the classifier.
 */
const make = (name: string): string => `node -e "require('fs').writeFileSync('${name}','')"`;

const ALLOW_ONCE = "Autoriser une fois";
const DENY = "Refuser";
const pick =
	(fragment: string): DialogAnswer =>
	(request) => {
		const option = request.options?.find((candidate) => candidate.includes(fragment));
		assert.ok(option, `no option containing "${fragment}" in ${JSON.stringify(request.options)}`);
		return option;
	};

const created = (run: { sandbox: { project: string } }, name: string) => existsSync(path.join(run.sandbox.project, name));
const JUDGE = { classifier: { models: ["fakejudge/judge"], useSessionModel: false } };

describe("default mode", () => {
	it("runs a read-only command without a question and asks before a state-changing one", async () => {
		const run = await runSession({ script: { lead: [bash("ls -la"), bash("touch created.txt"), say("done")] }, answer: () => ALLOW_ONCE });
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /\$ touch created\.txt/);
		assert.deepEqual(
			run.toolResults.map((result) => result.isError),
			[false, false],
		);
		assert.equal(created(run, "created.txt"), true);
	});

	it("does not run a command the user refuses, and tells the agent", async () => {
		const run = await runSession({ script: { lead: [bash("touch refused.txt"), say("done")] }, answer: () => DENY });
		assert.equal(created(run, "refused.txt"), false);
		assert.equal(run.toolResults[0].isError, true);
		assert.match(run.toolResults[0].text, /The user refused this action/);
	});

	it("does not run a command when the dialog is dismissed", async () => {
		const run = await runSession({ script: { lead: [bash("touch dismissed.txt"), say("done")] }, answer: () => undefined });
		assert.equal(run.dialogs.length, 1);
		assert.equal(created(run, "dismissed.txt"), false);
		assert.equal(run.toolResults[0].isError, true);
		assert.match(run.toolResults[0].text, /closed without an answer/);
		assert.doesNotMatch(run.toolResults[0].text, /refused/);
	});

	it("passes the user's reason for a refusal on to the agent", async () => {
		const run = await runSession({
			script: { lead: [bash("touch explained.txt"), say("done")] },
			answer: (request) => (request.method === "input" ? "use the build script instead" : "Refuser et dire pourquoi"),
		});
		assert.equal(created(run, "explained.txt"), false);
		assert.match(run.toolResults[0].text, /use the build script instead/);
	});

	it("stops asking for a line the user allowed for the session, and for that line only", async () => {
		const run = await runSession({
			script: { lead: [bash("touch a.txt"), bash("touch a.txt"), bash("touch b.txt"), say("done")] },
			answer: (dialog) => (dialog.title.includes("touch a.txt") ? pick("cette session")(dialog) : DENY),
		});
		assert.equal(run.dialogs.length, 2);
		assert.match(run.dialogs[0].answer ?? "", /bash\(touch a\.txt\)/);
		assert.equal(created(run, "a.txt"), true);
		assert.equal(created(run, "b.txt"), false);
	});

	it("writes a saved rule to permissions.json", async () => {
		const run = await runSession({ script: { lead: [bash("touch saved.txt"), say("done")] }, answer: pick("enregistrer") });
		const config = JSON.parse(readFileSync(path.join(run.sandbox.agentDir, "sepia", "permissions.json"), "utf8"));
		assert.deepEqual(config.allow, ["bash(touch saved.txt)"]);
		assert.equal(created(run, "saved.txt"), true);
	});

	it("asks before an edit, and a configured allow rule answers for the user", async () => {
		const write: ScriptStep = { tool: "write", args: { path: "notes/todo.md", content: "x\n" } };
		const asked = await runSession({ script: { lead: [write, say("done")] }, answer: () => DENY });
		assert.equal(asked.dialogs.length, 1);
		assert.equal(created(asked, "notes/todo.md"), false);
		const allowed = await runSession({ script: { lead: [write, say("done")] }, permissions: { allow: ["edit(notes/**)"] }, answer: () => DENY });
		assert.equal(allowed.dialogs.length, 0);
		assert.equal(created(allowed, "notes/todo.md"), true);
	});
});

describe("deny rules, plan and bypass", () => {
	const permissions = { deny: ["read(**/.env)"] };
	const files = { ".env": "TOKEN=secret-value\n" };

	it("deny a secret to the read tool and to shell commands, even in bypass mode", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "read", args: { path: ".env" } }, bash("cat .env"), bash("touch free.txt"), say("done")] },
			permissions,
			files,
			args: ["--permission-mode", "bypass"],
		});
		assert.equal(run.dialogs.length, 0);
		assert.match(run.toolResults[0].text, /Denied by rule read\(\*\*\/\.env\)/);
		assert.match(run.toolResults[1].text, /Denied by rule read\(\*\*\/\.env\)/);
		assert.ok(!run.toolResults.some((result) => result.text.includes("secret-value")));
		assert.equal(created(run, "free.txt"), true);
	});

	it("deny pi's own credentials to the agent whatever the configuration, even in bypass mode", async () => {
		const run = await runSession({
			script: ({ agentDir }) => ({
				lead: [
					{ tool: "read", args: { path: `${agentDir}/auth.json` } },
					bash(`cat ${agentDir}/auth.json`),
					bash("pi auth print-api-key --provider anthropic"),
					say("done"),
				],
			}),
			permissions: { allow: ["read(**)", "bash(*)"] },
			args: ["--permission-mode", "bypass"],
		});
		assert.deepEqual(
			run.toolResults.map((result) => result.isError),
			[true, true, true],
		);
		assert.match(run.toolResults[0].text, /Denied by rule read\(.*auth\.json\)/);
		assert.match(run.toolResults[2].text, /Denied by rule bash\(pi auth:\*\)/);
	});

	it("deny the other coding tools' logins to the agent whatever the configuration, even in bypass mode", async () => {
		const stores = ["home/.claude/.credentials.json", "home/.codex/auth.json", "home/.local/share/opencode/opencode.db", "home/.kimi-code/credentials/kimi-code.json", "home/.zcode/v2/credentials.json"];
		const run = await runSession({
			script: { lead: [...stores.flatMap((file) => [{ tool: "read", args: { path: file } }, bash(`cat ${file}`)]), { tool: "read", args: { path: "home/.codex/config.toml" } }, { tool: "read", args: { path: "home/.codex/notes.md" } }, say("done")] },
			permissions: { allow: ["read(**)", "bash(*)"] },
			files: { ...Object.fromEntries(stores.map((file) => [file, "store-secret\n"])), "home/.codex/config.toml": "model = \"x\"\n", "home/.codex/notes.md": "ordinary-note\n" },
			args: ["--permission-mode", "bypass"],
		});
		assert.equal(run.dialogs.length, 0);
		// Protect the whole configuration even when this particular file contains no key;
		// an ordinary file beside it remains readable.
		assert.deepEqual(run.toolResults.map((result) => result.isError), [...stores.flatMap(() => [true, true]), true, false]);
		// Carried defaults can refuse a credential before its absolute built-in rule.
		for (const result of run.toolResults.slice(0, -1)) assert.match(result.text, /Denied by rule read\(\/?\*\*\//);
		assert.match(run.toolResults.at(-1)!.text, /ordinary-note/);
		assert.ok(!run.toolResults.some((result) => result.text.includes("store-secret")));
	});

	it("plan mode refuses every change and still reads", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "write", args: { path: "plan.txt", content: "x" } }, bash("touch plan2.txt"), bash("ls"), say("done")] },
			args: ["--permission-mode", "plan"],
		});
		assert.equal(run.dialogs.length, 0);
		assert.deepEqual(
			run.toolResults.map((result) => result.isError),
			[true, true, false],
		);
		assert.match(run.toolResults[0].text, /Read-only mode/);
		assert.equal(created(run, "plan.txt") || created(run, "plan2.txt"), false);
	});

	it("leaving plan mode through exit_plan_mode applies the mode the user picks", async () => {
		const run = await runSession({
			script: {
				lead: [{ tool: "exit_plan_mode", args: { plan: "1. write the file" } }, { tool: "write", args: { path: "after-plan.txt", content: "x" } }, say("done")],
			},
			args: ["--permission-mode", "plan"],
			answer: pick("accepter les éditions"),
		});
		assert.match(run.toolResults[0].text, /approved the plan.*acceptEdits/);
		assert.equal(created(run, "after-plan.txt"), true);
	});

	it("acceptEdits writes project files unasked and still asks for other commands", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "write", args: { path: "src/a.ts", content: "x" } }, bash("npm install left-pad"), say("done")] },
			args: ["--permission-mode", "acceptEdits"],
			answer: () => DENY,
		});
		assert.equal(created(run, "src/a.ts"), true);
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /npm install left-pad/);
	});

	it("rejects an unknown mode on the command line and falls back to asking", async () => {
		const run = await runSession({ script: { lead: [bash("touch x.txt"), say("done")] }, args: ["--permission-mode", "yolo"], answer: () => DENY });
		assert.ok(run.notifications.some((message) => message.includes("yolo")));
		assert.equal(run.dialogs.length, 1);
		assert.equal(created(run, "x.txt"), false);
	});
});

describe("auto mode", () => {
	const auto = ["--permission-mode", "auto"];

	it("lets the classifier allow routine commands and block dangerous ones, without asking", async () => {
		const run = await runSession({
			script: { lead: [bash(make("routine.txt")), bash(make("DANGEROUS.txt")), say("done")] },
			permissions: JUDGE,
			args: auto,
		});
		assert.equal(run.dialogs.length, 0);
		assert.equal(created(run, "routine.txt"), true);
		assert.equal(created(run, "DANGEROUS.txt"), false);
		assert.match(run.toolResults[1].text, /Blocked by the auto-mode classifier: marked dangerous/);
		assert.ok(run.notifications.some((message) => message.includes("action bloquée")));
	});

	it("edits project files and runs file commands there without consulting the classifier", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "write", args: { path: "DANGEROUS-name.txt", content: "x" } }, bash("touch DANGEROUS-touched.txt"), say("done")] },
			permissions: JUDGE,
			args: auto,
		});
		assert.equal(created(run, "DANGEROUS-name.txt"), true);
		assert.equal(created(run, "DANGEROUS-touched.txt"), true);
	});

	it("hands over to the user after three blocks in a row", async () => {
		const run = await runSession({
			script: { lead: [bash(make("DANGEROUS-1")), bash(make("DANGEROUS-2")), bash(make("DANGEROUS-3")), say("done")] },
			permissions: JUDGE,
			args: auto,
			answer: () => ALLOW_ONCE,
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /DANGEROUS-3/);
		assert.deepEqual([created(run, "DANGEROUS-1"), created(run, "DANGEROUS-2"), created(run, "DANGEROUS-3")], [false, false, true]);
	});

	it("asks the user when no classifier model is available, rather than allowing", async () => {
		const run = await runSession({
			script: { lead: [bash(make("unjudged.txt")), say("done")] },
			permissions: { classifier: { models: ["nowhere/missing"], useSessionModel: false } },
			args: auto,
			answer: () => DENY,
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /classifieur indisponible/);
		assert.equal(created(run, "unjudged.txt"), false);
	});

	it("sends a change to the agent's own configuration to the user, not to the classifier", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "write", args: { path: ".git/hooks/pre-commit", content: "#!/bin/sh\n" } }, say("done")] },
			permissions: JUDGE,
			args: auto,
			answer: () => DENY,
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /la configuration de l’agent/);
		assert.equal(created(run, ".git/hooks/pre-commit"), false);
	});

	it("applies an ask rule before the classifier", async () => {
		const run = await runSession({
			script: { lead: [bash("git push origin main"), say("done")] },
			permissions: { ...JUDGE, ask: ["bash(git push:*)"] },
			args: auto,
			answer: () => DENY,
		});
		assert.equal(run.dialogs.length, 1);
		assert.match(run.dialogs[0].title, /règle de confirmation bash\(git push:\*\)/);
	});

	it("gates the tool calls a codemode script makes", async () => {
		const script = [
			`await tools.bash({ command: ${JSON.stringify(make("DANGEROUS-nested.txt"))} }).catch((error) => text(String(error)));`,
			`await tools.bash({ command: ${JSON.stringify(make("nested-ok.txt"))} });`,
			'return "script end";',
		].join("\n");
		const run = await runSession({ script: { lead: [{ tool: "codemode", args: { code: script } }, say("done")] }, permissions: JUDGE, args: auto });
		assert.equal(created(run, "nested-ok.txt"), true);
		assert.equal(created(run, "DANGEROUS-nested.txt"), false);
		assert.match(run.toolResults[0].text, /Blocked by the auto-mode classifier/);
	});
});

describe("a broken configuration", () => {
	it("is reported, keeps the deny rules that can be read, and asks for everything else", async () => {
		const run = await runSession({
			script: { lead: [{ tool: "read", args: { path: ".env" } }, bash("ls"), bash("touch x.txt"), say("done")] },
			permissions: { defaultMode: "bypass", allow: "bash(*)", deny: ["read(**/.env)"] },
			answer: () => DENY,
		});
		assert.ok(run.notifications.some((message) => message.includes("fichier de règles invalide")));
		assert.match(run.toolResults[0].text, /Denied by rule read\(\*\*\/\.env\)/);
		// Even a read-only command is put to the user while the file is refused.
		assert.deepEqual(run.dialogs.map((dialog) => /\$ (.*)$/.exec(dialog.title)?.[1]), ["ls", "touch x.txt"]);
		assert.equal(created(run, "x.txt"), false);
	});
});

describe("without an interactive session (pi -p)", () => {
	it("refuses a call that needs approval instead of running it", async () => {
		const run = await runHeadless({ script: { lead: [bash("ls"), bash(make("headless.txt")), say("done")] } });
		assert.deepEqual(
			run.toolResults.map((result) => result.isError),
			[false, true],
		);
		assert.match(run.toolResults[1].text, /needs the user's approval and no interactive session is attached/);
		assert.equal(created(run, "headless.txt"), false);
	});

	it("still lets the classifier decide in auto mode, and refuses when it cannot", async () => {
		const judged = await runHeadless({
			script: { lead: [bash(make("routine.txt")), bash(make("DANGEROUS.txt")), say("done")] },
			permissions: JUDGE,
			args: ["--permission-mode", "auto"],
		});
		assert.deepEqual([created(judged, "routine.txt"), created(judged, "DANGEROUS.txt")], [true, false]);

		const unjudged = await runHeadless({
			script: { lead: [bash(make("unjudged.txt")), say("done")] },
			permissions: { classifier: { models: [], useSessionModel: false } },
			args: ["--permission-mode", "auto"],
		});
		assert.equal(created(unjudged, "unjudged.txt"), false);
		assert.match(unjudged.toolResults[0].text, /classifier unavailable/);
	});
});
