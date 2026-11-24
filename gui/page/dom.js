// The closed builder of the page. An element the page makes is of a tag of TAGS, and an
// attribute it sets is one TAGS gives that tag, its value spelled out: no other module makes an
// element, sets an attribute or reaches the document, and no HTML is parsed anywhere. Text
// reaches an element through putText() of text.js, as printable() spells it. An address
// becomes a link in link() alone, the one place that writes an href. The page's root takes the
// theme alone, from applyTheme(), and the one cookie the page keeps is the theme's.
import { putText, showsAsItself, visibleText } from "/text.js";

/** The tags the page makes or changes, each with the attributes it may be given. */
export const TAGS = Object.freeze({
	article: Object.freeze([]),
	strong: Object.freeze([]),
	em: Object.freeze([]),
	h1: Object.freeze([]),
	h2: Object.freeze([]),
	h3: Object.freeze([]),
	h4: Object.freeze([]),
	h5: Object.freeze([]),
	h6: Object.freeze([]),
	p: Object.freeze(["class"]),
	span: Object.freeze(["class"]),
	pre: Object.freeze(["class"]),
	code: Object.freeze(["class"]),
	div: Object.freeze(["class"]),
	ul: Object.freeze([]),
	ol: Object.freeze(["start"]),
	li: Object.freeze([]),
	blockquote: Object.freeze([]),
	table: Object.freeze([]),
	thead: Object.freeze([]),
	tbody: Object.freeze([]),
	tr: Object.freeze([]),
	th: Object.freeze(["class"]),
	td: Object.freeze(["class"]),
	a: Object.freeze(["href", "rel", "target"]),
	details: Object.freeze(["open"]),
	summary: Object.freeze([]),
	button: Object.freeze(["type", "aria-current", "aria-pressed", "disabled"]),
	input: Object.freeze(["aria-label", "placeholder"]),
	textarea: Object.freeze(["aria-label", "placeholder", "disabled"]),
	section: Object.freeze(["hidden"]),
	// An image of the user's own file, drawn at its size (images.js): no address is ever given it.
	canvas: Object.freeze(["width", "height"]),
});
/** The attributes that are there or not: given `true` or `false`, never a text. */
const BOOLEAN = new Set(["disabled", "hidden", "open"]);
/** The schemes a link of the page may lead to. */
const WEB = new Set(["http:", "https:"]);

/** An element of the page's own HTML, by its id. */
export const $ = (id) => document.getElementById(id);

/** Whether the page is on screen: its tab is not hidden, nor its window minimized. */
export function onScreen() { return document.visibilityState === "visible"; }

/** The themes the page is drawn in: Système follows the scheme the system asks for, Clair and Sombre hold one whatever it asks. */
export const THEMES = Object.freeze(["system", "light", "dark"]);
/**
 * The cookie the browser keeps the theme in. A cookie of 127.0.0.1 is the same for every port of
 * it, so that the choice outlives a server whose port the system picked. It is no secret and the
 * server never reads it; any page of 127.0.0.1 may write it, so that what it holds is a theme
 * only when it is one of THEMES.
 */
const THEME_COOKIE = "sepia-theme";
/** How long the browser keeps the theme once it is chosen, in seconds: a year. */
const THEME_KEPT_FOR = 365 * 24 * 60 * 60;

/** A theme of THEMES as it is, or throws. */
function aTheme(theme) {
	if (!THEMES.includes(theme)) throw new Error(`The page has no theme "${visibleText(theme)}".`);
	return theme;
}

/** Draws the page in a theme: its root holds it, and the style picks the scheme from there. */
export function applyTheme(theme) { document.documentElement.setAttribute("data-theme", aTheme(theme)); }

/**
 * The theme the browser keeps for the page: the value of its cookie, when every cookie of that
 * name holds the same theme; Système when it keeps none, one that is no theme, or two that differ.
 * Throws what the browser throws when it refuses the page its cookies.
 */
export function keptTheme() {
	const values = document.cookie.split(";").map((pair) => pair.trim()).filter((pair) => pair.startsWith(`${THEME_COOKIE}=`)).map((pair) => pair.slice(THEME_COOKIE.length + 1));
	return values.length > 0 && values.every((value) => value === values[0]) && THEMES.includes(values[0]) ? values[0] : "system";
}

/** Asks the browser to keep a theme for every page of the address's host, whatever its port, a year: whether it did, read back. */
export function keepTheme(theme) {
	document.cookie = `${THEME_COOKIE}=${aTheme(theme)}; Path=/; Max-Age=${THEME_KEPT_FOR}; SameSite=Strict`;
	return keptTheme() === theme;
}

/** Runs `changed` each time the tab of the page comes on screen or leaves it. */
export function onVisibility(changed) { document.addEventListener("visibilitychange", changed); }

/** Gives an element an attribute the table gives its tag, or throws; a boolean attribute is set or taken away. */
export function set(element, name, value) {
	const tag = element.localName;
	if (!Object.hasOwn(TAGS, tag) || !TAGS[tag].includes(name)) throw new Error(`The page gives no ${name} attribute to a ${tag} element.`);
	if (name === "href") throw new Error("The page gives an href through link() alone.");
	if (BOOLEAN.has(name)) element.toggleAttribute(name, value === true);
	else element.setAttribute(name, visibleText(value));
	return element;
}

/** A new element of a tag of the table, with attributes of the table and, when one is given, a text. */
export function make(tag, attributes = {}, text) {
	if (!Object.hasOwn(TAGS, tag)) throw new Error(`The page makes no ${tag} element.`);
	const element = document.createElement(tag);
	for (const [name, value] of Object.entries(attributes)) set(element, name, value);
	return text === undefined ? element : putText(element, text);
}

/**
 * The one place an address becomes a link. The address is parsed with no base, every character
 * showing as itself; it is http or https and names no user or password. The href is the parsed
 * address, the link opens apart from the page and tells it nothing, and the host stands beside
 * it as text. `anchor` takes the link's text; `whole` is what is drawn. Any other address is no
 * link: undefined, and its text stays text.
 */
export function link(raw) {
	const url = typeof raw === "string" && showsAsItself(raw) ? URL.parse(raw) : null;
	if (url === null || !WEB.has(url.protocol) || url.username !== "" || url.password !== "") return undefined;
	const anchor = make("a", { rel: "noopener noreferrer", target: "_blank" });
	anchor.setAttribute("href", url.href);
	const whole = make("span", { class: "link" });
	whole.append(anchor, make("span", { class: "host literal" }, ` (${url.host})`));
	return { anchor, whole };
}
