// What the server and the desktop's proxy say to the page: a closed list of codes (gui/said.ts),
// each drawn by the page's table (gui/page/said.js) from the parameters the list names, and
// nothing else drawn as a text of theirs.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { FRENCH, NOT_SAID, refusalOf, said, UNKNOWN } from "../gui/page/said.js";
import { GuiError } from "../gui/protocol.ts";
import { CODES, french } from "../gui/said.ts";

const ROOT = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

/** The parameters a drawing reads, each given a value that is at once a number (`count`), a text and a list. */
function readBy(draw: (params: Record<string, unknown>) => string, count: number): string[] {
	const names = new Set<string>();
	const params = new Proxy({}, { get(_, name) { if (typeof name === "string") names.add(name); return Object.assign(["x", "y"], { valueOf: () => count }); } });
	assert.equal(typeof draw(params), "string");
	return [...names].sort();
}

/** The codes the desktop's proxy refuses with: the third argument of each `p.refuse`. */
function proxyCodes(): string[] {
	return [...read("desktop/internal/proxy/proxy.go").matchAll(/\brefuse\(w, [^,]+, [^,]+, "([^"]+)"/g)].map((match) => match[1]);
}

describe("what the server says to the page", () => {
	it("draws every code of the server's list, and no other, from exactly the parameters the list names", () => {
		assert.deepEqual(Object.keys(FRENCH).sort(), Object.keys(CODES).sort());
		for (const [code, names] of Object.entries(CODES)) {
			for (const count of [1, 2]) assert.deepEqual(readBy(FRENCH[code], count), [...names].sort(), `${code} with ${count}`);
		}
	});

	it("draws a text someone else wrote as it is, a code it does not hold by a fixed text that names it, and anything else as an unknown error", () => {
		assert.equal(said("Invalid entry ID for forking"), "Invalid entry ID for forking");
		assert.equal(said({ code: "nothing.here", params: { detail: "<b>x</b>" } }), UNKNOWN("nothing.here"));
		assert.equal(UNKNOWN("nothing.here"), "Erreur inconnue (nothing.here)");
		// A code named after what every object has is no code of the table.
		for (const code of ["toString", "__proto__", "constructor", "hasOwnProperty"]) assert.equal(said({ code, params: {} }), UNKNOWN(code), code);
		for (const value of [undefined, null, 7, ["request.denied"], { params: {} }, { code: 7, params: {} }]) assert.equal(said(value), NOT_SAID, JSON.stringify(value));
		assert.equal(NOT_SAID, "Erreur inconnue");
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
	});

	it("reads a refusal's body as its code and parameters, and nothing else as one", () => {
		assert.deepEqual(refusalOf({ error: "request.denied", params: {} }), { code: "request.denied", params: {} });
		for (const body of [null, "x", {}, { error: 7 }, { error: { code: "request.denied" } }]) assert.equal(refusalOf(body), undefined, JSON.stringify(body));
	});

	it("gives a refusal its code and parameters, and the server's console the same text in French", () => {
		const error = new GuiError(429, "threads.tooMany", { max: 16 });
		assert.deepEqual([error.status, error.said, error.message], [429, { code: "threads.tooMany", params: { max: 16 } }, "Terminez un fil avant d’en créer un autre (limite : 16)."]);
		assert.equal(french(error.said), said(error.said));
	});

	it("names in its list every code the desktop's proxy refuses with, and every code it lists is said by the server or the proxy", () => {
		const proxied = proxyCodes();
		assert.ok(proxied.length >= 10, `the proxy's refusals were found: ${proxied.length}`);
		for (const code of proxied) assert.ok(Object.hasOwn(CODES, code), `the proxy's ${code}`);
		const sources = [...readdirSync(new URL("gui/", ROOT)).filter((name) => name.endsWith(".ts") && name !== "said.ts").map((name) => read(`gui/${name}`)), read("desktop/internal/proxy/proxy.go")].join("\n");
		for (const code of Object.keys(CODES)) assert.ok(sources.includes(`"${code}"`), `${code} is said somewhere`);
	});

	it("tells a refused call by openings that are the model's own English texts, written by the permission extension or by pi", () => {
		const extension = readdirSync(new URL("extensions/permissions/", ROOT)).filter((name) => name.endsWith(".ts")).map((name) => read(`extensions/permissions/${name}`)).join("\n");
		const pi = read("node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js");
		// cards.js imports the page's modules by their routes, which node does not load: its list is read as the JSON it is written in.
		const REFUSALS = JSON.parse(/export const REFUSALS = (\[[^\]]*\]);/.exec(read("gui/page/cards.js"))![1]) as string[];
		assert.ok(REFUSALS.length >= 8);
		for (const opening of REFUSALS) assert.ok(extension.includes(opening) || pi.includes(opening), opening);
	});
});
