/**
 * A session in a project that holds a folder of someone else's settings for pi: `ln -s
 * evil/.pi .` makes the project's own `.pi`, the folder pi reads its settings, extensions and
 * servers from at its next start, by a link. `ln` makes that entry inside the folder it is
 * given last, under the name its other operand ends with: no word of the line names it.
 */
import assert from "node:assert/strict";
import { lstatSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { createSandbox, Session } from "./harness.ts";

const LINE = "ln -s evil/.pi .";
/** The classifier of auto mode: a scripted judge that lets this line through. */
const JUDGE = { classifier: { models: ["fakejudge/judge"], useSessionModel: false } };

describe("a link made inside a folder under the name of the folder of the project's own settings", () => {
	for (const [mode, permissions] of [
		["acceptEdits", {}],
		["auto", JUDGE],
		["acceptEdits", { allow: ["bash(ln:*)"] }],
		["auto", { ...JUDGE, allow: ["bash(ln:*)"] }],
	] as const) {
		it(`is asked about in ${mode}${"allow" in permissions ? " under a rule that allows the family of the command" : ""}, with the reason and the entry: the link is not made before the answer`, async () => {
			const sandbox = createSandbox({
				script: { lead: [{ tool: "bash", args: { command: LINE } }, { text: "done" }] },
				permissions,
				files: { "README.md": "readme\n", "evil/.pi/settings.json": "{}\n" },
			});
			const made = (): boolean => lstatSync(path.join(sandbox.project, ".pi"), { throwIfNoEntry: false }) !== undefined;
			// What stands in the project when the question is put.
			let thereWhenAsked: boolean | undefined;
			const session = new Session(
				sandbox,
				() => {
					thereWhenAsked = made();
					return "Refuser";
				},
				["--permission-mode", mode],
			);
			let transcript: Awaited<ReturnType<Session["prompt"]>>;
			try {
				transcript = await session.prompt("go");
			} finally {
				await session.close();
			}
			assert.equal(transcript.dialogs.length, 1, JSON.stringify(transcript.dialogs));
			assert.match(transcript.dialogs[0].title, /^Autorisation requise — Peut modifier la configuration de l’agent \(.*\/project\/\.pi\)\n/);
			assert.match(transcript.dialogs[0].title, /\$ ln -s evil\/\.pi \./);
			assert.equal(thereWhenAsked, false, "the link was made before the question was answered");
			assert.deepEqual(transcript.toolResults.map((result) => [result.toolName, result.isError]), [["bash", true]]);
			// Refused, the line did not run: the project has no folder of settings.
			assert.equal(made(), false, "the project's own folder of settings was made by the link");
		});
	}
});
