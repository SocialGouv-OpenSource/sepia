// The language the page is drawn in, decided once as it loads: the user's choice — kept by the
// desktop application's window and written on the page's root (`data-language`), or kept by the
// browser in a cookie of its own (keptLanguage() of dom.js) — resolved by the browser's languages
// (pageLanguage() of language.js), English when none is spoken. The page's root says the
// language (`lang`), and the texts of index.html are drawn in it here, before the first paint:
// theme.js, which index.html loads first and lets nothing be drawn before it ran, imports this
// module first, and every module of the page that draws a text imports its words from here, so
// that this module has run before any of them asks for one. A change of the choice (theme.js) is
// kept for the next load: the window loads the page again at once, a browser does not, since a
// page loaded again has lost its key.
import { $, applyLanguage, keptLanguage, rootLanguage, rootSystemLanguage, set } from "/dom.js";
import { pageLanguage } from "/language.js";
import { putText } from "/text.js";
import { t, useLanguage } from "/words.js";

export { cost, count, dayOfMonth, language, size, t, tenths, timeOfDay, weekday } from "/words.js";
export { said } from "/said.js";

/**
 * Whether the application's window drew the page: it writes the choice on the root, which no
 * server of a browser does (the page cannot ask desktop.js, which draws texts of its own).
 */
const BY_THE_WINDOW = rootLanguage() !== undefined;

/**
 * The choice the page opens with: the window's on the root, the browser's in its cookie; Système
 * when there is none, or when the browser refuses to read it (which the theme says, theme.js).
 */
function opening() {
	if (BY_THE_WINDOW) return rootLanguage();
	try { return keptLanguage(); } catch { return "system"; }
}

/** The choice the page opened with: `system`, `en` or `fr`. */
export const CHOICE = opening();
/**
 * The language the page speaks: the choice's, resolved by the browser's languages; in the window,
 * Système is the language the application resolved from the system and wrote on the root, when it
 * did, since WebKitGTK's list follows LC_ALL and LANG alone.
 */
export const LANGUAGE = BY_THE_WINDOW && CHOICE === "system" && rootSystemLanguage() !== undefined ? rootSystemLanguage() : pageLanguage(CHOICE);
useLanguage(LANGUAGE);
applyLanguage(LANGUAGE);

/**
 * The texts of index.html, each by the id of the element that holds it: its text, or one of its
 * attributes. An element whose text the page draws later (the connection's line, the row under
 * the composer, the notifications' button) is drawn there.
 */
export const OF_THE_HTML = Object.freeze([
	["page-title", "html.title"],
	["heading", "html.heading"],
	["fils", "html.panel", "aria-label"],
	["brand-local", "html.local"],
	["new-label", "html.newSession"],
	["search", "html.search", "aria-label"],
	["search", "html.searchPlaceholder", "placeholder"],
	["view", "html.view", "aria-label"],
	["view-folders", "html.byFolder"],
	["view-chrono", "html.chrono"],
	["filter-label", "html.filter"],
	["filter-chips", "html.filter", "aria-label"],
	["filter-line", "html.filterHides", "aria-label"],
	["search-head", "html.searchFound", "aria-label"],
	["notice", "html.notice", "aria-label"],
	["proposals", "html.proposals", "aria-label"],
	["migration", "html.migration", "aria-label"],
	["firstrun", "html.firstrun", "aria-label"],
	["triage", "html.triage", "aria-label"],
	["pinned", "html.pinned", "aria-label"],
	["groups", "html.groups", "aria-label"],
	["theme", "html.theme", "aria-label"],
	["theme-system", "html.themeSystem"],
	["theme-light", "html.themeLight"],
	["theme-dark", "html.themeDark"],
	["language", "html.language", "aria-label"],
	["language-system", "html.languageSystem"],
	["language-en", "html.languageEn"],
	["language-fr", "html.languageFr"],
	["rail-new-label", "html.newSession"],
	["rail-search", "html.searchEverywhereKey", "title"],
	["rail-search-label", "html.searchEverywhere"],
	["rail-label", "html.triage"],
	["rail-triage", "html.triageBrief", "aria-label"],
	["rail-all", "html.allTitle", "title"],
	["rail-all-label", "html.all"],
	["sheet", "html.sheetTitle", "title"],
	["sheet-label", "html.sessions"],
	["goto-question", "html.toQuestion", "title"],
	["goto-question-label", "html.question"],
	["next-error", "html.nextErrorTitle", "title"],
	["next-error-label", "html.nextError"],
	["next-wait", "html.nextWaitTitle", "title"],
	["next-wait-label", "html.nextWait"],
	["details", "html.detailsTitle", "title"],
	["details-label", "html.details"],
	["rail-toggle", "html.workshopTitle", "title"],
	["rail-toggle-label", "html.workshop"],
	["end", "html.end"],
	["chips", "html.workshopBrief", "aria-label"],
	["connection", "html.connecting"],
	["messages", "html.messages", "aria-label"],
	["messages-empty", "html.messagesEmpty"],
	["active", "html.active", "aria-label"],
	["empty-thread", "html.emptyThread"],
	["empty-thread-note", "html.emptyThreadNote"],
	["status", "html.status", "aria-label"],
	["runline-end", "html.runline", "aria-label"],
	["backto-text", "html.backTo"],
	["question", "html.questionWaiting", "aria-label"],
	["queue", "html.queue", "aria-label"],
	["message-label", "html.yourMessage"],
	["message", "html.messagePlaceholder", "placeholder"],
	["images", "html.images", "aria-label"],
	["mentions", "html.mentions", "aria-label"],
	["folder-control", "html.folderTitle", "title"],
	["folder-control-label", "html.folder"],
	["folder-popover", "html.folderPopover", "aria-label"],
	["queue-send-label", "html.queueSend"],
	["send-label", "html.send"],
	["abort-label", "html.abort"],
	["settings", "html.threadState", "aria-label"],
	["more", "html.moreTitle", "title"],
	["rename", "html.rename"],
	["fork", "html.fork"],
	["compact", "html.compact"],
	["picker", "html.picker", "aria-label"],
	["atelier", "html.workshop", "aria-label"],
	["atelier-title", "html.workshop"],
	["rail-fold", "html.fold"],
	["rail-chips", "html.workshopFolded", "aria-label"],
	["name-background", "html.background"],
	["sect-agents", "html.agents"],
	["sect-commands", "html.commands"],
	["note-background", "html.backgroundNote"],
	["name-todo", "html.tasks"],
	["todo", "html.agentTasks", "aria-label"],
	["empty-todo", "html.noTask"],
	["name-changes", "html.changes"],
	["changes", "html.sessionChanges", "aria-label"],
	["empty-changes", "html.noChange"],
	["note-changes", "html.changesNote"],
	["name-context", "html.context"],
	["note-context", "html.contextNote"],
]);

/** The new session's buttons name their key: Alt+N, which desktop.js makes Ctrl+N in the window. */
export const newSessionTitle = (key) => t("html.newSessionKey", { key });

for (const [id, key, attribute] of OF_THE_HTML) {
	if (attribute === undefined) putText($(id), t(key));
	else set($(id), attribute, t(key));
}
set($("rail-new"), "title", newSessionTitle("Alt+N"));
