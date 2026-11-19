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
