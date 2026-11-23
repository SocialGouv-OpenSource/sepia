// The page's wiring: what each control of index.html runs, and how the page opens.
import { codeOfTheAddress, hasKey, NO_KEY, open } from "/api.js";
import { action, enabled, error } from "/controls.js";
import { $, set } from "/dom.js";
import { toggleDetails } from "/fold.js";
import { putText } from "/text.js";
import { abortRun, keepDraft, onDragOver, onDrop, onKey, onPaste, refuseDrag, refuseDrop, submitted } from "/composer.js";
import { askCompact, chooseLevel, chooseModel } from "/settings.js";
import { askMode, endThread, list, newThread } from "/threads.js";

$("message").oninput = keepDraft;
$("message").onkeydown = onKey;
$("new").onclick = action(newThread);
$("end").onclick = action(endThread);
$("permissions").onclick = action(askMode);
$("model").onclick = action(chooseModel);
$("level").onclick = action(chooseLevel);
$("compact").onclick = action(askCompact);
$("abort").onclick = action(abortRun);
$("details").onclick = action(toggleDetails);
$("composer").onsubmit = submitted;
$("composer").onpaste = onPaste;
$("composer").ondragover = onDragOver;
$("composer").ondrop = onDrop;
// A file dropped outside the composer would be opened in place of the page, which would lose its key.
addEventListener("dragover", refuseDrag);
addEventListener("drop", refuseDrop);
/** Trades a code; a page that had no key yet then lists the threads. */
function begin(code) {
	const first = !hasKey();
	void open(code).then(async () => {
		if (!first) return;
		set($("new"), "disabled", false); await list();
		putText($("connection"), "Serveur local prêt · choisissez ou créez un fil.");
	}).catch((cause) => { if (!hasKey()) putText($("connection"), NO_KEY); error(cause); });
}
// An address opened in the tab that holds the page changes its fragment alone: the page is not
// loaded again, and takes the code from there.
addEventListener("hashchange", () => { const code = codeOfTheAddress(); if (code) begin(code); });
enabled(false); set($("new"), "disabled", true);
const opening = codeOfTheAddress();
if (opening) begin(opening); else putText($("connection"), NO_KEY);
