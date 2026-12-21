// The language the page is drawn in, decided once as it loads: the user's choice — kept by the
// desktop application's window and written on the page's root (`data-language`), or kept by the
// browser in a cookie of its own (keptLanguage() of dom.js) — resolved by the browser's languages
// (pageLanguage() of language.js), English when none is spoken. The page's root says the
// language (`lang`), and the texts of index.html are drawn in it here, before the first paint:
// theme.js, which index.html loads first and lets nothing be drawn before it ran, imports this
// module first, and every module of the page that draws a text imports its words from here, so
// that this module has run before any of them asks for one. A change of the choice (theme.js) is
// live (speak()): every text a module keeps is computed again, then each module draws anew what it
// shows (onLanguage and onLanguageChange of words.js); the page is not loaded again, which would
// lose its key.
import { $, applyLanguage, keptLanguage, rootLanguage, rootSystemLanguage, set } from "/dom.js";
import { pageLanguage } from "/language.js";
import { putText } from "/text.js";
import { onLanguageChange, t, useLanguage } from "/words.js";

export { cost, count, dayOfMonth, language, onLanguage, onLanguageChange, size, t, tenths, timeOfDay, weekday } from "/words.js";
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

/**
 * The language of a choice: resolved by the browser's languages; in the window, Système is the
 * language the application resolved from the system and wrote on the root, when it did, since
 * WebKitGTK's list follows LC_ALL and LANG alone.
 */
const languageOfChoice = (choice) => (BY_THE_WINDOW && choice === "system" && rootSystemLanguage() !== undefined ? rootSystemLanguage() : pageLanguage(choice));

/** The choice the page speaks: `system`, `en` or `fr`; the one it opened with until the selector changes it. */
export let CHOICE = opening();
/** The language the page speaks. */
export let LANGUAGE = languageOfChoice(CHOICE);
useLanguage(LANGUAGE);
applyLanguage(LANGUAGE);

/** The page speaks a choice from now on: its root says the language, and every text is drawn in it at once. */
export function speak(choice) {
	CHOICE = choice;
	LANGUAGE = languageOfChoice(choice);
	applyLanguage(LANGUAGE);
	useLanguage(LANGUAGE);
}

/**
 * The texts of index.html, each by the id of the element that holds it: its text, or one of its
 * attributes. An element whose text the page draws later (the connection's line, the row under
 * the composer, the notifications' button) is drawn there; the ones of DRAWN_BY_A_MODULE are drawn
 * here as the page loads, and by their module once it runs, a change of language included.
 */
export const OF_THE_HTML = Object.freeze([
 ["task-workspaces", "task.title"],
 ["session-links", "links.title"],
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
	["aside", "html.aside", "aria-label"],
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
	["gear-label", "html.settings"],
	["gear", "html.settingsKey", "title"],
	["rail-gear-label", "html.settings"],
	["rail-gear", "html.settingsKey", "title"],
	["settings-title", "html.settings"],
	["settings-close", "html.close"],
	["settings-tabs", "html.settingsTabs", "aria-label"],
	["tab-appearance", "html.tabAppearance"],
	["tab-language", "html.tabLanguage"],
	["tab-notifications", "html.tabNotifications"],
	["tab-studio", "studio.title"],
	["studio-home-label", "studio.title"],
	["studio-new-page", "studio.pageShortcut"],
	["studio-new-page", "studio.createPage", "title"],
	["studio-new-page", "studio.createPage", "aria-label"],
	["studio-new-view", "studio.createView"],
	["studio-add", "studio.add"],
	["studio-add", "studio.addWorkshop", "title"],
	["studio-add", "studio.addWorkshop", "aria-label"],
	["studio-compose-label", "studio.create"],
	["studio-compose", "studio.composeTitle", "title"],
	["tab-harness", "harness.title"],
	["tab-shortcuts", "html.tabShortcuts"],
	["tab-providers", "html.tabProviders"],
	["tab-about", "html.tabAbout"],
	["tab-providers", "profiles.title"],
	["appearance-title", "html.theme"],
	["appearance-note", "html.appearanceNote"],
	["language-title", "html.language"],
	["language-note", "html.languageNote"],
	["notifications-title", "html.tabNotifications"],
	["notifications-note", "html.notificationsNote"],
	["shortcuts-title", "html.tabShortcuts"],
	["about-title", "html.tabAbout"],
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
	["session-menu-label", "html.sessionMenu"],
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
	["memory", "html.memory"],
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

/** The texts of index.html a module draws once the page runs: the line of the connection, the bar's title, the way back to the end, the composer's main button. */
export const DRAWN_BY_A_MODULE = Object.freeze(["connection", "heading", "backto-text", "send-label"]);

/** Draws the texts of index.html: every one as the page loads, the ones no module draws at a change of language. */
function drawTheHtml(loading) {
	for (const [id, key, attribute] of OF_THE_HTML) {
		if (!loading && attribute === undefined && DRAWN_BY_A_MODULE.includes(id)) continue;
		const element = $(id);
		// An element a module took out of the page (the transcript's first line, once a thread is drawn) has nothing left to say.
		if (element === null) continue;
		if (attribute === undefined) putText(element, t(key));
		else set(element, attribute, t(key));
	}
	set($("rail-new"), "title", newSessionTitle("Alt+N"));
}
drawTheHtml(true);
onLanguageChange(() => drawTheHtml(false));
