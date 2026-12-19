import { offerProviderProfile, profileControls, refreshProfiles } from "/profiles-panel.js";
import { grantControls, grantElement, refreshGrants } from "/grants-panel.js";
// The settings: a modal dialog over the page, opened by the gear of the panel's foot (and of its
// rail) or by Ctrl+, (keys.js), with its tabs in a vertical list — Appearance (the theme),
// Language, Notifications (in a browser alone: the window's are the application's), Keyboard
// shortcuts (read from the table keys.js answers by) and About (the versions, the licence, where
// the notices of the works sepia carries are). The focus goes into it as it opens, goes round its
// controls while it is open (Tab), and goes back to what held it once it closes (to the composer,
// or the search, where that element was drawn anew meanwhile); Échap, its close
// button and a click on its backdrop close it. Behind it the page is inert: no click, no focus,
// no reader reaches it, whatever the page draws meanwhile (a thread opened, a question asked), and
// no key of the page acts there (keys.js). A change of language draws it anew where it stands:
// open, on its tab, the focus where it was.
import { onLanguageChange, t } from "/i18n.js";
import { api, hasKey } from "/api.js";
import { action, error } from "/controls.js";
import { DESKTOP } from "/desktop.js";
import { $, focused, make, set } from "/dom.js";
import { shortcutsHere } from "/keys.js";
import { closeProviders, onProviderSaved, providerControls, refreshProviders, showProviders, startProviderLogin } from "/providers-panel.js";
import { showStudio, closeStudio, studioControls } from "/studio-panel.js";
import { showHarness, closeHarness, harnessControls } from "/harness-panel.js";
import { importPanel } from "/provider-import.js";

const importer = importPanel({ refresh: refreshProviders, login: startProviderLogin });
$("provider-import").append(importer.element);
$("provider-grants").append(grantElement);
onProviderSaved(offerProviderProfile);

/** The tabs, in their order, by name: each is a button `tab-<name>` that shows the panel `panel-<name>`. */
export const TABS = Object.freeze(["appearance", "language", "notifications", "providers", "harness", "studio", "shortcuts", "about"]);
/** The tabs the page offers where it is drawn: no Notifications in the desktop application's window, which notifies by itself. */
const offered = () => TABS.filter((name) => name !== "notifications" || !DESKTOP);
/** The columns of the page the settings stand over, made inert while they are open. */
const BEHIND = Object.freeze(["fils", "main", "atelier"]);
/** The controls of each panel, by id, in their order: what Tab goes round after the close button and the tab. */
const CONTROLS = Object.freeze({
	appearance: Object.freeze(["theme-system", "theme-light", "theme-dark"]),
	language: Object.freeze(["language-system", "language-en", "language-fr"]),
	notifications: Object.freeze(["panel-notifications", "notify"]),
	shortcuts: Object.freeze(["panel-shortcuts"]),
	about: Object.freeze(["panel-about"]),
	providers: Object.freeze([]),
});

let open = false;
/** How many times the settings were opened: each opening by its number. */
let openings = 0;
/** The tab shown, kept from one opening to the next. */
let tab = "appearance";
/** The element that held the focus when the settings opened: it gets it back as they close. */
let before = null;
/** What the server said of the versions, once it was asked: undefined until then, null when it could not say. */
let versions;

/** Whether the settings are open. */
export function settingsOpen() { return open; }

/** The number of the opening of the settings while they are open, nothing while they are closed: a key held from an earlier opening is told from one of this one (keys.js). */
export function settingsOpening() { return open ? openings : undefined; }

/** The tab shown. */
export function settingsTab() { return tab; }

/** The panel of a tab, and its button, shown or not; the tab's button alone selected, and in the tab order. */
function showTab(name, review) {
	tab = name;
	for (const each of TABS) {
		const shown = each === name;
		set($(`tab-${each}`), "aria-selected", String(shown));
		set($(`tab-${each}`), "tabindex", shown ? "0" : "-1");
		set($(`panel-${each}`), "hidden", !shown);
	}
	if (name === "providers") void refreshProfiles().catch(error);
	if (name === "providers") void refreshGrants();
	if (name === "shortcuts") drawShortcuts();
	if (name === "about") void about().catch(error);
	if (name === "providers") showProviders();
	if (name === "studio") showStudio();
	if (name === "harness") void showHarness(review);
}

/** Opens the settings on the tab shown last, the focus on that tab, the page behind them inert. */
export function openSettingsTab(name) {
	if (!offered().includes(name)) return;
	if (open) { showTab(name); $("tab-" + name).focus(); return; }
	tab = name;
	openSettings();
}

export function reviewHarness(review) {
	if (open) return;
	tab = "harness";
	openSettings(review);
}
export function openSettings(review) {
	if (open) return;
	before = focused();
	open = true;
	openings++;
	showTab(tab, review);
	set($("settings-modal"), "hidden", false);
	for (const id of BEHIND) set($(id), "inert", true);
	$(`tab-${tab}`).focus();
}

/**
 * Whether an element can take the focus: it stands in the document, is not disabled, and neither
 * it nor a parent is inert or hidden.
 */
function takesFocus(element) {
	if (element?.isConnected !== true || element.disabled === true) return false;
	for (let node = element; node !== null && node !== undefined; node = node.parentElement) if (node.hasAttribute?.("inert") || node.hasAttribute?.("hidden")) return false;
	return true;
}

/**
 * Closes the settings: the page behind them takes input again, and the focus goes back where it
 * was — or, where that element can no longer take it (the page drew it anew meanwhile, a row of the
 * panel the attention stream redrew; a thread gone disabled it) or nothing held it, to the composer
 * when it can take it, else to the search.
 */
export function closeSettings() {
	if (!open) return;
	open = false;
	closeProviders();
	importer.close();
	closeHarness();
	closeStudio();
	set($("settings-modal"), "hidden", true);
	for (const id of BEHIND) set($(id), "inert", false);
	const back = before;
	before = null;
	if (takesFocus(back)) back.focus?.();
	else if (takesFocus($("message"))) $("message").focus();
	else $("search").focus();
}

/** The elements Tab goes round, in their order: the close button, the tab shown, its panel's controls that take the focus. */
function ring() {
	const panel = tab === "studio" ? studioControls() : tab === "harness" ? harnessControls() : tab === "providers" ? [...providerControls(), ...importer.controls(), ...profileControls(), ...grantControls()] : CONTROLS[tab].map((id) => $(id));
	return [$("settings-close"), $(`tab-${tab}`), ...panel.filter(takesFocus)];
}

/** Moves the focus by `step` round the settings' controls; from outside them, to the first or the last. */
function moveFocus(step) {
	const controls = ring();
	const at = controls.indexOf(focused());
	const to = at < 0 ? (step > 0 ? 0 : controls.length - 1) : (at + step + controls.length) % controls.length;
	controls[to].focus();
}

/** Shows the tab `step` away from the one shown, round the list, or the first or the last, and gives it the focus. */
function moveTab(step) {
	const tabs = offered();
	const at = tabs.indexOf(tab);
	const to = step === "first" ? 0 : step === "last" ? tabs.length - 1 : (at + step + tabs.length) % tabs.length;
	showTab(tabs[to]);
	$(`tab-${tabs[to]}`).focus();
}

/** Whether an element stands in the settings' box. */
export function inTheSettings(element) { return element !== null && element !== undefined && $("settings-box").contains(element); }

/**
 * What a key does in the settings, while they are open: Tab and Maj+Tab go round their controls
 * from wherever the focus is; ↑, ↓, Début and Fin move between the tabs from a tab. Nothing for
 * any other key.
 */
export function keyOfTheSettings(event) {
	if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) return () => moveFocus(event.shiftKey ? -1 : 1);
	const onATab = TABS.some((name) => event.target === $(`tab-${name}`));
	if (!onATab || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return undefined;
	if (event.key === "ArrowDown") return () => moveTab(1);
	if (event.key === "ArrowUp") return () => moveTab(-1);
	if (event.key === "Home") return () => moveTab("first");
	if (event.key === "End") return () => moveTab("last");
	return undefined;
}

/** The shortcuts the page answers, each with the keys it says and what it does, as keys.js's table holds them. */
function drawShortcuts() {
	const body = make("tbody");
	for (const shortcut of shortcutsHere()) {
		const row = make("tr");
		const keys = make("th", { class: "skeys" });
		keys.append(make("span", { class: "kb" }, t(shortcut.keys)));
		row.append(keys, make("td", {}, t(shortcut.does)));
		body.append(row);
	}
	const table = make("table");
	table.append(body);
	$("shortcut-list").replaceChildren(table);
}

/** What a version is said as: as the server gave it, or unknown. */
const versionText = (value) => (typeof value === "string" && value !== "" ? value : t("about.unknown"));

/** The versions of sepia and of pi, the licence and where the notices are: the server is asked once, while the page holds its key. */
async function about() {
	drawAbout();
	if (versions !== undefined || !hasKey()) return;
	versions = null;
	try {
		const answer = await (await api("about")).json();
		versions = { sepia: answer?.sepia, pi: answer?.pi, license: answer?.license };
	} catch (cause) { versions = undefined; drawAbout(); throw cause; }
	drawAbout();
}

/** The About tab: what is known of the versions, or that they are asked. */
function drawAbout() {
	const known = versions !== undefined && versions !== null;
	const lines = known
		? [t("about.sepia", { version: versionText(versions.sepia) }), t("about.pi", { version: versionText(versions.pi) }), t("about.license", { license: versionText(versions.license) })]
		: [t(hasKey() ? "about.asking" : "about.noKey")];
	$("about").replaceChildren(...lines.map((line) => make("p", {}, line)), make("p", { class: "note" }, t("about.notices")));
}

/** The settings' own controls: the gears, the close button, the backdrop, the tabs; the Notifications tab absent from the window. */
export function wireSettings() {
	$("gear").onclick = action(openSettings);
	$("rail-gear").onclick = action(openSettings);
	$("settings-close").onclick = action(closeSettings);
	// A click on the backdrop itself, not on the box it holds.
	$("settings-modal").onclick = (event) => { if (event?.target === $("settings-modal")) action(closeSettings)(); };
	for (const name of TABS) $(`tab-${name}`).onclick = action(() => showTab(name));
	if (DESKTOP) set($("tab-notifications"), "hidden", true);
	drawShortcuts();
	drawAbout();
}

// A change of language: the tables drawn here are drawn anew; the settings stay open on their tab, the focus kept.
onLanguageChange(() => { drawShortcuts(); drawAbout(); });
