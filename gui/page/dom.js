// The closed builder of the page. An element the page makes is of a tag of TAGS, and an
// attribute it sets is one TAGS gives that tag, its value spelled out: no other module makes an
// element, sets an attribute or reaches the document, and no HTML is parsed anywhere. Text
// reaches an element through putText() of text.js, as printable() spells it.
import { putText, visibleText } from "/text.js";

/** The tags the page makes or changes, each with the attributes it may be given. */
export const TAGS = Object.freeze({
	article: Object.freeze([]),
	strong: Object.freeze([]),
	h3: Object.freeze([]),
	pre: Object.freeze(["class"]),
	div: Object.freeze(["class"]),
	button: Object.freeze(["type", "aria-current", "disabled"]),
	input: Object.freeze(["aria-label", "placeholder"]),
	textarea: Object.freeze(["aria-label", "placeholder", "disabled"]),
	section: Object.freeze(["hidden"]),
});
/** The attributes that are there or not: given `true` or `false`, never a text. */
const BOOLEAN = new Set(["disabled", "hidden"]);

/** An element of the page's own HTML, by its id. */
export const $ = (id) => document.getElementById(id);

/** Gives an element an attribute the table gives its tag, or throws; a boolean attribute is set or taken away. */
export function set(element, name, value) {
	const tag = element.localName;
	if (!Object.hasOwn(TAGS, tag) || !TAGS[tag].includes(name)) throw new Error(`The page gives no ${name} attribute to a ${tag} element.`);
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
