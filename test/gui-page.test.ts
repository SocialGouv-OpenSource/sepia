import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createContext, runInContext } from "node:vm";
import * as text from "../gui/page/text.js";

/** A text-only DOM double: any HTML sink fails, whatever branch of the actual page uses it. */
class Element {
	children: Element[] = [];
	private text = "";
	value = "";
	hidden = false;
	disabled = false;
	placeholder = "";
	type = "";
	className = "";
	attributes = new Map<string, string>();
	get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(""); }
	set textContent(value: string) { this.text = value; this.children = []; }
	set innerHTML(_value: string) { throw new Error("HTML sink"); }
	set outerHTML(_value: string) { throw new Error("HTML sink"); }
	insertAdjacentHTML(): never { throw new Error("HTML sink"); }
	append(...children: Element[]) { this.children.push(...children); }
	replaceChildren(...children: Element[]) { this.text = ""; this.children = children; }
	setAttribute(name: string, value: string) { this.attributes.set(name, value); }
}
/** What the page asked of the server, and what the history of its tab was told, in order. */
type Seen = { fetch?: { url: string; headers: Record<string, string>; body: unknown }; replaceState?: unknown[] };
/** `answer` is the server, by the URL a request goes to. */
function page(hash = "", answer?: (url: string) => { status: number; body: unknown }) {
	const elements = new Map<string, Element>();
	const seen: Seen[] = [];
	const listeners = new Map<string, () => void>();
	const location = { hash, pathname: "/" };
	const context = createContext({
		addEventListener(name: string, listener: () => void) { listeners.set(name, listener); },
		document: { getElementById(id: string) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); }, createElement() { return new Element(); } },
		location, ...text,
		history: { replaceState(...args: unknown[]) { seen.push({ replaceState: args }); } },
		async fetch(url: string, init: { headers: Record<string, string>; body: string }) {
			if (!answer) throw new Error("No request is needed to render a snapshot");
			seen.push({ fetch: { url, headers: init.headers, body: JSON.parse(init.body) } });
			const { status, body } = answer(url);
			return { ok: status === 200, status, json: async () => body };
		},
	});
	const script = readFileSync(new URL("../gui/page/app.js", import.meta.url), "utf8").replace(/^import .*;\n/, "");
	runInContext(script, context);
	return {
		seen,
		/** The address of the tab gets another fragment, as when an address is opened in it. */
		open(fragment: string) { location.hash = fragment; listeners.get("hashchange")?.(); },
		element: (id: string) => elements.get(id)!,
		snapshot(dialogs: unknown[] = [], events: unknown[] = []) { context.packet = { type: "snapshot", dialogs, events, permissionCommand: "permissions", exited: false }; runInContext("event(packet)", context); },
		event(value: unknown) { context.packet = value; runInContext("event(packet)", context); },
	};
}

/** Until the page has taken every step it takes by itself. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
const NO_KEY = /^Cette page n’a pas de clé : une page rechargée la perd\. Ouvrez la dernière adresse à usage unique/;

describe("GUI page and its key", () => {
	it("takes the one-time code out of its tab's URL, trades it for the key, and sends the key alone", async () => {
		const p = page("#one-time-code", (url) => url === "/api/key" ? { status: 200, body: { key: "the-key" } } : { status: 200, body: { threads: [] } });
		await settled();
		// The URL of the tab loses its code before any request. (Objects of the page's realm, read as data.)
		assert.deepEqual(JSON.parse(JSON.stringify(p.seen)), [
			{ replaceState: [null, "", "/"] },
			{ fetch: { url: "/api/key", headers: { "Content-Type": "application/json" }, body: { code: "one-time-code" } } },
			{ fetch: { url: "/api/threads", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
		]);
		assert.equal(p.element("connection").textContent, "Serveur local prêt · choisissez ou créez un fil.");
		assert.equal(p.element("new").disabled, false);
	});
	it("says that a page opened without a code, a reloaded one, has no key, and asks nothing", async () => {
		const p = page("", () => { throw new Error("a page without a key asks nothing"); });
		await settled();
		assert.deepEqual(p.seen, []);
		assert.match(p.element("connection").textContent, NO_KEY);
		assert.equal(p.element("new").disabled, true);
	});
	it("takes the code of an address opened in its own tab, which changes the fragment alone", async () => {
		const p = page("", (url) => url === "/api/key" ? { status: 200, body: { key: "the-key" } } : { status: 200, body: { threads: [] } });
		await settled();
		assert.match(p.element("connection").textContent, NO_KEY);
		p.open("#next-code");
		await settled();
		assert.deepEqual(JSON.parse(JSON.stringify(p.seen)), [
			{ replaceState: [null, "", "/"] },
			{ fetch: { url: "/api/key", headers: { "Content-Type": "application/json" }, body: { code: "next-code" } } },
			{ fetch: { url: "/api/threads", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
		]);
		assert.equal(p.element("connection").textContent, "Serveur local prêt · choisissez ou créez un fil.");
		// A page that has its key spends another code as well, and stays as it is.
		p.open("#third-code");
		await settled();
		assert.deepEqual(JSON.parse(JSON.stringify(p.seen.slice(3))), [{ replaceState: [null, "", "/"] }, { fetch: { url: "/api/key", headers: { "Content-Type": "application/json" }, body: { code: "third-code" } } }]);
	});
	it("says that an address that has served opens nothing", async () => {
		const p = page("#spent", () => ({ status: 403, body: { error: "Cette adresse a déjà servi : ouvrez la dernière adresse à usage unique que le serveur a affichée." } }));
		await settled();
		assert.equal(p.seen.filter((step) => step.fetch).length, 1);
		assert.match(p.element("error").textContent, /^Cette adresse a déjà servi/);
		assert.match(p.element("connection").textContent, NO_KEY);
		assert.equal(p.element("new").disabled, true);
	});
});

describe("the sepia identity of the page", () => {
	it("is sepia in the scheme the system asks for, light and dark from the same tokens", () => {
		const css = readFileSync(new URL("../gui/page/style.css", import.meta.url), "utf8");
		assert.match(css, /color-scheme: light dark/);
		const tokens = (block: string): string[] => [...block.matchAll(/--[\w-]+(?=:)/g)].map((match) => match[0]).sort();
		const root = /:root \{([^}]*)\}/.exec(css)?.[1] ?? "";
		const dark = /prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/.exec(css)?.[1] ?? "";
		const palette = tokens(root);
		assert.ok(palette.includes("--bg") && palette.includes("--accent") && palette.includes("--fg"), "the palette names its tokens");
		assert.deepEqual(tokens(dark), palette, "the dark scheme restates every token");
		// Outside the two token blocks, the rules wear the tokens: no colour value of its own.
		const rules = css.replace(/:root \{[^}]*\}/g, " ").replace(/\/\*[^*]*\*\//g, " ");
		assert.doesNotMatch(rules, /#[0-9a-fA-F]{3,8}(?![\w-])/);
	});
});

describe("GUI page behavior", () => {
	it("draws live assistant text without disturbing a draft or an active question", () => {
		const p = page();
		p.snapshot([{ id: "q", method: "confirm", title: "Continuer ?" }]);
		p.element("message").value = "brouillon";
		p.event({ type: "assistant_preview", blocks: ["Bonjour"], limit: "incomplete" });
		assert.match(p.element("active").textContent, /Bonjour.*Aperçu incomplet\./s);
		assert.equal(p.element("question").hidden, false);
		assert.equal(p.element("message").value, "brouillon");
		p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Réponse finale" }] } });
		assert.equal(p.element("active").textContent, "");
		assert.match(p.element("messages").textContent, /Réponse finale/);
	});
	it("shows the child status and disables prompts on exit and reconnection", () => {
		for (const type of ["child_exit", "snapshot"]) {
			const p = page();
			p.event({ type, exited: true, code: 127, signal: null, dialogs: [], events: [], permissionCommand: "permissions" });
			assert.match(p.element("connection").textContent, /code 127.*terminal du serveur/);
			assert.equal(p.element("send").disabled, true);
			assert.equal(p.element("end").disabled, false);
		}
	});
	it("names the signal that ended a thread, on its end and on reconnection", () => {
		for (const type of ["child_exit", "snapshot"]) {
			const p = page();
			p.event({ type, exited: true, code: null, signal: "SIGKILL", dialogs: [], events: [], permissionCommand: "permissions" });
			assert.equal(p.element("connection").textContent, "Le processus de ce fil est terminé (signal SIGKILL).", type);
		}
	});
	it("draws a tool call in a block of its own, marked as a command, and prose in blocks of their own", () => {
		const p = page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "je lance" }, { type: "toolCall", name: "bash", arguments: { command: "echo a > b" } }, { type: "thinking", thinking: "pourquoi" }] } }]);
		const blocks = p.element("messages").children[0].children.slice(1);
		assert.deepEqual(blocks.map((block) => [block.className, block.textContent]), [["", "je lance"], ["call", 'bash\n{\n  "command": "echo a > b"\n}'], ["", "pourquoi"]]);
	});
	it("says what a record too long for it was, and that a question too long was refused", () => {
		const p = page();
		p.snapshot([], [{ type: "record_skipped", recordType: "message_end", length: 4194305 }, { type: "record_skipped", recordType: "extension_ui_request", length: 5000000, refused: true }]);
		assert.deepEqual(p.element("messages").children.map((child) => child.textContent), [
			"InformationPi a écrit un enregistrement trop long pour cette page (4194305 caractères) : il n’est pas affiché.",
			"InformationPi a posé une question trop longue pour cette page (5000000 caractères) : elle a été refusée.",
		]);
	});
	it("renders conversation, dialogs and extension UI as inert text", () => {
		const p = page(); const dangerous = '<img src="https://evil"><script>bad()</script>\x1b[2J\u202e';
		p.snapshot([{ id: "q", method: "select", title: dangerous, options: [dangerous] }], [
			{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: dangerous }] } },
			{ type: "message_end", message: { role: "toolResult", content: dangerous } },
			{ type: "extension_ui_request", method: "notify", message: dangerous },
			{ type: "extension_ui_request", method: "setTitle", title: dangerous },
			{ type: "extension_ui_request", method: "setStatus", statusKey: "mode", statusText: dangerous },
			{ type: "extension_ui_request", method: "setWidget", widgetKey: "tasks", widgetLines: [dangerous] },
		]);
		for (const id of ["messages", "heading", "status", "question"]) assert.ok(p.element(id).textContent.includes(text.visibleText(dangerous)), id);
		assert.equal(p.element("question").hidden, false);
	});
	it("shows a status and a widget without their colours, and every other control as text", () => {
		const p = page();
		p.snapshot([], [
			{ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-mode", statusText: "\x1b[39m\x1b[2mdemander\x1b[22;39m" },
			{ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-todo", widgetLines: ["\x1b[38;5;5m☐ écrire\x1b[39m", "\x1b[38:2::255:0:0mfait\x1b[m\x1b[2J\x1b]8;;https://evil\x07lien\x1b[31"] },
			{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "\x1b[31mrouge\x1b[39m" }] } },
		]);
		assert.deepEqual(p.element("status").children.map((child) => child.textContent), ["demander", "☐ écrire\nfait\\x1b[2J\\x1b]8;;https://evil\\x07lien\\x1b[31"]);
		// What a model writes keeps every sequence visible.
		assert.ok(p.element("messages").textContent.includes("\\x1b[31mrouge\\x1b[39m"));
	});
	it("removes an answered question when reconnection replays an empty queue", () => {
		const p = page(); p.snapshot([{ id: "q", method: "confirm", title: "Continuer ?", message: "Un changement" }]);
		assert.equal(p.element("question").hidden, false);
		p.snapshot(); assert.equal(p.element("question").hidden, true); assert.equal(p.element("question").textContent, "");
	});
	it("gives a question's prefill and the editor's text with their tabs, and every other such character spelled out", () => {
		const p = page();
		p.snapshot([{ id: "q", method: "input", title: "Nom ?", prefill: "a\tb\u200bc", placeholder: "x\ty" }]);
		const input = p.element("question").children.find((child) => child.attributes.get("aria-label") === "Votre réponse")!;
		assert.equal(input.value, "a\tb\\u200bc"); assert.equal(input.placeholder, "x\\x09y");
		p.event({ type: "extension_ui_request", method: "set_editor_text", id: "e", text: "\tindent\u2028" });
		assert.equal(p.element("message").value, "\tindent\\u2028");
	});
	it("preserves a draft when the same editor request is replayed", () => {
		const p = page(); const event = { type: "extension_ui_request", method: "set_editor_text", id: "editor", text: "prérempli\x1b[2J" };
		p.event(event); assert.equal(p.element("message").value, "prérempli\\x1b[2J");
		p.element("message").value = "mon brouillon";
		p.snapshot([], [event]); assert.equal(p.element("message").value, "mon brouillon");
	});
});
