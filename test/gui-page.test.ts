import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PAGE } from "../gui/server.ts";
import * as text from "../gui/page/text.js";
import { NO_STATE, page } from "./fixtures/gui-page.ts";

/** Until the page has taken every step it takes by itself. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
const NO_KEY = /^Cette page n’a pas de clé : une page rechargée la perd\. Ouvrez la dernière adresse à usage unique/;

describe("GUI page and its key", () => {
	it("takes the one-time code out of its tab's URL, trades it for the key, and sends the key alone", async () => {
		const p = await page("#one-time-code", (url) => url === "/api/key" ? { status: 200, body: { key: "the-key" } } : { status: 200, body: { threads: [] } });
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
		const p = await page("", () => { throw new Error("a page without a key asks nothing"); });
		await settled();
		assert.deepEqual(p.seen, []);
		assert.match(p.element("connection").textContent, NO_KEY);
		assert.equal(p.element("new").disabled, true);
	});
	it("takes the code of an address opened in its own tab, which changes the fragment alone", async () => {
		const p = await page("", (url) => url === "/api/key" ? { status: 200, body: { key: "the-key" } } : { status: 200, body: { threads: [] } });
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
		const p = await page("#spent", () => ({ status: 403, body: { error: "Cette adresse a déjà servi : ouvrez la dernière adresse à usage unique que le serveur a affichée." } }));
		await settled();
		assert.equal(p.seen.filter((step) => step.fetch).length, 1);
		assert.match(p.element("error").textContent, /^Cette adresse a déjà servi/);
		assert.match(p.element("connection").textContent, NO_KEY);
		assert.equal(p.element("new").disabled, true);
	});
});

/** The routes of PAGE, each with the file it serves. */
const ROUTES = new Map([...PAGE].map(([route, { file }]) => [route, fileURLToPath(file)]));
const FOLDER = fileURLToPath(new URL("../gui/page/", import.meta.url));
/** The page's code without its comments, which may name what the code must not do. */
const code = (file: string): string => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** What hands HTML to a parser, or writes it into the document. */
const HTML_SINKS = /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment|DOMParser|srcdoc)\b|\.\s*write(ln)?\s*\(/;
/** What makes an element, sets an attribute or reaches the document: dom.js's alone. */
const BUILDS = /\b(document|createElement\w*|setAttribute\w*|removeAttribute\w*|toggleAttribute|attributes|className|classList|dataset|style)\b|\.\s*(id|type|hidden|disabled|placeholder|href|src|title|name|rel|target|action|lang|dir)\s*=(?!=)/;

describe("the page's modules", () => {
	it("are the files PAGE serves, each reached from index.html by a static import, and every file of the page's folder", async () => {
		const p = await page();
		const reached = new Set<string>();
		const html = readFileSync(ROUTES.get("/")!, "utf8");
		const pending = ["/", ...[...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"|<link\b[^>]*\bhref="([^"]+)"/g)].map((match) => new URL(match[1] ?? match[2], "http://page/").pathname)];
		while (pending.length > 0) {
			const route = pending.pop()!;
			assert.ok(ROUTES.has(route), `the page loads ${route}, which PAGE does not serve`);
			if (reached.has(route)) continue;
			reached.add(route);
			for (const { specifier, file } of p.resolutions.filter((resolution) => resolution.importer === ROUTES.get(route))) {
				// What the browser asks the server for, and what node loaded in its place.
				const asked = new URL(specifier, `http://page${route}`).pathname;
				assert.ok(ROUTES.has(asked), `${route} imports ${specifier}, which PAGE does not serve`);
				assert.equal(file, ROUTES.get(asked), `${route} imports ${specifier}: node loaded ${file}, the server serves ${ROUTES.get(asked)}`);
				pending.push(asked);
			}
		}
		assert.deepEqual([...reached].sort(), [...ROUTES.keys()].sort(), "every route of PAGE is reached from index.html");
		// A file of the page's folder is a route of PAGE, but the declarations the server's TypeScript reads.
		for (const name of readdirSync(FOLDER).filter((name) => !name.endsWith(".d.ts"))) assert.ok([...ROUTES.values()].includes(path.join(FOLDER, name)), `${name} is in the page's folder and PAGE does not serve it`);
	});
	it("make elements and set attributes in dom.js alone, reach the document there alone, and hold no HTML sink", () => {
		const modules = [...ROUTES].filter(([route]) => route.endsWith(".js"));
		assert.ok(modules.some(([route]) => route === "/dom.js") && modules.length > 2, JSON.stringify(modules));
		for (const [route, file] of modules) {
			const source = code(file);
			assert.doesNotMatch(source, HTML_SINKS, route);
			assert.doesNotMatch(source, /\bimport\s*\(/, `${route} imports a module at run time, which no walk of the graph sees`);
			if (route !== "/dom.js") assert.doesNotMatch(source, BUILDS, `${route} builds outside dom.js`);
			if (route !== "/text.js") assert.doesNotMatch(source, /\btextContent\b/, `${route} writes text outside putText()`);
		}
	});
});

describe("dom.js, the closed builder of the page", () => {
	it("refuses a tag outside its table, and an attribute its table does not give a tag, before it makes or sets anything", async () => {
		const p = await page();
		const { make, set } = p.dom;
		const made = p.made.length; const sets = p.sets.length;
		for (const tag of ["script", "a", "img", "iframe", "style", "link", "form", "svg", "template", "constructor", "__proto__", "toString"]) assert.throws(() => make(tag), new RegExp(`^Error: The page makes no ${tag} element\\.$`), tag);
		assert.equal(p.made.length, made, "no element was made");
		for (const [tag, name] of [["pre", "style"], ["button", "onclick"], ["div", "hidden"], ["pre", "id"], ["input", "type"], ["textarea", "href"], ["strong", "class"], ["article", "includes"]] as const) {
			assert.throws(() => make(tag, { [name]: "x" }), new RegExp(`^Error: The page gives no ${name} attribute to a ${tag} element\\.$`), `${tag} ${name}`);
			assert.throws(() => set(make(tag), name, "x"), new RegExp(`^Error: The page gives no ${name} attribute to a ${tag} element\\.$`), `${tag} ${name}`);
		}
		// An element of index.html outside the table takes no attribute either.
		assert.throws(() => set(p.element("connection"), "hidden", true), /^Error: The page gives no hidden attribute to a p element\.$/);
		assert.equal(p.sets.length, sets, "no attribute was set");
	});
	it("makes only tags of its table and sets only their attributes, through a conversation, every kind of question and the thread list", async () => {
		const p = await page("#code", (url) => url === "/api/key" ? { status: 200, body: { key: "k" } } : { status: 200, body: { threads: [{ id: "t", name: "Fil 1", questions: 1, exited: false }] } });
		await settled();
		const dangerous = '<img src="https://evil"><script>bad()</script>\x1b[2J\u202e';
		p.snapshot([{ id: "q", method: "select", title: dangerous, message: dangerous, options: [dangerous, "Non"] }], [
			{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: dangerous }, { type: "toolCall", name: "bash", arguments: { command: dangerous } }] } },
			{ type: "extension_ui_request", method: "notify", message: dangerous },
			{ type: "record_skipped", recordType: "message_end", length: 5 },
		], { ...NO_STATE, statuses: [{ key: "mode", text: dangerous }], widgets: [{ key: "todo", lines: [dangerous] }] });
		p.event({ type: "assistant_preview", blocks: [dangerous], limit: "truncated" });
		for (const method of ["confirm", "input", "editor"]) p.event({ type: "dialogs", dialogs: [{ id: method, method, title: dangerous, placeholder: dangerous, prefill: dangerous }] });
		await settled();
		p.event({ type: "child_exit", code: 1, signal: null });
		assert.ok(p.made.length > 10 && p.sets.length > 10, `${p.made.length} elements made, ${p.sets.length} attributes set`);
		const { TAGS } = p.dom;
		for (const tag of p.made) assert.ok(Object.hasOwn(TAGS, tag), `made ${tag}`);
		for (const { tag, name } of p.sets) assert.ok(Object.hasOwn(TAGS, tag) && TAGS[tag].includes(name), `set ${name} on ${tag}`);
		// The thread list, every kind of question and the controls were among them.
		assert.deepEqual([...new Set(p.sets.map(({ tag, name }) => `${tag} ${name}`))].sort(), ["button aria-current", "button disabled", "button type", "div class", "input aria-label", "input placeholder", "pre class", "section hidden", "textarea aria-label", "textarea disabled", "textarea placeholder"]);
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
	it("draws live assistant text without disturbing a draft or an active question", async () => {
		const p = await page();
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
	it("shows the child status and disables prompts on exit and reconnection", async () => {
		for (const type of ["child_exit", "snapshot"]) {
			const p = await page();
			p.event({ type, exited: true, code: 127, signal: null, dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions" });
			assert.match(p.element("connection").textContent, /code 127.*terminal du serveur/);
			assert.equal(p.element("send").disabled, true);
			assert.equal(p.element("end").disabled, false);
		}
	});
	it("names the signal that ended a thread, on its end and on reconnection", async () => {
		for (const type of ["child_exit", "snapshot"]) {
			const p = await page();
			p.event({ type, exited: true, code: null, signal: "SIGKILL", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions" });
			assert.equal(p.element("connection").textContent, "Le processus de ce fil est terminé (signal SIGKILL).", type);
		}
	});
	it("draws a tool call in a block of its own, marked as a command, and prose in blocks of their own", async () => {
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "je lance" }, { type: "toolCall", name: "bash", arguments: { command: "echo a > b" } }, { type: "thinking", thinking: "pourquoi" }] } }]);
		const blocks = p.element("messages").children[0].children.slice(1);
		assert.deepEqual(blocks.map((block) => [block.className, block.textContent]), [["", "je lance"], ["call", 'bash\n{\n  "command": "echo a > b"\n}'], ["", "pourquoi"]]);
	});
	it("says what a record too long for it was, and that a question too long was refused", async () => {
		const p = await page();
		p.snapshot([], [{ type: "record_skipped", recordType: "message_end", length: 4194305 }, { type: "record_skipped", recordType: "extension_ui_request", length: 5000000, refused: true }]);
		assert.deepEqual(p.element("messages").children.map((child) => child.textContent), [
			"InformationPi a écrit un enregistrement trop long pour cette page (4194305 caractères) : il n’est pas affiché.",
			"InformationPi a posé une question trop longue pour cette page (5000000 caractères) : elle a été refusée.",
		]);
	});
	it("renders conversation, dialogs and extension UI as inert text", async () => {
		const p = await page(); const dangerous = '<img src="https://evil"><script>bad()</script>\x1b[2J\u202e';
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
	it("shows a status and a widget without their colours, and every other control as text", async () => {
		const p = await page();
		p.snapshot([], [
			{ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-mode", statusText: "\x1b[39m\x1b[2mdemander\x1b[22;39m" },
			{ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-todo", widgetLines: ["\x1b[38;5;5m☐ écrire\x1b[39m", "\x1b[38:2::255:0:0mfait\x1b[m\x1b[2J\x1b]8;;https://evil\x07lien\x1b[31"] },
			{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "\x1b[31mrouge\x1b[39m" }] } },
		]);
		assert.deepEqual(p.element("status").children.map((child) => child.textContent), ["demander", "☐ écrire\nfait\\x1b[2J\\x1b]8;;https://evil\\x07lien\\x1b[31"]);
		// What a model writes keeps every sequence visible.
		assert.ok(p.element("messages").textContent.includes("\\x1b[31mrouge\\x1b[39m"));
	});
	it("draws the statuses and widgets of a snapshot from the thread's state, without their colours, whatever records it keeps", async () => {
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: "réponse" } }], { ...NO_STATE, statuses: [{ key: "sepia-mode", text: "\x1b[2mdemander\x1b[22m" }], widgets: [{ key: "sepia-todo", lines: ["\x1b[38;5;5m☐ écrire\x1b[39m", "☑ lire\x1b[2J"] }] });
		assert.deepEqual(p.element("status").children.map((child) => child.textContent), ["demander", "☐ écrire\n☑ lire\\x1b[2J"]);
		// A record that comes after sets its key in place, or takes it away.
		p.event({ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-mode", statusText: "auto" });
		p.event({ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-todo" });
		assert.deepEqual(p.element("status").children.map((child) => child.textContent), ["auto"]);
		// A snapshot draws its state in place of what was drawn.
		p.snapshot();
		assert.deepEqual(p.element("status").children, []);
	});
	it("removes an answered question when reconnection replays an empty queue", async () => {
		const p = await page(); p.snapshot([{ id: "q", method: "confirm", title: "Continuer ?", message: "Un changement" }]);
		assert.equal(p.element("question").hidden, false);
		p.snapshot(); assert.equal(p.element("question").hidden, true); assert.equal(p.element("question").textContent, "");
	});
	it("gives a question's prefill and the editor's text with their tabs, and every other such character spelled out", async () => {
		const p = await page();
		p.snapshot([{ id: "q", method: "input", title: "Nom ?", prefill: "a\tb\u200bc", placeholder: "x\ty" }]);
		const input = p.element("question").children.find((child) => child.attributes.get("aria-label") === "Votre réponse")!;
		assert.equal(input.value, "a\tb\\u200bc"); assert.equal(input.placeholder, "x\\x09y");
		p.event({ type: "extension_ui_request", method: "set_editor_text", id: "e", text: "\tindent\u2028" });
		assert.equal(p.element("message").value, "\tindent\\u2028");
	});
	it("preserves a draft when the same editor request is replayed", async () => {
		const p = await page(); const event = { type: "extension_ui_request", method: "set_editor_text", id: "editor", text: "prérempli\x1b[2J" };
		p.event(event); assert.equal(p.element("message").value, "prérempli\\x1b[2J");
		p.element("message").value = "mon brouillon";
		p.snapshot([], [event]); assert.equal(p.element("message").value, "mon brouillon");
	});
});
