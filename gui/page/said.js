// What the server, and the desktop's proxy in front of it, say to the page, in the page's words:
// the server sends a code and its parameters (`gui/said.ts`, the closed list), never the words,
// since it cannot know the page's language; this module draws each code from the catalogs
// (`said.<code>` of en.js and fr.js, words.js), and nothing else draws one. A parameter is text someone else wrote (a path, a name, what pi or the system said), shown
// as it came, a number, a list, or another said text, drawn in its turn. A code the table does
// not hold is drawn as a fixed text that names it, never as what came with it.
//
// `test/gui-said.test.ts` holds the catalogs to the server's list, code by code and parameter by
// parameter. The server draws the French on its console (`french` of `gui/said.ts`).
import { CATALOGS, textIn, language } from "./words.js";

/** The parameters a code holds that are names, not quantities: written as they came, never grouped by thousands. */
const AS_WRITTEN = new Set(["status", "number"]);
/** Each code whose parameter is a list, with that parameter's name: the list is joined by the language's separator (`join.<name>`). */
const LISTS = Object.freeze({ "fork.withAgents": "names", "notice.migrationLeft": "left" });

/** Whether a code is one the table draws: a key `said.<code>` of the English catalog, the base. */
export const isCode = (code) => typeof code === "string" && Object.hasOwn(CATALOGS.en, `said.${code}`);

/** What a code the table does not hold is drawn as, in a language. */
export const UNKNOWN = (code, lang = language()) => textIn(lang, "error.unknown", { code });
/** What a said text that is no said text is drawn as, in a language. */
export const NOT_SAID = (lang = language()) => textIn(lang, "error.notSaid");

/** The names of the placeholders a code's English text holds, every form of it. */
function placeholdersOf(code) {
	const entry = CATALOGS.en[`said.${code}`];
	const texts = typeof entry === "string" ? [entry] : Object.values(entry);
	return [...new Set(texts.flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1])))];
}

/** A parameter, drawn in a language: text as it came, a number, a list of drawn items, or a said text drawn in its turn. */
function param(lang, value) {
	if (typeof value === "string" || typeof value === "number") return value;
	if (Array.isArray(value)) return value.map((item) => (typeof item === "string" ? item : saidIn(lang, item)));
	return saidIn(lang, value);
}

/**
 * A said text (`{ code, params }`) in a language, or a text someone else wrote as it is. A code
 * the table does not hold, or whose parameters its drawing cannot read (a list that is none), is
 * drawn by UNKNOWN; a value that is neither by NOT_SAID.
 */
export function saidIn(lang, value) {
	if (typeof value === "string") return value;
	if (value === null || typeof value !== "object" || typeof value.code !== "string") return NOT_SAID(lang);
	if (!isCode(value.code)) return UNKNOWN(value.code, lang);
	const given = value.params !== null && typeof value.params === "object" && !Array.isArray(value.params) ? value.params : {};
	const params = {};
	for (const name of Object.keys(given)) {
		const drawn = param(lang, given[name]);
		params[name] = AS_WRITTEN.has(name) && typeof drawn === "number" ? String(drawn) : drawn;
	}
	const list = LISTS[value.code];
	if (list !== undefined) {
		if (!Array.isArray(params[list])) return UNKNOWN(value.code, lang);
		params[list] = params[list].join(textIn(lang, `join.${list}`));
	}
	// A drawing whose parameters are not all given names its code, as an unknown one does.
	if (!placeholdersOf(value.code).every((name) => Object.hasOwn(params, name))) return UNKNOWN(value.code, lang);
	return textIn(lang, `said.${value.code}`, params);
}

/** A said text in the page's language. */
export const said = (value) => saidIn(language(), value);

/** The said text of a refusal's body (`{ error: <code>, params }`), or undefined for a body that holds none. */
export function refusalOf(body) {
	if (body === null || typeof body !== "object" || typeof body.error !== "string") return undefined;
	return { code: body.error, params: body.params };
}
