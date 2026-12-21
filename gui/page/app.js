import { showSessionLinks } from "/session-links.js";
import { showTaskWorkspaces } from "/task-workspaces.js";
import { chooseProfile, chooseClassifier, onProfileChosen, refreshProfiles } from "/profiles-panel.js";
// The page's wiring: what each control of index.html runs, the icons of its own controls, and how
// the page opens: with the code of its address in a browser, with a code the window gives in the
// desktop application (desktop.js).
import { onLanguage, t } from "/i18n.js";
import { api, codeOfTheAddress, hasKey, NO_KEY, open } from "/api.js";
import { code as codeOfTheWindow, DESKTOP, IN_THE_WINDOW, UNBOUND } from "/desktop.js";
import { askPermission, showPermission } from "/attention.js";
import { nextFailed, nextWaiting, toggleRail, toggleSheet, wireWorkshop } from "/atelier.js";
import { action, connectionSays, enabled, error } from "/controls.js";
import { wireConversationTabs } from "/conversation-tabs.js";
import { toQuestion } from "/dialogs.js";
import { $, icon, set } from "/dom.js";
import { beginHarness } from "/harness-panel.js";
import { beginStudio, wireStudio, studioDetails } from "/studio.js";
import { toggleDetails } from "/fold.js";
import { putText } from "/text.js";
import { preferQueue, abortRun, onDragOver, onDrop, onKey, onPaste, queued, refuseDrag, refuseDrop, submitted, typed } from "/composer.js";
import { askCompact, chooseLevel, chooseModel, closeSessionMenu, rowThread, settingsFor, toggleRow, wireSessionMenu } from "/settings.js";
import { togglePopover } from "/folders.js";
import { listenKeys } from "/keys.js";
import { wireSettings } from "/settings-modal.js";
import { begin as beginPanel, foldersKnown, newSession, openingDraft, refreshSessions, wirePanel } from "/panel.js";
import { forkFrom, renameSession } from "/sessions.js";
import { askMode, endThread, followAttention, openAtStart, writing } from "/threads.js";
import { chooseLanguage, chooseTheme, languageButtons, themeButtons } from "/theme.js";
import { scrolled, toEnd } from "/transcript.js";

/** The icon in front of each control of index.html that has one, by its id: the words beside it say what it does. */
const ICONS_OF_THE_PAGE = Object.freeze([
	["new", "plus"], ["search-icon", "search"], ["sheet", "folder"], ["folder-control", "folder"], ["goto-question", "question"], ["next-error", "failed"], ["next-wait", "ring"], ["details", "details"], ["rail-toggle", "rail"],
["backto", "down"], ["queue-send", "queue"], ["send", "up"], ["abort", "stopped"],
	["h-background", "half"], ["h-todo", "tasks"], ["h-changes", "edit"], ["h-context", "gauge"],
	["panel-filter", "filter"], ["rail-new", "plus"], ["rail-search", "search"], ["rail-all", "details"], ["studio-home", "compose"], ["studio-compose", "compose"], ["gear", "gear"], ["rail-gear", "gear"],
]);
for (const [id, name] of ICONS_OF_THE_PAGE) $(id).prepend(icon(name));

$("message").oninput = typed;
$("message").onkeydown = onKey;
// « Nouvelle session » opens a draft in the folder of the session on screen: nothing is made before its first send.
$("new").onclick = action(() => newSession());
$("folder-control").onclick = action(togglePopover);
// The browser is asked whether the page may notify on this click alone, never as the page opens.
$("notify").onclick = action(askPermission);
// The panel says which sessions a live thread holds: the listing is asked again once one ended.
$("end").onclick = action(async () => { closeSessionMenu(); await endThread(); await refreshSessions(); });
$("rename").onclick = action(() => { closeSessionMenu(); return renameSession(); });
$("fork").onclick = action(() => { closeSessionMenu(); return forkFrom(); });
$("permissions").onclick = action(askMode);
$("profile").onclick = action(chooseProfile);
onProfileChosen(() => writing());
$("classifier").onclick = action(chooseClassifier);
$("model").onclick = action(chooseModel);
$("level").onclick = action(chooseLevel);
// Bind the operator dialog to the thread on screen at the click, independently of the composer.
$("memory").onclick = () => {
	const thread = rowThread();
	if (!thread || $("memory").disabled) return;
	closeSessionMenu();
	action(() => {
		if (rowThread() !== thread || $("memory").disabled) return;
		return api("command", { thread, command: { type: "prompt", message: "/memory" } });
	})();
};
$("session-links").onclick = action(() => { closeSessionMenu(); return showSessionLinks(); });
$("task-workspaces").onclick = action(() => { closeSessionMenu(); return showTaskWorkspaces(); });
$("compact").onclick = action(() => { closeSessionMenu(); return askCompact(); });
$("more").onclick = action(toggleRow);
$("abort").onclick = action(abortRun);
$("queue-send").onclick = action(queued);
$("details").onclick = action(toggleDetails);
$("goto-question").onclick = action(toQuestion);
$("next-error").onclick = action(nextFailed);
$("next-wait").onclick = action(nextWaiting);
$("rail-toggle").onclick = action(toggleRail);
$("rail-fold").onclick = action(toggleRail);
wireWorkshop();
wireSessionMenu();
$("sheet").onclick = action(toggleSheet);
$("backto").onclick = action(toEnd);
$("scroll").onscroll = scrolled;
for (const [button, theme] of themeButtons()) button.onclick = action(() => chooseTheme(theme));
for (const [button, choice] of languageButtons()) button.onclick = action(() => chooseLanguage(choice));
$("composer").onsubmit = submitted;
$("composer").onpaste = onPaste;
$("composer").ondragenter = onDragOver;
$("composer").ondragover = onDragOver;
$("composer").ondrop = onDrop;
// A file or an address dropped outside the composer would be opened in place of the page, which
// would lose its key. WebKit answers each step of a drag with the event that step fires — dragenter
// where the pointer reaches another element, dragover where it stays on one — and follows the
// address where that event was not refused: both are refused, as the drop is.
addEventListener("dragenter", refuseDrag);
addEventListener("dragover", refuseDrag);
addEventListener("drop", refuseDrop);
// The keys of the panel are heard before any element's.
listenKeys();
wirePanel();
wireSettings();
wireStudio();
/** Trades a code; a page that had no key yet then follows the attention of the threads, which lists them, and is ready once it knows the folders. */
function begin(code) {
	const first = !hasKey();
	void open(code).then(async () => {
		if (!first) return;
		followAttention();
		void refreshProfiles().catch(error);
		void beginHarness(values => {
			preferQueue(values.queueEnter === 1);
			studioDetails(values.openDetails === 1);
		}).catch(error);
		void beginStudio().catch(error);
		void beginPanel().catch(error);
		// The page is ready once it knows the folders the server keeps: a new session's draft starts in one of them.
		await foldersKnown();
		wireConversationTabs();
		set($("new"), "disabled", false);
		connectionSays(() => t("app.ready"));
		// The page opens on a new session, unless something else is to be shown first.
		await openAtStart(openingDraft);
	}).catch((cause) => { if (!hasKey()) connectionSays(() => NO_KEY); error(cause); });
}
/** What the page says while it waits for the window's code. */
export let CONNECTING;
onLanguage(() => { CONNECTING = t("app.connecting"); });
/** The window's code, traded for the key; a page of the window without its bindings says so, and asks nothing. */
async function openedByTheWindow() {
	if (!DESKTOP) { connectionSays(() => UNBOUND); return; }
	connectionSays(() => CONNECTING);
	let given;
	try { given = await codeOfTheWindow(); }
	catch (cause) { connectionSays(() => NO_KEY); error(cause); return; }
	if (given === "") connectionSays(() => NO_KEY); else begin(given);
}
enabled(false); set($("new"), "disabled", true); showPermission(); settingsFor(undefined);
if (IN_THE_WINDOW) void openedByTheWindow();
else {
	// An address opened in the tab that holds the page changes its fragment alone: the page is not
	// loaded again, and takes the code from there.
	addEventListener("hashchange", () => { const code = codeOfTheAddress(); if (code) begin(code); });
	const opening = codeOfTheAddress();
	if (opening) begin(opening); else connectionSays(() => NO_KEY);
}
