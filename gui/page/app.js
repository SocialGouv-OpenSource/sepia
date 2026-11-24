// The page's wiring: what each control of index.html runs, and how the page opens.
import { codeOfTheAddress, hasKey, NO_KEY, open } from "/api.js";
import { askPermission, showPermission } from "/attention.js";
import { action, enabled, error } from "/controls.js";
import { $, set } from "/dom.js";
import { toggleDetails } from "/fold.js";
import { putText } from "/text.js";
import { abortRun, onDragOver, onDrop, onKey, onPaste, refuseDrag, refuseDrop, submitted, typed } from "/composer.js";
import { askCompact, chooseLevel, chooseModel } from "/settings.js";
import { forkFrom, refreshSessions, renameSession, searchSessions } from "/sessions.js";
import { askMode, endThread, followAttention, newThread } from "/threads.js";
import { chooseTheme, themeButtons } from "/theme.js";

$("message").oninput = typed;
$("message").onkeydown = onKey;
// The list of saved sessions says which ones a live thread holds: it is drawn anew when one is made or ended.
$("new").onclick = action(async () => { await newThread(); await refreshSessions(); });
// The browser is asked whether the page may notify on this click alone, never as the page opens.
$("notify").onclick = action(askPermission);
$("end").onclick = action(async () => { await endThread(); await refreshSessions(); });
$("rename").onclick = action(renameSession);
$("fork").onclick = action(forkFrom);
$("refresh").onclick = action(refreshSessions);
$("search").oninput = searchSessions;
$("permissions").onclick = action(askMode);
$("model").onclick = action(chooseModel);
$("level").onclick = action(chooseLevel);
$("compact").onclick = action(askCompact);
$("abort").onclick = action(abortRun);
$("details").onclick = action(toggleDetails);
for (const [button, theme] of themeButtons()) button.onclick = action(() => chooseTheme(theme));
$("composer").onsubmit = submitted;
$("composer").onpaste = onPaste;
$("composer").ondragover = onDragOver;
$("composer").ondrop = onDrop;
// A file dropped outside the composer would be opened in place of the page, which would lose its key.
addEventListener("dragover", refuseDrag);
addEventListener("drop", refuseDrop);
/** Trades a code; a page that had no key yet then follows the attention of the threads, which lists them. */
function begin(code) {
	const first = !hasKey();
	void open(code).then(() => {
		if (!first) return;
		set($("new"), "disabled", false); followAttention();
		set($("refresh"), "disabled", false); void refreshSessions().catch(error);
		putText($("connection"), "Serveur local prêt · choisissez ou créez un fil.");
	}).catch((cause) => { if (!hasKey()) putText($("connection"), NO_KEY); error(cause); });
}
// An address opened in the tab that holds the page changes its fragment alone: the page is not
// loaded again, and takes the code from there.
addEventListener("hashchange", () => { const code = codeOfTheAddress(); if (code) begin(code); });
enabled(false); set($("new"), "disabled", true); showPermission();
const opening = codeOfTheAddress();
if (opening) begin(opening); else putText($("connection"), NO_KEY);
