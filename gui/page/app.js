// The page's wiring: what each control of index.html runs, the icons of its own controls, and how
// the page opens.
import { codeOfTheAddress, hasKey, NO_KEY, open } from "/api.js";
import { askPermission, showPermission } from "/attention.js";
import { nextFailed, nextWaiting, toggleRail, toggleSheet } from "/atelier.js";
import { action, enabled, error } from "/controls.js";
import { toQuestion } from "/dialogs.js";
import { $, icon, set } from "/dom.js";
import { toggleDetails } from "/fold.js";
import { putText } from "/text.js";
import { abortRun, onDragOver, onDrop, onKey, onPaste, queued, refuseDrag, refuseDrop, submitted, typed } from "/composer.js";
import { askCompact, chooseLevel, chooseModel, toggleRow } from "/settings.js";
import { forkFrom, refreshSessions, renameSession, searchSessions } from "/sessions.js";
import { askMode, endThread, followAttention, newThread } from "/threads.js";
import { chooseTheme, themeButtons } from "/theme.js";
import { scrolled, toEnd } from "/transcript.js";

/** The icon in front of each control of index.html that has one, by its id: the words beside it say what it does. */
const ICONS_OF_THE_PAGE = Object.freeze([
	["new", "plus"], ["sheet", "folder"], ["goto-question", "question"], ["next-error", "failed"], ["next-wait", "ring"], ["details", "details"], ["rail-toggle", "rail"],
["backto", "down"], ["queue-send", "queue"], ["send", "up"], ["abort", "stopped"],
	["h-background", "half"], ["h-todo", "tasks"], ["h-changes", "edit"], ["h-context", "gauge"],
]);
for (const [id, name] of ICONS_OF_THE_PAGE) $(id).prepend(icon(name));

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
$("more").onclick = action(toggleRow);
$("abort").onclick = action(abortRun);
$("queue-send").onclick = action(queued);
$("details").onclick = action(toggleDetails);
$("goto-question").onclick = action(toQuestion);
$("next-error").onclick = action(nextFailed);
$("next-wait").onclick = action(nextWaiting);
$("rail-toggle").onclick = action(toggleRail);
$("rail-fold").onclick = action(toggleRail);
$("sheet").onclick = action(toggleSheet);
$("backto").onclick = action(toEnd);
$("scroll").onscroll = scrolled;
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
