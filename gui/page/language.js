// The language the page speaks: the user's explicit choice, else the browser's, else English. The
// browser says the user's languages as a list of BCP 47 tags in order of preference
// (`navigator.languages`); the first whose primary subtag sepia speaks wins. The server, the
// carrier and the desktop read the system's environment instead (extensions/shared/language.ts,
// carrier/instance/language.go), held to test/fixtures/language-table.json.

/** The languages sepia speaks; English is the base, which every text has. */
export const LANGUAGES = Object.freeze(["en", "fr"]);

/** The language of a BCP 47 tag (`fr`, `fr-CA`, `FR-fr`), by its primary subtag, case aside; none when sepia does not speak it. */
function spoken(tag) {
	if (typeof tag !== "string") return undefined;
	const primary = tag.split("-", 1)[0].toLowerCase();
	return LANGUAGES.includes(primary) ? primary : undefined;
}

/**
 * The language for a choice and a browser's list of languages. An explicit `en` or `fr` wins;
 * `system`, an empty choice or none takes the first entry of the list sepia speaks, or English.
 * Any other choice is refused.
 */
export function languageOf(choice, languages) {
	if (choice === "en" || choice === "fr") return choice;
	if (choice !== undefined && choice !== "" && choice !== "system") throw new Error(`The language choice ${JSON.stringify(choice)} is none of system, en, fr`);
	if (!Array.isArray(languages)) return "en";
	for (const tag of languages) {
		const language = spoken(tag);
		if (language !== undefined) return language;
	}
	return "en";
}

/** The language the page speaks for a choice, by the browser's list. */
export const pageLanguage = (choice) => languageOf(choice, navigator.languages);
