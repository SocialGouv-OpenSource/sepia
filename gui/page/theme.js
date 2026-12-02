// The theme and the language the page is drawn in. The theme: Système follows the scheme the
// system asks for, Clair and Sombre hold one whatever it asks. The browser keeps the choice
// (keepTheme() of dom.js) for every page of the server's host, whatever its port, and the page
// opens in it; a tab that comes on screen or leaves it takes the one chosen meanwhile in another,
// unless the browser refused the page its cookies or did not keep this tab's own choice. index.html
// loads this module before the rest of the page and blocks its rendering until it has run, so that
// the page is first drawn in the theme kept, and in its language: this module imports i18n.js
// first, which draws the texts of index.html. In the desktop application's window (desktop.js) the
// application keeps the theme and the language: it serves the page with them on its root, a choice
// is drawn then handed to the application, and no cookie is read or written.
//
// The language (System, English, Français): the choice is kept, as the theme is, and applies at the
// next load of the page, which draws every text in it (i18n.js). The window loads the page again at
// once; a browser does not, since a page loaded again has lost its key: the page says the choice
// applies at the next opening.
import { CHOICE, t } from "/i18n.js";
import { IN_THE_WINDOW, setLanguage, setTheme } from "/desktop.js";
import { $, applyTheme, keepLanguage, keepTheme, keptTheme, LANGUAGE_CHOICES, onVisibility, rootTheme, set, THEMES } from "/dom.js";
import { putText } from "/text.js";

/** The button of index.html that makes each theme. */
const BUTTONS = Object.freeze({ system: "theme-system", light: "theme-light", dark: "theme-dark" });
/** The button of index.html of each language choice. */
const LANGUAGE_BUTTONS = Object.freeze({ system: "language-system", en: "language-en", fr: "language-fr" });
/** What the page says of a theme it draws and the browser does not keep. */
const NOT_KEPT = () => t("theme.notKept");
/** What the window says of a theme it draws and the application does not keep. */
export const NOT_KEPT_BY_THE_WINDOW = () => t("theme.notKeptByTheWindow");

/** The page is drawn in a theme, and its button alone is pressed. */
function show(theme) {
	applyTheme(theme);
	for (const choice of THEMES) set($(BUTTONS[choice]), "aria-pressed", String(choice === theme));
}

/** The button of a language choice alone is pressed. */
function showLanguage(choice) {
	for (const each of LANGUAGE_CHOICES) set($(LANGUAGE_BUTTONS[each]), "aria-pressed", String(each === choice));
}

/** Why the browser kept nothing: its own words. */
const said = (cause) => String(cause?.message ?? cause);

/** Whether the page draws the theme the browser keeps: not once the browser refused the page its cookies, nor once it did not keep the one chosen here. */
let follows = true;

/** A click of the button of a theme: the page is drawn in it, then the browser keeps it, or the application in its window. */
export function chooseTheme(theme) {
	show(theme);
	if (IN_THE_WINDOW) return keptByTheWindow(theme);
	follows = false;
	let kept;
	try { kept = keepTheme(theme); }
	catch (cause) { throw new Error(t("theme.notKeptBecause", { why: said(cause) })); }
	if (!kept) throw new Error(`${NOT_KEPT()}.`);
	follows = true;
}

/** The application keeps a theme the window draws, or the page says it does not. */
async function keptByTheWindow(theme) {
	try { await setTheme(theme); }
	catch (cause) { throw new Error(t("theme.notKeptByTheWindowBecause", { why: said(cause) })); }
}

/** Every button of a theme, with the theme it makes. */
export const themeButtons = () => THEMES.map((theme) => [$(BUTTONS[theme]), theme]);
/** Every button of a language choice, with the choice it makes. */
export const languageButtons = () => LANGUAGE_CHOICES.map((choice) => [$(LANGUAGE_BUTTONS[choice]), choice]);

/**
 * A click of the button of a language choice: the choice is kept, its button pressed, and it
 * applies at the next load. The window keeps it and loads the page again at once, through the
 * application, which writes it on the root; a browser keeps it in its cookie, and the page says
 * it applies at the next opening (a page loaded again would lose its key). A choice the page
 * opened with says nothing.
 */
export async function chooseLanguage(choice) {
	if (IN_THE_WINDOW) {
		try { await setLanguage(choice); }
		catch (cause) { throw new Error(t("language.notKeptByTheWindow", { why: said(cause) })); }
		showLanguage(choice);
		location.reload();
		return;
	}
	let kept;
	try { kept = keepLanguage(choice); }
	catch (cause) { throw new Error(t("language.notKeptBecause", { why: said(cause) })); }
	if (!kept) throw new Error(t("language.notKept"));
	showLanguage(choice);
	putText($("error"), choice === CHOICE ? "" : t("language.nextOpening"));
}

/** The page in the theme the browser keeps; in Système, said once, when the browser refuses the page to read it: it has none to follow then. */
function showKept(announce) {
	let theme = "system";
	try { theme = keptTheme(); }
	catch (cause) { follows = false; if (announce) putText($("error"), t("theme.unread", { why: said(cause) })); }
	show(theme);
}

showLanguage(CHOICE);
if (IN_THE_WINDOW) show(rootTheme());
else {
	// The theme says once that the browser refused the page its cookies: the language's choice is
	// in the same jar, and the page speaks the browser's language then.
	showKept(true);
	onVisibility(() => { if (follows) showKept(false); });
}
