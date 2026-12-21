/**
 * The page in English and French (gui/page/words.js, i18n.js, en.js, fr.js): the catalogs hold the
 * same keys with the same placeholders, every key the page asks for is there, a count chooses its
 * form by the language's plural rule, the language is the user's choice — the window's on the
 * page's root, the browser's in a cookie of its own — else the browser's languages, and no text the
 * page draws is written in a module of the page outside the catalogs.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { composerContexts, composerParts, nativeActions, kinds, bindings, shapes, widgetIcons, lookChoices, colorRegions, paletteKeys, insertions, operations, layoutChoices, layoutRanges, panels, slots } from "../extensions/shared/studio-design.ts";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { EN } from "../gui/page/en.js";
import { FR } from "../gui/page/fr.js";
import { CATALOGS, CATEGORIES, missed, textIn } from "../gui/page/words.js";
import { fields, limits } from "../extensions/shared/harness.ts";
import { CODES } from "../gui/said.ts";
import { folders } from "./fixtures/gui-l9a-api.ts";
import { attentionOf, cookieJar, desktopWindow, type Jar, page } from "./fixtures/gui-page.ts";

const FOLDER = new URL("../gui/page/", import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, FOLDER), "utf8");
/** A module's code without its comments, which may name what the code must not do. */
const code = (name: string): string => read(name).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** The modules of the page, the catalogs aside. */
const MODULES = readdirSync(FOLDER).filter((name) => name.endsWith(".js") && name !== "en.js" && name !== "fr.js");
/** Extensions and server surfaces share these catalogs, while keeping their own language. */
function nativeSources(folder: URL): string[] {
	return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
		const file = new URL(entry.name + (entry.isDirectory() ? "/" : ""), folder);
		return entry.isDirectory() ? nativeSources(file) : /\.(?:ts|mjs)$/.test(entry.name) ? [readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")] : [];
	});
}
const keysAskedNatively = (source: string): string[] => [...source.matchAll(/\btr\("([a-z]+(?:\.[A-Za-z0-9_]+)+)"/g), ...source.matchAll(/["'`]((?:reason|dialog)(?:\.[A-Za-z0-9_]+)+)["'`]/g)].map(match => match[1]);
/** The texts of an entry: a text, or its forms. */
const textsOf = (entry: string | Readonly<Record<string, string>>): string[] => (typeof entry === "string" ? [entry] : Object.values(entry));
/** The placeholders an entry holds, every form of it. */
const placeholdersOf = (entry: string | Readonly<Record<string, string>>): string[] => [...new Set(textsOf(entry).flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1])))].sort();
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
const cookiesOf = (jar: Jar) => (typeof jar === "string" ? [] : jar.cookies.map(([name, value]) => `${name}=${value}`));
const writtenTo = (jar: Jar) => (typeof jar === "string" ? [] : jar.written);
const pressed = (p: Awaited<ReturnType<typeof page>>) => ["language-system", "language-en", "language-fr"].filter((id) => p.element(id).getAttribute("aria-pressed") === "true");

/** The keys a module asks for by name: `t("…")`, `textIn(…, "…")`, and every text of a key's shape in a namespace of the catalogs. */
function keysAskedIn(source: string): string[] {
	const namespaces = new Set(Object.keys(EN).map((key) => key.split(".")[0]));
	const asked = new Set<string>();
	for (const match of source.matchAll(/["'`]([a-z]+(?:\.[A-Za-z0-9_]+)+)["'`]/g)) if (namespaces.has(match[1].split(".")[0])) asked.add(match[1]);
	return [...asked];
}
/** The keys asked for by a prefix and a value the page computes: each prefix with the values its module allows. */
function keysAskedByPrefix(): string[] {
	const transcript = code("transcript.js");
	const activities = JSON.parse(/const ACTIVITIES = new Set\((\[[^\]]*\])\);/.exec(transcript)![1]) as string[];
	assert.match(transcript, /t\(`transcript\.activity\.\$\{ACTIVITIES\.has\(kind\) \? kind : "other"\}`/);
	const listing = code("listing.js");
	const summaries = [...listing.matchAll(/\["(\w+)", count\(/g)].map((match) => match[1]);
	assert.match(listing, /t\(`listing\.summary\.\$\{kind\}`/);
	const said = code("said.js");
	const lists = Object.values(JSON.parse(/const LISTS = Object\.freeze\((\{[^}]*\})\);/.exec(said)![1].replace(/"?(\w[\w.]*)"?:/g, '"$1":')) as Record<string, string>);
	const groups = [...new Set(fields.map(key => limits[key].group))];
	const harness = [...fields, "profile", ...groups, ...groups.map(key => key + "Hint")].map(key => "harness." + key);
	const studio = Object.entries({
		kind: kinds, icon: widgetIcons, binding: bindings, slot: slots, panel: panels, op: operations, position: insertions, shape: shapes,
		key: [...Object.keys(layoutChoices), ...Object.keys(layoutRanges), ...paletteKeys, "placeholder", "panels", "regions"],
		region: colorRegions, deckWhen: composerContexts, part: composerParts, native: nativeActions, metadata: ["id", "name", "version", "description"], frame: ["x", "y", "width", "height"],
		look: Object.keys(lookChoices),
		option: [...Object.values(layoutChoices).flat(), ...Object.entries(lookChoices).flatMap(([k, choices]) => k === "icon" ? [] : [...choices]), "card", "quiet", "accent", "on", "off", "muted", "strong"],
		action: ["insert", "native", "focus", "panel", "view", "studio", "settings", "toggle", "clear", "step"],
		source: ["tasks", "agents", "commands", "custom"],
	}).flatMap(([prefix, values]) => values.map(key => "studio." + prefix + "." + key));
	return [...studio, ...harness, ...activities.map((kind) => `transcript.activity.${kind}`), ...summaries.map((kind) => `listing.summary.${kind}`), ...Object.keys(CODES).map((name) => `said.${name}`), ...lists.map((name) => `join.${name}`), "error.unknown", "error.notSaid"];
}

describe("the catalogs", () => {
	it("never silently overwrite a translated label with another definition", () => {
		for (const file of ["en.js", "fr.js"]) {
			const seen = new Set<string>();
			for (const [, key] of read(file).matchAll(/^\s*"([^"]+)"\s*:/gm)) {
				assert.ok(!seen.has(key), file + " repeats " + key);
				seen.add(key);
			}
		}
	});
	it("hold the same keys in English and French, each with the same placeholders, a set of forms with one and other and no other category", () => {
		assert.deepEqual(Object.keys(FR).sort(), Object.keys(EN).sort());
		assert.ok(Object.keys(EN).length > 500, `${Object.keys(EN).length} keys`);
		for (const key of Object.keys(EN)) {
			for (const [language, entry] of [["en", EN[key]], ["fr", FR[key]]] as const) {
				assert.ok(typeof entry === "string" || (typeof entry === "object" && entry !== null), `${key} in ${language}`);
				if (typeof entry !== "string") {
					assert.ok(Object.hasOwn(entry, "one") && Object.hasOwn(entry, "other"), `${key} in ${language} has one and other`);
					for (const category of Object.keys(entry)) assert.ok(CATEGORIES.includes(category), `${key} in ${language}: ${category}`);
					assert.ok(Object.values(entry).every((text) => typeof text === "string"), `${key} in ${language}`);
				}
			}
			assert.equal(typeof EN[key] === "string", typeof FR[key] === "string", `${key} is a set of forms in both or in neither`);
			assert.deepEqual(placeholdersOf(FR[key]), placeholdersOf(EN[key]), key);
		}
	});

	it("hold every key the page asks for, and no key it never asks for", () => {
		const asked = new Set([...MODULES.flatMap((name) => keysAskedIn(code(name))), ...nativeSources(new URL("../extensions/", import.meta.url)).flatMap(keysAskedNatively), ...nativeSources(new URL("../gui/", import.meta.url)).flatMap(keysAskedNatively), ...nativeSources(new URL("../bin/", import.meta.url)).flatMap(keysAskedNatively), ...nativeSources(new URL("../supervisor/", import.meta.url)).flatMap(keysAskedNatively), ...keysAskedByPrefix()]);
		for (const key of asked) assert.ok(Object.hasOwn(EN, key), `the page asks for ${key}, which en.js lacks`);
		for (const key of Object.keys(EN)) assert.ok(asked.has(key), `en.js holds ${key}, which no module asks for`);
	});

	it("draw a key no catalog holds as the key itself, and remember it; a key the language lacks in English", () => {
		const before = missed().length;
		assert.equal(textIn("fr", "nothing.here.at.all"), "nothing.here.at.all");
		assert.deepEqual(missed().slice(before), ["nothing.here.at.all"]);
		assert.equal(textIn("fr", "html.send"), "Envoyer");
		assert.equal(textIn("en", "html.send"), "Send");
		// A placeholder given nothing stays as it is written: a test sees the hole.
		assert.equal(textIn("en", "settings.cost", {}), "Cost: {cost}");
		assert.equal(missed().length, before + 1);
	});

	it("choose a count's form by the language's plural rule: 0 and 1 are one in French, 1 alone in English, a million is other in both", () => {
		const rows: [string, number, string][] = [
			["fr", 0, "0 ligne"], ["fr", 1, "1 ligne"], ["fr", 2, "2 lignes"], ["fr", 1_000_000, "1 000 000 lignes"], ["fr", 1.5, "1,5 ligne"],
			["en", 0, "0 lines"], ["en", 1, "1 line"], ["en", 2, "2 lines"], ["en", 1_000_000, "1,000,000 lines"], ["en", 1.5, "1.5 lines"],
		];
		for (const [language, count, text] of rows) assert.equal(textIn(language, "kinds.lines", { count }), text, `${language} ${count}`);
		// French has a category for the millions, which no catalog writes: its form is other.
		assert.equal(new Intl.PluralRules("fr").select(1_000_000), "many");
	});

	it("write numbers, sizes, costs, dates and times by Intl, in the language, at their bounds", () => {
		const p = (language: string) => (key: string, params: Record<string, unknown>) => textIn(language, key, params);
		assert.deepEqual(["fr", "en"].map((language) => [p(language)("unit.bytes", { count: 1 }), p(language)("unit.bytes", { count: 1023 }), p(language)("unit.kib", { size: 1024 })]), [["1 octet", "1 023 octets", "1 024 Kio"], ["1 byte", "1,023 bytes", "1,024 KiB"]]);
	});
});

describe("the texts of the page outside the catalogs", () => {
	/** Whether a text a module writes reads as words a user is shown: a letter beyond ASCII, French marks, two words, or one capitalised word. */
	const readsAsWords = (text: string) => /\p{L}/u.test(text) && !isClassList(text) && (/[À-ÿŒœ«»’…]/.test(text) || /[A-Za-z]{2,} [a-z]{2,}/.test(text) || /^[A-ZÀ-Ý][a-zà-ÿ]{2,}[.:]?$/.test(text));
	/** The classes the style sheet names, and the words of a link's `rel`: a text made of them alone is a list of classes or of link types. */
	const CLASSES = new Set([...read("style.css").matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1]).concat(["noopener", "noreferrer"]));
	const isClassList = (text: string) => text.trim().split(/\s+/).every((word) => CLASSES.has(word));
	/** Texts of a module that are no words of the page: a class, an event's key or type, a name of a binding, a type of a file, a refusal the model reads. */
	const NOT_WORDS = new Set(["Enter", "Escape", "Tab", "Home", "End", "Comma", "ArrowDown", "ArrowUp", "Dead", "Files", "PNG", "JPEG", "Code", "PickFolder", "Notify", "OpenExternal", "SetTheme", "OpenInBrowser", "Brought", "SetLanguage", "EventsOn", "Quit", "ContextMenu", "Unidentified"]);
	/** A module's texts, but its classes, its developer's errors of an invariant no user reaches, and the refusals cards.js reads in the model's English. */
	function textsOf(name: string): string[] {
		let source = code(name)
			.replace(/class: (["`])[^"`]*\1/g, "")
			.replace(/set\([^,]+, "class", (["`])[^"`]*\1\)/g, "")
			.replace(/export const REFUSALS = \[[^\]]*\];/, "");
		if (["dom.js", "prose.js", "language.js", "words.js"].includes(name)) source = source.replace(/new Error\(`[^`]*`\)|new Error\("[^"]*"\)/g, "");
		return [...source.matchAll(/"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`|'((?:[^'\\\n]|\\.)*)'/g)].map((match) => (match[1] ?? match[2] ?? match[3]).replace(/\$\{[^}]*\}/g, " "));
	}
	/** The words of the French catalog that the English one does not hold: a text of a module that holds one is French, however short. */
	const words = (texts: string[]) => new Set(texts.flatMap((text) => text.replace(/\{\w+\}/g, " ").toLowerCase().match(/[\p{L}’']{3,}/gu) ?? []));
	const textsOfCatalog = (catalog: typeof EN) => Object.values(catalog).flatMap((entry) => (typeof entry === "string" ? [entry] : Object.values(entry)));
	const ENGLISH = words(textsOfCatalog(EN));
	const FRENCH_ONLY = new Set([...words(textsOfCatalog(FR))].filter((word) => !ENGLISH.has(word)));
	/** The ids of index.html: names of elements, not words. */
	const IDS = new Set([...read("index.html").matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
	/** A key of the catalogs, an event of the application, a module's route and the name of an icon are names, not words. */
	const isName = (text: string) => /^[a-z]+(\.[A-Za-z0-9_]+)+$/.test(text) || /^[\w-]+:[\w-]+$/.test(text) || /^\/[\w-]+\.js$/.test(text) || [...read("dom.js").matchAll(/^\t(\w+): Object\.freeze\(\{ kind:/gm)].some((match) => match[1] === text);
	const holdsFrench = (text: string) => !IDS.has(text.trim()) && !isClassList(text) && !isName(text.trim()) && (text.toLowerCase().match(/[\p{L}’']{3,}/gu) ?? []).some((word) => FRENCH_ONLY.has(word));
	it("are none: every module writes its words as keys of the catalogs", () => {
		const found = MODULES.flatMap((name) => textsOf(name).filter((text) => (readsAsWords(text.trim()) && !NOT_WORDS.has(text.trim())) || holdsFrench(text)).map((text) => `${name}: ${text}`));
		assert.deepEqual(found, [], found.join("\n"));
	});
	it("are none in index.html: its elements are empty, their texts and attributes drawn as the page loads", () => {
		const html = read("index.html");
		const between = [...html.replace(/<head>[\s\S]*<\/head>/, "").matchAll(/>([^<]+)</g)].map((match) => match[1].trim()).filter((text) => text !== "");
		assert.deepEqual(between, ["sepia", "Alt+N", "Ctrl+K", "…"]);
		assert.doesNotMatch(html, /\s(aria-label|title|placeholder)="/);
		assert.match(html, /<title id="page-title">sepia<\/title>/);
	});
	it("would see a French text and an English one written in a module", () => {
		for (const text of ["Fermer", "Envoyé.", "Close the thread", "« x »", "Annuler"]) assert.ok(readsAsWords(text), text);
		for (const text of ["sbtn more", "image/png", "html.send", "Enter", "a"]) assert.ok(!readsAsWords(text) || NOT_WORDS.has(text) || text.includes(" "), text);
	});
});

describe("the language of the page", () => {
	it("draws index.html in the browser's language, its root saying it, and English where the browser speaks neither", async () => {
		for (const [languages, lang, send, title] of [[["fr-FR", "fr"], "fr", "Envoyer", "sepia · Conversations"], [["en-US", "en"], "en", "Send", "sepia · Conversations"], [["de-DE"], "en", "Send", "sepia · Conversations"], ["absent", "en", "Send", "sepia · Conversations"]] as const) {
			const p = await page("", undefined, undefined, undefined, cookieJar(), { languages });
			assert.equal(p.root.getAttribute("lang"), lang, String(languages));
			assert.equal(p.element("send-label").textContent, send);
			assert.equal(p.element("page-title").textContent, title);
			// The heading names the page while no thread is shown (index.html held « Conversations » there).
			assert.equal(p.element("heading").textContent, "Conversations");
			assert.equal(p.element("search").getAttribute("placeholder"), lang === "fr" ? "Rechercher partout…" : "Search everywhere…");
			assert.deepEqual(pressed(p), ["language-system"]);
			assert.deepEqual((await p.module("words.js") as { missed(): string[] }).missed(), []);
		}
	});

	it("speaks the choice the browser keeps in its cookie, whatever the browser's languages, and the browser's for anything else kept", async () => {
		for (const [kept, languages, lang, button] of [["en", ["fr-FR"], "en", "language-en"], ["fr", ["en-US"], "fr", "language-fr"], ["system", ["en-US"], "en", "language-system"], ["de", ["fr-FR"], "fr", "language-system"], ["EN", ["fr-FR"], "fr", "language-system"]] as const) {
			const jar = cookieJar([["sepia-theme", "dark"], ["sepia-language", kept]]);
			const p = await page("", undefined, undefined, undefined, jar, { languages: [...languages] });
			assert.deepEqual([p.root.getAttribute("lang"), pressed(p)], [lang, [button]], kept);
			// The theme's cookie is the theme's: the two choices stand apart.
			assert.equal(p.root.getAttribute("data-theme"), "dark");
			assert.deepEqual(writtenTo(jar), []);
		}
		// Two values that differ are no choice.
		const p = await page("", undefined, undefined, undefined, cookieJar([["sepia-language", "en"], ["sepia-language", "fr"]]));
		assert.equal(p.root.getAttribute("lang"), "fr");
	});

	it("speaks a choice made in a browser at once and keeps it for the next opening, without loading the page again, which would lose its key", async () => {
		const jar = cookieJar([["autre", "x"]]);
		const p = await page("", undefined, undefined, undefined, jar);
		p.element("language-en").onclick!();
		await settled();
		assert.deepEqual(cookiesOf(jar), ["autre=x", "sepia-language=en"]);
		assert.equal(writtenTo(jar).at(-1), "sepia-language=en; Path=/; Max-Age=31536000; SameSite=Strict");
		assert.deepEqual(pressed(p), ["language-en"]);
		assert.deepEqual([p.root.getAttribute("lang"), p.element("send-label").textContent], ["en", "Send"]);
		assert.equal(p.element("error").textContent, "");
		assert.equal(p.seen.some((seen) => seen.reloaded), false);
		// Système follows the browser's languages again.
		p.element("language-system").onclick!();
		await settled();
		assert.deepEqual([p.root.getAttribute("lang"), p.element("send-label").textContent, p.element("error").textContent], ["fr", "Envoyer", ""]);
		assert.deepEqual(cookiesOf(jar), ["autre=x", "sepia-language=system"]);
		p.element("language-en").onclick!();
		await settled();
		// The page opened next speaks the choice.
		const next = await page("", undefined, undefined, undefined, cookieJar([["sepia-language", "en"]]));
		assert.equal(next.element("send-label").textContent, "Send");
	});

	it("says a choice is not kept where the browser keeps no cookie, or refuses the page its cookies", async () => {
		const ignored = await page("", undefined, undefined, undefined, "ignored");
		ignored.element("language-en").onclick!();
		await settled();
		// The page speaks the choice all the same, and says, in it, that the browser does not keep it.
		assert.equal(ignored.element("error").textContent, "The language applies to this page, but the browser does not keep it for the next one.");
		assert.deepEqual([pressed(ignored), ignored.root.getAttribute("lang")], [["language-en"], "en"]);
		const refused = await page("", undefined, undefined, undefined, "refused", { languages: ["en-US"] });
		assert.equal(refused.root.getAttribute("lang"), "en");
		refused.element("language-fr").onclick!();
		await settled();
		assert.equal(refused.element("error").textContent, "La langue s’applique à cette page, mais le navigateur ne la garde pas pour la prochaine : The operation is insecure.");
		assert.equal(refused.root.getAttribute("lang"), "fr");
	});

	it("speaks, in the window, the choice the application wrote on the root; for Système the system's language it resolved, when it is one", async () => {
		const window = (language?: string, languageSystem?: string, languages: string[] = ["fr-FR"]) => { const w = desktopWindow(); return page("", undefined, undefined, undefined, cookieJar([["sepia-language", "fr"]]), { protocol: "wails:", go: w.go, runtime: w.runtime, language, languageSystem, languages }); };
		const rows: [string | undefined, string | undefined, string[], string, string][] = [
			["en", undefined, ["fr-FR"], "en", "language-en"],
			["fr", "en", ["en-US"], "fr", "language-fr"],
			["system", "fr", ["C"], "fr", "language-system"],
			["system", "en", ["fr-FR"], "en", "language-system"],
			// A value out of shape is none: the window's list of languages decides.
			["system", "de", ["fr-FR"], "fr", "language-system"],
			["system", "FR", ["en-US"], "en", "language-system"],
			["system", undefined, ["fr-CA"], "fr", "language-system"],
			["autre", undefined, ["en-US"], "en", "language-system"],
		];
		for (const [language, languageSystem, languages, lang, button] of rows) {
			const p = await window(language, languageSystem, languages);
			assert.deepEqual([p.root.getAttribute("lang"), pressed(p)], [lang, [button]], `${language} ${languageSystem} ${languages}`);
		}
		// In a browser the root holds neither, and the system's language a root says is never read.
		const browser = await page("", undefined, undefined, undefined, cookieJar(), { languages: ["fr-FR"], languageSystem: "en" });
		assert.equal(browser.root.getAttribute("lang"), "fr");
	});

	it("speaks a choice made in the window at once and hands it to the application, which keeps it, the page not loaded again; a choice it does not keep is said", async () => {
		const w = desktopWindow();
		const p = await page("", undefined, undefined, undefined, cookieJar(), { protocol: "wails:", go: w.go, runtime: w.runtime, language: "system" });
		p.element("language-fr").onclick!();
		await settled();
		assert.deepEqual(w.calls.filter((call) => call.name === "SetLanguage"), [{ name: "SetLanguage", args: ["fr"] }]);
		assert.deepEqual(p.seen.filter((seen) => seen.reloaded), []);
		assert.deepEqual([pressed(p), p.root.getAttribute("lang")], [["language-fr"], "fr"]);
		// No other value reaches the binding.
		const desktop = await p.module("desktop.js") as { setLanguage(choice: unknown): Promise<void> };
		for (const forged of ["de", "FR", "", null, "system "]) await assert.rejects(desktop.setLanguage(forged), /^Error: La page n’a pas ce choix de langue\.$/, String(forged));
		assert.equal(w.calls.filter((call) => call.name === "SetLanguage").length, 1);
		const refusing = desktopWindow({ SetLanguage: () => { throw new Error("state.json"); } });
		const q = await page("", undefined, undefined, undefined, cookieJar(), { protocol: "wails:", go: refusing.go, runtime: refusing.runtime, language: "en" });
		q.element("language-fr").onclick!();
		await settled();
		assert.equal(q.element("error").textContent, "La langue s’applique à cette fenêtre, mais l’application ne la garde pas pour la prochaine : state.json");
		assert.equal(q.seen.some((seen) => seen.reloaded), false);
		assert.deepEqual([pressed(q), q.root.getAttribute("lang")], [["language-fr"], "fr"]);
	});

	it("draws an English page in English: its row, its panel and what the server says", async () => {
		const p = await page("#code", (url) => (url === "/api/key" ? { status: 200, body: { key: "k" } } : url === "/api/attention" ? { status: 200, body: attentionOf() } : url === "/api/folders" ? { status: 200, body: folders } : { status: 200, body: { groups: [], skipped: [], searched: null } }), undefined, undefined, cookieJar(), { languages: ["en-GB"] });
		await settled();
		assert.equal(p.element("permissions").textContent, "Mode: unknown");
		assert.equal(p.element("session").textContent, "Session: unnamed");
		assert.equal(p.element("notify").textContent, "Turn on notifications");
		await settled();
		// The page opened on a new session's draft, and says so in English.
		assert.equal(p.element("connection").textContent, "New session: nothing is made before the first send.");
		assert.deepEqual((await p.module("words.js") as { missed(): string[] }).missed(), []);
	});

	it("sends the page's own word for « Sans dossier » with a search, in its language", async () => {
		for (const [languages, word] of [[["en-US"], "No folder"], [["fr-FR"], "Sans dossier"]] as const) {
			const bodies: unknown[] = [];
			const p = await page("#code", (url, body) => {
				if (url === "/api/key") return { status: 200, body: { key: "k" } };
				if (url === "/api/sessions") { bodies.push(body); return { status: 200, body: { groups: [], skipped: [], searched: null } }; }
				if (url === "/api/attention") return { status: 200, body: attentionOf() };
				if (url === "/api/folders") return { status: 200, body: folders };
				return { status: 404, body: { error: "address.notFound", params: {} } };
			}, undefined, undefined, cookieJar(), { languages: [...languages] });
			await settled();
			p.element("search").value = "dos";
			p.element("search").oninput!();
			await new Promise((resolve) => setTimeout(resolve, 400));
			assert.deepEqual(bodies.at(-1), { query: "dos", privateLabel: word }, word);
		}
	});
});

describe("said.js", () => {
	it("draws the server's codes in the page's language", async () => {
		const p = await page("", undefined, undefined, undefined, cookieJar(), { languages: ["en-US"] });
		const said = await p.module("said.js") as { said(value: unknown): string };
		assert.equal(said.said({ code: "thread.name", params: { number: 7 } }), "Thread 7");
		assert.equal(said.said({ code: "nope", params: {} }), "Unknown error (nope)");
		assert.equal(Object.keys(CATALOGS.en).filter((key) => key.startsWith("said.")).length, Object.keys(CODES).length);
	});
});
