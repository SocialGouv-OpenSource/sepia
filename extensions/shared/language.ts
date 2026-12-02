/**
 * The language sepia speaks: the user's explicit choice, else the system's, else English. The
 * rules, and the rows every reader is held to, are `test/fixtures/language-table.json`; the
 * carrier and the desktop read the same table in `carrier/instance/language.go`, and the page
 * reads the browser's list in `gui/page/language.js`.
 */

/** The languages sepia speaks; English is the base, which every text has. */
export const LANGUAGES = ["en", "fr"] as const;
export type Language = (typeof LANGUAGES)[number];

/** What the user may choose: a language, or the system's. An empty or absent choice is the system's. */
export type LanguageChoice = "system" | Language;

/**
 * The language of a name of the environment (`fr_CA.UTF-8`, `fr_BE@euro`, `fr`), by its letters
 * before `_`, `.` or `@` as written, lower case as gettext names its catalog folders; none when it is
 * no language sepia speaks.
 */
function spoken(name: string): Language | undefined {
	const primary = name.split(/[_.@]/, 1)[0];
	return (LANGUAGES as readonly string[]).includes(primary) ? (primary as Language) : undefined;
}

/** Whether a locale is the C locale: `C` or `POSIX` before any encoding or modifier (`C.UTF-8`, `POSIX`). */
const isTheCLocale = (locale: string): boolean => {
	const name = locale.split(/[.@]/, 1)[0];
	return name === "C" || name === "POSIX";
};

/**
 * The language for a choice under an environment. An explicit `en` or `fr` wins; `system`, an
 * empty choice or none reads the environment as gettext does: the locale of messages is the first
 * non-empty of LC_ALL, LC_MESSAGES, LANG; with none, or the C locale, English, and LANGUAGE is not
 * read; else a non-empty LANGUAGE, read in order, its first entry sepia speaks, or English when it
 * names none; else the locale's own language, or English. Any other choice is refused.
 */
export function languageOf(choice: string | undefined, env: Readonly<Record<string, string | undefined>>): Language {
	if (choice === "en" || choice === "fr") return choice;
	if (choice !== undefined && choice !== "" && choice !== "system") throw new Error(`The language choice ${JSON.stringify(choice)} is none of system, en, fr`);
	const locale = [env.LC_ALL, env.LC_MESSAGES, env.LANG].find((value) => value !== undefined && value !== "");
	if (locale === undefined || isTheCLocale(locale)) return "en";
	const list = env.LANGUAGE;
	if (list !== undefined && list !== "") {
		for (const entry of list.split(":")) {
			const language = spoken(entry);
			if (language !== undefined) return language;
		}
		return "en";
	}
	return spoken(locale) ?? "en";
}
