// The closed builder of the page. An element the page makes is of a tag of TAGS, and an
// attribute it sets is one TAGS gives that tag, its value spelled out: no other module makes an
// element, sets an attribute or reaches the document, and no HTML is parsed anywhere. Text
// reaches an element through putText() of text.js, as printable() spells it. An address
// becomes a link in link() alone, the one place that writes an href. An icon is drawn by icon()
// alone, from the page's own ICONS table: the shape of a path is never anyone else's text. The
// page's root takes the theme, from applyTheme(), and the language, from applyLanguage(), alone;
// the two cookies the page keeps are the theme's and the language's.
import { putText, showsAsItself, visibleText } from "/text.js";

/** The tags the page makes or changes, each with the attributes it may be given. */
export const TAGS = Object.freeze({
	article: Object.freeze(["class"]),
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
	div: Object.freeze(["class", "role", "aria-label", "inert", "tabindex", "aria-orientation", "aria-valuemin", "aria-valuemax", "aria-valuenow"]),
	ul: Object.freeze(["class", "role", "aria-label"]),
	ol: Object.freeze(["start"]),
	li: Object.freeze(["class", "role"]),
	blockquote: Object.freeze([]),
	table: Object.freeze([]),
	thead: Object.freeze([]),
	tbody: Object.freeze([]),
	tr: Object.freeze([]),
	th: Object.freeze(["class"]),
	td: Object.freeze(["class"]),
	a: Object.freeze(["href", "rel", "target"]),
	details: Object.freeze(["class", "open"]),
	summary: Object.freeze([]),
	button: Object.freeze(["type", "class", "aria-controls", "title", "aria-current", "aria-pressed", "disabled", "hidden", "role", "aria-expanded", "aria-level", "aria-label", "tabindex", "aria-selected"]),
	input: Object.freeze(["aria-label", "placeholder", "class", "maxlength", "disabled", "type", "autocomplete", "min", "max", "accept"]),
	label: Object.freeze(["class"]),
	select: Object.freeze(["aria-label", "disabled"]),
	option: Object.freeze(["value"]),
	textarea: Object.freeze(["aria-label", "placeholder", "disabled", "maxlength"]),
	section: Object.freeze(["hidden", "aria-label"]),
	// The panels of index.html, named in the page's language as it loads (i18n.js), and made inert
	// behind the settings while they are open (settings-modal.js), as the thread's column is.
	aside: Object.freeze(["aria-label", "inert"]),
	main: Object.freeze(["inert"]),
	// A local attachment or a widget drawing. Only the raster dimensions are attributes.
	canvas: Object.freeze(["width", "height"]),
	// An icon of the page's own table, drawn by icon() alone: the shape of its paths is never anyone else's text.
	svg: Object.freeze(["class", "viewBox", "aria-hidden"]),
	path: Object.freeze(["d"]),
});
/** The namespace the elements of an icon are made in. */
const SVG = "http://www.w3.org/2000/svg";
/** The tags made in that namespace. */
const OF_AN_ICON = new Set(["svg", "path"]);

/**
 * The icons of the page, each a 16 × 16 drawing of one or a few paths: how they are drawn
 * (a line, a thick line, filled, or a ring with its second path filled) and their shapes.
 */
export const ICONS = Object.freeze({
	chevron: Object.freeze({ kind: "line", d: Object.freeze(["M6 4l4 4-4 4"]) }),
	read: Object.freeze({ kind: "line", d: Object.freeze(["M4 2h5l3 3v9H4zM9 2v3h3"]) }),
	write: Object.freeze({ kind: "line", d: Object.freeze(["M4 2h5l3 3v9H4zM9 2v3h3M6 10.5h4M8 8.5v4"]) }),
	edit: Object.freeze({ kind: "line", d: Object.freeze(["M3 13l1-3 7-7 2 2-7 7z"]) }),
	search: Object.freeze({ kind: "line", d: Object.freeze(["M3.5 7a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M9.8 9.8l3.4 3.4"]) }),
	files: Object.freeze({ kind: "line", d: Object.freeze(["M3 3h6l2 2v8H3zM5 7h4M5 10h4"]) }),
	folder: Object.freeze({ kind: "line", d: Object.freeze(["M2 4h4l2 2h6v7H2z"]) }),
	command: Object.freeze({ kind: "line", d: Object.freeze(["M3 5l4 3-4 3M9 12h4"]) }),
	web: Object.freeze({ kind: "line", d: Object.freeze(["M2.5 8a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M2.5 8h11M8 2.5c2 2 2 9 0 11M8 2.5c-2 2-2 9 0 11"]) }),
	tasks: Object.freeze({ kind: "line", d: Object.freeze(["M6 4h7M6 8h7M6 12h7M3 4h.01M3 8h.01M3 12h.01"]) }),
	question: Object.freeze({ kind: "line", d: Object.freeze(["M2.5 8a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M6.2 6.1c.2-1 1-1.7 2-1.7 1 0 1.8.7 1.8 1.7 0 1.3-1.7 1.4-1.7 2.5M8.1 11h.01"]) }),
	agents: Object.freeze({ kind: "line", d: Object.freeze(["M3.3 5.5a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M2 12.5c.4-2.4 1.8-3.8 3.5-3.8s3.1 1.4 3.5 3.8M9.7 6a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0M11.2 8.6c1.5.3 2.6 1.6 2.9 3.4"]) }),
	message: Object.freeze({ kind: "line", d: Object.freeze(["M2.5 8h9M8.5 5l3 3-3 3"]) }),
	plug: Object.freeze({ kind: "line", d: Object.freeze(["M6 2v3M10 2v3M4.5 5h7v3a3.5 3.5 0 0 1-7 0zM8 11.5V14"]) }),
	script: Object.freeze({ kind: "line", d: Object.freeze(["M5.5 3.5c-1.2 0-1.7.6-1.7 1.7v1c0 .7-.3 1.1-1.3 1.3v1c1 .2 1.3.6 1.3 1.3v1c0 1.1.5 1.7 1.7 1.7M10.5 3.5c1.2 0 1.7.6 1.7 1.7v1c0 .7.3 1.1 1.3 1.3v1c-1 .2-1.3.6-1.3 1.3v1c0 1.1-.5 1.7-1.7 1.7"]) }),
	thought: Object.freeze({ kind: "line", d: Object.freeze(["M4.5 11.5a2.5 2.5 0 1 1 .4-4.96A3.5 3.5 0 0 1 11.9 7.2 2.3 2.3 0 0 1 11 11.5z"]) }),
	report: Object.freeze({ kind: "line", d: Object.freeze(["M4 2h5l3 3v9H4zM9 2v3h3M6 8h4M6 11h4"]) }),
	shield: Object.freeze({ kind: "line", d: Object.freeze(["M8 2l5 2v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z"]) }),
	details: Object.freeze({ kind: "line", d: Object.freeze(["M3 5h10M3 8h10M3 11h10"]) }),
	rail: Object.freeze({ kind: "line", d: Object.freeze(["M2.5 3h11v10h-11zM10 3v10"]) }),
	plus: Object.freeze({ kind: "line", d: Object.freeze(["M8 3v10M3 8h10"]) }),
	up: Object.freeze({ kind: "line", d: Object.freeze(["M8 13V3M4 7l4-4 4 4"]) }),
	down: Object.freeze({ kind: "line", d: Object.freeze(["M8 3v10M4 9l4 4 4-4"]) }),
	queue: Object.freeze({ kind: "line", d: Object.freeze(["M2.5 8h9M8.5 5l3 3-3 3M13.5 4v8"]) }),
	bell: Object.freeze({ kind: "line", d: Object.freeze(["M8 2.5a3.5 3.5 0 0 1 3.5 3.5c0 3 .8 4 1.5 4.5H3c.7-.5 1.5-1.5 1.5-4.5A3.5 3.5 0 0 1 8 2.5zM6.8 12.7a1.3 1.3 0 0 0 2.4 0"]) }),
	image: Object.freeze({ kind: "line", d: Object.freeze(["M2.5 3.5h11v9h-11zM2.5 10l3-3 3 3 2-2 3 3"]) }),
	gauge: Object.freeze({ kind: "half", d: Object.freeze(["M3 8a5 5 0 1 0 10 0a5 5 0 1 0-10 0", "M8 3a5 5 0 0 1 5 5H8z"]) }),
	pin: Object.freeze({ kind: "line", d: Object.freeze(["M6 2.5h4M7 2.5v4l-2.5 3h7L9 6.5v-4M8 9.5v4"]) }),
	more: Object.freeze({ kind: "thick", d: Object.freeze(["M3.5 8h.01M8 8h.01M12.5 8h.01"]) }),
	lock: Object.freeze({ kind: "line", d: Object.freeze(["M4 7.5h8v6H4zM5.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2"]) }),
	filter: Object.freeze({ kind: "line", d: Object.freeze(["M2.5 3.5h11l-4.2 5v4l-2.6 1.2V8.5z"]) }),
	clock: Object.freeze({ kind: "line", d: Object.freeze(["M2.5 8a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M8 5v3.2l2.2 1.4"]) }),
	compose: Object.freeze({ kind: "line", d: Object.freeze(["M2 2h5v5H2zM9 9h5v5H9zM2 9h5v5H2zM11.5 1.5v5M9 4h5"]) }),
	gear: Object.freeze({ kind: "line", d: Object.freeze(["M5.5 8a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"]) }),
	// The signs of a state: a static shape beside words, never colour alone.
	planned: Object.freeze({ kind: "line", d: Object.freeze(["M3 8a5 5 0 1 0 10 0a5 5 0 1 0-10 0"]) }),
	ring: Object.freeze({ kind: "thick", d: Object.freeze(["M3.5 8a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0"]) }),
	half: Object.freeze({ kind: "half", d: Object.freeze(["M3 8a5 5 0 1 0 10 0a5 5 0 1 0-10 0", "M8 3a5 5 0 0 1 0 10z"]) }),
	tick: Object.freeze({ kind: "thick", d: Object.freeze(["M4.5 8.5l2.5 2.5 4.5-5.5"]) }),
	failed: Object.freeze({ kind: "line", d: Object.freeze(["M3.5 3.5h9v9h-9zM6 6l4 4M10 6l-4 4"]) }),
	refused: Object.freeze({ kind: "line", d: Object.freeze(["M3 8a5 5 0 1 0 10 0a5 5 0 1 0-10 0M4.5 11.5l7-7"]) }),
	stopped: Object.freeze({ kind: "fill", d: Object.freeze(["M4.5 4.5h7v7h-7z"]) }),
	dot: Object.freeze({ kind: "fill", d: Object.freeze(["M4 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0"]) }),
});
/** The attributes that are there or not: given `true` or `false`, never a text. */
const BOOLEAN = new Set(["disabled", "hidden", "open", "inert"]);
/** The schemes a link of the page may lead to. */
const WEB = new Set(["http:", "https:"]);

/** An element of the page's own HTML, by its id. */
export const $ = (id) => document.getElementById(id);

/** Whether the page is on screen: its tab is not hidden, nor its window minimized. */
export function onScreen() { return document.visibilityState === "visible"; }

/** The element of the page that has the focus, the body's when none has it. */
export function focused() { return document.activeElement; }

/** Whether no element of the page holds the focus: the body has it, or nothing. */
export function focusedNowhere() { const element = document.activeElement; return element === null || element === undefined || element === document.body; }

/** Whether the page's window has the focus: one behind others is still visible. */
export function windowFocused() { return document.hasFocus(); }

/** The themes the page is drawn in: Système follows the scheme the system asks for, Clair and Sombre hold one whatever it asks. */
export const THEMES = Object.freeze(["system", "light", "dark"]);
/** The choices of the page's language: the system's (the browser's languages), English, French (language.js). */
export const LANGUAGE_CHOICES = Object.freeze(["system", "en", "fr"]);
/** The languages the page's root says it is written in. */
const LANGUAGES = Object.freeze(["en", "fr"]);
/**
 * The cookies the browser keeps the theme and the language in. A cookie of 127.0.0.1 is the same
 * for every port of it, so that the choice outlives a server whose port the system picked. They
 * are no secret and the server never reads them; any page of 127.0.0.1 may write them, so that
 * what one holds is a choice only when it is one of its list. Two cookies rather than one: each
 * choice stands alone, and a value of one that is no choice leaves the other as it was kept.
 */
const THEME_COOKIE = "sepia-theme";
const LANGUAGE_COOKIE = "sepia-language";
/** How long the browser keeps a choice once it is made, in seconds: a year. */
const KEPT_FOR = 365 * 24 * 60 * 60;

/** A theme of THEMES as it is, or throws. */
function aTheme(theme) {
	if (!THEMES.includes(theme)) throw new Error(`The page has no theme "${visibleText(theme)}".`);
	return theme;
}

/** A language choice of LANGUAGE_CHOICES as it is, or throws. */
function aChoice(choice) {
	if (!LANGUAGE_CHOICES.includes(choice)) throw new Error(`The page has no language choice "${visibleText(choice)}".`);
	return choice;
}

/** Draws the page in a theme: its root holds it, and the style picks the scheme from there. */
export function applyTheme(theme) { document.documentElement.setAttribute("data-theme", aTheme(theme)); }

/** Says on the page's root the language it is written in, for the browser and the screen reader. */
export function applyLanguage(language) {
	if (!LANGUAGES.includes(language)) throw new Error(`The page has no language "${visibleText(language)}".`);
	document.documentElement.setAttribute("lang", language);
}

/** The theme the page's root was served with, when it is one of THEMES; Système otherwise. */
export function rootTheme() {
	const theme = document.documentElement.getAttribute("data-theme");
	return THEMES.includes(theme) ? theme : "system";
}

/**
 * The language choice the page's root was served with: the window's, which the application writes
 * on it (`data-language`) and no server of a browser does; Système for a value that is no choice;
 * undefined when the root holds none.
 */
export function rootLanguage() {
	const choice = document.documentElement.getAttribute("data-language");
	if (choice === null) return undefined;
	return LANGUAGE_CHOICES.includes(choice) ? choice : "system";
}

/**
 * The language the window resolved for the choice Système (`data-language-system`, the desktop's
 * own reading of the system's environment, which WebKitGTK's list of languages does not follow),
 * when it is one the page speaks; undefined otherwise.
 */
export function rootSystemLanguage() {
	const language = document.documentElement.getAttribute("data-language-system");
	return LANGUAGES.includes(language) ? language : undefined;
}

/**
 * What the browser keeps under a cookie's name: its value, when every cookie of that name holds
 * the same one of `choices`; Système when it keeps none, one that is no choice, or two that
 * differ. Throws what the browser throws when it refuses the page its cookies.
 */
function kept(name, choices) {
	const values = document.cookie.split(";").map((pair) => pair.trim()).filter((pair) => pair.startsWith(`${name}=`)).map((pair) => pair.slice(name.length + 1));
	return values.length > 0 && values.every((value) => value === values[0]) && choices.includes(values[0]) ? values[0] : "system";
}

/** Asks the browser to keep a choice under a cookie's name for every page of the address's host, whatever its port, a year: whether it did, read back. */
function keep(name, choices, value) {
	document.cookie = `${name}=${value}; Path=/; Max-Age=${KEPT_FOR}; SameSite=Strict`;
	return kept(name, choices) === value;
}

/** The theme the browser keeps for the page. */
export const keptTheme = () => kept(THEME_COOKIE, THEMES);
/** Asks the browser to keep a theme: whether it did. */
export const keepTheme = (theme) => keep(THEME_COOKIE, THEMES, aTheme(theme));
/** The language choice the browser keeps for the page. */
export const keptLanguage = () => kept(LANGUAGE_COOKIE, LANGUAGE_CHOICES);
/** Asks the browser to keep a language choice: whether it did. */
export const keepLanguage = (choice) => keep(LANGUAGE_COOKIE, LANGUAGE_CHOICES, aChoice(choice));

/** Capture before a widget's own action while picking an element for editing. */
export function onStudioClick(pick) { document.addEventListener("click", pick, true); }

/** Runs `changed` each time the tab of the page comes on screen or leaves it. */
export function onVisibility(changed) { document.addEventListener("visibilitychange", changed); }

/** Gives an element an attribute the table gives its tag, or throws; a boolean attribute is set or taken away. */
export function set(element, name, value) {
	const tag = element.localName;
	if (!Object.hasOwn(TAGS, tag) || !TAGS[tag].includes(name)) throw new Error(`The page gives no ${name} attribute to a ${tag} element.`);
	if (name === "href") throw new Error("The page gives an href through link() alone.");
	if (name === "d") throw new Error("The page gives a path its shape through icon() alone.");
	if (BOOLEAN.has(name)) element.toggleAttribute(name, value === true);
	else element.setAttribute(name, visibleText(value));
	return element;
}

/** A new element of a tag of the table, with attributes of the table and, when one is given, a text. */
export function make(tag, attributes = {}, text) {
	if (!Object.hasOwn(TAGS, tag)) throw new Error(`The page makes no ${tag} element.`);
	const element = OF_AN_ICON.has(tag) ? document.createElementNS(SVG, tag) : document.createElement(tag);
	for (const [name, value] of Object.entries(attributes)) set(element, name, value);
	return text === undefined ? element : putText(element, text);
}

/**
 * The one place a path is given its shape: an icon of ICONS by its name, hidden from the screen
 * reader (the words beside it say what it means), or throws for a name the table does not hold.
 */
export function icon(name) {
	if (typeof name !== "string" || !Object.hasOwn(ICONS, name)) throw new Error(`The page has no icon "${visibleText(name)}".`);
	const { kind, d } = ICONS[name];
	const drawing = make("svg", { class: `ic ${kind}`, viewBox: "0 0 16 16", "aria-hidden": "true" });
	for (const shape of d) {
		const path = make("path");
		path.setAttribute("d", shape);
		drawing.append(path);
	}
	return drawing;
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

// Style values enter CSS through these finite properties only. No raw selectors,
// style strings, URL values, or CSS from the proposed widget tree.
export function studioPalette(element, colors) {
	const root = element.style;
	if (!root) return;
	for (const name of ["bg", "bg-side", "bg-card", "bg-raise", "fg", "fg-dim", "line", "line-soft", "edge", "danger", "accent", "accent-quiet", "on-accent"]) {
		const pair = colors[name];
		if (Array.isArray(pair) && pair.length === 2 && pair.every(c => typeof c === "string" && /^#[a-f0-9]{6}$/i.test(c))) {
			root.setProperty("--" + name, "light-dark(" + pair[0] + ", " + pair[1] + ")");
		} else root.removeProperty("--" + name);
	}
}
export function studioTokens(layout, colors) {
	studioPalette(document.documentElement, colors);
	const root = document.documentElement.style;
	if (!root) return;
	for (const k of ["sessionWidth", "workshopWidth", "chatWidth", "fontSize", "radius", "composerHeight", "composerFont", "codeSize"]) {
		const n = layout[k];
		if (Number.isSafeInteger(n) && n >= 0 && n <= 1600) root.setProperty("--ui-" + k, n + "px");
		else root.removeProperty("--ui-" + k);
	}
}

export function studioPanelOrder(id, order) {
	const panel = $(id);
	if (panel?.style && Number.isInteger(order) && order >= -1 && order < 5) {
		panel.style.order = String(order);
		panel.style.display = order === -1 ? "none" : "";
	}
}
export function revealStudioPanel(id) {
	const panel = $(id);
	if (panel?.style) panel.style.display = "";
}
/** All window coordinates are bounded numbers from a checked frame or a
 * local gesture. No component-provided string can become a CSS value. */
export function placeStudioWindow(element, frame) {
	const rule = element.style;
	if (!rule) return;
	for (const [key, unit, value, low, high] of [
		["x", "%", frame.x, 0, 100], ["y", "%", frame.y, 0, 100],
		["w", "px", frame.width, 200, 960], ["h", "px", frame.height, 120, 900],
	]) {
		if (Number.isSafeInteger(value) && value >= low && value <= high) rule.setProperty("--sf-" + key, value + unit);
	}
}
export function barWidth(bar, value) {
	if (bar.style && Number.isFinite(value)) bar.style.width = Math.min(100, Math.max(0, value)) + "%";
}
