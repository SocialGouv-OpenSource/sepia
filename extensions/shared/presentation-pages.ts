import { text, joined, render, owned, type Value } from "./presentation.ts";
import { dialogPages, printable, SCROLLED_HEADER, type Screen } from "./visible.ts";
import type { Language } from "./language.ts";

/** A scrolling page has the same literal piece in both languages. Reserve enough room for
 * either header/footer; approval stays on the last page. Oversized owned frames use the
 * original paginator as literal pages, never a refusal or a truncated body.
 */
export function presentationPages(value: Value, choices: readonly (readonly string[])[], screen: Screen | undefined, language: Language, ownedChoices = false): Value[] {
	const current = printable(render(language, value));
	if (!screen) return [value];
	if (screen.scrolls === undefined) return dialogPages(current, choices, screen).map(page => page === current ? value : page);
	const budget = screen.scrolls - 64; // room for the random presentation marker too
	const longest = (part: Value): number => Math.max(...(["en", "fr"] as const).map(locale => printable(render(locale, part)).length));
	if (longest(value) <= (owned(value) || ownedChoices ? budget : screen.scrolls)) return [value];
	if (typeof value !== "object" || !("block" in value)) return dialogPages(current, choices, { ...screen, scrolls: budget });
	const { header, body, footer } = value.block;
	const headerLength = longest(header), footerLength = longest(footer);
	const room = budget - headerLength - " — page 9999/9999\n\n".length;
	if (headerLength > SCROLLED_HEADER || room < 3 || footerLength > room) return dialogPages(current, choices, { ...screen, scrolls: budget });
	const parts: Value[] = [];
	const literal = printable(body);
	for (let from = 0; from < literal.length;) {
		let end = Math.min(from + room, literal.length);
		if (end < literal.length && /[\uD800-\uDBFF]/.test(literal[end - 1])) end--;
		parts.push(literal.slice(from, end)); from = end;
	}
	if (parts.length === 0) parts.push("");
	if (footerLength > 0) {
		if (longest(parts.at(-1)!) + footerLength <= room) parts[parts.length - 1] = joined([parts.at(-1)!, footer]);
		else parts.push(footer);
	}
	return parts.map((part, index) => text("dialog.pageTitle", { header, page: index + 1, count: parts.length, part }));
}
