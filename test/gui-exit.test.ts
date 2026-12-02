import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { childExitText } from "../gui/page/text.js";

it("shows a fixed explanation and numeric child status without diagnostic text", () => {
	// A 127 is a store that changed under the thread: a restart is refused as well, the console says why.
	assert.match(childExitText(127), /code 127.*a changé.*questions.*terminal du serveur/s);
	assert.doesNotMatch(childExitText(127), /Redémarrez/);
	assert.match(childExitText(0), /code 0/);
	for (const value of [null, undefined, "<b>diagnostic</b>", { code: 127 }, NaN]) assert.equal(childExitText(value), "Le processus de ce fil est terminé.");
});

it("names the signal that ended a thread, and nothing else the page is given in its place", () => {
	assert.equal(childExitText(null, "SIGKILL"), "Le processus de ce fil est terminé (signal SIGKILL).");
	assert.equal(childExitText(null, "SIGTERM"), "Le processus de ce fil est terminé (signal SIGTERM).");
	assert.equal(childExitText(1, null), "Le processus de ce fil est terminé (code 1).");
	for (const value of [null, undefined, "<b>SIGKILL</b>", "SIGKILL\n", "KILL", 9, { signal: "SIGKILL" }, `SIG${"A".repeat(40)}`]) assert.equal(childExitText(null, value), "Le processus de ce fil est terminé.", String(value));
});
