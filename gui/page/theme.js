// The theme the page is drawn in: Système follows the scheme the system asks for, Clair and
// Sombre hold one whatever it asks. The browser keeps the choice (keepTheme() of dom.js) for
// every page of the server's host, whatever its port, and the page opens in it; a tab that
// comes on screen or leaves it takes the one chosen meanwhile in another, unless the browser
// refused the page its cookies or did not keep this tab's own choice. index.html loads this
// module before the rest of the page and blocks its rendering until it has run, so that the page
// is first drawn in the theme kept. In the desktop application's window (desktop.js) the
// application keeps the theme: it serves the page with it on its root, a choice is drawn then
// handed to the application, and no cookie is read or written.
import { IN_THE_WINDOW, setTheme } from "/desktop.js";
import { $, applyTheme, keepTheme, keptTheme, onVisibility, rootTheme, set, THEMES } from "/dom.js";
import { putText } from "/text.js";

/** The button of index.html that makes each theme. */
const BUTTONS = Object.freeze({ system: "theme-system", light: "theme-light", dark: "theme-dark" });
/** What the page says of a theme it draws and the browser does not keep. */
const NOT_KEPT = "Le thème s’applique à cette page, mais le navigateur ne le garde pas pour la prochaine";
/** What the window says of a theme it draws and the application does not keep. */
export const NOT_KEPT_BY_THE_WINDOW = "Le thème s’applique à cette fenêtre, mais l’application ne le garde pas pour la prochaine";

/** The page is drawn in a theme, and its button alone is pressed. */
function show(theme) {
	applyTheme(theme);
	for (const choice of THEMES) set($(BUTTONS[choice]), "aria-pressed", String(choice === theme));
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
	catch (cause) { throw new Error(`${NOT_KEPT} : ${said(cause)}`); }
	if (!kept) throw new Error(`${NOT_KEPT}.`);
	follows = true;
}

/** The application keeps a theme the window draws, or the page says it does not. */
async function keptByTheWindow(theme) {
	try { await setTheme(theme); }
	catch (cause) { throw new Error(`${NOT_KEPT_BY_THE_WINDOW} : ${said(cause)}`); }
}

/** Every button of a theme, with the theme it makes. */
export const themeButtons = () => THEMES.map((theme) => [$(BUTTONS[theme]), theme]);

/** The page in the theme the browser keeps; in Système, said once, when the browser refuses the page to read it: it has none to follow then. */
function showKept(announce) {
	let theme = "system";
	try { theme = keptTheme(); }
	catch (cause) { follows = false; if (announce) putText($("error"), `Le thème choisi n’a pas pu être lu, la page suit celui du système : ${said(cause)}`); }
	show(theme);
}

if (IN_THE_WINDOW) show(rootTheme());
else {
	showKept(true);
	onVisibility(() => { if (follows) showKept(false); });
}
