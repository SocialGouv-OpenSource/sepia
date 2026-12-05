// What the server and the desktop's proxy say to the page: a closed list of codes (gui/said.ts),
// each drawn by the page (gui/page/said.js) from the catalogs' texts `said.<code>` in each
// language, with the parameters the list names, and nothing else drawn as a text of theirs.
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { NOT_SAID, refusalOf, said, saidIn, UNKNOWN } from "../gui/page/said.js";
import { CATALOGS } from "../gui/page/words.js";
import { GuiError } from "../gui/protocol.ts";
import { CODES, consoleText } from "../gui/said.ts";

const ROOT = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

/** The placeholders a catalog's text of a code holds, every form of it. */
function placeholders(language: "en" | "fr", code: string): string[] {
	const entry = CATALOGS[language][`said.${code}`];
	const texts = typeof entry === "string" ? [entry] : Object.values(entry);
	return [...new Set(texts.flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1])))].sort();
}
/** The codes a catalog draws. */
const codesOf = (language: "en" | "fr") => Object.keys(CATALOGS[language]).filter((key) => key.startsWith("said.")).map((key) => key.slice("said.".length)).sort();

/** The codes the desktop's proxy refuses with: the third argument of each `p.refuse`. */
function proxyCodes(): string[] {
	return [...read("desktop/internal/proxy/proxy.go").matchAll(/\brefuse\(w, [^,]+, [^,]+, "([^"]+)"/g)].map((match) => match[1]);
}

describe("what the server says to the page", () => {
	it("draws every code of the server's list, and no other, from exactly the parameters the list names", () => {
		for (const language of ["en", "fr"] as const) {
			assert.deepEqual(codesOf(language), Object.keys(CODES).sort(), language);
			for (const [code, names] of Object.entries(CODES)) assert.deepEqual(placeholders(language, code), [...names].sort(), `${code} in ${language}`);
		}
	});

	it("draws a text someone else wrote as it is, a code it does not hold by a fixed text that names it, and anything else as an unknown error", () => {
		assert.equal(said("Invalid entry ID for forking"), "Invalid entry ID for forking");
		assert.equal(said({ code: "nothing.here", params: { detail: "<b>x</b>" } }), UNKNOWN("nothing.here"));
		assert.equal(UNKNOWN("nothing.here"), "Erreur inconnue (nothing.here)");
		// A code named after what every object has is no code of the table.
		for (const code of ["toString", "__proto__", "constructor", "hasOwnProperty"]) assert.equal(said({ code, params: {} }), UNKNOWN(code), code);
		for (const value of [undefined, null, 7, ["request.denied"], { params: {} }, { code: 7, params: {} }]) assert.equal(said(value), NOT_SAID(), JSON.stringify(value));
		assert.equal(NOT_SAID(), "Erreur inconnue");
		// In English, the base, as an English page draws them.
		assert.equal(UNKNOWN("nothing.here", "en"), "Unknown error (nothing.here)");
		assert.equal(NOT_SAID("en"), "Unknown error");
	});

	it("draws a parameter as it came, a said one in its turn, a list item by item", () => {
		assert.equal(said({ code: "folder.home", params: { home: "/home/jo" } }), "Ouvrir une session dans tout votre dossier personnel (/home/jo) ?");
		assert.equal(said({ code: "thread.name", params: { number: 3 } }), "Fil 3");
		assert.equal(said({ code: "notice.startRefused", params: { start: "/", why: { code: "folder.tooWide", params: {} } } }), "Le dossier de départ (/) ne peut pas servir de dossier de session : Ce dossier est trop large pour une session : choisissez le dossier d’un projet.");
		const left = [{ code: "notice.migrationItem", params: { path: "/a", why: { code: "folder.missing", params: {} } } }, { code: "notice.migrationItem", params: { path: "/b", why: "EACCES" } }];
		assert.equal(said({ code: "notice.migrationLeft", params: { left } }), "Des anciens dossiers n’ont pas été ajoutés : /a (Ce chemin n’existe pas.) ; /b (EACCES).");
		assert.equal(said({ code: "notice.dropped", params: { count: 1 } }), "1 entrée du fichier de vos dossiers n’était pas valide : elle a été écartée.");
		assert.equal(said({ code: "notice.dropped", params: { count: 3 } }), "3 entrées du fichier de vos dossiers n’étaient pas valides : elles ont été écartées.");
		assert.equal(said({ code: "removal.whyTooMany", params: { most: 1_000_000 } }), "plus de 1\u202f000\u202f000 entrées");
		// A drawing that cannot read its parameters names its code, as an unknown one does.
		assert.equal(said({ code: "fork.withAgents", params: {} }), UNKNOWN("fork.withAgents"));
		assert.equal(said({ code: "fork.withAgents", params: { names: "scout" } }), UNKNOWN("fork.withAgents"));
		// The parameters of a said text that are no object are none: the drawing reads nothing of them.
		assert.equal(said({ code: "request.denied", params: "x" }), "Accès refusé.");
		// A drawing whose placeholder is not given names its code: no text of a code is drawn with a hole.
		assert.equal(said({ code: "folder.home", params: {} }), UNKNOWN("folder.home"));
		// The same codes, in English: a list joined as English writes it, a count by its plural, a name as it came.
		assert.equal(saidIn("en", { code: "notice.migrationLeft", params: { left } }), "Some former folders were not added: /a (This path does not exist.); /b (EACCES).");
		assert.equal(saidIn("en", { code: "notice.dropped", params: { count: 1 } }), "1 entry of the file of your folders was not valid: it was set aside.");
		assert.equal(saidIn("en", { code: "notice.dropped", params: { count: 3 } }), "3 entries of the file of your folders were not valid: they were set aside.");
		assert.equal(saidIn("en", { code: "removal.whyTooMany", params: { most: 1_000_000 } }), "more than 1,000,000 entries");
		assert.equal(saidIn("en", { code: "thread.name", params: { number: 12345 } }), "Thread 12345");
		assert.equal(saidIn("en", { code: "proxy.refused", params: { status: 1000 } }), "The interface's server refused the request (status 1000).");
	});

	it("reads a refusal's body as its code and parameters, and nothing else as one", () => {
		assert.deepEqual(refusalOf({ error: "request.denied", params: {} }), { code: "request.denied", params: {} });
		for (const body of [null, "x", {}, { error: 7 }, { error: { code: "request.denied" } }]) assert.equal(refusalOf(body), undefined, JSON.stringify(body));
	});

	it("gives a refusal its code and parameters, and the server's console the same text in French", () => {
		const error = new GuiError(429, "threads.tooMany", { max: 16 });
		assert.deepEqual([error.status, error.said, error.message], [429, { code: "threads.tooMany", params: { max: 16 } }, "Terminez un fil avant d’en créer un autre (limite : 16)."]);
		assert.equal(consoleText(error.said, { SEPIA_LANGUAGE: "fr" }), said(error.said));
		assert.equal(consoleText(error.said, { SEPIA_LANGUAGE: "en" }), saidIn("en", error.said));
	});

	it("names in its list every code the desktop's proxy refuses with, and every code it lists is said by the server or the proxy", () => {
		const proxied = proxyCodes();
		assert.ok(proxied.length >= 10, `the proxy's refusals were found: ${proxied.length}`);
		for (const code of proxied) assert.ok(Object.hasOwn(CODES, code), `the proxy's ${code}`);
		// « Sans dossier » is the page's own code for the group the server sends without a label (triage.js): the page's modules are read too, its catalogs aside.
		const pageModules = readdirSync(new URL("gui/page/", ROOT)).filter((name) => name.endsWith(".js") && !["en.js", "fr.js", "said.js"].includes(name)).map((name) => read(`gui/page/${name}`));
		const sources = [...readdirSync(new URL("gui/", ROOT)).filter((name) => name.endsWith(".ts") && name !== "said.ts").map((name) => read(`gui/${name}`)), read("desktop/internal/proxy/proxy.go"), read("supervisor/native-session.ts"), ...pageModules].join("\n");
		for (const code of Object.keys(CODES)) assert.ok(sources.includes(`"${code}"`), `${code} is said somewhere`);
	});

	it("tells a refused call by openings that are the model's own English texts, written by the permission extension or by pi", () => {
		const extension = readdirSync(new URL("extensions/permissions/", ROOT)).filter((name) => name.endsWith(".ts")).map((name) => read(`extensions/permissions/${name}`)).join("\n");
		// Owned reasons now keep their English text in the catalog. Count only reason keys
		// actually referenced by the permission extension, never unrelated UI translations.
		const reasons = Object.entries(CATALOGS.en).filter(([key]) => key.startsWith("reason.") && extension.includes(JSON.stringify(key))).flatMap(([, value]) => typeof value === "string" ? [value] : Object.values(value)).join("\n");
		const pi = read("node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js");
		// cards.js imports the page's modules by their routes, which node does not load: its list is read as the JSON it is written in.
		const REFUSALS = JSON.parse(/export const REFUSALS = (\[[^\]]*\]);/.exec(read("gui/page/cards.js"))![1]) as string[];
		assert.ok(REFUSALS.length >= 8);
		for (const opening of REFUSALS) assert.ok(extension.includes(opening) || reasons.includes(opening) || pi.includes(opening), opening);
	});
});
