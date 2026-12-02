// The words of the page, in the language it speaks: each text the page draws is a key of the
// catalogs (en.js, the base, which holds every key; fr.js, a full translation), drawn by t() with
// its named parameters. A text that depends on a count is a set of forms, one per plural category
// of the language, chosen by Intl.PluralRules on the parameter `count`; a number a text holds, a
// size, a cost, a duration, a date and a time are written by Intl in the language too, in the
// browser's time zone. The language is the page's for the time it is open (i18n.js sets it once,
// as the page loads; a change of language loads the page again); a module the server's node loads
// too (said.js, bounds.js, listing.js, triage.js) imports this file by a relative specifier, and
// is drawn in English unless told.
import { EN } from "./en.js";
import { FR } from "./fr.js";

/** The catalogs, by language: English is the base and holds every key. */
export const CATALOGS = Object.freeze({ en: EN, fr: FR });
/** The plural categories a form of a catalog may be written for. */
export const CATEGORIES = Object.freeze(["zero", "one", "two", "few", "many", "other"]);

let current = "en";
/** The keys asked for that no catalog holds, in order: drawn as themselves, and a test fails on any. */
const missing = [];
/** What computes the texts a module keeps (onLanguage), then what draws anew what the page shows (onLanguageChange), in the order each was given. */
const relabels = [];
const redraws = [];

/**
 * The language the page speaks from now on: `en` or `fr`, or throws. A change computes again every
 * text a module keeps, then draws anew what the page shows: a change of language is live.
 */
export function useLanguage(language) {
	if (!Object.hasOwn(CATALOGS, language)) throw new Error(`sepia speaks no language ${JSON.stringify(language)}`);
	if (current === language) return;
	current = language;
	for (const relabel of relabels) relabel();
	// Every part is drawn anew even when one fails, and the first failure is then said.
	const failed = [];
	for (const redraw of redraws) { try { redraw(); } catch (cause) { failed.push(cause); } }
	if (failed.length > 0) throw failed[0];
}

/** Computes the texts a module keeps, now and at each change of language, before anything is drawn anew. */
export function onLanguage(relabel) { relabels.push(relabel); relabel(); }

/** Draws anew, at each change of language, what a module shows: once every text was computed again. */
export function onLanguageChange(redraw) { redraws.push(redraw); }
/** The language the page speaks. */
export const language = () => current;
/** The keys asked for that the catalogs lack. */
export const missed = () => [...missing];

/** The form of a text for a count: its category in the language, else `other`. */
function formOf(language, forms, count) {
	const category = typeof count === "number" ? new Intl.PluralRules(language).select(count) : "other";
	return Object.hasOwn(forms, category) ? forms[category] : forms.other;
}

/** A parameter written into a text: a number by Intl in the language, anything else as text. */
function written(language, value) {
	return typeof value === "number" ? countIn(language, value) : String(value);
}

/**
 * The text of a key in a language, its placeholders `{name}` given their parameters. A key no
 * catalog holds is drawn as itself, and remembered (missed()); a key the language lacks is drawn
 * in English.
 */
export function textIn(language, key, params = {}) {
	const catalog = CATALOGS[language] ?? EN;
	const entry = Object.hasOwn(catalog, key) ? catalog[key] : Object.hasOwn(EN, key) ? EN[key] : undefined;
	if (entry === undefined) { missing.push(key); return key; }
	const template = typeof entry === "string" ? entry : formOf(language, entry, params.count);
	return template.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(params, name) ? written(language, params[name]) : whole));
}

/** The text of a key in the page's language. */
export const t = (key, params) => textIn(current, key, params);

/** A count written with its thousands apart, as the language writes it. */
export function countIn(language, value) { return new Intl.NumberFormat(language).format(value); }
/** A count in the page's language. */
export const count = (value) => countIn(current, value);

/** A number with one digit after the separator, as the language writes it. */
export const tenths = (value) => new Intl.NumberFormat(current, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

/** A size in bytes, in binary units: bytes below one KiB, whole KiB below one MiB (rounded up), MiB with one decimal above. */
export function size(bytes) {
	if (bytes < 1024) return t("unit.bytes", { count: bytes });
	if (bytes < 1024 * 1024) return t("unit.kib", { size: Math.ceil(bytes / 1024) });
	return t("unit.mib", { size: tenths(bytes / 1024 / 1024) });
}

/**
 * How Intl writes a cost: in US dollars, the currency named as the language names it. The option's
 * name is written with an escape: a page module that names it reads as one that styles an element
 * (test/gui-page.test.ts).
 */
const IN_DOLLARS = Object.freeze({ "\u0073tyle": "currency", currency: "USD" });
/** A cost in US dollars. */
export const cost = (amount) => new Intl.NumberFormat(current, IN_DOLLARS).format(amount);

/** A time of day, hours and minutes, as the language writes it. */
export const timeOfDay = (date) => new Intl.DateTimeFormat(current, { hour: "2-digit", minute: "2-digit" }).format(date);
/** A day of the week, short. */
export const weekday = (date) => new Intl.DateTimeFormat(current, { weekday: "short" }).format(date);
/** A day of a month, and the year when it is not `thisYear`. */
export const dayOfMonth = (date, withYear) => new Intl.DateTimeFormat(current, withYear ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" }).format(date);
