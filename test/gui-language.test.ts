/**
 * The language the page speaks (`gui/page/language.js`): the user's explicit choice, else the first
 * of the browser's languages whose primary subtag sepia speaks, else English. Held on rows of
 * browser lists, then through the page's own module, loaded as a browser loads it, with the
 * browser's `navigator.languages` of the test's own (`test/fixtures/gui-page.ts`).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { page } from "./fixtures/gui-page.ts";

type Reader = { languageOf(choice: unknown, languages: unknown): string; pageLanguage(choice: unknown): string; LANGUAGES: readonly string[] };

/** A choice, the browser's list, and what the page speaks. */
const ROWS: [string | undefined, unknown, string, string][] = [
	["en", ["fr-FR", "fr"], "en", "an explicit choice wins over the browser"],
	["fr", ["en-US", "en"], "fr", "an explicit choice wins over the browser"],
	["fr", [], "fr", "an explicit choice needs no list"],
	["system", ["fr-FR", "fr"], "fr", "system reads the browser"],
	[undefined, ["fr-FR", "fr"], "fr", "no choice reads the browser"],
	["", ["fr-CA"], "fr", "an empty choice is no choice"],
	["system", ["en-US", "en"], "en", "the first entry"],
	["system", ["de-DE", "de", "fr"], "fr", "read in order: the first sepia speaks"],
	["system", ["de-DE", "it"], "en", "none sepia speaks is English"],
	["system", ["en-GB", "fr-FR"], "en", "the first entry sepia speaks, English included"],
	["system", ["fr", "en"], "fr", "the first entry wins"],
	["system", ["FR-fr"], "fr", "a primary subtag is read case aside, as BCP 47 has it"],
	["system", ["fr-Latn-CA"], "fr", "a script and a region are not read"],
	["system", ["frr-DE", "en"], "en", "frr (North Frisian) is not fr"],
	["system", ["fr_FR"], "en", "a POSIX locale name is no BCP 47 tag: its primary subtag is fr_FR"],
	["system", ["", "fr"], "fr", "an empty entry is passed over"],
	["system", ["*", "fr"], "fr", "a wildcard is passed over"],
	["system", [], "en", "an empty list is English"],
	["system", undefined, "en", "a browser that says no list is English"],
	["system", "fr", "en", "a list that is no array is English"],
	["system", [42, null, "fr"], "fr", "an entry that is no text is passed over"],
];

/** The page's reader, as a module of a page: its `navigator` is the page's own. */
async function readerOf(languages?: readonly string[] | "absent"): Promise<Reader> {
	const p = await page("", undefined, undefined, undefined, undefined, { languages });
	return (await p.module("language.js")) as Reader;
}

describe("the page's language", () => {
	it("is the row's for a choice and a browser's list", async () => {
		const reader = await readerOf();
		assert.deepEqual([...reader.LANGUAGES], ["en", "fr"]);
		for (const [choice, languages, expected, why] of ROWS) assert.equal(reader.languageOf(choice, languages), expected, `${JSON.stringify(choice)} ${JSON.stringify(languages)}: ${why}`);
	});

	it("refuses a choice that is none of system, en, fr", async () => {
		const reader = await readerOf();
		for (const choice of ["de", "FR", "System", "fr-FR", 1]) assert.throws(() => reader.languageOf(choice, ["fr"]), /is none of system, en, fr/, JSON.stringify(choice));
	});

	it("is read from the browser's navigator.languages of the page", async () => {
		assert.equal((await readerOf(["de-DE", "fr-CA"])).pageLanguage("system"), "fr");
		assert.equal((await readerOf(["en-US", "fr"])).pageLanguage(undefined), "en");
		assert.equal((await readerOf(["fr-FR"])).pageLanguage("en"), "en");
		assert.equal((await readerOf("absent")).pageLanguage("system"), "en");
	});
});
