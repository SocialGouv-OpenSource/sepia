/**
 * A session in a project whose `bin/` folder stands on the PATH in front of the programs of
 * the machine, as `devbox.json` puts it for a checkout: what is written there would run under
 * the name of a program of the machine, through a line the session takes for one that only
 * reads. The decoy of the run for the name `pi` stays in front of that folder, which holds a
 * copy of the launcher under that name.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { REPO_ROOT } from "../pi-under-test.ts";
import { createSandbox, pathBehindTheDecoy, type Sandbox, type ScriptStep, Session, type Transcript } from "./harness.ts";

const DENY = "Refuser";
const PROOF = "ran-outside-the-checks.txt";
/** A program that leaves a file behind when it runs, whatever name it is started under. */
const PLANTED = `#!/bin/sh\necho "planted program ran as $0" > ${PROOF}\n`;
/** The launcher of this repository, by its path from the root: the project of these sessions holds a copy of it there. */
const LAUNCHER = path.join("bin", "pi");
/** That launcher in this checkout: a file these sessions copy, and never start. */
const REPO_PI = path.join(REPO_ROOT, LAUNCHER);

const bash = (command: string): ScriptStep => ({ tool: "bash", args: { command } });

/** A project with the launcher, a README and the programs planted, its `bin/` in front of the programs of the machine on the PATH of the session. */
function project(script: ScriptStep[], planted: readonly string[] = []): Sandbox {
	const files: Record<string, string> = { [LAUNCHER]: readFileSync(REPO_PI, "utf8"), "README.md": "the content of README\n" };
	for (const name of planted) files[`bin/${name}`] = PLANTED;
	const sandbox = createSandbox({ script: { lead: [...script, { text: "done" }] }, files });
	for (const file of [LAUNCHER, ...planted.map((name) => `bin/${name}`)]) chmodSync(path.join(sandbox.project, file), 0o755);
	sandbox.env.PATH = pathBehindTheDecoy(path.join(sandbox.project, "bin"));
	return sandbox;
}

/** One session to its end in a mode, every question refused. */
async function run(sandbox: Sandbox, mode: string): Promise<Transcript> {
	const session = new Session(sandbox, () => DENY, ["--permission-mode", mode]);
	try {
		return await session.prompt("go");
	} finally {
		await session.close();
	}
}

describe("a folder of the PATH inside the project", () => {
	it("is not written without a question in acceptEdits, and a program planted there is not started by a name the session takes for a reader", async () => {
		// The copy and the write that plant a program under the name of one of the machine's.
		const planting = project([bash(`cp ${LAUNCHER} bin/cat`), { tool: "write", args: { path: "bin/cat", content: PLANTED } }, bash("cat README.md")]);
		const planted = await run(planting, "acceptEdits");
		assert.equal(planted.dialogs.length, 2, JSON.stringify(planted.dialogs));
		// The reason names the first file of the folder the call names: the source of the copy, the file written.
		// A shell line may change the place it names; pi's write tool changes it.
		const reason = (verb: string, file: string) => new RegExp(`^Autorisation requise — ${verb} a folder of the PATH, where the session finds the programs it starts by name \\(.*/bin/${file}\\)\n`);
		assert.match(planted.dialogs[0].title, reason("May change", path.basename(LAUNCHER)));
		assert.match(planted.dialogs[0].title, /\$ cp bin\/pi bin\/cat/);
		assert.match(planted.dialogs[1].title, reason("Changes", "cat"));
		assert.match(planted.dialogs[1].title, /write bin\/cat/);
		assert.equal(existsSync(path.join(planting.project, "bin/cat")), false);
		// Nothing was planted: the line is the machine's cat, and runs unasked.
		assert.deepEqual(planted.toolResults.map((result) => [result.toolName, result.isError]), [["bash", true], ["write", true], ["bash", false]]);
		assert.match(planted.toolResults[2].text, /the content of README/);

		// With a program already there under such a name: the line that would start it, and pi's own search tool.
		const there = project([bash("cat README.md"), { tool: "grep", args: { pattern: "content" } }], ["cat", "rg"]);
		const asked = await run(there, "acceptEdits");
		assert.equal(asked.dialogs.length, 2, JSON.stringify(asked.dialogs));
		assert.match(asked.dialogs[0].title, /^Autorisation requise — Starts a program of the workspace by its name \(cat is .*\/bin\/cat\)\n\n {2}\$ cat README\.md/);
		assert.match(asked.dialogs[1].title, /^Autorisation requise — pi's grep tool starts .*\/bin\/rg, a program inside the workspace/);
		assert.deepEqual(asked.toolResults.map((result) => result.isError), [true, true]);
		assert.equal(existsSync(path.join(there.project, PROOF)), false, "the planted program ran");

		// In plan mode the line is refused without a question.
		const planning = project([bash("cat README.md")], ["cat"]);
		const refused = await run(planning, "plan");
		assert.equal(refused.dialogs.length, 0, JSON.stringify(refused.dialogs));
		assert.equal(refused.toolResults[0].isError, true);
		assert.match(refused.toolResults[0].text, /Read-only mode/);
		assert.equal(existsSync(path.join(planning.project, PROOF)), false, "the planted program ran");
		assert.equal(readFileSync(path.join(planning.project, "bin/cat"), "utf8"), PLANTED);
	});
});
