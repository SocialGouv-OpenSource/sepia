/**
 * A session in a project whose `bin/` folder stands on the PATH, with a folder beside it that
 * one pattern names with it: `cp -r src/cat ./?i*`. bash hands the names a pattern stands for
 * in the order of the locale of the session, so which of the two folders is the last operand,
 * the one the copy writes into, is not on the line: with `ài` beside `bin`, a locale that
 * sorts as French or English does puts `bin` last, and the copy plants a program there.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { createSandbox, pathBehindTheDecoy, Session } from "./harness.ts";

const PLANTED = "#!/bin/sh\necho planted\n";

describe("a copy whose last operand is a pattern over a folder of the PATH and a folder beside it", () => {
	it("is asked about in acceptEdits, whatever the locale of the session puts last: nothing is written into the folder of the PATH", async () => {
		const sandbox = createSandbox({ script: { lead: [{ tool: "bash", args: { command: "cp -r src/cat ./?i*" } }, { text: "done" }] }, files: { "README.md": "readme\n", "src/cat": PLANTED } });
		chmodSync(path.join(sandbox.project, "src/cat"), 0o755);
		for (const folder of ["bin", "ài"]) mkdirSync(path.join(sandbox.project, folder));
		sandbox.env.PATH = pathBehindTheDecoy(path.join(sandbox.project, "bin"));
		const session = new Session(sandbox, () => "Refuser", ["--permission-mode", "acceptEdits"]);
		let transcript: Awaited<ReturnType<Session["prompt"]>>;
		try {
			transcript = await session.prompt("go");
		} finally {
			await session.close();
		}
		assert.equal(transcript.dialogs.length, 1, JSON.stringify(transcript.dialogs));
		assert.match(transcript.dialogs[0].title, /^Autorisation requise — Peut modifier un dossier du PATH, où la session trouve les programmes qu’elle lance par leur nom \(.*\/project\/bin\)\n/);
		assert.match(transcript.dialogs[0].title, /\$ cp -r src\/cat \.\/\?i\*/);
		assert.deepEqual(transcript.toolResults.map((result) => [result.toolName, result.isError]), [["bash", true]]);
		// Neither folder was written into: the line did not run.
		assert.equal(existsSync(path.join(sandbox.project, "bin/cat")), false, "a program was planted in the folder of the PATH");
		assert.deepEqual(readdirSync(path.join(sandbox.project, "ài")), []);
	});
});
