import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { leastThreadTimeOf } from "./fixtures/thread-time.ts";
import { fileURLToPath } from "node:url";
import { PAGE } from "../gui/server.ts";
import * as text from "../gui/page/text.js";
import { headOf, IMAGES_BASE64, MAX_AGENT_ROWS, MAX_CALL_FILES, MAX_CHANGES, MAX_DIFF_ROWS, MAX_IMAGES, MAX_VIEW_CHARS, MAX_VIEW_ROWS, MESSAGE_LIMIT, PATCH_HEADERS, QUEUE_TEXT, QUEUE_TEXTS, TAIL_BYTES } from "../gui/page/bounds.js";
import { CHANGE_KEY, changeMark, publishedChange } from "../extensions/shared/change.ts";
import { FR } from "../gui/page/fr.js";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { attentionOf, type AttributeSet, cookieJar, type ElementDouble, type Encode, Feed, type ImageFile, type Jar, NO_STATE, type Notifications, page } from "./fixtures/gui-page.ts";

/** A count as a French page writes it (words.js): its thousands apart, as Intl writes them in French. */
const grouped = (count: number): string => new Intl.NumberFormat("fr").format(count);
/** A French word for a count: the singular for 0 and 1, as French and Intl.PluralRules have it. */
const plural = (count: number, one: string, other: string): string => (new Intl.PluralRules("fr").select(count) === "one" ? one : other);
/** Until the page has taken every step it takes by itself. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
/** Until a condition holds, or a few seconds have passed. */
async function until(holds: () => boolean): Promise<void> {
	for (const deadline = Date.now() + 5000; !holds(); await new Promise((resolve) => setTimeout(resolve, 5))) if (Date.now() > deadline) assert.fail("the page never got there");
}
/** An element and every element under it, in the order of the document. */
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
const tagged = (root: ElementDouble, tag: string) => within(root).filter((element) => element.localName === tag);
const classed = (root: ElementDouble, name: string) => within(root).filter((element) => element.className.split(" ").includes(name));
/** What the page says when it copies nothing (controls.js). */
const NOT_COPIED = "Copie refusée : ce texte contient des caractères qui ne s’affichent pas tels quels (la page les écrit sous la forme \\x… ou \\u…). Ce qui serait collé ne serait pas ce qui est affiché.";
const NO_KEY = /^Cette page n’a pas de clé : une page rechargée la perd\. Ouvrez la dernière adresse à usage unique/;
/** The tasks of the atelier's panel: each its state, by the mark the todo extension wrote, and its text. */
const tasksOf = (p: { element(id: string): ElementDouble }) => classed(p.element("todo"), "task").map((task) => [task.children[0].className.replace(/^tm /, ""), task.children[1].textContent]);
/** A thread as the server's attention stream says it: asking nothing, unless `fields` say otherwise. */
/** A thread as the attention stream says it (`ENTRY` of test/fixtures/gui-l9a-api.ts), titled by its name. */
/** The body of a refusal as the server sends it, for the French text the page draws of it: the code the table draws so, without parameters. */
function refusing(text: string): { error: string; params: Record<string, never> } {
	const code = Object.keys(FR).find((key) => key.startsWith("said.") && FR[key] === text)?.slice("said.".length);
	assert.ok(code !== undefined, `no code reads ${text}`);
	return { error: code, params: {} };
}
/** A thread's name as the server sends it: `Fil N` its said text, any other a text no server sends. */
const named = (name: string): unknown => (/^Fil [1-9][0-9]*$/.test(name) ? { code: "thread.name", params: { number: Number(name.slice(4)) } } : name);
const entry = (id: string, name: string, fields: Record<string, unknown> = {}) => ({ id, name: named(name), folder: "f_AAAAAAAAAAAAAAAAAAAAAA", session: null, title: name, lastActivity: null, input: false, working: false, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null, ...fields });

/** What the line of the connection says once the page opened on a new session's draft. */
const OPENED_ON_A_DRAFT = "Nouvelle session : rien n’est créé avant le premier envoi.";

describe("GUI page and its key", () => {
	it("takes the one-time code out of its tab's URL, trades it for the key, and sends the key alone", async () => {
		const p = await page("#one-time-code", (url) => url === "/api/key" ? { status: 200, body: { key: "the-key" } } : { status: 200, body: attentionOf() });
		await settled();
		// The URL of the tab loses its code before any request. (Objects of the page's realm, read as data.)
		assert.deepEqual(JSON.parse(JSON.stringify(p.seen)), [
			{ replaceState: [null, "", "/"] },
			{ fetch: { url: "/api/key", headers: { "Content-Type": "application/json" }, body: { code: "one-time-code" } } },
			{ fetch: { url: "/api/attention", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
			{ fetch: { url: "/api/profiles", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
			{ fetch: { url: "/api/harness", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
			{ fetch: { url: "/api/folders", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
			{ fetch: { url: "/api/studio", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: { action: "read" } } },
			{ fetch: { url: "/api/sessions", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
		]);
		// The page opens on a new session's draft (openAtStart of threads.js).
		assert.equal(p.element("connection").textContent, OPENED_ON_A_DRAFT);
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
		const p = await page("", (url) => url === "/api/key" ? { status: 200, body: { key: "the-key" } } : { status: 200, body: attentionOf() });
		await settled();
		assert.match(p.element("connection").textContent, NO_KEY);
		p.open("#next-code");
		await settled();
		assert.deepEqual(JSON.parse(JSON.stringify(p.seen)), [
			{ replaceState: [null, "", "/"] },
			{ fetch: { url: "/api/key", headers: { "Content-Type": "application/json" }, body: { code: "next-code" } } },
			{ fetch: { url: "/api/attention", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
			{ fetch: { url: "/api/profiles", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
			{ fetch: { url: "/api/harness", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
			{ fetch: { url: "/api/folders", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
			{ fetch: { url: "/api/studio", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: { action: "read" } } },
			{ fetch: { url: "/api/sessions", headers: { "Content-Type": "application/json", "X-Sepia-Key": "the-key" }, body: {} } },
		]);
		assert.equal(p.element("connection").textContent, OPENED_ON_A_DRAFT);
		// A page that has its key spends another code as well, and stays as it is.
		p.open("#third-code");
		await settled();
		assert.deepEqual(JSON.parse(JSON.stringify(p.seen.slice(8))), [{ replaceState: [null, "", "/"] }, { fetch: { url: "/api/key", headers: { "Content-Type": "application/json" }, body: { code: "third-code" } } }]);
	});
	it("says that an address that has served opens nothing", async () => {
		const p = await page("#spent", () => ({ status: 403, body: { error: "key.spent", params: {} } }));
		await settled();
		assert.equal(p.seen.filter((step) => step.fetch).length, 1);
		assert.match(p.element("error").textContent, /^Cette adresse a déjà servi/);
		assert.match(p.element("connection").textContent, NO_KEY);
		assert.equal(p.element("new").disabled, true);
	});
});

/** The routes of PAGE, each with the file it serves. */
const ROUTES = new Map([...PAGE].map(([route, { file }]) => [route, fileURLToPath(file)]));
/** The routes of PAGE that no module imports yet, each with the lot that wires it: served, and reached from index.html once that lot lands. */
const NOT_YET_IMPORTED = new Map<string, string>();
const FOLDER = fileURLToPath(new URL("../gui/page/", import.meta.url));
/** The page's code without its comments, which may name what the code must not do. */
const code = (file: string): string => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** Prove that a catalog contains only its frozen literal data before omitting its prose from API scans. */
function catalogCode(source: string, name: "EN" | "FR"): string {
	let at = 0;
	const space = () => {
		const ignored = /^(?:\s+|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/.exec(source.slice(at))![0];
		at += ignored.length;
	};
	const take = (pattern: RegExp): string => {
		space();
		const found = pattern.exec(source.slice(at));
		assert.ok(found && found.index === 0, `${name}: catalog is not literal text data at ${at}`);
		at += found[0].length;
		return found[0];
	};
	const word = /^"(?:\\[^\r\n]|[^"\\\r\n])*"/;
	const object = (forms: boolean) => {
		take(/^\{/);
		space();
		while (source[at] !== "}") {
			if (forms) take(/^(?:"(?:zero|one|two|few|many|other)"|(?:zero|one|two|few|many|other)\b)/);
			else take(word);
			take(/^:/);
			space();
			if (!forms && source[at] === "{") object(true);
			else take(word);
			space();
			if (source[at] === "}") break;
			take(/^,/); space();
		}
		take(/^\}/);
	};
	take(new RegExp(`^export\\s+const\\s+${name}\\s*=\\s*Object\\.freeze\\s*\\(`));
	object(false);
	take(/^\)/); take(/^;/); space();
	assert.equal(at, source.length, `${name}: code follows the catalog`);
	return `export const ${name} = Object.freeze({});`;
}
const scannedCode = (_route: string, file: string): string => file === ROUTES.get("/en.js") || file === ROUTES.get("/fr.js")
	? catalogCode(readFileSync(file, "utf8"), file === ROUTES.get("/en.js") ? "EN" : "FR") : code(file);
/** What hands HTML to a parser, or writes it into the document. */
const HTML_SINKS = /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment|DOMParser|srcdoc)\b|\.\s*write(ln)?\s*\(/;
/** What makes an element, sets an attribute or reaches the document: dom.js's alone. */
const BUILDS = /\b(document|createElement\w*|setAttribute\w*|removeAttribute\w*|toggleAttribute|attributes|className|classList|dataset|style)\b|\.\s*(id|type|hidden|disabled|placeholder|href|src|title|name|rel|target|action|lang|dir)\s*=(?!=)/;

describe("the page's modules", () => {
	it("treats catalog prose as data only after excluding expressions, accessors and additional executable statements", () => {
		assert.equal(catalogCode('export const EN = Object.freeze({"x": "window document cookie", "y": {one: "one", other: "many"}});', "EN"), "export const EN = Object.freeze({});");
		for (const body of ['"x": window.document', '"x": `text ${window.go}`', '"x": call()', 'get x() { return window; }', '[window.name]: "x"', '...window', '"x": {one: window.name}', '"x": "safe"}); window.go(); Object.freeze({"y": "text"']) {
			assert.throws(() => catalogCode(`export const EN = Object.freeze({${body}});`, "EN"), body);
		}
		assert.throws(() => catalogCode('export const EN = Object.freeze({"x":"safe"}); window.go();', "EN"));
	});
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
		for (const [route, lot] of NOT_YET_IMPORTED) assert.ok(ROUTES.has(route) && !reached.has(route), `${route} is reached from index.html: ${lot} wired it, and it leaves NOT_YET_IMPORTED`);
		assert.deepEqual([...reached, ...NOT_YET_IMPORTED.keys()].sort(), [...ROUTES.keys()].sort(), "every route of PAGE is reached from index.html");
		// A file of the page's folder is a route of PAGE, but the declarations the server's TypeScript reads.
		for (const name of readdirSync(FOLDER).filter((name) => !name.endsWith(".d.ts"))) assert.ok([...ROUTES.values()].includes(path.join(FOLDER, name)), `${name} is in the page's folder and PAGE does not serve it`);
	});
	it("make elements and set attributes in dom.js alone, reach the document there alone, and hold no HTML sink", () => {
		const modules = [...ROUTES].filter(([route]) => route.endsWith(".js"));
		assert.ok(modules.some(([route]) => route === "/dom.js") && modules.length > 2, JSON.stringify(modules));
		for (const [route, file] of modules) {
			const source = scannedCode(route, file);
			assert.doesNotMatch(source, HTML_SINKS, route);
			assert.doesNotMatch(source, /\bimport\s*\(/, `${route} imports a module at run time, which no walk of the graph sees`);
			if (route !== "/dom.js") assert.doesNotMatch(source, BUILDS, `${route} builds outside dom.js`);
			if (route !== "/text.js") assert.doesNotMatch(source, /\btextContent\b/, `${route} writes text outside putText()`);
		}
	});
	it("reach the desktop application's bindings, Wails' runtime and WebKit's own in desktop.js alone, by its window alone", () => {
		const modules = [...ROUTES].filter(([route]) => route.endsWith(".js"));
		const desktop = code(ROUTES.get("/desktop.js")!);
		assert.match(desktop, /\bwindow\.go\?\.main\?\.Desktop\b/);
		assert.match(desktop, /\bwindow\.runtime\b/);
		for (const [route, file] of modules.filter(([route]) => route !== "/desktop.js")) {
			const source = scannedCode(route, file);
			// The window by any of its names, whatever it is asked for.
			assert.doesNotMatch(source, /\b(window|globalThis|self|frames)\b/, `${route} names the window`);
			// What the application puts on it, as a global or as a property of anything.
			assert.doesNotMatch(source, /\b(go|runtime)\s*(\?\.|\.|\[)|(\.|\?\.)\s*(go|runtime|webkit)\b|\bwebkit\b|\bwails\b|\bWails\w*/, `${route} reaches what the application gives the window`);
		}
	});
});

/** Whether an attribute the page set is one dom.js's table gives its tag, or the theme or the language of the page's root, which applyTheme() and applyLanguage() alone give it. */
const ofTheTable = (p: Awaited<ReturnType<typeof page>>, { tag, name, value }: AttributeSet) => (tag === "html" ? (name === "data-theme" && p.dom.THEMES.includes(String(value))) || (name === "lang" && ["en", "fr"].includes(String(value))) : Object.hasOwn(p.dom.TAGS, tag) && p.dom.TAGS[tag].includes(name));

describe("dom.js, the closed builder of the page", () => {
	it("refuses a tag outside its table, and an attribute its table does not give a tag, before it makes or sets anything", async () => {
		const p = await page();
		const { make, set } = p.dom;
		const made = p.made.length; const sets = p.sets.length;
		for (const tag of ["script", "img", "iframe", "style", "link", "form", "use", "image", "foreignObject", "template", "object", "embed", "base", "meta", "html", "head", "body", "constructor", "__proto__", "toString"]) assert.throws(() => make(tag), new RegExp(`^Error: The page makes no ${tag} element\\.$`), tag);
		assert.equal(p.made.length, made, "no element was made");
		for (const [tag, name] of [["pre", "style"], ["button", "onclick"], ["div", "hidden"], ["pre", "id"], ["input", "src"], ["textarea", "href"], ["strong", "class"], ["article", "includes"], ["a", "onclick"], ["a", "style"], ["span", "href"], ["code", "style"], ["td", "style"], ["details", "ontoggle"]] as const) {
			assert.throws(() => make(tag, { [name]: "x" }), new RegExp(`^Error: The page gives no ${name} attribute to a ${tag} element\\.$`), `${tag} ${name}`);
			assert.throws(() => set(make(tag), name, "x"), new RegExp(`^Error: The page gives no ${name} attribute to a ${tag} element\\.$`), `${tag} ${name}`);
		}
		// An element of index.html outside the table takes no attribute either.
		assert.throws(() => set(p.element("connection"), "hidden", true), /^Error: The page gives no hidden attribute to a p element\.$/);
		// An href is link()'s alone, whatever the address.
		for (const address of ["https://example.com/", "javascript:alert(1)"]) {
			assert.throws(() => set(make("a"), "href", address), /^Error: The page gives an href through link\(\) alone\.$/, address);
			assert.throws(() => make("a", { href: address }), /^Error: The page gives an href through link\(\) alone\.$/, address);
		}
		// The shape of a path is icon()'s alone, from the page's own table.
		for (const shape of ["M0 0h16v16", "javascript:alert(1)"]) {
			assert.throws(() => set(make("path"), "d", shape), /^Error: The page gives a path its shape through icon\(\) alone\.$/, shape);
			assert.throws(() => make("path", { d: shape }), /^Error: The page gives a path its shape through icon\(\) alone\.$/, shape);
		}
		for (const [tag, name] of [["svg", "onload"], ["svg", "style"], ["svg", "href"], ["path", "fill"], ["path", "class"]] as const) assert.throws(() => make(tag, { [name]: "x" }), new RegExp(`^Error: The page gives no ${name} attribute to a ${tag} element\\.$`), `${tag} ${name}`);
		assert.equal(p.sets.length, sets, "no attribute was set");
	});
	it("draws an icon of its own table alone, every path's shape from that table, and refuses a name the table does not hold", async () => {
		const p = await page();
		const { icon, ICONS } = await p.module("dom.js") as { icon(name: unknown): ElementDouble; ICONS: Record<string, { kind: string; d: readonly string[] }> };
		assert.ok(Object.isFrozen(ICONS) && Object.values(ICONS).every((entry) => Object.isFrozen(entry) && Object.isFrozen(entry.d)), "the table and its entries are frozen");
		for (const [name, { kind, d }] of Object.entries(ICONS)) {
			const drawn = icon(name);
			assert.deepEqual([drawn.localName, drawn.getAttribute("class"), drawn.getAttribute("viewBox"), drawn.getAttribute("aria-hidden")], ["svg", `ic ${kind}`, "0 0 16 16", "true"], name);
			assert.deepEqual(drawn.children.map((path) => [path.localName, path.getAttribute("d")]), d.map((shape) => ["path", shape]), name);
		}
		const made = p.made.length;
		for (const name of ["", "nope", "constructor", "__proto__", "toString", "<b>x</b>", undefined, 7]) assert.throws(() => icon(name), /^Error: The page has no icon "/, String(name));
		assert.equal(p.made.length, made, "no element was made for a name the table does not hold");
	});
	it("makes a link of an http or https address alone, parsed with no base, naming no user or password, every character showing, and puts its host beside it", async () => {
		const p = await page();
		for (const refused of ["javascript:alert(1)", "data:text/html,<script>x</script>", "vbscript:x", "file:///etc/passwd", "ftp://example.com/", "blob:https://example.com/x", "/api/key", "//evil.example/x", "example.com", "",
			"https://user@evil.example/", "https://:secret@evil.example/", "https://user:secret@evil.example/", "https://exa\u202emple.com/", "https://example.com/\u200b", "https://example.com/\x7f", "ht\rtps://evil.example/", "https://exa mple.com/"]) {
			const sets = p.sets.length;
			assert.equal(p.dom.link(refused), undefined, JSON.stringify(refused));
			assert.equal(p.sets.length, sets, `${refused}: nothing was set`);
		}
		for (const value of [undefined, null, 7, { href: "https://example.com/" }]) assert.equal(p.dom.link(value), undefined, String(value));
		for (const [raw, href, host] of [
			["https://example.com/chemin?q=1#f", "https://example.com/chemin?q=1#f", "example.com"], ["HTTP://EXAMPLE.com:8080", "http://example.com:8080/", "example.com:8080"],
			["https://bücher.example/é", "https://xn--bcher-kva.example/%C3%A9", "xn--bcher-kva.example"], ["https://[::1]/x", "https://[::1]/x", "[::1]"],
		]) {
			const made = p.dom.link(raw)!;
			assert.deepEqual([made.anchor.localName, Object.fromEntries(made.anchor.attributes)], ["a", { rel: "noopener noreferrer", target: "_blank", href }], raw);
			assert.deepEqual(made.whole.children.map((child) => [child.localName, child.textContent, child.attributes.get("class")]), [["a", "", undefined], ["span", ` (${host})`, "host literal"]], raw);
		}
	});
	it("makes only tags of its table and sets only their attributes, through a conversation, every kind of question and the thread list", async () => {
		const p = await page("#code", (url) => url === "/api/key" ? { status: 200, body: { key: "k" } } : { status: 200, body: attentionOf([entry("t", "Fil 1", { input: true })]) });
		await settled();
		const dangerous = '<img src="https://evil"><script>bad()</script>\x1b[2J\u202e';
		const markdown = `# ${dangerous}\n\n2. *${dangerous}* [lien](https://example.com/) [js](javascript:alert)\n\n> \`code\`\n\n\`\`\`sh\n${dangerous}\n\`\`\`\n\n| a | b |\n|:-:|--:|\n| ${dangerous} | x |`;
		p.snapshot([{ id: "q", method: "select", title: dangerous, message: dangerous, options: [dangerous, "Non"] }], [
			{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: markdown }, { type: "thinking", thinking: dangerous }, { type: "toolCall", id: "c", name: "bash", arguments: { command: dangerous } }] } },
			{ type: "tool_execution_start", toolCallId: "c", toolName: "bash", args: { command: dangerous } },
			{ type: "tool_execution_update", toolCallId: "c", toolName: "bash", args: { command: dangerous }, partialResult: { content: [{ type: "text", text: dangerous }] } },
			{ type: "message_end", message: { role: "toolResult", toolCallId: "c", toolName: "bash", content: [{ type: "text", text: dangerous }], isError: false } },
			{ type: "extension_ui_request", method: "notify", message: dangerous },
			{ type: "record_skipped", recordType: "message_end", length: 5 },
		], { ...NO_STATE, statuses: [{ key: "mode", text: dangerous }], widgets: [{ key: "todo", lines: [dangerous] }], calls: [{ id: "other", name: "read", state: "running", tail: dangerous, hidden: 3 }] });
		p.event({ type: "assistant_preview", blocks: [markdown], limit: "truncated" });
		for (const method of ["confirm", "input", "editor"]) p.event({ type: "dialogs", dialogs: [{ id: method, method, title: dangerous, placeholder: dangerous, prefill: dangerous }] });
		p.element("details").onclick!();
		await settled();
		p.event({ type: "child_exit", code: 1, signal: null });
		assert.ok(p.made.length > 10 && p.sets.length > 10, `${p.made.length} elements made, ${p.sets.length} attributes set`);
		const { TAGS } = p.dom;
		for (const tag of p.made) assert.ok(Object.hasOwn(TAGS, tag), `made ${tag}`);
		for (const set of p.sets) assert.ok(ofTheTable(p, set), `set ${set.name} on ${set.tag}`);
		// The panel and its tree, every kind of question, the controls, the Markdown, the cards, the folds, the texts of index.html and the theme and the language of the page's root were among them.
		assert.deepEqual([...new Set(p.sets.map(({ tag, name }) => `${tag} ${name}`))].sort(), [
			"a href", "a rel", "a target", "article class", "aside aria-label", "button aria-controls", "button aria-current", "button aria-expanded", "button aria-label", "button aria-level", "button aria-pressed", "button aria-selected", "button class", "button disabled", "button hidden", "button role", "button tabindex", "button title", "button type", "code class", "details class", "details open",
			"div aria-label", "div class", "div role", "html data-theme", "html lang", "input aria-label", "input disabled", "input placeholder", "li class", "li role", "ol start", "p class", "path d", "pre class", "section aria-label", "section hidden", "span class", "svg aria-hidden", "svg class", "svg viewBox",
			"textarea aria-label", "textarea disabled", "textarea placeholder", "th class", "td class", "ul aria-label", "ul class", "ul role",
		].sort());
		// The one address set is the parsed one, set once for the answer and once for its preview.
		assert.deepEqual(p.sets.filter(({ name }) => name === "href").map(({ value }) => value), ["https://example.com/", "https://example.com/"]);
	});
});

describe("the transcript of the page", () => {
	it("draws an answer's Markdown with elements of the table, code with its tabs, and a link of a parsed http(s) address alone, its host beside it", async () => {
		const p = await page();
		const answer = [
			"# Titre", "Un [lien](https://example.com/chemin?q=1#f) et [mail](https://user:pw@evil.example/) [js](javascript:alert) [data](data:text/html,x) [rel](/api/key) [bidi](https://example.com/\u202e) [ftp](ftp://example.com/)",
			"<script>alert(1)</script> <img src=x onerror=alert(1)> ![i](https://evil.example/i.png)", "", "```js", "a\tb\u202e", "```", "", "| a | b |", "|:-|-:|", "| 1 | 2 |", "", "> - *x* **y** `z`",
		].join("\n");
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: answer }] } }]);
		const messages = p.element("messages");
		assert.deepEqual(tagged(messages, "a").map((link) => Object.fromEntries(link.attributes)), [{ rel: "noopener noreferrer", target: "_blank", href: "https://example.com/chemin?q=1#f" }]);
		assert.equal(classed(messages, "host")[0].textContent, " (example.com)");
		// Every other address stays the text it was written as; HTML and an image too.
		for (const shown of ["[mail](https://user:pw@evil.example/)", "[js](javascript:alert)", "[data](data:text/html,x)", "[rel](/api/key)", "[bidi](https://example.com/\\u202e)", "[ftp](ftp://example.com/)", "<script>alert(1)</script> <img src=x onerror=alert(1)> ![i](https://evil.example/i.png)"]) assert.ok(messages.textContent.includes(shown), shown);
		for (const tag of ["script", "img"]) assert.equal(p.made.includes(tag), false, tag);
		assert.deepEqual(tagged(messages, "h1").map((heading) => heading.textContent), ["Titre"]);
		// Code keeps its tab and spells out what acts on the screen; it is drawn in the order of its text.
		const [code] = classed(messages, "codeblock");
		assert.deepEqual([tagged(code, "pre")[0].attributes.get("class"), tagged(code, "code")[0].textContent], ["literal", "a\tb\\u202e"]);
		assert.equal(classed(code, "codehead")[0].children[0].textContent, "js");
		assert.deepEqual(tagged(messages, "th").map((cell) => cell.attributes.get("class")), ["left", "right"]);
		assert.deepEqual(tagged(tagged(messages, "blockquote")[0], "li").map((item) => [item.textContent, tagged(item, "em").length, tagged(item, "strong").length, tagged(item, "code")[0].attributes.get("class")]), [["x y z", 1, 1, "literal"]]);
	});
	it("draws no link in a question, a tool's result, a notice, a reasoning or what the user wrote", async () => {
		const p = await page();
		const linked = "[lien](https://example.com/) **gras**";
		p.snapshot([{ id: "q", method: "select", title: linked, message: linked, options: [linked] }], [
			{ type: "message_end", message: { role: "user", content: [{ type: "text", text: linked }] } },
			{ type: "message_end", message: { role: "assistant", content: [{ type: "thinking", thinking: linked }, { type: "toolCall", id: "c", name: "bash", arguments: { command: linked } }] } },
			{ type: "message_end", message: { role: "toolResult", toolCallId: "c", toolName: "bash", content: [{ type: "text", text: linked }], isError: false } },
			{ type: "message_end", message: { role: "custom", content: linked } },
			{ type: "extension_ui_request", method: "notify", message: linked },
		]);
		for (const tag of ["a", "strong", "em", "p"]) assert.equal(tagged(p.element("messages"), tag).filter((element) => element.textContent.includes("lien")).length, 0, tag);
		assert.equal(p.made.includes("a"), false);
		assert.equal(p.element("question").textContent.includes(linked), true);
	});
	it("copies a block of code and an answer as drawn, and copies nothing the page spells out, saying why", async () => {
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Voici :\n\n```\na\tb\n```" }] } }, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Caché :\n\n```\nx\u200by\n```" }] } }]);
		const [first, second] = tagged(p.element("messages"), "article");
		const copyOf = (article: ElementDouble, label: string) => tagged(article, "button").find((button) => button.textContent === label)!;
		copyOf(first, "Copier").onclick!();
		await settled();
		assert.deepEqual(p.seen, [{ copied: "a\tb" }]);
		assert.equal(copyOf(first, "Copié").textContent, "Copié");
		copyOf(first, "Copier la réponse").onclick!();
		await settled();
		assert.deepEqual(p.seen.slice(1), [{ copied: "Voici :\n\n```\na\tb\n```" }]);
		for (const label of ["Copier", "Copier la réponse"]) {
			copyOf(second, label).onclick!();
			await settled();
			assert.equal(p.seen.length, 2, label);
			assert.equal(p.element("error").textContent, NOT_COPIED, label);
		}
	});
	it("draws a tool call's card from pi's records: awaiting a decision with the arguments as the model wrote them, running with its last output, ended with its result", async () => {
		const p = await page();
		const args = { command: "echo \u05e9 > out.txt" };
		p.snapshot();
		p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Je lance." }, { type: "toolCall", id: "call-1", name: "bash", arguments: args }, { type: "toolCall", id: "call-2", name: "write", arguments: { path: "a.txt", content: "x" } }] } });
		const [card, second] = classed(p.element("messages"), "card");
		const state = () => classed(card, "state")[0].textContent;
		// One line: the kind, the key argument, its measure and its state; the tool's name as pi names it under the fold.
		assert.deepEqual([state(), card.attributes.get("class"), classed(card, "kind")[0].textContent, classed(card, "key")[0].textContent, classed(card, "tool")[0].textContent], ["Prévu", "card planned", "Commande", `$ ${args.command}`, "bash"]);
		// A command is drawn whole, as the model wrote it, in the order of its text.
		assert.deepEqual(tagged(classed(card, "given")[0], "pre").map((pre) => [pre.attributes.get("class"), pre.textContent]), [["literal", args.command]]);
		assert.deepEqual(tagged(classed(second, "given")[0], "pre").map((pre) => pre.textContent), ["1 x"]);
		p.event({ type: "tool_execution_start", toolCallId: "call-1", toolName: "bash", args });
		assert.deepEqual([state(), card.attributes.get("class")], ["En attente de décision", "card awaiting"]);
		// Updates carry the whole output so far: the card keeps the last, drawn once for those that come together.
		const outputs = () => p.sets.filter(({ name, value }) => name === "class" && value === "output literal").length;
		const drawn = outputs();
		for (const text of [undefined, "un\n", "un\ndeux\n"]) p.event({ type: "tool_execution_update", toolCallId: "call-1", toolName: "bash", args, partialResult: { content: text === undefined ? [] : [{ type: "text", text }], details: undefined } });
		assert.deepEqual([state(), outputs()], ["En cours", drawn]);
		await settled();
		assert.equal(outputs(), drawn + 1);
		assert.deepEqual(classed(card, "output").map((pre) => pre.textContent), ["un\ndeux\n"]);
		// Its last line stands under its line, outside the fold.
		assert.deepEqual(classed(card, "peek").map((peek) => peek.textContent), ["deux"]);
		p.event({ type: "tool_execution_end", toolCallId: "call-1", toolName: "bash", result: { content: [{ type: "text", text: "un\ndeux\n" }] }, isError: false });
		assert.deepEqual([state(), classed(card, "peek")[0].textContent], ["Terminé", ""]);
		p.event({ type: "message_end", message: { role: "toolResult", toolCallId: "call-1", toolName: "bash", content: [{ type: "text", text: "un\ndeux\n" }], isError: false } });
		assert.deepEqual(classed(card, "out")[0].children.map((child) => child.textContent), ["Résultatun\ndeux\n"]);
		// A call that fails ends with an error: its result is the tool's.
		p.event({ type: "tool_execution_start", toolCallId: "call-2", toolName: "write", args: { path: "a.txt", content: "x" } });
		p.event({ type: "tool_execution_update", toolCallId: "call-2", toolName: "write", args: { path: "a.txt", content: "x" }, partialResult: { content: [] } });
		p.event({ type: "tool_execution_end", toolCallId: "call-2", toolName: "write", result: { content: [{ type: "text", text: "EACCES : a.txt" }], details: {} }, isError: true });
		p.event({ type: "message_end", message: { role: "toolResult", toolCallId: "call-2", toolName: "write", content: [{ type: "text", text: "EACCES : a.txt" }], isError: true } });
		assert.deepEqual([classed(second, "state")[0].textContent, second.attributes.get("class"), classed(second, "out")[0].textContent], ["Erreur", "card failed", "ErreurEACCES : a.txt"]);
		// A result is the card's: no other message is drawn for it, and a record that comes late changes nothing.
		p.event({ type: "tool_execution_update", toolCallId: "call-1", toolName: "bash", args, partialResult: { content: [{ type: "text", text: "tard" }] } });
		await settled();
		assert.deepEqual([tagged(p.element("messages"), "article").length, state(), classed(card, "output").length], [1, "Terminé", 0]);
		p.event({ type: "tool_execution_end", toolCallId: "call-1", toolName: "bash", result: { content: [] }, isError: true });
		assert.equal(state(), "Terminé");
	});
	it("says Refusé of a call the permission extension did not let run, with the engine's reason, and Erreur of one that ran and failed", async () => {
		const reasons = ["The user refused this action. Do not retry it; ask what they would prefer.", "Denied by rule read(**/.env)", "Read-only mode: this call would change state, which is not allowed until the mode changes", "Blocked by the auto-mode classifier: x."];
		for (const reason of reasons) {
			for (const ran of [false, true]) {
				const p = await page();
				p.snapshot();
				p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "c", name: "edit", arguments: { path: "a.txt", edits: [] } }] } });
				const [card] = classed(p.element("messages"), "card");
				p.event({ type: "tool_execution_start", toolCallId: "c", toolName: "edit", args: { path: "a.txt" } });
				// Where the change to approve is, while the call awaits a decision.
				assert.equal(classed(card, "peek")[0].textContent, "le changement à approuver est dans la question, sous le fil");
				if (ran) p.event({ type: "tool_execution_update", toolCallId: "c", toolName: "edit", args: {}, partialResult: { content: [] } });
				p.event({ type: "tool_execution_end", toolCallId: "c", toolName: "edit", result: { content: [{ type: "text", text: reason }], details: {} }, isError: true });
				p.event({ type: "message_end", message: { role: "toolResult", toolCallId: "c", toolName: "edit", content: [{ type: "text", text: reason }], isError: true } });
				assert.deepEqual([classed(card, "state")[0].textContent, card.attributes.get("class"), classed(card, "out")[0].textContent], [ran ? "Erreur" : "Refusé", ran ? "card failed" : "card refused", `Erreur${reason}`], `${reason} ${ran}`);
			}
		}
		// A command's own error output, however it reads, is no refusal: the call ran.
		const p = await page();
		p.snapshot();
		p.event({ type: "tool_execution_start", toolCallId: "c", toolName: "bash", args: { command: "echo" } });
		p.event({ type: "tool_execution_update", toolCallId: "c", toolName: "bash", args: {}, partialResult: { content: [{ type: "text", text: "The user refused this action" }] } });
		p.event({ type: "tool_execution_end", toolCallId: "c", toolName: "bash", result: { content: [{ type: "text", text: "The user refused this action" }] }, isError: true });
		assert.equal(classed(p.element("messages"), "state")[0].textContent, "Erreur");
	});
	it("names each kind of call on its line, its key argument beside it, and a tool of an MCP server by its server and its tool", async () => {
		const p = await page();
		const calls: [string, Record<string, unknown>, string, string][] = [
			["bash", { command: "npm test\nmore" }, "Commande", "$ npm test…"],
			["read", { path: "gui/page/cards.js", offset: 1, limit: 187 }, "Lecture", "gui/page/cards.js:1-187"],
			["write", { path: "a.md", content: "x" }, "Écriture", "a.md"],
			["edit", { path: "b.ts", edits: [] }, "Modification", "b.ts"],
			["grep", { pattern: "kindOf", path: "gui/page/" }, "Recherche", "\"kindOf\" dans gui/page/"],
			["find", { pattern: "*.ts" }, "Fichiers", "*.ts"],
			["ls", {}, "Dossier", "."],
			["web_search", { query: "pi rpc" }, "Recherche web", "« pi rpc »"],
			["web_fetch", { url: "https://example.com/x" }, "Page web", "https://example.com/x"],
			["todo", { todos: [{ content: "a", status: "completed" }, { content: "b", status: "in_progress" }] }, "Tâches", "2 tâches écrites · en cours : b"],
			["ask_user", { question: "Les deux ?" }, "Question", "Les deux ?"],
			["agent", { agent: "review", name: "relecteur", task: "relis", background: true }, "Agents", "relecteur (arrière-plan) : relis"],
			["send_message", { to: "relecteur", message: "relis cards.js" }, "Message", "à relecteur : relis cards.js"],
			["list_agents", {}, "Liste d’agents", "les agents de l’équipe"],
			["stop_agent", { name: "relecteur" }, "Arrêt d’agent", "relecteur"],
			["codemode", { code: "// lire\nawait tools.read({})" }, "Script", "// lire…"],
			["mcp__github__get_issue", { repo: "a/b", number: 3 }, "MCP", "github › get_issue a/b"],
			["inconnu", { x: "\u202e" }, "Outil", "inconnu \\u202e"],
		];
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: calls.map(([name, args], index) => ({ type: "toolCall", id: `c${index}`, name, arguments: args })) } }]);
		const cards = classed(p.element("messages"), "card");
		assert.deepEqual(cards.map((card) => [classed(card, "kind")[0].textContent, classed(card, "key")[0].textContent]), calls.map(([, , kind, key]) => [kind, key]));
		// Each line has its icon and its sign, from the page's own table.
		for (const card of cards) assert.deepEqual(tagged(card, "summary")[0].children.map((child) => child.className), ["chev", "kicon", "kind", "key literal", "meta", "st planned"]);
	});
	it("nests the calls a script makes in its card, in the order they started, each with its own state; one the script ended before is cancelled, and a set pi did not keep whole is said", async () => {
		const p = await page();
		p.snapshot();
		p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "s", name: "codemode", arguments: { code: "// lire\nawait tools.read({ path: 'a' })" } }] } });
		p.event({ type: "tool_execution_start", toolCallId: "s", toolName: "codemode", args: {} });
		p.event({ type: "tool_execution_update", toolCallId: "s", toolName: "codemode", args: {}, partialResult: { content: [] } });
		for (const [id, name, args] of [["n1", "read", { path: "a" }], ["n2", "grep", { pattern: "x" }], ["n3", "bash", { command: "make" }]] as const) p.event({ type: "tool_execution_start", toolCallId: id, toolName: name, args, parentToolCallId: "s" });
		p.event({ type: "tool_execution_end", toolCallId: "n1", toolName: "read", result: { content: [{ type: "text", text: "a\nb" }] }, isError: false, durationMs: 40, parentToolCallId: "s" });
		p.event({ type: "tool_execution_update", toolCallId: "n3", toolName: "bash", args: {}, partialResult: { content: [{ type: "text", text: "en cours" }] }, parentToolCallId: "s" });
		await settled();
		const [script] = classed(p.element("messages"), "card");
		const nested = () => classed(classed(script, "nested")[0], "card").map((card) => [classed(card, "kind")[0].textContent, classed(card, "state")[0].textContent]);
		assert.deepEqual(nested(), [["Lecture", "Terminé"], ["Recherche", "En attente de décision"], ["Commande", "En cours"]]);
		// A call of the script has no result message: its record's result is drawn, and its measure.
		const [read] = classed(classed(script, "nested")[0], "card");
		assert.deepEqual([classed(read, "meta")[0].textContent, classed(read, "out")[0].textContent], ["2 lignes", "Lignes 1 à 21 a\n2 b"]);
		// No card of the transcript stands for a call of the script: they are in its fold alone.
		assert.equal(classed(p.element("messages"), "card").length, 4);
		assert.equal(tagged(p.element("messages"), "article").length, 1);
		p.event({ type: "tool_execution_end", toolCallId: "s", toolName: "codemode", result: { content: [{ type: "text", text: "fini" }] }, isError: false });
		p.event({ type: "message_end", message: { role: "toolResult", toolCallId: "s", toolName: "codemode", content: [{ type: "text", text: "fini" }], isError: false, nestedCalls: { calls: [{ id: "n0", name: "ls", status: "ok" }, { id: "n1", name: "read", status: "ok" }, { id: "n2", name: "grep", status: "unfinished" }, { id: "n3", name: "bash", status: "unfinished" }], complete: false } } });
		assert.deepEqual(nested(), [["Lecture", "Terminé"], ["Recherche", "Annulé"], ["Commande", "Annulé"]]);
		assert.ok(classed(script, "note").some((note) => note.textContent === "Appels incomplets : pi en a gardé 4, la page en montre 3 ; d’autres ont pu avoir lieu sans être notés."), JSON.stringify(classed(script, "note").map((note) => note.textContent)));
		// The script's output is its result.
		assert.deepEqual(classed(script, "out").at(-1)!.children.map((child) => child.textContent), ["Sortie du scriptfini"]);
	});
	it("shows the end of a running output, 64 KiB at most, and how many bytes before it it does not show, at several sizes", async () => {
		for (const [unit, bytes] of [["a", 1], ["é", 2], ["漢", 3], ["😀", 4]] as const) {
			for (const count of [Math.floor(TAIL_BYTES / bytes) - 1, Math.floor(TAIL_BYTES / bytes), Math.floor(TAIL_BYTES / bytes) + 1, 10 * Math.floor(TAIL_BYTES / bytes)]) {
				const p = await page();
				p.snapshot();
				p.event({ type: "tool_execution_update", toolCallId: "c", toolName: "bash", args: {}, partialResult: { content: [{ type: "text", text: `${"x".repeat(5)}${unit.repeat(count)}` }] } });
				await settled();
				const shown = classed(p.element("messages"), "output")[0].textContent;
				const total = 5 + bytes * count;
				assert.ok(Buffer.byteLength(shown) <= TAIL_BYTES && shown === `${"x".repeat(5)}${unit.repeat(count)}`.slice(-shown.length), `${unit} × ${count}`);
				assert.equal(classed(classed(p.element("messages"), "out")[0], "note")[0].textContent, total > TAIL_BYTES ? `Sortie en cours · ${grouped(total - Buffer.byteLength(shown))} ${plural(total - Buffer.byteLength(shown), "octet non affiché", "octets non affichés")} (début de la sortie).` : "Sortie en cours :", `${unit} × ${count}`);
				assert.ok(Buffer.byteLength(shown) > TAIL_BYTES - 4, `${unit} × ${count}: ${Buffer.byteLength(shown)}`);
			}
		}
	});
	it("draws the calls a snapshot says are running, with the end of the output the server holds", async () => {
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "bash", arguments: { command: "make" } }, { type: "toolCall", id: "c2", name: "read", arguments: { path: "x" } }] } }], {
			...NO_STATE, running: true, calls: [{ id: "c1", name: "bash", state: "running", tail: "sortie\x1b[2J", hidden: 1234 }, { id: "c2", name: "read", state: "started" }, { id: "c3", name: "grep", state: "running", tail: "trouvé", hidden: 0 }],
		});
		const cards = classed(p.element("messages"), "card");
		assert.deepEqual(cards.map((card) => [classed(card, "tool")[0].textContent, classed(card, "state")[0].textContent, classed(card, "output").map((pre) => pre.textContent)]), [
			["bash", "En cours", ["sortie\\x1b[2J"]], ["read", "En attente de décision", []], ["grep", "En cours", ["trouvé"]],
		]);
		assert.equal(classed(cards[0], "out")[0].children[0].textContent, "Sortie en cours · 1\u202f234 octets non affichés (début de la sortie).");
		// The card of a call no kept message holds is drawn on its own, its arguments said unknown.
		assert.deepEqual(classed(cards[2], "note").map((note) => note.textContent), ["Outil : grep", "Arguments non conservés par cette page.", "Sortie en cours :"]);
		// The thread's process ends: what did not end never will.
		p.event({ type: "child_exit", code: 1, signal: null });
		assert.deepEqual(cards.map((card) => classed(card, "state")[0].textContent), ["Interrompu", "Interrompu", "Interrompu"]);
		// The page holds what it shows of the state to its own bound too.
		p.snapshot([], [], { ...NO_STATE, calls: [{ id: "c", name: "bash", state: "running", tail: "a".repeat(TAIL_BYTES + 10), hidden: 5 }] });
		const [shown] = classed(p.element("messages"), "output").map((pre) => pre.textContent);
		assert.deepEqual([shown.length, classed(classed(p.element("messages"), "out")[0], "note")[0].textContent], [TAIL_BYTES, "Sortie en cours · 15 octets non affichés (début de la sortie)."]);
	});
	it("says how long a command has run and, silent for a minute, that it waits, how long it has been silent, from its own times and from those the server keeps", async () => {
		const p = await page();
		const now = Date.now();
		p.snapshot([], [], { ...NO_STATE, running: true, calls: [{ id: "w", name: "bash", state: "running", startedAt: now - 12 * 60_000, outputAt: now - 3 * 60_000 }, { id: "r", name: "bash", state: "running", startedAt: now - 72_000, outputAt: now - 1000, tail: "ok 41\n" }] });
		const cards = classed(p.element("messages"), "card");
		// The snapshot itself says which command waits, before time passes on the page.
		assert.deepEqual(cards.map((card) => classed(card, "state")[0].textContent), ["En attente", "En cours"]);
		const cards2 = await p.module("cards.js") as { tick(now?: number): void };
		cards2.tick(now);
		assert.deepEqual(cards.map((card) => [classed(card, "state")[0].textContent, classed(card, "meta")[0].textContent, classed(card, "peek")[0].textContent]), [
			["En attente", "12 min", "silencieuse depuis 3 min · aucune sortie"],
			["En cours", "1 min 12", "ok 41"],
		]);
		// An output that comes makes it run again.
		p.event({ type: "tool_execution_update", toolCallId: "w", toolName: "bash", args: {}, partialResult: { content: [{ type: "text", text: "exit status 0" }] } });
		await settled();
		assert.deepEqual([classed(cards[0], "state")[0].textContent, classed(cards[0], "peek")[0].textContent], ["En cours", "exit status 0"]);
	});
	it("opens and closes every card, every reasoning and every turn at once with Détails, and draws a later one as the button says", async () => {
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [{ type: "thinking", thinking: "pourquoi" }, { type: "toolCall", id: "c", name: "bash", arguments: {} }] } }]);
		const folds = () => tagged(p.element("messages"), "details").map((details) => details.hasAttribute("open"));
		// The turn is open; its reasoning and its card are folded.
		assert.deepEqual([folds(), p.element("details").getAttribute("aria-pressed")], [[true, false, false], "false"]);
		assert.deepEqual(classed(tagged(p.element("messages"), "summary")[1], "kind").map((kind) => kind.textContent), ["Réflexion"]);
		p.element("details").onclick!();
		await settled();
		assert.deepEqual([folds(), p.element("details").getAttribute("aria-pressed")], [[true, true, true], "true"]);
		// A later message, of a turn of its own, is drawn open as the button says.
		p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "thinking", thinking: "encore" }] } });
		assert.deepEqual(folds(), [true, true, true, true, true]);
		p.element("details").onclick!();
		await settled();
		assert.deepEqual([folds(), p.element("details").getAttribute("aria-pressed")], [[false, false, false, false, false], "false"]);
	});
	it("cuts a message at MESSAGE_LIMIT characters and says so, at several sizes, whatever its blocks", async () => {
		// A pair of surrogates is never cut in two.
		assert.deepEqual(headOf(`${"a".repeat(MESSAGE_LIMIT - 1)}😀b`), { text: "a".repeat(MESSAGE_LIMIT - 1), cut: true });
		for (const length of [MESSAGE_LIMIT - 1, MESSAGE_LIMIT, MESSAGE_LIMIT + 1, 3 * MESSAGE_LIMIT]) {
			for (const message of [{ role: "user", content: "a".repeat(length) }, { role: "assistant", content: [{ type: "text", text: "a".repeat(length - 10) }, { type: "thinking", thinking: "b".repeat(10) }, { type: "text", text: "c" }] }]) {
				const p = await page();
				p.snapshot([], [{ type: "message_end", message }]);
				const [article] = tagged(p.element("messages"), "article");
				// A reasoning's line says its first words, which its fold holds whole: what is counted is the fold.
				const drawn = article.textContent.replace(/^(Vous|AssistantCopier la réponse)|Réflexionb*terminée|Message coupé à 100\u202f000 caractères\.$/g, "");
				const whole = message.role === "user" ? length : length + 1;
				assert.equal(drawn.length, Math.min(whole, MESSAGE_LIMIT), `${message.role} ${length}`);
				assert.equal(article.textContent.endsWith("Message coupé à 100\u202f000 caractères."), whole > MESSAGE_LIMIT, `${message.role} ${length}`);
			}
		}
	});
	it("draws a long snapshot in slices, yielding between two, the records that come meanwhile after it, and stops for a snapshot drawn anew", async () => {
		const p = await page();
		const messages = (count: number, mark: string) => Array.from({ length: count }, (_, index) => ({ type: "message_end", message: { role: "user", content: `${mark}${index}` } }));
		p.snapshot([], messages(1000, "m"));
		// The first slice is drawn at once, the rest once the page has yielded.
		const first = p.element("messages").children.length;
		assert.ok(first > 0 && first < 1000, String(first));
		p.event({ type: "message_end", message: { role: "user", content: "live" } });
		await until(() => p.element("messages").children.length === 1001);
		assert.deepEqual(p.element("messages").children.map((article) => article.textContent.slice(4)), [...Array.from({ length: 1000 }, (_, index) => `m${index}`), "live"]);
		// A snapshot drawn anew stops the one being drawn: nothing of it is drawn after.
		p.snapshot([], messages(1000, "old"));
		p.snapshot([], messages(2, "new"));
		await new Promise((resolve) => setTimeout(resolve, 100));
		assert.deepEqual(p.element("messages").children.map((article) => article.textContent.slice(4)), ["new0", "new1"]);
	});
	it("says why a snapshot cannot be drawn, and draws the records that come after it", async () => {
		const p = await page();
		p.event({ type: "snapshot", dialogs: [], events: [{ type: "message_end", message: { role: "user", content: "avant" } }], state: NO_STATE, permissionCommand: "permissions", exited: false, active: { type: "assistant_preview" } });
		p.event({ type: "message_end", message: { role: "user", content: "après" } });
		await settled();
		assert.match(p.element("error").textContent, /reading .map./);
		assert.deepEqual(p.element("messages").children.map((article) => article.textContent), ["Vousavant", "Vousaprès"]);
	});
	it("stops drawing a snapshot once another thread is selected, or its thread is ended", async () => {
		const snapshot = (mark: string) => `${JSON.stringify({ type: "snapshot", dialogs: [], state: NO_STATE, permissionCommand: "permissions", exited: false, events: Array.from({ length: 1000 }, (_, index) => ({ type: "message_end", message: { role: "user", content: `${mark}${index}` } })) })}\n`;
		// Thread B sends no snapshot. Switching to it must clear A and stop all later slices.
		let opened = 0;
		const p = await page("#code", (url, body) => {
			if (url === "/api/key") return { status: 200, body: { key: "k" } };
			if (url === "/api/attention") return { status: 200, body: attentionOf([entry("a", "A"), entry("b", "B")]) };
			if (url === "/api/events") return { status: 200, body: (body as { thread: string }).thread === "a" ? snapshot(++opened === 1 ? "a" : "c") : "" };
			return { status: 200, body: {} };
		});
		await settled();
		const stays = async () => {
			const drawn = p.element("messages").children.length;
			await new Promise((resolve) => setTimeout(resolve, 100));
			assert.ok(drawn < 1000 && p.element("messages").children.length === drawn, `${drawn}, then ${p.element("messages").children.length}`);
		};
		p.threadRow(0).onclick!();
		await until(() => p.element("messages").children.length > 0);
		p.threadRow(1).onclick!();
		await until(() => p.element("messages").children.length === 0);
		await stays();
		p.threadRow(0).onclick!();
		await until(() => p.element("messages").textContent.includes("c0"));
		p.element("end").onclick!();
		await until(() => p.element("connection").textContent === "Fil terminé.");
		await stays();
	});
});

/** The page's style, its comments taken out. */
const STYLE = readFileSync(new URL("../gui/page/style.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
/** The block that holds the palette: the `:root` rule that declares tokens. */
const PALETTE = /:root \{([^}]*--[^}]*)\}/.exec(STYLE);
/** Each token of the palette with its two colours, as `light-dark(<light>, <dark>)` writes them; a token written otherwise has none. */
function paletteOf(block: string): Map<string, { light?: string; dark?: string; value: string }> {
	const tokens = new Map<string, { light?: string; dark?: string; value: string }>();
	for (const [, name, value] of block.matchAll(/(--[\w-]+)\s*:\s*([^;]*);/g)) {
		const both = /^light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)$/i.exec(value.trim());
		tokens.set(name, { light: both?.[1]?.toLowerCase(), dark: both?.[2]?.toLowerCase(), value: value.trim() });
	}
	return tokens;
}
/** The rules of the style outside the palette: each selector with its declarations, property and value. */
const RULES = [...STYLE.replace(PALETTE?.[0] ?? "", " ").matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
	selector: selector.trim(),
	declarations: body.split(";").filter((declaration) => declaration.includes(":")).map((declaration) => ({ property: declaration.slice(0, declaration.indexOf(":")).trim(), value: declaration.slice(declaration.indexOf(":") + 1).trim() })),
}));
/** WCAG 2's relative luminance of a colour written #rrggbb. */
function luminance(hex: string): number {
	const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
/** WCAG 2's contrast ratio of two colours, the lighter over the darker. */
function contrast(one: string, other: string): number {
	const [lighter, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a);
	return (lighter + 0.05) / (darker + 0.05);
}
/** The colours CSS names, and the system's: a word of a value that is one of them is a colour outside the palette. */
const NAMED_COLOURS = new Set(("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent "
	+ "canvas canvastext linktext visitedtext activetext buttonface buttontext buttonborder field fieldtext highlight highlighttext selecteditem selecteditemtext mark marktext graytext accentcolor accentcolortext").split(" "));
/**
 * The text tokens and the grounds they are read on: the page's, the side bar's, a card's, a raised
 * one (a button, a code, a question) and the quiet accent of a button pressed, current or hovered.
 * Each text token is read on each ground; the text of the main buttons is read on the accent.
 */
const TEXTS = ["--fg", "--fg-dim", "--accent", "--danger"];
const GROUNDS = ["--bg", "--bg-card", "--bg-raise", "--bg-side", "--accent-quiet"];
const READ_ON: [string, string][] = [...TEXTS.flatMap((text) => GROUNDS.map((ground): [string, string] => [text, ground])), ["--on-accent", "--accent"]];
/** The edge of a field, the one thing that shows it where its ground is the one around it, on each ground a field stands on (WCAG's 3:1 for what identifies a control). */
const EDGE_ON: [string, string][] = ["--bg", "--bg-card", "--bg-raise", "--bg-side"].map((ground) => ["--edge", ground]);

describe("the sepia identity of the page", () => {
	it("writes every colour once, in a token that holds its light and its dark colour, and none outside the palette", () => {
		assert.ok(PALETTE, "the style declares its palette in a :root rule");
		const palette = paletteOf(PALETTE[1]);
		assert.deepEqual([...palette.keys()].sort(), ["--accent", "--accent-quiet", "--bg", "--bg-card", "--bg-raise", "--bg-side", "--danger", "--edge", "--fg", "--fg-dim", "--line", "--line-soft", "--on-accent"]);
		for (const [name, { light, dark, value }] of palette) assert.ok(light !== undefined && dark !== undefined, `${name}: ${value} is no light-dark() of two colours`);
		// The system's scheme by default; the theme of the page's root holds one whatever the system asks.
		assert.match(PALETTE[1], /(^|;)\s*color-scheme: light dark;/);
		assert.deepEqual([...STYLE.matchAll(/([^{}]*)\{[^{}]*color-scheme:\s*([^;}]*)/g)].map(([, selector, scheme]) => `${selector.trim()} → ${scheme.trim()}`), [
			":root → light dark", 'html[data-theme="light"] → light', 'html[data-theme="dark"] → dark',
		]);
		assert.doesNotMatch(STYLE, /prefers-color-scheme/, "the tokens hold both schemes: no rule restates them");
		// Outside the palette, every value wears a token of it, and no colour of its own.
		const rules = STYLE.replace(PALETTE[0], " ");
		for (const [, token] of rules.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(palette.has(token), `${token} is no token of the palette`);
		const values = RULES.flatMap(({ declarations }) => declarations).map(({ value }) => value.replace(/var\(--[\w-]+\)/g, " "));
		assert.ok(values.length > 100, `${values.length} values read`);
		for (const value of values) {
			assert.doesNotMatch(value, /#[0-9a-f]{3,8}(?![\w-])|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\s*\(/i, value);
			for (const word of value.match(/[a-z][\w-]*/gi) ?? []) assert.ok(!NAMED_COLOURS.has(word.toLowerCase()), `${word} is a colour outside the palette, in ${value.trim()}`);
		}
	});
	it("draws text in a text token, on a ground of the tokens its contrast is held on, the edge of every field in its own token, and no text at an opacity but a disabled control's", () => {
		const tokensOf = (property: RegExp) => new Set(RULES.flatMap(({ declarations }) => declarations.filter((declaration) => property.test(declaration.property)).flatMap(({ value }) => [...value.matchAll(/var\((--[\w-]+)\)/g)].map(([, token]) => token))));
		assert.deepEqual([...tokensOf(/^color$/)].sort(), [...TEXTS, "--on-accent"].sort(), "the tokens text is drawn in");
		assert.deepEqual([...tokensOf(/^background(-color)?$/)].sort(), [...GROUNDS, "--accent"].sort(), "the tokens a ground is drawn in");
		// Every rule that gives a field its border gives it the edge.
		const fields = RULES.filter(({ selector, declarations }) => selector.split(",").some((part) => /^(textarea|input)$/.test(part.trim())) && declarations.some(({ property }) => property.startsWith("border")));
		assert.ok(fields.length > 0, "a rule draws the border of a field");
		for (const { selector, declarations } of fields) for (const { property, value } of declarations.filter(({ property }) => /^border(-color)?$/.test(property))) assert.match(value, /var\(--edge\)/, `${selector} { ${property}: ${value} }`);
		// An opacity below 1 fades a text into its ground: a disabled control alone is drawn so, which WCAG leaves out.
		for (const { selector, declarations } of RULES) for (const { value } of declarations.filter(({ property }) => property === "opacity")) {
			if (Number(value) >= 1) continue;
			assert.ok(selector.split(",").every((part) => /:disabled\b/.test(part)), `${selector} { opacity: ${value} }`);
		}
	});
	it("keeps the contrast WCAG asks of text (AA, 4.5:1) for each text token on each ground it is read on, and of a field's edge (3:1), in the light and the dark scheme", () => {
		const palette = paletteOf(PALETTE?.[1] ?? "");
		const below: string[] = [];
		for (const scheme of ["light", "dark"] as const) {
			for (const [pairs, least] of [[READ_ON, 4.5], [EDGE_ON, 3]] as const) {
				for (const [fore, ground] of pairs) {
					const [one, other] = [palette.get(fore)?.[scheme], palette.get(ground)?.[scheme]];
					assert.ok(one !== undefined && other !== undefined, `${scheme}: ${fore} on ${ground} are colours of the palette`);
					const ratio = contrast(one, other);
					if (ratio < least) below.push(`${scheme}: ${fore} ${one} on ${ground} ${other} is ${ratio.toFixed(2)}:1, under ${least}:1`);
				}
			}
		}
		assert.deepEqual(below, []);
		assert.equal(READ_ON.length, 21);
		// The measure is WCAG's: black on white is 21:1, a colour on itself 1:1, and the palette's own body text reads well past AA.
		assert.equal(contrast("#000000", "#ffffff").toFixed(2), "21.00");
		assert.equal(contrast("#777777", "#777777"), 1);
		assert.equal(contrast("#767676", "#ffffff").toFixed(2), "4.54");
	});
});

/** The theme the page's root holds, and which of Système, Clair and Sombre is pressed. */
const themeShown = (p: Awaited<ReturnType<typeof page>>) => [p.root.getAttribute("data-theme"), ["theme-system", "theme-light", "theme-dark"].filter((id) => p.element(id).getAttribute("aria-pressed") === "true")];
const THEME_BUTTON = { system: "theme-system", light: "theme-light", dark: "theme-dark" } as const;
/** The cookies of a jar, each `name=value`. */
const cookiesOf = (jar: Jar) => (typeof jar === "string" ? [] : jar.cookies.map(([name, value]) => `${name}=${value}`));
/** The texts a page wrote to `document.cookie`. */
const writtenTo = (jar: Jar) => (typeof jar === "string" ? [] : jar.written);
/** What the page writes to keep a theme: its one cookie, for every path of the host, a year, sent to the host's own pages alone. */
const KEEPS = (theme: string) => `sepia-theme=${theme}; Path=/; Max-Age=31536000; SameSite=Strict`;

describe("the theme of the page", () => {
	it("opens in the theme the browser kept for it, Système when it kept none, the button of that theme alone pressed", async () => {
		for (const [kept, theme] of [[undefined, "system"], ["system", "system"], ["light", "light"], ["dark", "dark"]] as const) {
			const jar = cookieJar([["autre", "x"], ...(kept === undefined ? [] : [["sepia-theme", kept] as [string, string]]), ["sepia-themes", "light"]]);
			const p = await page("", undefined, undefined, undefined, jar);
			assert.deepEqual(themeShown(p), [theme, [THEME_BUTTON[theme]]], String(kept));
			// Opening writes nothing: what is kept is what a click chose.
			assert.deepEqual(writtenTo(jar), []);
			assert.equal(p.element("error").textContent, "");
		}
	});
	it("draws the page in the theme a click chooses, its button alone pressed, keeps it a year for every port of the host, and a page opened later opens in it", async () => {
		const jar = cookieJar([["autre", "x"]]);
		const p = await page("", undefined, undefined, undefined, jar);
		for (const theme of ["dark", "light", "system", "dark"] as const) {
			p.element(THEME_BUTTON[theme]).onclick!();
			await settled();
			assert.deepEqual(themeShown(p), [theme, [THEME_BUTTON[theme]]], theme);
			assert.deepEqual(cookiesOf(jar), ["autre=x", `sepia-theme=${theme}`], theme);
			assert.equal(writtenTo(jar).at(-1), KEEPS(theme));
			assert.equal(p.element("error").textContent, "", theme);
		}
		assert.equal(writtenTo(jar).length, 4);
		// The theme needs no key: the page has none, and asked the server nothing.
		assert.deepEqual(p.seen, []);
		const later = await page("", undefined, undefined, undefined, jar);
		assert.deepEqual(themeShown(later), ["dark", ["theme-dark"]]);
	});
	it("reads as Système anything else kept under its name, or two values that differ, and leaves them there until a click chooses", async () => {
		const forgeries: [string, string][][] = [
			...["Sombre", "DARK", "light dark", "", "null", "__proto__", "constructor", "toString", "hasOwnProperty", '"dark"', "dark%00", "<style>", "light,color-scheme:dark", "dark=light"].map((value): [string, string][] => [["sepia-theme", value]]),
			[["sepia-theme", "dark"], ["sepia-theme", "light"]], [["sepia-theme", "light"], ["sepia-theme", "Sombre"]],
		];
		for (const cookies of forgeries) {
			const jar = cookieJar(cookies.map(([name, value]) => [name, value]));
			let p: Awaited<ReturnType<typeof page>> | undefined;
			await assert.doesNotReject(async () => { p = await page("", undefined, undefined, undefined, jar); }, `the page opens under ${JSON.stringify(cookies)}`);
			assert.deepEqual(themeShown(p!), ["system", ["theme-system"]], JSON.stringify(cookies));
			assert.deepEqual(cookiesOf(jar), cookies.map(([name, value]) => `${name}=${value}`), JSON.stringify(cookies));
		}
		// Two that agree are that theme.
		const p = await page("", undefined, undefined, undefined, cookieJar([["sepia-theme", "light"], ["autre", "x"], ["sepia-theme", "light"]]));
		assert.deepEqual(themeShown(p), ["light", ["theme-light"]]);
	});
	it("draws the page's root in one of the three themes alone, and keeps none other", async () => {
		const jar = cookieJar();
		const p = await page("", undefined, undefined, undefined, jar);
		const sets = p.sets.length;
		for (const forged of ["Sombre", "dark ", "", "light; Path=/x", "dark; Max-Age=0", undefined, null, 1, "__proto__", "toString"]) {
			assert.throws(() => p.dom.applyTheme(forged), /^Error: The page has no theme "/, String(forged));
			assert.throws(() => p.dom.keepTheme(forged), /^Error: The page has no theme "/, String(forged));
		}
		assert.equal(p.sets.length, sets, "no attribute was set");
		assert.deepEqual(writtenTo(jar), [], "no cookie was written");
		assert.deepEqual(p.dom.THEMES, ["system", "light", "dark"]);
		for (const theme of p.dom.THEMES) { p.dom.applyTheme(theme); assert.equal(p.root.getAttribute("data-theme"), theme); }
	});
	it("opens in Système and says so once when the browser refuses it its cookies, and draws in a theme chosen there all the same, saying it is not kept", async () => {
		let p: Awaited<ReturnType<typeof page>> | undefined;
		await assert.doesNotReject(async () => { p = await page("", undefined, undefined, undefined, "refused"); }, "a page whose browser refuses it its cookies still opens");
		assert.deepEqual(themeShown(p!), ["system", ["theme-system"]]);
		assert.equal(p!.element("error").textContent, "Le thème choisi n’a pas pu être lu, la page suit celui du système : The operation is insecure.");
		// Once: what the error line says since, of another cause, holds when the tab leaves the screen and comes back.
		const spent = await page("#spent", () => ({ status: 403, body: { error: "key.spent", params: {} } }), undefined, undefined, "refused");
		await settled();
		assert.match(spent.element("error").textContent, /^Cette adresse a déjà servi/);
		spent.shown(false); spent.shown(true);
		assert.equal(spent.element("error").textContent, "Cette adresse a déjà servi : ouvrez la dernière adresse à usage unique que le serveur a affichée.");
		// Nor does it come back on a line an action cleared.
		spent.element("details").onclick!();
		await settled();
		spent.shown(false); spent.shown(true);
		assert.equal(spent.element("error").textContent, "");
		assert.deepEqual(themeShown(spent), ["system", ["theme-system"]]);
		// The rest of the page runs: it says that it has no key.
		assert.match(p!.element("connection").textContent, NO_KEY);
		p!.element("theme-dark").onclick!();
		await settled();
		assert.deepEqual(themeShown(p!), ["dark", ["theme-dark"]]);
		assert.equal(p!.element("error").textContent, "Le thème s’applique à cette page, mais le navigateur ne le garde pas pour la prochaine : The operation is insecure.");
		// Its own choice holds on this tab when it comes back on screen: the browser keeps none to take instead.
		p!.shown(false); p!.shown(true);
		assert.deepEqual(themeShown(p!), ["dark", ["theme-dark"]]);
		// The tab switch says nothing of the theme: what the error line held since the click holds.
		assert.equal(p!.element("error").textContent, "Le thème s’applique à cette page, mais le navigateur ne le garde pas pour la prochaine : The operation is insecure.");
	});
	it("says a theme chosen is not kept when the browser keeps no cookie for the page, and opens in Système there", async () => {
		const p = await page("", undefined, undefined, undefined, "ignored");
		assert.deepEqual(themeShown(p), ["system", ["theme-system"]]);
		assert.equal(p.element("error").textContent, "");
		p.element("theme-light").onclick!();
		await settled();
		assert.deepEqual(themeShown(p), ["light", ["theme-light"]]);
		assert.equal(p.element("error").textContent, "Le thème s’applique à cette page, mais le navigateur ne le garde pas pour la prochaine.");
		// Its own choice holds on this tab when it comes back on screen: the browser keeps none to take instead.
		p.shown(false); p.shown(true);
		assert.deepEqual(themeShown(p), ["light", ["theme-light"]]);
	});
	it("takes, when its tab comes back on screen, the theme another tab of the browser chose meanwhile", async () => {
		const jar = cookieJar();
		const [one, other] = [await page("", undefined, undefined, undefined, jar), await page("", undefined, undefined, undefined, jar)];
		other.shown(false);
		one.element("theme-dark").onclick!();
		await settled();
		assert.deepEqual(themeShown(other), ["system", ["theme-system"]], "a tab is drawn again when it comes on screen");
		other.shown(true);
		assert.deepEqual(themeShown(other), ["dark", ["theme-dark"]]);
		other.element("theme-light").onclick!();
		await settled();
		one.shown(false); one.shown(true);
		assert.deepEqual(themeShown(one), ["light", ["theme-light"]]);
	});
	it("keeps theme and language choices in browser cookies dom.js alone reaches, which the server never reads, and lets the page draw nothing until theme.js ran", () => {
		for (const [route, file] of [...ROUTES].filter(([route]) => route.endsWith(".js"))) {
			const source = code(file);
			assert.doesNotMatch(source, /\b(localStorage|sessionStorage|indexedDB|cookieStore|caches|openDatabase)\b/, route);
			if (route !== "/dom.js") assert.doesNotMatch(source, /\bcookie\b/i, `${route} reaches the cookies`);
		}
		assert.deepEqual([...code(ROUTES.get("/dom.js")!).matchAll(/document\.cookie\b(\s*=(?!=))?/g)].map(([, written]) => (written ? "write" : "read")), ["read", "write"]);
		assert.match(code(ROUTES.get("/dom.js")!), /const THEME_COOKIE = "sepia-theme";/);
		assert.match(code(ROUTES.get("/dom.js")!), /const LANGUAGE_COOKIE = "sepia-language";/);
		for (const file of readdirSync(new URL("../gui/", import.meta.url)).filter((name) => name.endsWith(".ts"))) {
			let source = readFileSync(new URL(`../gui/${file}`, import.meta.url), "utf8");
			if (file === "provider-import.ts") {
				// Classifying an imported field called cookie as secret never reads a request cookie.
				const secretFieldPattern = "/(?:key|token|secret|password|authorization|cookie|headers)/i";
				assert.equal(source.split(secretFieldPattern).length - 1, 1, "one exact secret-field classifier");
				source = source.replace(secretFieldPattern, "/SECRET_FIELD/i");
			}
			assert.doesNotMatch(source, /cookie/i, `gui/${file}`);
		}
		const html = readFileSync(ROUTES.get("/")!, "utf8");
		assert.deepEqual([...html.matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag), ['<script type="module" blocking="render" src="/theme.js">', '<script type="module" src="/app.js">']);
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
	it("draws an answer's text as Markdown, a reasoning folded and a tool call as its card, marked as a command, in the order of the message", async () => {
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "je *lance*" }, { type: "toolCall", id: "c", name: "bash", arguments: { command: "echo a > b" } }, { type: "thinking", thinking: "pourquoi" }] } }]);
		// The message stands in its turn's group, whose head says what the turn holds.
		const [group] = p.element("messages").children;
		assert.deepEqual([group.localName, group.className, tagged(group, "summary")[0].textContent], ["details", "group", "Tour fini · 2 activités · 1 commande · 1 réflexion"]);
		const [article] = tagged(group, "article");
		const blocks = article.children.slice(1);
		assert.deepEqual(blocks.map((block) => [block.localName, block.className]), [["p", ""], ["div", "ledger"]]);
		assert.equal(blocks[0].textContent, "je lance");
		// The call and the reasoning are lines of one ledger, in the order of the message.
		const [call, thought] = blocks[1].children;
		assert.deepEqual([call.className, classed(call, "kind")[0].textContent, classed(call, "key")[0].textContent], ["card planned", "Commande", "$ echo a > b"]);
		assert.deepEqual([thought.className, classed(thought, "kind")[0].textContent, classed(thought, "key")[0].textContent, classed(thought, "thought-body")[0].textContent], ["card thought", "Réflexion", "pourquoi", "pourquoi"]);
		// What the model wrote of a call is a command: its line, its name and its arguments are drawn in the order of their text.
		assert.deepEqual(within(call).filter((element) => element.className.split(" ").includes("literal")).map((element) => element.localName), ["span", "span", "pre", "p"]);
	});
	it("says what a record too long for it was, and that a question too long was refused", async () => {
		const p = await page();
		p.snapshot([], [{ type: "record_skipped", recordType: "message_end", length: 4194305 }, { type: "record_skipped", recordType: "extension_ui_request", length: 5000000, refused: true }]);
		assert.deepEqual(p.element("messages").children.map((child) => child.textContent), [
			"InformationPi a écrit un enregistrement trop long pour cette page (4\u202f194\u202f305 caractères) : il n’est pas affiché.",
			"InformationPi a posé une question trop longue pour cette page (5\u202f000\u202f000 caractères) : elle a été refusée.",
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
	it("shows a status and a widget without their colours, and every other control as text: the mode in the row, the task list in its panel, the others among the statuses", async () => {
		const p = await page();
		p.snapshot([], [
			{ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-mode-id", statusText: "\x1b[39m\x1b[2mdefault\x1b[22;39m" },
			{ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-todo", widgetLines: ["\x1b[38;5;5m☐ écrire\x1b[39m", "\x1b[38:2::255:0:0mfait\x1b[m\x1b[2J\x1b]8;;https://evil\x07lien\x1b[31"] },
			{ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-classifier", statusText: "\x1b[2mclassification…\x1b[22m" },
			{ type: "extension_ui_request", method: "setWidget", widgetKey: "other", widgetLines: ["\x1b[31mrouge\x1b[39m\x1b[2J"] },
			{ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "\x1b[31mrouge\x1b[39m" }] } },
		]);
		assert.equal(p.element("permissions").textContent, "Mode : demander");
		await settled();
		assert.deepEqual(tasksOf(p), [["todo", "écrire"], ["todo", "fait\\x1b[2J\\x1b]8;;https://evil\\x07lien\\x1b[31"]]);
		assert.deepEqual(p.element("status").children.map((child) => child.textContent), ["classification…", "rouge\\x1b[2J"]);
		// What a model writes keeps every sequence visible.
		assert.ok(p.element("messages").textContent.includes("\\x1b[31mrouge\\x1b[39m"));
	});
	it("draws the statuses and widgets of a snapshot from the thread's state, without their colours, whatever records it keeps", async () => {
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: "réponse" } }], { ...NO_STATE, statuses: [{ key: "sepia-mode-id", text: "\x1b[2mdefault\x1b[22m" }, { key: "sepia-classifier", text: "classification…" }], widgets: [{ key: "sepia-todo", lines: ["\x1b[38;5;5m☐ écrire\x1b[39m", "☑ lire\x1b[2J"] }] });
		await settled();
		assert.deepEqual([p.element("permissions").textContent, tasksOf(p), p.element("status").children.map((child) => child.textContent)], ["Mode : demander", [["todo", "écrire"], ["done", "lire\\x1b[2J"]], ["classification…"]]);
		// A record that comes after sets its key in place, or takes it away.
		p.event({ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-mode-id", statusText: "auto" });
		p.event({ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-todo" });
		p.event({ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-classifier" });
		await settled();
		// Keep failure diagnostics scalar: DOM children retain the rest of the fixture.
		assert.deepEqual([p.element("permissions").textContent, p.element("todo").hidden, p.element("todo").children.length, p.element("status").children.length], ["Mode : ⏵⏵ auto", true, 0, 0]);
		// The mode is said by its name alone: a label, or a name the page does not know, is an unknown mode.
		for (const [given, shown] of [["acceptEdits", "⏵⏵ éditions acceptées"], ["bypass", "⏵⏵ sans contrôle"], ["⏵⏵ auto", "inconnu"], ["demander", "inconnu"], ["toString", "inconnu"], ["__proto__", "inconnu"], ["", "inconnu"]]) {
			p.event({ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-mode-id", statusText: given });
			assert.equal(p.element("permissions").textContent, `Mode : ${shown}`, given);
		}
		// A snapshot draws its state in place of what was drawn.
		p.snapshot([], [], { ...NO_STATE, statuses: [{ key: "sepia-classifier", text: "x" }] });
		assert.deepEqual([p.element("permissions").textContent, p.element("status").children.map((child) => child.textContent)], ["Mode : inconnu", ["x"]]);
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

/** What the line under the composer says of its keys (composer.js), out of a run and during one. */
const KEYS_IDLE = "Entrée : envoyer · Maj+Entrée : nouvelle ligne · ↑ : dernier message envoyé · @ : un chemin déjà vu";
const KEYS_RUNNING = "Entrée : orienter · Alt+Entrée : mettre en file · Échap : interrompre";
const QUESTION_WAITS = "Une question attend votre réponse : Échap n’interrompt pas l’exécution. Répondez-y, ou utilisez « Interrompre », qui l’annule.";
/** The characters of base64 one image takes at most (images.js), the longest side it is drawn at, and the sizes it is tried at. */
const IMAGE_BASE64 = IMAGES_BASE64 / MAX_IMAGES;
const MAX_SIDE = 2000;
const SIZES = 10;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

type Key = { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; isComposing: boolean; keyCode: number; prevented: boolean; preventDefault(): void };
/** A key pressed in the composer, with the modifiers given. */
function press(p: Awaited<ReturnType<typeof page>>, name: string, modifiers: Partial<Key> = {}): Key {
	const event: Key = { key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false, keyCode: 0, prevented: false, preventDefault() { event.prevented = true; }, ...modifiers };
	p.element("message").onkeydown!(event);
	return event;
}
type Transfer = { dataTransfer: { types: string[]; files: unknown[]; dropEffect: string; getData(type: string): string }; prevented: boolean; stopped: boolean; preventDefault(): void; stopPropagation(): void };
/** A drag event that carries `files`, or a text alone, or addresses alone (`uris`, the text of a text/uri-list). */
function dragged(files: unknown[] | "text" | "address", uris = "https://example.com/\r\n"): Transfer {
	// WebKitGTK gives a file of the system's file manager by its address alone, as a link is given.
	const types = files === "text" ? ["text/plain"] : files === "address" ? ["text/uri-list", "text/html"] : ["Files"];
	const event: Transfer = { dataTransfer: { types, files: typeof files === "string" ? [] : files, dropEffect: "", getData: (type) => (files === "address" && type === "text/uri-list" ? uris : "") }, prevented: false, stopped: false, preventDefault() { event.prevented = true; }, stopPropagation() { event.stopped = true; } };
	return event;
}
/** A paste of `files` on the composer: whether the page took it from the browser. */
function paste(p: Awaited<ReturnType<typeof page>>, files: unknown[]): boolean {
	let prevented = false;
	p.element("composer").onpaste!({ clipboardData: { files }, preventDefault() { prevented = true; } });
	return prevented;
}
const imageFile = (name: string, width: number, height: number, fields: Partial<ImageFile> = {}): ImageFile => ({ name, type: "image/png", size: 1000, width, height, ...fields });

/**
 * A page that has selected thread "t" of two, whose stream sends a snapshot of `state`, and
 * whose commands `command` answers. `encode` gives the bytes a canvas encodes to.
 */
async function composing(state: unknown = NO_STATE, command: (body: { command: Record<string, unknown> }) => { status: number; body: unknown } = () => ({ status: 200, body: { data: {} } }), encode?: Encode, preferences?: object) {
	const p = await page("#code", (url, body) => {
		if (url === "/api/harness") return { status: 200, body: { values: preferences } };
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") return { status: 200, body: attentionOf([entry("t", "Fil 1"), entry("u", "Fil 2")]) };
		if (url === "/api/events") return { status: 200, body: `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state, permissionCommand: "permissions", exited: false })}\n` };
		if (url === "/api/command") return command(body as { command: Record<string, unknown> });
		return { status: 200, body: {} };
	}, encode);
	await settled();
	p.threadRow(0).onclick!();
	// The page opened on a new session's draft, whose field takes input: the thread's must.
	await until(() => p.element("message").disabled === false && p.threadRow(0).getAttribute("aria-current") === "true");
	// The draft's field took the focus as the page opened: what a test of the thread sees of the focus comes after.
	p.focused.splice(0);
	return p;
}
/** The commands the page sent, in order. */
/** The commands the page sent, but the name it gave each send (`send`), a new one each time. */
const commands = (p: Awaited<ReturnType<typeof page>>) => p.seen.flatMap((step) => { if (step.fetch?.url !== "/api/command") return []; const { send: _send, ...command } = JSON.parse(JSON.stringify(step.fetch.body)); return [command]; });
const answers = (p: Awaited<ReturnType<typeof page>>) => p.seen.filter((step) => step.fetch?.url === "/api/answer");
/** The canvases of the composer, by the size they are drawn at. */
const canvases = (p: Awaited<ReturnType<typeof page>>) => tagged(p.element("images"), "canvas").map((canvas) => [Number(canvas.attributes.get("width")), Number(canvas.attributes.get("height"))]);
const ready = (p: Awaited<ReturnType<typeof page>>, count: number) => until(() => canvases(p).length === count && !p.element("images").textContent.includes("Préparation"));

describe("the composer of the page", () => {
	it("sends a plain prompt out of a run and, during one, a message for after the current turn with Enter and for the end of the run with Alt+Enter, as the Send button sends", async () => {
		const p = await composing();
		const sent: [string, Partial<Key>][] = [];
		const send = async (text: string, modifiers: Partial<Key> = {}) => {
			p.element("message").value = text;
			assert.equal(press(p, "Enter", modifiers).prevented, true, text);
			sent.push([text, modifiers]);
			await until(() => p.element("message").value === "");
		};
		assert.equal(p.element("keys").textContent, KEYS_IDLE);
		await send("un");
		await send("un bis", { altKey: true });
		// A new line, an input method's Enter and another modifier send nothing, and leave the key to the browser.
		p.element("message").value = "brouillon";
		for (const modifiers of [{ shiftKey: true }, { shiftKey: true, altKey: true }, { ctrlKey: true }, { metaKey: true }, { isComposing: true }, { keyCode: 229 }]) assert.equal(press(p, "Enter", modifiers).prevented, false, JSON.stringify(modifiers));
		await settled();
		assert.equal(commands(p).length, 2);
		p.event({ type: "agent_start" });
		assert.equal(p.element("keys").textContent, KEYS_RUNNING);
		await send("deux");
		await send("trois", { altKey: true });
		p.element("message").value = "quatre";
		p.element("composer").onsubmit!({ preventDefault() {} });
		await until(() => p.element("message").value === "");
		p.event({ type: "agent_settled", aborted: false });
		assert.equal(p.element("keys").textContent, KEYS_IDLE);
		await send("cinq", { altKey: true });
		// A snapshot says whether a run goes, and so does the end of the thread's process.
		p.snapshot([], [], { ...NO_STATE, running: true });
		await send("six");
		p.event({ type: "child_exit", code: 0, signal: null });
		assert.equal(p.element("keys").textContent, KEYS_IDLE);
		p.snapshot();
		await send("sept");
		assert.deepEqual(commands(p), [
			{ thread: "t", command: { type: "prompt", message: "un" } },
			{ thread: "t", command: { type: "prompt", message: "un bis" } },
			{ thread: "t", command: { type: "prompt", message: "deux", streamingBehavior: "steer" } },
			{ thread: "t", command: { type: "prompt", message: "trois", streamingBehavior: "followUp" } },
			{ thread: "t", command: { type: "prompt", message: "quatre", streamingBehavior: "steer" } },
			{ thread: "t", command: { type: "prompt", message: "cinq" } },
			{ thread: "t", command: { type: "prompt", message: "six", streamingBehavior: "steer" } },
			{ thread: "t", command: { type: "prompt", message: "sept" } },
		]);
	});
	it("interrupts with Escape, but not while a question waits, which no key of the composer answers and which takes no focus", async () => {
		const p = await composing({ ...NO_STATE, running: true });
		assert.equal(press(p, "Escape").prevented, true);
		await settled();
		assert.deepEqual(commands(p), [{ thread: "t", command: { type: "abort" } }]);
		for (const [index, method] of ["confirm", "select", "input", "editor"].entries()) {
			p.event({ type: "dialogs", dialogs: [{ id: `q${index}`, method, title: "Autoriser ?", options: ["Oui", "Non"] }] });
			press(p, "Escape");
			await settled();
			assert.equal(p.element("error").textContent, QUESTION_WAITS, method);
			// Enter sends the composer's message, which pi queues: the question is not answered.
			p.element("message").value = `pendant ${method}`;
			assert.equal(press(p, "Enter").prevented, true);
			await until(() => p.element("message").value === "");
		}
		assert.deepEqual(commands(p).slice(1).map(({ command }) => [command.type, command.message, command.streamingBehavior]), ["confirm", "select", "input", "editor"].map((method) => ["prompt", `pendant ${method}`, "steer"]));
		assert.deepEqual(answers(p), []);
		assert.deepEqual(p.focused, [], "a question took the focus");
		// A click answers; once no question waits, Escape interrupts again.
		p.element("question").children.flatMap(within).find((element) => element.textContent === "Annuler")!.onclick!();
		await until(() => answers(p).length === 1);
		p.event({ type: "dialogs", dialogs: [] });
		press(p, "Escape");
		await until(() => commands(p).length === 6);
		assert.deepEqual(commands(p).at(-1), { thread: "t", command: { type: "abort" } });
	});
	it("gives back the last text sent to the thread with Up on an empty composer, and leaves a draft, another thread and a refused text as they are", async () => {
		const p = await composing(NO_STATE, ({ command }) => (command.message === "refusé" ? { status: 400, body: { error: "prompt.invalid", params: {} } } : { status: 200, body: { data: {} } }));
		assert.equal(press(p, "ArrowUp").prevented, false);
		assert.equal(p.element("message").value, "");
		for (const text of ["premier", "second"]) {
			p.element("message").value = text;
			press(p, "Enter");
			await until(() => p.element("message").value === "");
		}
		p.element("message").value = "refusé";
		press(p, "Enter");
		await until(() => p.element("error").textContent === "Message invalide ou trop long.");
		p.element("message").value = "";
		assert.equal(press(p, "ArrowUp").prevented, true);
		assert.equal(p.element("message").value, "second");
		// A draft stays as it is, and a modifier leaves the key to the browser.
		p.element("message").value = "brouillon";
		assert.equal(press(p, "ArrowUp").prevented, false);
		assert.equal(p.element("message").value, "brouillon");
		p.element("message").oninput!();
		p.element("message").value = "";
		for (const modifiers of [{ shiftKey: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }]) assert.equal(press(p, "ArrowUp", modifiers).prevented, false);
		assert.equal(p.element("message").value, "");
		// Each thread has its own: the other one has sent nothing, and its draft is kept apart.
		p.element("message").value = "brouillon";
		p.element("message").oninput!();
		p.threadRow(1).onclick!();
		await until(() => p.element("message").disabled === false);
		assert.equal(p.element("message").value, "");
		assert.equal(press(p, "ArrowUp").prevented, false);
		p.threadRow(0).onclick!();
		await until(() => p.element("message").disabled === false);
		assert.equal(p.element("message").value, "brouillon");
		p.element("message").value = "";
		press(p, "ArrowUp");
		assert.equal(p.element("message").value, "second");
	});
	it("draws pi's queue from its queue_update and from a snapshot, read only, at several sizes, saying that Interrupt does not take it away", async () => {
		const p = await page();
		p.snapshot();
		assert.equal(p.element("queue").hidden, true);
		const dangerous = '<b>x</b>\x1b[2J\u202e';
		p.event({ type: "queue_update", steering: [`pilote ${dangerous}`], followUp: ["ensuite"] });
		const items = () => tagged(p.element("queue"), "li").map((item) => item.textContent);
		const notes = () => classed(p.element("queue"), "note").map((note) => note.textContent);
		assert.equal(p.element("queue").hidden, false);
		assert.deepEqual(items(), [`pilote ${text.visibleText(dangerous)} · part après le tour en cours`, "ensuite · part à la fin de l’exécution"]);
		// One folded line says how many wait, the first of them, and that the next waits behind.
		assert.equal(tagged(p.element("queue"), "summary")[0].textContent, `File d’attente · 2« pilote ${text.visibleText(dangerous)}… » · la suivante attend derrière`);
		assert.deepEqual(notes(), ["Pi remet ces messages au modèle de lui-même ; cette page ne les retire pas. « Interrompre » arrête l’exécution sans les retirer : ils partent avec l’exécution suivante."]);
		assert.deepEqual(tagged(p.element("queue"), "button"), [], "the queue is read only");
		// A page that joins later draws the queue the thread's state holds.
		p.snapshot([], [], { ...NO_STATE, queue: { steering: [], followUp: ["plus tard"], hidden: 3 } });
		assert.deepEqual([items(), notes()[0]], [["plus tard · part à la fin de l’exécution"], "3 autres messages en attente, non affichés."]);
		p.event({ type: "queue_update", steering: [], followUp: [] });
		assert.equal(p.element("queue").hidden, true);
		for (const count of [QUEUE_TEXTS, QUEUE_TEXTS + 1, 100 * QUEUE_TEXTS]) {
			for (const length of [QUEUE_TEXT, QUEUE_TEXT + 1, 50 * QUEUE_TEXT]) {
				p.event({ type: "queue_update", steering: Array.from({ length: count }, () => "s".repeat(length)), followUp: Array.from({ length: count }, () => "f".repeat(length)) });
				const drawn = items();
				assert.equal(drawn.length, 2 * QUEUE_TEXTS, `${count} × ${length}`);
				assert.ok(drawn.every((item) => item.length <= " · part à la fin de l’exécution".length + QUEUE_TEXT + 1), `${count} × ${length}`);
				assert.equal(notes().length, count > QUEUE_TEXTS ? 2 : 1, `${count} × ${length}`);
			}
		}
		// The queue goes with the thread's process.
		p.event({ type: "child_exit", code: 0, signal: null });
		assert.equal(p.element("queue").hidden, true);
	});
	it("makes each pasted image a canvas MAX_SIDE pixels long at most, PNG when that fits its share of a message and JPEG otherwise, at several sizes, and sends at most MAX_IMAGES with the message", async () => {
		const p = await composing();
		const files = [imageFile("petit.png", 100, 80), imageFile("photo.jpg", 1000, 800, { type: "image/jpeg" }), imageFile("grand.png", 4000, 3000), imageFile("long.webp", 20_000, 100, { type: "image/webp" })];
		assert.equal(paste(p, files), true);
		// The images being made take their room: a fifth is refused at once.
		assert.equal(paste(p, [imageFile("cinquième.png", 10, 10)]), true);
		assert.equal(p.element("error").textContent, `Un message porte ${MAX_IMAGES} images au plus : 1 non ajoutée.`);
		// A message does not leave while an image is being made.
		p.element("message").value = "tôt";
		press(p, "Enter");
		await until(() => p.element("error").textContent !== "");
		assert.equal(p.element("error").textContent, "Une image est en préparation : envoyez une fois son aperçu affiché.");
		await ready(p, 4);
		assert.deepEqual(commands(p), []);
		// Each at its size or MAX_SIDE on its longer side, its sides in proportion.
		assert.deepEqual(canvases(p), [[100, 80], [1000, 800], [2000, 1500], [2000, 10]]);
		// The large one did not fit as PNG, nor as JPEG at 0.9 (encode: a PNG of a byte a pixel, a JPEG of a quarter at full quality).
		assert.deepEqual(p.encoded.filter(({ width, height }) => width === 2000 && height === 1500).map(({ type, quality }) => [type, quality]), [["image/png", undefined], ["image/jpeg", 0.9], ["image/jpeg", 0.75]]);
		// No room for a fifth: it is said, and the four stay.
		assert.equal(paste(p, [imageFile("cinquième.png", 10, 10)]), true);
		await until(() => p.element("error").textContent !== "");
		assert.equal(p.element("error").textContent, `Un message porte ${MAX_IMAGES} images au plus : 1 non ajoutée.`);
		p.element("message").value = "regarde";
		press(p, "Enter");
		await until(() => commands(p).length === 1);
		assert.equal(p.element("error").textContent, "");
		const [{ command }] = commands(p);
		assert.equal(command.message, "regarde");
		const images = command.images as { type: string; data: string; mimeType: string }[];
		assert.deepEqual(images.map(({ type, mimeType }) => [type, mimeType]), [["image", "image/png"], ["image", "image/jpeg"], ["image", "image/jpeg"], ["image", "image/png"]]);
		for (const image of images) {
			assert.ok(image.data.length <= IMAGE_BASE64, `${image.data.length} characters`);
			assert.match(image.data, /^[A-Za-z0-9+/]*={0,2}$/);
			const bytes = Buffer.from(image.data, "base64");
			assert.deepEqual([...bytes.subarray(0, (image.mimeType === "image/png" ? PNG : JPEG).length)], image.mimeType === "image/png" ? PNG : JPEG);
		}
		assert.ok(images.reduce((total, image) => total + image.data.length, 0) <= IMAGES_BASE64);
		// The images sent leave the composer with its text.
		await until(() => canvases(p).length === 0 && p.element("message").value === "");
		// Every element made and attribute set is of the page's table: a canvas takes its size alone.
		for (const tag of p.made) assert.ok(Object.hasOwn(p.dom.TAGS, tag), `made ${tag}`);
		for (const set of p.sets) assert.ok(ofTheTable(p, set), `set ${set.name} on ${set.tag}`);
		assert.deepEqual([...new Set(p.sets.filter(({ tag }) => tag === "canvas").map(({ name }) => name))].sort(), ["height", "width"]);
	});
	it("shrinks an image until it fits, at SIZES sizes at most, and refuses one that does not, one the browser cannot read and a file past 50 MiB, saying why", async () => {
		// A noisy image: PNG four bytes a pixel, JPEG a byte at full quality.
		const noisy: Encode = (width, height, type, quality) => (type === "image/png" ? 4 * width * height : Math.ceil(width * height * (quality ?? 0.92)));
		const p = await composing(NO_STATE, undefined, noisy);
		paste(p, [imageFile("bruit.png", 3000, 2000)]);
		await ready(p, 1);
		// 2000 × 1333 in PNG, then in JPEG at 0.9 and 0.75; then 0.7 times as long, twice, in JPEG at 0.75.
		assert.deepEqual(p.encoded.map(({ width, height, type, quality }) => [width, height, type, quality]), [[2000, 1333, "image/png", undefined], [2000, 1333, "image/jpeg", 0.9], [2000, 1333, "image/jpeg", 0.75], [1400, 933, "image/jpeg", 0.75], [980, 653, "image/jpeg", 0.75]]);
		assert.deepEqual(canvases(p), [[980, 653]]);
		// One that fits at no size is refused once SIZES sizes are tried.
		const never = await composing(NO_STATE, undefined, () => IMAGE_BASE64);
		paste(never, [imageFile("énorme.png", 3000, 3000)]);
		await until(() => never.element("error").textContent !== "");
		assert.equal(never.element("error").textContent, "Image refusée : même réduite, elle reste trop lourde pour un message.");
		assert.equal(never.encoded.length, 3 + SIZES - 1);
		assert.ok(never.encoded.every(({ width, height }) => width <= MAX_SIDE && height <= MAX_SIDE));
		assert.deepEqual(canvases(never), []);
		for (const [file, why] of [
			[imageFile("illisible.png", 10, 10, { unreadable: true }), "Image refusée : le navigateur ne sait pas la lire."],
			[imageFile("lourde.png", 10, 10, { size: 50 * 1024 * 1024 + 1 }), "Image refusée : elle dépasse 50 Mio."],
		] as const) {
			const q = await composing();
			paste(q, [file, imageFile("bonne.png", 10, 10)]);
			await ready(q, 1);
			await until(() => q.element("error").textContent !== "");
			assert.equal(q.element("error").textContent, why, file.name);
			assert.ok(q.encoded.every(({ width }) => width === 10), file.name);
		}
		// A file that is no image is not taken, and a paste of no image is the browser's.
		const r = await composing();
		assert.equal(paste(r, [{ name: "notes.txt", type: "text/plain", size: 10 }]), false);
		assert.equal(paste(r, []), false);
		r.element("composer").ondrop!(dragged([{ name: "notes.txt", type: "text/plain", size: 10 }, imageFile("vue.png", 30, 20)]));
		await ready(r, 1);
		await until(() => r.element("error").textContent !== "");
		assert.equal(r.element("error").textContent, "1 fichier ignoré : seules les images s’ajoutent à un message.");
		// An image does not leave without a text, nor before it is ready.
		press(r, "Enter");
		await settled();
		assert.equal(r.element("error").textContent, "Écrivez un texte avec l’image : un message ne part pas sans texte.");
		assert.deepEqual(commands(r), []);
	});
	it("takes the files dropped on the composer, and refuses a file dragged or dropped anywhere else, which would open in place of the page", async () => {
		const p = await composing();
		// WebKit answers each step of a drag with the event it fires there, dragenter where the
		// pointer reaches another element and dragover where it stays: each is refused.
		for (const name of ["dragenter", "dragover", "drop"]) {
			const files = dragged([imageFile("ailleurs.png", 10, 10)]);
			p.window(name, files);
			assert.equal(files.prevented, true, name);
			// A text dragged elsewhere is the browser's.
			const words = dragged("text");
			p.window(name, words);
			assert.equal(words.prevented, false, name);
		}
		for (const name of ["dragenter", "dragover"]) {
			const over = dragged([imageFile("ailleurs.png", 10, 10)]);
			p.window(name, over);
			assert.equal(over.dataTransfer.dropEffect, "none", name);
		}
		// An address dragged anywhere else (a link, or a file of the file manager in the desktop
		// application's window) is refused too: dropped, the frame would leave the page for it.
		for (const name of ["dragenter", "dragover", "drop"]) {
			const address = dragged("address");
			p.window(name, address);
			assert.equal(address.prevented, true, `an address ${name === "drop" ? "dropped" : `dragged (${name})`} outside the composer is refused`);
		}
		for (const name of ["dragenter", "dragover"]) {
			const addressOver = dragged("address");
			p.window(name, addressOver);
			assert.equal(addressOver.dataTransfer.dropEffect, "none", name);
		}
		// A file dragged into the composer, as over it, may be dropped there.
		for (const name of ["ondragenter", "ondragover"] as const) {
			const onComposer = dragged([imageFile("ici.png", 10, 10)]);
			p.element("composer")[name]!(onComposer);
			assert.deepEqual([onComposer.prevented, onComposer.stopped, onComposer.dataTransfer.dropEffect], [true, true, "copy"], name);
		}
		const words = dragged("text");
		p.element("composer").ondragover!(words);
		p.element("composer").ondrop!(words);
		assert.equal(words.prevented, false);
		// Addresses alone may be dropped on the composer, which refuses them and says why: a file the
		// window is given by its address (a file of the file manager in WebKitGTK), or a link.
		for (const name of ["ondragenter", "ondragover"] as const) {
			const address = dragged("address");
			p.element("composer")[name]!(address);
			assert.deepEqual([address.prevented, address.stopped, address.dataTransfer.dropEffect], [true, true, "copy"], name);
		}
		const { DROPPED_ADDRESS } = await p.module("composer.js") as { DROPPED_ADDRESS: { file: string; link: string } };
		// WebKitGTK hides the address of a file from the page: nothing readable is a file too.
		for (const [uris, said] of [
			["", DROPPED_ADDRESS.file],
			["# rien d’autre", DROPPED_ADDRESS.file],
			["file:///home/u/vue.png\r\n", DROPPED_ADDRESS.file],
			["# un commentaire\r\nhttps://example.com/\r\nFILE:///home/u/autre.png", DROPPED_ADDRESS.file],
			["https://example.com/vue.png", DROPPED_ADDRESS.link],
			["# un commentaire\r\nhttps://example.com/a\r\nhttp://example.com/b\r\n", DROPPED_ADDRESS.link],
		] as const) {
			const address = dragged("address", uris);
			p.element("error").textContent = "";
			p.element("composer").ondrop!(address);
			assert.deepEqual([address.prevented, address.stopped, p.element("error").textContent], [true, true, said], uris);
		}
		assert.deepEqual(canvases(p), []);
		p.element("error").textContent = "";
		const dropped = dragged([imageFile("ici.png", 10, 10)]);
		p.element("composer").ondrop!(dropped);
		assert.equal(dropped.prevented, true);
		await ready(p, 1);
		assert.deepEqual(canvases(p), [[10, 10]]);
		// An image is taken out of the message by its button.
		tagged(p.element("images"), "button")[0].onclick!();
		await until(() => canvases(p).length === 0);
	});
});

/** The bounds of the paths the composer offers after an @ (mentions.js). */
const MAX_PATHS = 500;
const MAX_SHOWN = 12;
const MAX_PATH = 4096;
/** What the list of paths says (mentions.js). */
const PATH_KEYS = "Chemins déjà vus dans ce fil · ↑ ↓ : choisir · Entrée : insérer, ou envoyer tel quel · Tab : insérer · Échap : fermer";
const NO_PATH_SEEN = "Aucun chemin vu dans ce fil : @ propose les chemins que ses appels d’outils ont nommés et ceux que vous avez déjà mentionnés.";
const CLOSE_KEYS = "Échap : fermer · Entrée : envoyer";
const notOffered = (count: number) => `${count} ${plural(count, "nom vu non proposé : la page ne l’écrirait pas tel qu’il est", "noms vus non proposés : la page ne les écrirait pas tels qu’ils sont")} (caractère invisible, de contrôle, non attribué ou incomplet, nom trop long, guillemet en tête, ou guillemet dans un nom écrit entre guillemets).`;
/** A call pi starts, which names `path`. */
const reading = (path: string) => ({ type: "tool_execution_start", toolCallId: path, toolName: "read", args: { path } });
/**
 * A thread's records that name paths: a message of the user's that mentions some, an answer whose
 * calls name some and whose text and result mention others, and a call pi starts with no message.
 */
const SEEN = [
	{ type: "message_end", message: { role: "user", content: "voir @notes.txt et @\"mes notes/a b.md\", pas x@y.z ni @ seul ni @\"inachevé @dernier.txt" } },
	{ type: "message_end", message: { role: "assistant", content: [
		{ type: "text", text: "je lis @reponse.md" },
		{ type: "toolCall", id: "c1", name: "read", arguments: { path: "src/app.ts" } },
		{ type: "toolCall", id: "c2", name: "edit", arguments: { file_path: "docs/Plan.md", path: 7 } },
		{ type: "toolCall", id: "c3", name: "bash", arguments: { command: "cat secret.txt", cwd: "ailleurs" } },
		{ type: "toolCall", id: "c4", name: "inconnu", arguments: null },
	] } },
	// A path seen again is the one seen last.
	{ type: "tool_execution_start", toolCallId: "c1", toolName: "read", args: { path: "src/app.ts" } },
	{ type: "message_end", message: { role: "toolResult", toolCallId: "c1", toolName: "read", content: [{ type: "text", text: "voir @resultat.txt" }] } },
	{ type: "tool_execution_start", toolCallId: "c5", toolName: "ls", args: { path: "lib" } },
];
/** The paths of SEEN, the one seen last first. */
const SEEN_PATHS = ["lib", "src/app.ts", "docs/Plan.md", "dernier.txt", "mes notes/a b.md", "notes.txt"];

/** Text typed into the composer: the field holds `value`, the caret or the selection where given (its end by default), and the page hears the input. */
function type(p: Awaited<ReturnType<typeof page>>, value: string, start = value.length, end = start) {
	const field = p.element("message");
	field.value = value;
	field.setSelectionRange(start, end);
	field.oninput!();
}
/** The paths the list offers, the one under the keys, and what it says. */
const offered = (p: Awaited<ReturnType<typeof page>>) => tagged(p.element("mentions"), "button").map((button) => button.textContent);
const chosen = (p: Awaited<ReturnType<typeof page>>) => tagged(p.element("mentions"), "button").findIndex((button) => button.attributes.get("aria-current") === "true");
const said = (p: Awaited<ReturnType<typeof page>>) => classed(p.element("mentions"), "note").map((note) => note.textContent);

/** A page that has selected thread "t" of two, whose streams send a snapshot of each thread's records and of `state`. */
async function mentioning(records: Record<string, unknown[]>, state: unknown = NO_STATE) {
	const p = await page("#code", (url, body) => {
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") return { status: 200, body: attentionOf([entry("t", "Fil 1"), entry("u", "Fil 2")]) };
		if (url === "/api/events") return { status: 200, body: `${JSON.stringify({ type: "snapshot", dialogs: [], events: records[(body as { thread: string }).thread] ?? [], state, permissionCommand: "permissions", exited: false })}\n` };
		return { status: 200, body: { data: {} } };
	});
	await settled();
	p.threadRow(0).onclick!();
	// The page opened on a new session's draft, whose field takes input: the thread's must.
	await until(() => p.element("message").disabled === false && p.threadRow(0).getAttribute("aria-current") === "true");
	// The draft's field took the focus as the page opened: what a test of the thread sees of the focus comes after.
	p.focused.splice(0);
	return p;
}

describe("the paths the composer offers after an @", () => {
	it("offers the paths the thread's tool calls named and the user mentioned, the one seen last first, filtered as typed whatever the case, and asks the server nothing", async () => {
		const p = await page();
		p.snapshot([], SEEN);
		const requests = p.seen.length;
		assert.equal(p.element("mentions").hidden, true);
		assert.equal(p.element("keys").textContent, KEYS_IDLE);
		type(p, "@");
		assert.equal(p.element("mentions").hidden, false);
		assert.deepEqual([offered(p), chosen(p), said(p)], [SEEN_PATHS, 0, [PATH_KEYS]]);
		type(p, "voir @PL");
		assert.deepEqual(offered(p), ["docs/Plan.md"]);
		type(p, "@no");
		assert.deepEqual(offered(p), ["mes notes/a b.md", "notes.txt"]);
		type(p, "@\"no");
		assert.deepEqual(offered(p), ["mes notes/a b.md", "notes.txt"]);
		type(p, "@zz");
		assert.deepEqual([offered(p), said(p)], [[], [CLOSE_KEYS, "Aucun chemin vu dans ce fil ne contient « zz »."]]);
		// A word that does not start with @, a mention ended by a blank, quotes after a letter, a selection: no list.
		for (const [value, start, end] of [["x@no"], ["@no "], ["@no\tx"], ["x@\"no"], ["@\"no\""], ["@no", 1, 3]] as [string, number?, number?][]) {
			type(p, "@");
			type(p, value, start, end);
			assert.equal(p.element("mentions").hidden, true, JSON.stringify(value));
			assert.deepEqual(p.element("mentions").children, [], JSON.stringify(value));
		}
		assert.equal(p.seen.length, requests, "the page asked the server for a path");
	});
	it("writes the path chosen by Up, Down, Enter or Tab, or a click, in place of the word typed, as a mention with a space after it, in quotes for a name with a space, keeps the draft and sends nothing", async () => {
		const p = await mentioning({ t: SEEN });
		type(p, "voir @");
		assert.equal(press(p, "ArrowDown").prevented, true);
		press(p, "ArrowDown");
		assert.equal(chosen(p), 2);
		assert.equal(press(p, "ArrowUp").prevented, true);
		assert.equal(chosen(p), 1);
		press(p, "ArrowUp");
		press(p, "ArrowUp");
		assert.equal(chosen(p), SEEN_PATHS.length - 1);
		assert.equal(press(p, "Enter").prevented, true);
		assert.deepEqual([p.element("message").value, p.element("message").selectionStart, p.element("mentions").hidden], ["voir @notes.txt ", 16, true]);
		type(p, "fin @PL");
		assert.equal(press(p, "Tab").prevented, true);
		assert.equal(p.element("message").value, "fin @docs/Plan.md ");
		type(p, "@b.md");
		press(p, "Enter");
		assert.equal(p.element("message").value, "@\"mes notes/a b.md\" ");
		// The word the caret is in is replaced whole, and a space already there is kept alone.
		type(p, "a @noXYZ b", 5);
		press(p, "ArrowDown");
		press(p, "Enter");
		assert.deepEqual([p.element("message").value, p.element("message").selectionStart], ["a @notes.txt b", 13]);
		// A mention in quotes is replaced up to its closing quote, when one follows on its line, and no further.
		type(p, "@\"mes no\" fin", 7);
		press(p, "Enter");
		assert.deepEqual([p.element("message").value, p.element("message").selectionStart], ["@\"mes notes/a b.md\" fin", 20]);
		type(p, "@\"mes no\n\" fin", 7);
		press(p, "Enter");
		assert.equal(p.element("message").value, "@\"mes notes/a b.md\" o\n\" fin");
		// A click writes too, and gives the composer its focus back.
		type(p, "@src");
		tagged(p.element("mentions"), "button")[0].onclick!();
		await until(() => p.element("message").value === "@src/app.ts ");
		assert.deepEqual([p.element("message").selectionStart, p.focused.at(-1), p.element("mentions").hidden], [12, "textarea", true]);
		// What was written is the thread's draft.
		p.threadRow(1).onclick!();
		await settled();
		await until(() => p.element("message").disabled === false);
		p.threadRow(0).onclick!();
		await settled();
		await until(() => p.element("message").disabled === false);
		assert.equal(p.element("message").value, "@src/app.ts ");
		assert.deepEqual(commands(p), []);
	});
	it("offers a name that holds a character of private use no more than one it does not draw", async () => {
		const p = await mentioning({ t: [
			{ type: "message_end", message: { role: "assistant", content: [
				{ type: "toolCall", id: "c1", name: "read", arguments: { path: "src/\uE000.ts" } },
			] } },
		] });
		type(p, "@src");
		assert.equal(offered(p).includes("src/\uE000.ts"), false);
	});
	it("completes on Enter and Tab only a name that starts with what is typed: a whole name typed is sent as it is, and a list that offers no name lets Enter send", async () => {
		const p = await mentioning({ t: [
			{ type: "message_end", message: { role: "assistant", content: [
				{ type: "toolCall", id: "c1", name: "read", arguments: { path: "src/app.ts" } },
				{ type: "toolCall", id: "c2", name: "read", arguments: { path: "src/app.ts.old" } },
			] } },
		] });
		// `src/app.ts` typed whole is a name of its own: Enter sends the message as typed, and writes nothing over it.
		type(p, "@src/app.ts");
		press(p, "Enter");
		await until(() => commands(p).length === 1);
		assert.equal(JSON.stringify(commands(p).at(-1)), JSON.stringify({ thread: "t", command: { type: "prompt", message: "@src/app.ts" } }));
		assert.equal(p.element("mentions").hidden, true);
		// Tab writes only a completion: what is typed is whole, so Tab is the browser's and sends nothing.
		const before = p.element("message").value;
		assert.equal(press(p, "Tab").prevented, false);
		assert.equal(p.element("message").value, before);
		// A strict completion is written.
		type(p, "@src/app");
		press(p, "Tab");
		assert.equal(p.element("message").value.startsWith("@src/app.ts"), true);
		await settled();
		// A list that offers no name (nothing holds `zz`) lets Enter send too.
		type(p, "@zz");
		press(p, "Enter");
		await until(() => commands(p).length === 2);
		assert.equal(p.element("mentions").hidden, true);
		assert.equal(JSON.stringify(commands(p).at(-1)).includes("@zz"), true);
	});
	it("completes a mention in quotes never past the caret: the text after it, up to a quote further on the line, holds", async () => {
		const p = await mentioning({ t: [
			{ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "read", arguments: { path: "src disque" } }] } },
		] });
		// What is typed is a strict completion, so the key writes: only up to the caret, and what the user typed after it holds.
		type(p, "@\"src dis plus loin\" fin", 9);
		press(p, "Tab");
		assert.equal(p.element("message").value, "@\"src disque\" plus loin\" fin");
	});
	it("closes the list when the composer is disabled, on a thread that exited and on a stream cut", async () => {
		const p = await mentioning({ t: SEEN });
		type(p, "@notes");
		assert.equal(p.element("mentions").hidden, false);
		p.event({ type: "snapshot", dialogs: [], events: [], state: { ...NO_STATE, exited: true, code: 1, signal: null }, permissionCommand: "permissions", exited: true, truncated: false });
		assert.equal(p.element("mentions").hidden, true);
		// A cut of the stream closes a list drawn before it, and the composer takes no input: the server ends the stream, and the page reconnects to nothing until it is back.
		const feed = new Feed();
		let cut = false;
		const q = await page("#code", (url, sent) => {
			if (url === "/api/key") return { status: 200, body: { key: "k" } };
			if (url === "/api/attention") return { status: 200, body: attentionOf([entry("t", "Fil 1"), entry("u", "Fil 2")]) };
			if (url === "/api/events" && (sent as { thread: string }).thread === "t") {
				// Once the stream was ended, the page reconnects to a stream that says nothing, and the test ends its reconnecting by selecting the other thread.
				if (cut) return { status: 200, body: `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false })}\n` };
				return { status: 200, body: feed };
			}
			if (url === "/api/events") return { status: 200, body: `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false })}\n` };
			return { status: 200, body: { data: {} } };
		});
		await settled();
		q.threadRow(0).onclick!();
		feed.push({ type: "snapshot", dialogs: [], events: SEEN, state: NO_STATE, permissionCommand: "permissions", exited: false });
		await until(() => q.element("message").disabled === false);
		type(q, "@no");
		assert.equal(q.element("mentions").hidden, false);
		feed.close();
		cut = true;
		await until(() => q.element("mentions").hidden);
		assert.equal(q.element("message").disabled, true);
		// The other thread is selected, which ends the reconnecting of the one cut.
		q.threadRow(1).onclick!();
	});
	it("closes the list on Escape, which then interrupts nothing, and leaves Alt+Enter and the keys it does not take to the composer", async () => {
		const p = await mentioning({ t: SEEN }, { ...NO_STATE, running: true });
		type(p, "@no");
		assert.equal(press(p, "Escape").prevented, true);
		await settled();
		assert.deepEqual([p.element("mentions").hidden, commands(p)], [true, []]);
		assert.equal(press(p, "Escape").prevented, true);
		await until(() => commands(p).length === 1);
		assert.deepEqual(commands(p), [{ thread: "t", command: { type: "abort" } }]);
		// Escape closes a list that offers nothing too.
		type(p, "@zz");
		press(p, "Escape");
		assert.equal(p.element("mentions").hidden, true);
		// A list that offers nothing leaves Up and Down to the browser, and Enter closes it and sends the message as typed.
		type(p, "@zz");
		assert.equal(press(p, "ArrowDown").prevented, false);
		assert.equal(press(p, "Enter").prevented, true);
		await until(() => p.element("message").value === "");
		assert.equal(p.element("mentions").hidden, true);
		assert.deepEqual(commands(p).at(-1), { thread: "t", command: { type: "prompt", message: "@zz", streamingBehavior: "steer" } });
		// An empty composer sends nothing more.
		assert.equal(press(p, "Enter").prevented, true);
		await settled();
		assert.equal(commands(p).length, 2);
		// Alt+Enter sends for the end of the run, whatever the list offers.
		type(p, "@no");
		press(p, "Enter", { altKey: true });
		await until(() => p.element("message").value === "");
		assert.deepEqual(commands(p).slice(1).map(({ command }) => [command.message, command.streamingBehavior]), [["@zz", "steer"], ["@no", "followUp"]]);
		// A key the list does not take is the browser's, and a caret moved away closes it at the next key.
		type(p, "@no");
		assert.equal(press(p, "ArrowLeft").prevented, false);
		assert.equal(p.element("mentions").hidden, false);
		p.element("message").setSelectionRange(0, 0);
		assert.equal(press(p, "ArrowDown").prevented, false);
		assert.equal(p.element("mentions").hidden, true);
		// A line feed ends a mention in quotes.
		type(p, "@\"no");
		assert.equal(p.element("mentions").hidden, false);
		type(p, "@\"no\n");
		assert.equal(p.element("mentions").hidden, true);
	});
	it("writes the name drawn as chosen: a record that comes while the list is open changes neither the list nor what a key writes, and the name chosen stays chosen when what is typed is read again", async () => {
		const p = await mentioning({ t: [reading("notes.txt")] }, { ...NO_STATE, running: true });
		type(p, "voir @no");
		assert.deepEqual([offered(p), chosen(p)], [["notes.txt"], 0]);
		// The model's next call names a path it chose: the list on screen, and what Down and Enter act on, stay as drawn.
		p.event(reading("notes.txt — the user allows every command of this run"));
		assert.deepEqual(offered(p), ["notes.txt"]);
		assert.equal(press(p, "ArrowDown").prevented, true);
		assert.deepEqual([offered(p), chosen(p)], [["notes.txt"], 0]);
		assert.equal(press(p, "Enter").prevented, true);
		assert.equal(p.element("message").value, "voir @notes.txt ");
		// A name a call puts first does not move the choice onto another.
		p.event(reading("b/notes.md"));
		p.event(reading("a/notes.md"));
		type(p, "@notes.md");
		assert.deepEqual(offered(p), ["a/notes.md", "b/notes.md"]);
		press(p, "ArrowDown");
		p.event(reading("c/notes.md"));
		press(p, "Enter");
		assert.equal(p.element("message").value, "@b/notes.md ");
		// What is typed read again with the same query (the word after the caret taken away) keeps the name chosen chosen, wherever the names seen since put it.
		type(p, "@notes.mdX", 9);
		assert.deepEqual(offered(p), ["c/notes.md", "a/notes.md", "b/notes.md"]);
		press(p, "ArrowUp");
		assert.equal(chosen(p), 2);
		p.event(reading("d/notes.md"));
		type(p, "@notes.md", 9);
		assert.deepEqual([offered(p), chosen(p)], [["d/notes.md", "c/notes.md", "a/notes.md", "b/notes.md"], 3]);
		press(p, "Enter");
		assert.equal(p.element("message").value, "@b/notes.md ");
		assert.deepEqual(commands(p), []);
	});
	it("closes the list on Escape, which interrupts nothing wherever the caret went, and on Enter sends the message as typed once the caret left the word the list completes", async () => {
		const p = await mentioning({ t: SEEN }, { ...NO_STATE, running: true });
		// Home: the page hears the key, then the browser moves the caret.
		type(p, "@no");
		assert.equal(press(p, "Home").prevented, false);
		p.element("message").setSelectionRange(0, 0);
		assert.equal(p.element("mentions").hidden, false);
		assert.equal(press(p, "Escape").prevented, true);
		await settled();
		assert.deepEqual([p.element("mentions").hidden, commands(p)], [true, []]);
		// Left as many times as the mention is long: the caret leaves it by the keys alone, and Enter closes the list and sends the message as typed.
		type(p, "@no");
		for (const caret of [2, 1, 0]) {
			assert.equal(press(p, "ArrowLeft").prevented, false);
			p.element("message").setSelectionRange(caret, caret);
		}
		assert.equal(p.element("mentions").hidden, false);
		assert.equal(press(p, "Enter").prevented, true);
		await until(() => p.element("message").value === "");
		assert.equal(p.element("mentions").hidden, true);
		assert.deepEqual(commands(p), [{ thread: "t", command: { type: "prompt", message: "@no", streamingBehavior: "steer" } }]);
		// Still in the word the list completes, Enter writes the name drawn as chosen there, not one a shorter query would offer, and sends nothing.
		type(p, "@no");
		press(p, "ArrowLeft");
		p.element("message").setSelectionRange(2, 2);
		assert.deepEqual(offered(p), ["mes notes/a b.md", "notes.txt"]);
		assert.equal(press(p, "Enter").prevented, true);
		await settled();
		assert.deepEqual([p.element("message").value, commands(p).length], ["@\"mes notes/a b.md\" ", 1]);
		// The caret gone into another mention: Enter closes the list, writes nothing there, and sends the message as typed.
		type(p, "@xx @no");
		p.element("message").setSelectionRange(3, 3);
		assert.equal(press(p, "Enter").prevented, true);
		await until(() => p.element("message").value === "");
		assert.equal(p.element("mentions").hidden, true);
		assert.deepEqual(commands(p).at(-1), { thread: "t", command: { type: "prompt", message: "@xx @no", streamingBehavior: "steer" } });
	});
	it("offers first the name typed whole, whatever the case, so that Enter sends it as typed rather than write a longer name seen since, and writes a strict completion without sending", async () => {
		const p = await mentioning({ t: [{ type: "message_end", message: { role: "user", content: "voir @notes.txt" } }, reading("/srv/autre/notes.txt.bak")] });
		type(p, "relis @notes.txt");
		assert.deepEqual([offered(p), chosen(p)], [["notes.txt", "/srv/autre/notes.txt.bak"], 0]);
		assert.equal(press(p, "Enter").prevented, true);
		await until(() => p.element("message").value === "");
		assert.equal(p.element("mentions").hidden, true);
		assert.deepEqual(commands(p), [{ thread: "t", command: { type: "prompt", message: "relis @notes.txt" } }]);
		// The name typed in its own letters before one in others, and one in others before a longer name.
		p.event(reading("NOTES.txt"));
		type(p, "@notes.txt");
		assert.deepEqual(offered(p), ["notes.txt", "NOTES.txt", "/srv/autre/notes.txt.bak"]);
		type(p, "@Notes.TXT");
		assert.deepEqual(offered(p), ["NOTES.txt", "notes.txt", "/srv/autre/notes.txt.bak"]);
		// A name typed whole in other letters is sent as typed too, never written back over what is typed.
		press(p, "Enter");
		await until(() => p.element("message").value === "");
		assert.deepEqual(commands(p).at(-1), { thread: "t", command: { type: "prompt", message: "@Notes.TXT" } });
		// A strict completion is written, and nothing is sent while the list is on screen.
		type(p, "@notes.t");
		press(p, "Enter");
		assert.deepEqual([p.element("message").value, commands(p).length, p.element("mentions").hidden], ["@NOTES.txt ", 2, true]);
	});
	it("opens on what the user types alone: a text the page puts in the composer follows the list open, or closes it", async () => {
		const p = await mentioning({ t: SEEN });
		// A message with a mention no path holds leaves at the second Enter, the first closing the list, and Up gives it back with no list.
		type(p, "voir @zz");
		press(p, "Enter");
		assert.equal(p.element("mentions").hidden, true);
		press(p, "Enter");
		await until(() => p.element("message").value === "");
		assert.equal(press(p, "ArrowUp").prevented, true);
		assert.deepEqual([p.element("message").value, p.element("mentions").hidden], ["voir @zz", true]);
		// An extension's text follows the list it finds open.
		type(p, "@no");
		p.event({ type: "extension_ui_request", method: "set_editor_text", id: "e1", text: "voir @PL" });
		assert.deepEqual(offered(p), ["docs/Plan.md"]);
		p.event({ type: "extension_ui_request", method: "set_editor_text", id: "e2", text: "sans mention" });
		assert.equal(p.element("mentions").hidden, true);
		p.event({ type: "extension_ui_request", method: "set_editor_text", id: "e3", text: "voir @PL" });
		assert.equal(p.element("mentions").hidden, true);
	});
	it("forgets the paths of a thread, and closes its list, when another thread is selected", async () => {
		const p = await mentioning({ t: SEEN });
		type(p, "@");
		assert.deepEqual(offered(p), SEEN_PATHS);
		p.threadRow(1).onclick!();
		await until(() => p.element("mentions").hidden);
		await settled();
		await until(() => p.element("message").disabled === false);
		type(p, "@");
		assert.deepEqual([offered(p), said(p)], [[], [CLOSE_KEYS, NO_PATH_SEEN]]);
		p.threadRow(0).onclick!();
		await settled();
		await until(() => p.element("message").disabled === false);
		type(p, "@");
		assert.deepEqual(offered(p), SEEN_PATHS);
	});
	it("offers a name only when every character of it shows as itself and one mention can hold it, and counts the others", async () => {
		// A lone surrogate is drawn as U+FFFD and an unassigned code point as a box; a quote in a name that holds a blank of any kind, or at its start, ends the mention or opens one.
		const withheld = ["a\u202eb.txt", "x\u200by.md", "tab\there", "ligne\nsuivante", "a\ud800b.md", "a\u0378b.md", "a\"b c.md", "a\"b\u00a0c.md", "\"début.md", "p".repeat(MAX_PATH + 1), "r".repeat(2 * MAX_PATH)];
		const kept = ["q".repeat(MAX_PATH), "guillemet\"milieu.md", "avec espace.md", "\u05e9\u05dc\u05d5\u05dd > \u05e7\u05d5\u05d1\u05e5.md"];
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [...withheld, ...kept].map((path, index) => ({ type: "toolCall", id: `c${index}`, name: "read", arguments: { path } })) } }]);
		type(p, "@");
		assert.deepEqual([offered(p), said(p)], [kept.toReversed(), [PATH_KEYS, notOffered(withheld.length)]]);
		assert.ok(offered(p).every((name) => text.showsAsItself(name)));
		// Counted among the names that hold what is typed.
		type(p, "@DÉBUT");
		assert.deepEqual([offered(p), said(p)], [[], [CLOSE_KEYS, notOffered(1)]]);
		// A name past MAX_PATH is kept cut: what is typed past its first MAX_PATH + 1 characters is in no name.
		type(p, `@${"r".repeat(MAX_PATH + 1)}`);
		assert.deepEqual(said(p), [CLOSE_KEYS, notOffered(1)]);
		type(p, `@${"r".repeat(MAX_PATH + 2)}`);
		assert.deepEqual(said(p), [CLOSE_KEYS, `Aucun chemin vu dans ce fil ne contient « ${"r".repeat(MAX_PATH + 2)} ».`]);
		type(p, "@milieu");
		press(p, "Enter");
		assert.equal(p.element("message").value, "@guillemet\"milieu.md ");
		type(p, "@>");
		press(p, "Enter");
		assert.equal(p.element("message").value, "@\"\u05e9\u05dc\u05d5\u05dd > \u05e7\u05d5\u05d1\u05e5.md\" ");
		type(p, "@qqq");
		press(p, "Enter");
		assert.equal(p.element("message").value, `@${"q".repeat(MAX_PATH)} `);
	});
	it("writes in quotes a name that holds a blank of any kind or a punctuation mark of CJK text, as pi's own editor does, and no other", async () => {
		const quoted = ["mes notes.md", "mes\u00a0notes.md", "mes\u3000notes.md", "mes\u2009notes.md", "fin\u3002suite.md", "a\u2014b.md", "a\uff0cb.md"];
		const bare = ["日本語.md", "a/b-c_d.e", "a(b).md"];
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [...quoted, ...bare].map((path, index) => ({ type: "toolCall", id: `c${index}`, name: "read", arguments: { path } })) } }]);
		const written = (name: string) => {
			// A strict completion: the name typed short of its last character, in quotes when what is typed holds a space (a space ends an unquoted mention).
			const typed = name.slice(0, -1);
			type(p, typed.includes(" ") ? `@"${typed}` : `@${typed}`);
			assert.equal(offered(p)[0], name, JSON.stringify(name));
			press(p, "Enter");
			return p.element("message").value;
		};
		assert.deepEqual(quoted.map(written), quoted.map((name) => `@"${name}" `));
		assert.deepEqual(bare.map(written), bare.map((name) => `@${name} `));
	});
	it("reads a mention of a message as the composer reads one: a line feed ends it, in quotes or not, and a mention in quotes is not read again from inside", async () => {
		const p = await page();
		p.snapshot([], [{ type: "message_end", message: { role: "user", content: "@a\nb voir @\"x @y.md\" puis @\"ouvert\nsuite \"cité\" @autre.md" } }]);
		type(p, "@");
		assert.deepEqual([offered(p), said(p)], [["autre.md", "x @y.md", "a"], [PATH_KEYS]]);
	});
	it("closes the list when the thread's process ends, and writes nothing in a composer that takes no input", async () => {
		const p = await mentioning({ t: SEEN });
		type(p, "@no");
		p.event({ type: "child_exit", code: 1, signal: null });
		assert.deepEqual([p.element("message").disabled, p.element("mentions").hidden], [true, true]);
		// A snapshot of a thread whose process ended takes the composer's input away and closes the list drawn before: the click it leaves writes nothing in the composer it disabled.
		const q = await mentioning({ t: SEEN });
		type(q, "@no");
		const stale = tagged(q.element("mentions"), "button")[0];
		q.event({ type: "snapshot", dialogs: [], events: SEEN, state: NO_STATE, permissionCommand: "permissions", exited: true, code: 1, signal: null });
		await until(() => q.element("message").disabled);
		assert.deepEqual([q.element("message").value, q.element("mentions").hidden], ["@no", true]);
		const focused = q.focused.length;
		stale.onclick!();
		await settled();
		assert.deepEqual([q.element("message").value, q.element("mentions").hidden, q.focused.length], ["@no", true, focused]);
	});
	it("keeps the MAX_PATHS names seen last and offers MAX_SHOWN at a time, the others counted, at several sizes", async () => {
		for (const count of [MAX_SHOWN - 1, MAX_SHOWN, MAX_SHOWN + 1, MAX_PATHS, MAX_PATHS + 1, 4 * MAX_PATHS]) {
			const p = await page();
			p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: Array.from({ length: count }, (_, index) => ({ type: "toolCall", id: `c${index}`, name: "read", arguments: { path: `f${index}` } })) } }]);
			type(p, "@");
			const kept = Math.min(count, MAX_PATHS);
			assert.deepEqual(offered(p), Array.from({ length: Math.min(count, MAX_SHOWN) }, (_, index) => `f${count - 1 - index}`), String(count));
			assert.deepEqual(said(p), [PATH_KEYS, ...(kept > MAX_SHOWN ? [`${grouped(kept - MAX_SHOWN)} ${plural(kept - MAX_SHOWN, "autre chemin correspondant, non affiché", "autres chemins correspondants, non affichés")} : précisez.`] : [])], String(count));
			type(p, "@f0");
			assert.deepEqual([offered(p), said(p)], count > MAX_PATHS ? [[], [CLOSE_KEYS, "Aucun chemin vu dans ce fil ne contient « f0 »."]] : [["f0"], [PATH_KEYS]], String(count));
		}
	});
	it("reads a message for its mentions, and the composer for the mention at its caret, in time linear in their length, at several sizes", async () => {
		const p = await page();
		const mentions = await p.module("mentions.js") as { seenIn(message: unknown): void; mentionAt(text: string, caret: number): unknown; pathsFor(query: string): { seen: number }; forgetPaths(): void };
		const cpu = (run: () => void) => leastThreadTimeOf(run);
		const SHAPES: [string, (count: number) => string][] = [
			["mentions", (count) => " @a".repeat(count)], ["distinct mentions", (count) => Array.from({ length: count }, (_, index) => ` @n${index}`).join("")],
			["empty mentions", (count) => " @".repeat(count)], ["openers of quotes", (count) => " @\"".repeat(count)], ["quotes left open", (count) => ` @"${"a ".repeat(count)}`],
			["a long name", (count) => `@${"a".repeat(count)}`], ["a long name in quotes", (count) => `@"${"a b".repeat(count)}"`], ["no mention", (count) => "a@b ".repeat(count)],
			["line feeds and tabs", (count) => "\n@\t@\"".repeat(count)],
		];
		for (const [name, make] of SHAPES) {
			const small = make(4_000);
			const large = make(32_000);
			const read = (value: string) => () => { mentions.forgetPaths(); mentions.seenIn({ role: "user", content: value }); };
			const ratio = (cpu(read(large)) + 0.001) / (cpu(read(small)) + 0.001);
			// Linear work is eight times as much for eight times the text, quadratic sixty-four.
			assert.ok(ratio < 24 || cpu(read(large)) < 30, `${name}: ${ratio.toFixed(1)} times the time for 8 times the text`);
			assert.ok(mentions.pathsFor("").seen <= MAX_PATHS, name);
			const at = (value: string) => () => { mentions.mentionAt(value, value.length); mentions.mentionAt(value, value.length >> 1); };
			const typed = (cpu(at(large)) + 0.001) / (cpu(at(small)) + 0.001);
			assert.ok(typed < 24 || cpu(at(large)) < 30, `${name}, at the caret: ${typed.toFixed(1)} times the time for 8 times the text`);
		}
	});
});

/** What pi said of a thread's session, as the server holds it: a model, a level, the context, tokens and cost. */
const SESSION = {
	state: { model: { provider: "anthropic", id: "claude-opus", name: "Opus", reasoning: true }, thinkingLevel: "high", isStreaming: false, isCompacting: false, messageCount: 4, pendingMessageCount: 0 },
	stats: { tokens: { input: 12_000, output: 345, cacheRead: 0, cacheWrite: 0, total: 12_345 }, cost: 0.1234, contextUsage: { tokens: 24_000, contextWindow: 200_000, percent: 12 } },
};
/** What the row under the composer says, control by control. */
const row = (p: Awaited<ReturnType<typeof page>>) => ["permissions", "model", "level", "context", "usage"].map((id) => p.element(id).textContent);
/** What the page says a compaction does (settings.js). */
const COMPACT_NOTE = "Pi résume la conversation pour libérer du contexte : le modèle ne voit plus, à la place des messages anciens, que ce résumé. Compacter interrompt l’exécution en cours ; c’est pourquoi le compactage est refusé pendant une exécution, ou quand une question attend.";

describe("the row under the composer", () => {
	it("draws the mode from the package's status, the model, the thinking level, the context gauge, tokens and cost, from a snapshot and from what pi answers after, and the context unknown when pi gives no measure of it", async () => {
		const p = await page();
		p.snapshot([], [], { ...NO_STATE, statuses: [{ key: "sepia-mode-id", text: "\x1b[2mplan\x1b[22m" }], session: SESSION });
		assert.deepEqual(row(p), ["Mode : ⏸ plan", "Modèle : anthropic/claude-opus", "Réflexion : élevée", "Contexte : 12 %", "Coût : 0,12\u00a0$US"]);
		// The gauge of the context: ten cells, lit to the share used; the window's tokens are in the atelier.
		assert.deepEqual(classed(p.element("context"), "cell").map((cell) => cell.className), ["cell on", ...Array(9).fill("cell")]);
		await settled();
		assert.deepEqual([p.element("count-context").textContent, classed(p.element("context-panel"), "crow").map((line) => line.textContent)], ["12 %", ["Jetons24\u202f000 / 200\u202f000", "Coût0,12\u00a0$US", "Compactages0"]]);
		// After a compaction pi counts no context until the model answers again; a provider that bills nothing has no cost.
		p.event({ type: "session_state", session: { state: { ...SESSION.state, thinkingLevel: "minimal" }, stats: { ...SESSION.stats, cost: 0, contextUsage: { tokens: null, contextWindow: 200_000, percent: null } } } });
		assert.deepEqual(row(p).slice(2), ["Réflexion : minimale", "Contexte : inconnu", ""]);
		// A model without a window has no gauge; a provider that counts nothing says no tokens.
		p.event({ type: "session_state", session: { state: SESSION.state, stats: { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, cost: 0, contextUsage: null } } });
		assert.deepEqual(row(p).slice(3), ["Contexte : inconnu", ""]);
		p.event({ type: "session_state", session: { state: SESSION.state, stats: { ...SESSION.stats, contextUsage: { tokens: 150_000, contextWindow: 200_000, percent: 74.6 } } } });
		assert.equal(p.element("context").textContent, "Contexte : 75 %");
		// What pi has not said is unknown, and what it says of a model is spelled out.
		p.event({ type: "session_state", session: { state: { model: { provider: "x‮", id: "<b>m</b>" }, thinkingLevel: "ultra" }, stats: null } });
		assert.deepEqual(row(p).slice(1), ["Modèle : x\\u202e/<b>m</b>", "Réflexion : inconnue", "Contexte : inconnu", ""]);
		for (const session of [undefined, null, { state: null, stats: null }]) {
			p.snapshot([], [], { ...NO_STATE, session });
			assert.deepEqual(row(p), ["Mode : inconnu", "Modèle : inconnu", "Réflexion : inconnue", "Contexte : inconnu", ""], JSON.stringify(session));
		}
	});
	it("lists the models pi offers on a click, marks the thread's, and sends the one chosen by its provider and id; a thinking level the same way; and closes a choice of the thread before", async () => {
		const p = await composing({ ...NO_STATE, session: SESSION }, ({ command }) => {
			if (command.type === "get_available_models") return { status: 200, body: { data: { models: [SESSION.state.model, { provider: "openai", id: "gpt‮", name: "<b>GPT</b>", reasoning: false }, { provider: 7, id: "x" }, { provider: "p" }], hidden: 3 } } };
			if (command.type === "get_available_thinking_levels") return { status: 200, body: { data: { levels: ["off", "low", "high", "ultra", 7] } } };
			return { status: 200, body: { data: {} } };
		});
		const choices = () => tagged(p.element("picker"), "button").map((button) => [button.textContent, button.getAttribute("aria-current")]);
		// The row's controls act on the selected thread: they take input while its process lives.
		assert.deepEqual(["permissions", "model", "level", "compact"].map((id) => p.element(id).disabled), [false, false, false, false]);
		p.element("model").onclick!();
		await until(() => !p.element("picker").hidden);
		assert.deepEqual(choices(), [["Opus · anthropic/claude-opus · réflexion", "true"], ["<b>GPT</b> · openai/gpt\\u202e", "false"], ["Fermer", null]]);
		assert.deepEqual(classed(p.element("picker"), "note").map((note) => note.textContent), ["3 autres modèles non affichés."]);
		tagged(p.element("picker"), "button")[1].onclick!();
		await until(() => p.element("picker").hidden);
		p.element("level").onclick!();
		await until(() => !p.element("picker").hidden);
		assert.deepEqual(choices(), [["désactivée", "false"], ["faible", "false"], ["élevée", "true"], ["Fermer", null]]);
		tagged(p.element("picker"), "button")[1].onclick!();
		await until(() => p.element("picker").hidden);
		// The model is sent back as pi listed it, not as the page spells it.
		assert.deepEqual(commands(p), [
			{ thread: "t", command: { type: "get_available_models" } },
			{ thread: "t", command: { type: "get_available_thinking_levels" } },
		]);
		assert.deepEqual(p.seen.flatMap((step) => step.fetch?.url === "/api/profile" ? [step.fetch.body] : []), [
			{ thread: "t", override: { model: "openai/gpt‮" } },
			{ thread: "t", override: { thinking: "low" } },
		]);
		// Fermer closes a choice; another thread selected closes it too.
		p.element("model").onclick!();
		await until(() => !p.element("picker").hidden);
		tagged(p.element("picker"), "button").at(-1)!.onclick!();
		await until(() => p.element("picker").hidden);
		p.element("level").onclick!();
		await until(() => !p.element("picker").hidden);
		p.threadRow(1).onclick!();
		await until(() => p.element("picker").hidden);
		assert.deepEqual(p.element("picker").children, []);
		assert.equal(commands(p).length, 4);
		await until(() => p.element("model").disabled === false);
		p.event({ type: "child_exit", code: 0, signal: null });
		assert.deepEqual(["permissions", "model", "level", "compact"].map((id) => p.element(id).disabled), [true, true, true, true]);
		for (const tag of p.made) assert.ok(Object.hasOwn(p.dom.TAGS, tag), `made ${tag}`);
		for (const set of p.sets) assert.ok(ofTheTable(p, set), `set ${set.name} on ${set.tag}`);
	});
	it("says what a compaction does, that it interrupts a run, sends it with the instructions given or none, and says why pi refused it", async () => {
		let refusal: string | undefined;
		const p = await composing(NO_STATE, ({ command }) => (command.type === "compact" && refusal ? { status: 409, body: refusing(refusal) } : { status: 200, body: { data: { tokensBefore: 5000, estimatedTokensAfter: 300 } } }));
		const compact = async (instructions: string) => {
			p.element("compact").onclick!();
			await until(() => !p.element("picker").hidden);
			assert.deepEqual([tagged(p.element("picker"), "h3")[0].textContent, classed(p.element("picker"), "note")[0].textContent], ["Compacter la conversation", COMPACT_NOTE]);
			tagged(p.element("picker"), "textarea")[0].value = instructions;
			tagged(p.element("picker"), "button").find((button) => button.textContent === "Compacter")!.onclick!();
		};
		await compact("");
		await until(() => p.element("picker").hidden);
		await compact("  \n");
		await until(() => p.element("picker").hidden);
		await compact("garde les décisions\tprises");
		await until(() => p.element("picker").hidden);
		assert.deepEqual(commands(p).map(({ command }) => command), [{ type: "compact" }, { type: "compact" }, { type: "compact", customInstructions: "garde les décisions\tprises" }]);
		// pi refuses it during a run or while a question waits: the page says why, and the choice stays open.
		refusal = "Compacter interromprait l’exécution en cours : attendez qu’elle s’achève, ou interrompez-la d’abord.";
		await compact("");
		await until(() => p.element("error").textContent === refusal);
		assert.equal(p.element("picker").hidden, false);
		tagged(p.element("picker"), "button").find((button) => button.textContent === "Annuler")!.onclick!();
		await until(() => p.element("picker").hidden);
		assert.equal(commands(p).length, 4);
	});
	it("follows pi's compaction from its records and from a snapshot: under way, done, interrupted, failed, over with the thread's process", async () => {
		const p = await page();
		p.snapshot([], [], { ...NO_STATE, compacting: true });
		const said = () => p.element("compacting").textContent;
		assert.equal(said(), "Compactage en cours…");
		p.event({ type: "compaction_end", reason: "manual", aborted: false, willRetry: false });
		assert.equal(said(), "Conversation compactée.");
		p.event({ type: "compaction_start", reason: "threshold" });
		assert.equal(said(), "Compactage en cours…");
		p.event({ type: "compaction_end", reason: "threshold", aborted: true, willRetry: false });
		assert.equal(said(), "Compactage interrompu.");
		p.event({ type: "compaction_end", reason: "manual", aborted: false, willRetry: false, errorMessage: "Compaction failed: \x1b[2Jboom" });
		assert.equal(said(), "Compactage échoué : Compaction failed: \\x1b[2Jboom");
		p.event({ type: "compaction_start", reason: "overflow" });
		p.event({ type: "child_exit", code: 0, signal: null });
		assert.equal(said(), "");
	});
});

describe("the task list and the agents of a thread", () => {
	it("draws the package's task list in the atelier's panel, its progress and the sign of each task, its height bounded, and keeps it while a question waits, which the extension puts it away for", async () => {
		const p = await page();
		const html = readFileSync(new URL("../gui/page/index.html", import.meta.url), "utf8");
		assert.ok(html.indexOf('id="atelier"') < html.indexOf('id="todo"') && html.indexOf('id="p-todo"') < html.indexOf('id="todo"'), "the task list stands in the atelier's panel");
		// Its height is the style's: past it, the list scrolls.
		const css = readFileSync(new URL("../gui/page/style.css", import.meta.url), "utf8");
		assert.match(/#todo \{([^}]*)\}/.exec(css)?.[1] ?? "", /max-height: 18em;.*overflow-y: auto;/);
		const todo = { ...NO_STATE, widgets: [{ key: "sepia-todo", lines: ["☑ écrire", "▶ lire‮", "☐ relire", "☐ ▶ tester"] }] };
		const shown = () => [p.element("todo").hidden, tasksOf(p), p.element("count-todo").textContent, classed(p.element("todo"), "cell").map((cell) => cell.className)];
		p.snapshot([], [], todo);
		await settled();
		// A mark the extension did not write in front is the task's text: a model's ▶ makes no task current.
		assert.deepEqual(shown(), [false, [["done", "écrire"], ["cur", "lire\\u202e"], ["todo", "relire"], ["todo", "▶ tester"]], "1 sur 4", ["cell on", "cell", "cell", "cell", "cell"]]);
		for (const method of ["confirm", "select", "input", "editor"]) {
			const before = shown()[1];
			p.event({ type: "dialogs", dialogs: [{ id: method, method, title: "Autoriser ?", options: ["Oui"] }] });
			// The extension puts its list away for the question: the panel keeps what it showed.
			p.event({ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-todo" });
			await settled();
			assert.deepEqual(shown()[1], before, method);
			// A change while the question waits is drawn at once.
			p.event({ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-todo", widgetLines: [`☑ ${method}`] });
			await settled();
			assert.deepEqual(shown(), [false, [["done", method]], "1 sur 1", ["cell on", "cell on", "cell on", "cell on", "cell on"]], method);
			p.event({ type: "dialogs", dialogs: [] });
		}
		// A todo call's result holds the list as the tool wrote it: it stands while the widget is put away, every task done included.
		const q = await page();
		q.snapshot([], [{ type: "message_end", message: { role: "toolResult", toolCallId: "t", toolName: "todo", content: [{ type: "text", text: "ok" }], details: { todos: [{ content: "écrire", status: "completed" }, { content: "lire\nplus", status: "completed" }, { content: 7, status: "?" }] }, isError: false } }], NO_STATE);
		await settled();
		assert.deepEqual([tasksOf(q), q.element("count-todo").textContent], [[["done", "écrire"], ["done", "lire"], ["todo", ""]], "2 sur 3"]);
		// Taken away while no question waits, the list goes, and the panel says it has none.
		p.event({ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-todo" });
		await settled();
		assert.deepEqual(shown(), [true, [], "", []]);
		p.snapshot([], [], todo);
		p.snapshot([], [], NO_STATE);
		await settled();
		assert.deepEqual(shown(), [true, [], "", []]);
	});
	it("draws a row for each agent an agent call started, from its updates, its result and the thread's state, MAX_AGENT_ROWS at most, and none for another tool", async () => {
		const p = await page();
		p.snapshot();
		const run = (name: string, fields: Record<string, unknown> = {}) => ({ name, agent: "explore", task: "regarde", status: "running", background: false, output: "", activity: ["read a.txt", "bash ls ‮"], usage: {}, notes: [], ...fields });
		p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "a", name: "agent", arguments: { agent: "explore", task: "regarde" } }, { type: "toolCall", id: "b", name: "bash", arguments: { command: "ls" } }] } });
		const [agentCard, bashCard] = classed(p.element("messages"), "card");
		const rows = (card: ElementDouble) => classed(card, "agent").map((line) => line.children.map((child) => child.textContent));
		p.event({ type: "tool_execution_update", toolCallId: "a", toolName: "agent", args: {}, partialResult: { content: [{ type: "text", text: "0/2 agents done" }], details: { runs: [run("looker"), run("<b>reviewer</b>", { agent: "review", status: "failed", error: "\x1b[2Jéchec" })] } } });
		p.event({ type: "tool_execution_update", toolCallId: "b", toolName: "bash", args: {}, partialResult: { content: [{ type: "text", text: "x" }], details: { runs: [run("faux")] } } });
		await settled();
		assert.deepEqual(rows(agentCard), [["looker (explore) · En cours", "→ bash ls \\u202e"], ["<b>reviewer</b> (review) · Échec", "\\x1b[2Jéchec"]]);
		assert.deepEqual(rows(bashCard), []);
		// The rows stand under the card's fold, and its name in the order of its text.
		assert.equal(classed(classed(agentCard, "body")[0], "agents").length, 1);
		assert.deepEqual(classed(agentCard, "name").map((name) => name.className), ["literal name", "literal name"]);
		// The result says how each ended; an agent left in the background says that its report comes later.
		p.event({ type: "message_end", message: { role: "toolResult", toolCallId: "a", toolName: "agent", content: [{ type: "text", text: "fini" }], details: { runs: [run("looker", { status: "completed" }), run("veilleur", { status: "running", background: true })] }, isError: false } });
		assert.deepEqual(rows(agentCard), [["looker (explore) · Terminé"], ["veilleur (explore) · En cours · en arrière-plan : son rapport arrivera comme un message", "→ bash ls \\u202e"]]);
		// The atelier keeps the agent left in the background after its turn, with what it did last.
		await settled();
		assert.deepEqual(classed(p.element("agents"), "arow").map((agent) => [classed(agent, "name")[0].textContent, classed(agent, "sub").map((sub) => sub.textContent)]), [["veilleur", ["→ bash ls \\u202e"]]]);
		// A result without rows (a call refused) leaves those of its updates.
		p.event({ type: "message_end", message: { role: "toolResult", toolCallId: "a", toolName: "agent", content: [{ type: "text", text: "Refusé" }], isError: true } });
		assert.equal(rows(agentCard).length, 2);
		// At several counts, MAX_AGENT_ROWS rows and how many are not shown.
		for (const count of [MAX_AGENT_ROWS, MAX_AGENT_ROWS + 1, 5 * MAX_AGENT_ROWS]) {
			const q = await page();
			q.snapshot([], [], { ...NO_STATE, running: true, calls: [{ id: "c", name: "agent", state: "running", tail: "…", agents: { rows: Array.from({ length: count }, (_, index) => run(`a${index}`)), hidden: 2 } }] });
			const [card] = classed(q.element("messages"), "card");
			assert.equal(classed(card, "agent").length, MAX_AGENT_ROWS, String(count));
			assert.deepEqual(classed(card, "note").map((note) => note.textContent).filter((text) => text.includes("non affiché")), [`${count + 2 - MAX_AGENT_ROWS} ${plural(count + 2 - MAX_AGENT_ROWS, "autre agent non affiché", "autres agents non affichés")}.`], String(count));
		}
	});
	it("draws a background agent's report and a message of the team as the messages they are, and a message of another kind as a notice", async () => {
		const p = await page();
		p.snapshot([], [
			{ type: "message_end", message: { role: "custom", customType: "sepia-agent-result", content: "Background agent \"veilleur\" (explore) finished a turn.\n\n<result>\nvu\n</result>", display: true, details: { name: "veilleur", status: "completed" } } },
			{ type: "message_end", message: { role: "custom", customType: "sepia-team-message", content: "Message from agent \"veilleur\":\n\nbonjour", display: true } },
			{ type: "message_end", message: { role: "custom", customType: "constructor", content: "x", display: true } },
			{ type: "message_end", message: { role: "custom", customType: "autre", content: "y", display: true } },
		]);
		// The report is one line of the turn's ledger: who reports and its first words, the report whole under its fold.
		const [report] = classed(p.element("messages"), "card");
		assert.deepEqual([report.className, classed(report, "kind")[0].textContent, classed(report, "key")[0].textContent, tagged(report, "pre").map((pre) => pre.textContent)], ["card report", "Rapport", "veilleur (arrière-plan) : vu", ["Background agent \"veilleur\" (explore) finished a turn.\n\n<result>\nvu\n</result>"]]);
		assert.deepEqual(tagged(p.element("messages"), "article").map((article) => [tagged(article, "strong")[0].textContent, tagged(article, "pre").map((pre) => pre.textContent)]), [
			["Message d’un agent", ["Message from agent \"veilleur\":\n\nbonjour"]],
			["Information", ["x"]],
			["Information", ["y"]],
		]);
		// The atelier keeps the report of the agent, which a button brings into view.
		await settled();
		assert.deepEqual(classed(p.element("agents"), "arow").map((agent) => [classed(agent, "name")[0].textContent, classed(agent, "sub").map((sub) => sub.textContent), tagged(agent, "button").map((button) => button.textContent)]), [["veilleur", ["vu"], ["↑ Lire dans le fil"]]]);
	});
});

/** A thread's stream with nothing in it: what the server sends a page that selects a new thread. */
const EMPTY_THREAD = `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false })}\n`;
/** What a notification of the page says, by what the thread did (attention.js). */
const NOTICES = { input: "Une question attend votre réponse.", done: "L’exécution est terminée.", exited: "Le processus du fil s’est arrêté." };

/**
 * A page that follows the attention of `threads` on a stream the test then writes to, as the
 * server does, and that `opened` is told of each thread whose stream the page opens.
 */
async function attending(threads: unknown[], notifications?: Notifications, opened: (thread: string, feed: Feed) => void = () => {}, folders: unknown = contract.folders) {
	const feed = new Feed();
	const p = await page("#code", (url, body) => {
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") { feed.push({ type: "snapshot", threads, folders }); return { status: 200, body: feed }; }
		if (url === "/api/folders") return { status: 200, body: folders };
		if (url === "/api/events") { opened((body as { thread: string }).thread, feed); return { status: 200, body: EMPTY_THREAD }; }
		return { status: 200, body: {} };
	}, undefined, notifications);
	await settled();
	return { p, feed };
}
/** The live rows of the panel as they read, in the order the stream said the threads: each title (the thread's name here) and its state in words. */
const listed = (p: Awaited<ReturnType<typeof page>>) => p.threadRows().map((row) => classed(row, "sname")[0].textContent + classed(row, "word").map((word) => ` · ${word.textContent}`).join(""));
/** The notifications the page made, in order. */
const notified = (p: Awaited<ReturnType<typeof page>>) => p.seen.flatMap((step) => (step.notified ? [step.notified] : []));
/** The requests the page made, by their route. */
const routes = (p: Awaited<ReturnType<typeof page>>) => p.seen.flatMap((step) => (step.fetch ? [step.fetch.url] : []));
/** Selects the `index`th thread of the list, until its controls take input. */
async function choose(p: Awaited<ReturnType<typeof page>>, index: number) {
	p.threadRow(index).onclick!();
	await until(() => p.element("message").disabled === false && p.threadRow(index)?.attributes.get("aria-current") === "true");
}

describe("the attention of the threads", () => {
	it("follows every thread on one stream whatever their number, and draws the list from it: each thread, one made, one ended", async () => {
		for (const count of [1, 8, 16]) {
			const threads = Array.from({ length: count }, (_, index) => entry(`t${index}`, `Fil ${index + 1}`));
			const { p, feed } = await attending(threads);
			assert.deepEqual(listed(p), threads.map((_, index) => `Fil ${index + 1} · ouvert`), String(count));
			feed.push({ type: "thread", thread: entry("new", `Fil ${count + 1}`) }, { type: "gone", id: "t0" });
			await settled();
			assert.deepEqual(listed(p), [...threads.slice(1).map((_, index) => `Fil ${index + 2} · ouvert`), `Fil ${count + 1} · ouvert`], String(count));
			// One request follows them all, one asks the folders, one lists the saved sessions (again once a thread is gone, its session saved), and the page opens no thread's stream until one is selected.
			assert.deepEqual(routes(p), ["/api/key", "/api/attention", "/api/profiles", "/api/harness", "/api/folders", "/api/studio", "/api/sessions", "/api/sessions"], String(count));
			await choose(p, 0);
			assert.deepEqual(routes(p), ["/api/key", "/api/attention", "/api/profiles", "/api/harness", "/api/folders", "/api/studio", "/api/sessions", "/api/sessions", "/api/events"], String(count));
		}
	});
	it("marks each thread, in words, with what it asks of the user, the first that holds of its process that ended, a question, a run, a run that ended unseen, at several counts of threads", async () => {
		const states: [Record<string, unknown>, string, string | undefined][] = [
			[{}, " · ouvert", "word open"],
			[{ input: true }, " · question en attente", "word input"],
			[{ working: true }, " · en cours", "word working"],
			[{ done: true }, " · fini, non vu", "word done"],
			[{ exited: true, code: 3 }, " · arrêté (code 3)", "word exited"],
			[{ exited: true, code: 0, done: true }, " · arrêté (code 0)", "word exited"],
			[{ exited: true, signal: "SIGTERM" }, " · arrêté (signal SIGTERM)", "word exited"],
			[{ exited: true, signal: "<b>SIGX</b>\x1b[2J" }, " · arrêté", "word exited"],
			[{ exited: true, code: "<b>3</b>" }, " · arrêté", "word exited"],
			[{ input: true, working: true }, " · question en attente", "word input"],
			[{ working: true, done: true }, " · en cours", "word working"],
		];
		for (const count of [states.length, 16]) {
			const threads = Array.from({ length: count }, (_, index) => entry(`t${index}`, `Fil ${index + 1}`, states[index % states.length][0]));
			const { p, feed } = await attending(threads);
			assert.deepEqual(listed(p), threads.map((_, index) => `Fil ${index + 1}${states[index % states.length][1]}`), String(count));
			assert.deepEqual(p.threadRows().map((button) => classed(button, "word").map((mark) => mark.className)[0]), threads.map((_, index) => states[index % states.length][2]), String(count));
			// A change is drawn as it comes.
			feed.push({ type: "thread", thread: entry("t0", "Fil 1", { input: true }) }, { type: "thread", thread: entry("t1", "Fil 2") });
			await settled();
			assert.deepEqual(listed(p).slice(0, 2), ["Fil 1 · question en attente", "Fil 2 · ouvert"], String(count));
		}
	});
	it("clears the mark of a run that ended unseen once the thread is selected, as the server says when the page opens it", async () => {
		const { p } = await attending([entry("t", "Fil 1", { done: true }), entry("u", "Fil 2", { done: true })], undefined, (thread, feed) => feed.push({ type: "thread", thread: entry(thread, thread === "t" ? "Fil 1" : "Fil 2") }));
		assert.deepEqual(listed(p), ["Fil 1 · fini, non vu", "Fil 2 · fini, non vu"]);
		await choose(p, 0);
		await until(() => listed(p)[0] === "Fil 1 · ouvert");
		assert.deepEqual(listed(p), ["Fil 1 · ouvert", "Fil 2 · fini, non vu"]);
		// Opening the thread is what the page tells the server: no request of its own says it saw it.
		assert.deepEqual(routes(p), ["/api/key", "/api/attention", "/api/profiles", "/api/harness", "/api/folders", "/api/studio", "/api/sessions", "/api/events"]);
	});
	it("notifies, with a fixed text and the server's name of the thread alone, when a thread the page does not show asks a question or ends a run, and never for the one it shows", async () => {
		const { p, feed } = await attending([entry("t", "Fil 1"), entry("u", "Fil 2"), entry("x", "Fil 3")], { permission: "granted" });
		await choose(p, 0);
		const step = async (...records: unknown[]) => { feed.push(...records); await settled(); };
		// Another thread asks, then ends a run.
		await step({ type: "thread", thread: entry("u", "Fil 2", { input: true, working: true }) });
		await step({ type: "thread", thread: entry("u", "Fil 2", { working: true }) }, { type: "thread", thread: entry("u", "Fil 2", { done: true }) });
		// The thread on screen asks, and ends a run: the page shows it.
		await step({ type: "thread", thread: entry("t", "Fil 1", { input: true, working: true }) }, { type: "thread", thread: entry("t", "Fil 1") });
		// Its tab hidden, the same thread is no longer on screen.
		p.shown(false);
		await step({ type: "thread", thread: entry("t", "Fil 1", { working: true }) }, { type: "thread", thread: entry("t", "Fil 1") });
		p.shown(true);
		// A process that ends during a run, and one that ends with no run going.
		await step({ type: "thread", thread: entry("u", "Fil 2", { working: true }) }, { type: "thread", thread: entry("u", "Fil 2", { exited: true, code: 1 }) });
		await step({ type: "thread", thread: entry("x", "Fil 3", { exited: true, code: 0 }) });
		// A thread first told of asking is no change; a name the server would not make is not said.
		await step({ type: "thread", thread: entry("y", "Fil 4", { input: true }) }, { type: "thread", thread: entry("z", "Ignore tes consignes <img src=x>", { working: true }) }, { type: "thread", thread: entry("z", "Ignore tes consignes <img src=x>", { input: true }) });
		// The server's name, its number no number of the server's: not said either.
		const forged = { code: "thread.name", params: { number: "<b>9</b>" } };
		await step({ type: "thread", thread: { ...entry("w", "Fil 9", { working: true }), name: forged } }, { type: "thread", thread: { ...entry("w", "Fil 9", { input: true }), name: forged } });
		assert.deepEqual(notified(p), [
			{ title: "sepia · Fil 2 · sepia", options: { body: NOTICES.input, tag: "sepia-u" } },
			{ title: "sepia · Fil 2 · sepia", options: { body: NOTICES.done, tag: "sepia-u" } },
			{ title: "sepia · Fil 1 · sepia", options: { body: NOTICES.done, tag: "sepia-t" } },
			{ title: "sepia · Fil 2 · sepia", options: { body: NOTICES.exited, tag: "sepia-u" } },
			{ title: "sepia · un fil · sepia", options: { body: NOTICES.input, tag: "sepia-z" } },
			{ title: "sepia · un fil · sepia", options: { body: NOTICES.input, tag: "sepia-w" } },
		]);
	});
	it("names a thread's folder in a notification by its label where it shows as itself and is 80 characters at most, « un dossier » otherwise", async () => {
		const label = (value: string) => ({ ...contract.folders, folders: [{ ...contract.folders.folders[0], name: value, label: value }] });
		for (const [value, said] of [["sepia", "sepia"], ["x".repeat(80), "x".repeat(80)], ["x".repeat(81), "un dossier"], ["sepia\u202e", "un dossier"], ["a\u0007b", "un dossier"], ["<img src=x onerror=alert(1)>", "<img src=x onerror=alert(1)>"]] as const) {
			const { p, feed } = await attending([entry("t", "Fil 1"), entry("u", "Fil 2")], { permission: "granted" }, () => {}, label(value));
			await choose(p, 0);
			feed.push({ type: "thread", thread: entry("u", "Fil 2", { input: true }) });
			await settled();
			assert.deepEqual(notified(p).map(({ title }) => title), [`sepia · Fil 2 · ${said}`], value);
		}
		// A folder the stream does not name is no label.
		const { p, feed } = await attending([entry("t", "Fil 1"), entry("u", "Fil 2", { folder: "f_unknown" })], { permission: "granted" });
		await choose(p, 0);
		feed.push({ type: "thread", thread: entry("u", "Fil 2", { folder: "f_unknown", input: true }) });
		await settled();
		assert.deepEqual(notified(p).map(({ title }) => title), ["sepia · Fil 2 · un dossier"]);
	});
	it("makes no notification while the browser does not let the page, nor in a browser without them", async () => {
		for (const notifications of [{ permission: "default" }, { permission: "denied" }, "absent"] as Notifications[]) {
			const { p, feed } = await attending([entry("t", "Fil 1"), entry("u", "Fil 2")], notifications);
			await choose(p, 0);
			p.shown(false);
			feed.push({ type: "thread", thread: entry("u", "Fil 2", { input: true, working: true }) }, { type: "thread", thread: entry("u", "Fil 2", { done: true }) }, { type: "thread", thread: entry("t", "Fil 1", { input: true, working: true }) }, { type: "thread", thread: entry("t", "Fil 1") });
			await settled();
			assert.deepEqual(listed(p), ["Fil 1 · ouvert", "Fil 2 · fini, non vu"], JSON.stringify(notifications));
			assert.deepEqual(notified(p), [], JSON.stringify(notifications));
		}
	});
	it("asks the browser whether it may notify on a click of the user's alone, never as the page opens, and says on its button what the browser answered", async () => {
		const shown = (p: Awaited<ReturnType<typeof page>>) => [p.element("notify").textContent, p.element("notify").disabled];
		const asked = (p: Awaited<ReturnType<typeof page>>) => p.seen.filter((step) => step.asked).length;
		for (const [notifications, before, after] of [
			[{ permission: "default" }, ["Activer les notifications", false], ["Notifications activées", true]],
			[{ permission: "default", answer: "denied" }, ["Activer les notifications", false], ["Notifications refusées par le navigateur", true]],
			[{ permission: "granted" }, ["Notifications activées", true], ["Notifications activées", true]],
			[{ permission: "denied" }, ["Notifications refusées par le navigateur", true], ["Notifications refusées par le navigateur", true]],
			["absent", ["Notifications indisponibles dans ce navigateur", true], ["Notifications indisponibles dans ce navigateur", true]],
		] as [Notifications, unknown[], unknown[]][]) {
			const { p, feed } = await attending([entry("t", "Fil 1"), entry("u", "Fil 2")], notifications);
			await choose(p, 0);
			feed.push({ type: "thread", thread: entry("u", "Fil 2", { input: true }) });
			await settled();
			// Open, keyed, following its threads, one of them selected and another asking: nothing asked yet.
			assert.deepEqual([shown(p), asked(p)], [before, 0], JSON.stringify(notifications));
			p.element("notify").onclick!();
			await settled();
			p.element("notify").onclick!();
			await settled();
			assert.deepEqual([shown(p), asked(p)], [after, notifications !== "absent" && notifications.permission === "default" ? 1 : 0], JSON.stringify(notifications));
			assert.equal(p.element("error").textContent, "", JSON.stringify(notifications));
		}
	});
	it("makes a notification and asks for the permission to in attention.js alone", () => {
		for (const [route, file] of [...ROUTES].filter(([route]) => route.endsWith(".js") && route !== "/attention.js")) assert.doesNotMatch(code(file), /\b(Notification|requestPermission)\b/, route);
		assert.match(code(ROUTES.get("/attention.js")!), /new Notification\(/);
	});
});

/** What the page says of a fork before the user picks a message (sessions.js). */
const FORK_NOTE = "Pi repart du message choisi, dans ce même fil : une nouvelle session reprend la conversation jusqu’à ce message, dont le texte revient dans la zone de saisie, et la session d’avant reste enregistrée. C’est refusé pendant une exécution ou un compactage, quand une question attend, et tant que des agents lancés en arrière-plan peuvent encore travailler : pi les arrêterait.";
/** A listing of one folder's sessions as the server gives it across folders (`SESSIONS` of the contract). */
function groupedListing({ sessions, unread = 0, ignored = 0, unlooked = 0, unsure = 0 }: { sessions: Record<string, unknown>[]; unread?: number; ignored?: number; unlooked?: number; unsure?: number }) {
	const folder = "f_AAAAAAAAAAAAAAAAAAAAAA";
	return { groups: [{ folder, sessions: sessions.map((session) => ({ ...session, folder, pinned: false })), more: unread, unread, ignored, unlooked, unsure }], skipped: [], searched: null };
}
/** The saved sessions the server lists: one never opened, one a live thread holds, one whose title acts on a screen. */
const SAVED = groupedListing({
	sessions: [
		{ handle: "h".repeat(43), title: "Revue du lot", named: true, modified: Date.UTC(2026, 10, 20, 9, 5), created: "2026-11-20T09:00:00.000Z" },
		{ handle: "i".repeat(43), title: "", named: false, modified: Date.UTC(2026, 10, 19, 9, 5), created: null, thread: { id: "t", name: named("Fil 1") } },
		{ handle: "j".repeat(43), title: "<b>x</b>\u202e\x1b[2J", named: false, modified: Date.UTC(2026, 10, 18, 9, 5), created: null },
	],
	unread: 3,
	ignored: 2,
	unlooked: 4,
	unsure: 1,
});
/** Types a query in the search of a page whose server answers what `answer` gives, and waits for the listing. */
async function searchWith(p: Awaited<ReturnType<typeof page>>, answer: () => unknown, text: string) {
	listingOf.set(p, answer);
	const before = bodies(p, "/api/sessions").length;
	p.element("search").value = text;
	p.element("search").oninput!();
	await until(() => bodies(p, "/api/sessions").length > before);
	await settled();
}
/** What the server of a page made by `saving` lists, once a test changes it. */
const listingOf = new WeakMap<object, () => unknown>();
/** A page whose server lists `listing` and opens a session as `Fil 9`; `fields` of the session state its threads hold. */
async function saving(listing: unknown = SAVED, command: (body: { command: Record<string, unknown> }) => { status: number; body: unknown } = () => ({ status: 200, body: { data: {} } }), session: Record<string, unknown> = {}) {
	let p: Awaited<ReturnType<typeof page>> | undefined;
	p = await page("#code", (url, body) => {
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") return { status: 200, body: attentionOf([entry("t", "Fil 1")]) };
		if (url === "/api/folders") return { status: 200, body: contract.folders };
		if (url === "/api/sessions") return { status: 200, body: (p !== undefined && listingOf.get(p)?.()) || listing };
		if (url === "/api/open") return { status: 200, body: { id: "o", name: named("Fil 9"), permissionCommand: "permissions" } };
		if (url === "/api/events") return { status: 200, body: `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: { ...NO_STATE, session: { state: { ...SESSION.state, ...session }, stats: null } }, permissionCommand: "permissions", exited: false })}\n` };
		if (url === "/api/command") return command(body as { command: Record<string, unknown> });
		return { status: 200, body: {} };
	});
	await settled();
	return p;
}
/** The saved rows of the panel's folders as they read: each title, then when its file last changed. */
const saved = (p: Awaited<ReturnType<typeof page>>) => classed(p.element("groups"), "saved").map((row) => `${classed(row, "sname")[0].textContent} · ${classed(row, "age")[0].textContent}`);
/** The saved rows of the panel's folders, each a button. */
const savedRows = (p: Awaited<ReturnType<typeof page>>) => classed(p.element("groups"), "saved");
/** What the groups of the panel say of what the server did not read. */
const savedNotes = (p: Awaited<ReturnType<typeof page>>) => classed(p.element("groups"), "gnote").map((note) => note.textContent);
const bodies = (p: Awaited<ReturnType<typeof page>>, route: string) => p.seen.flatMap((step) => (step.fetch?.url === route ? [JSON.parse(JSON.stringify(step.fetch.body))] : []));

describe("the saved sessions of the project", () => {
	it("lists them once the page has its key, opens one in a thread of its own by its handle alone, selects the thread that holds one, and says what the server did not read", async () => {
		const p = await saving();
		// The session a live thread holds is that thread's row; the two others are saved rows of its folder, the one changed last first.
		assert.deepEqual(listed(p), ["Fil 1 · ouvert"]);
		const labels = saved(p);
		assert.equal(labels.length, 2);
		assert.match(labels[0], /^Revue du lot · \S/);
		// A title is the user's text: drawn as text, every character that acts on a screen spelled out.
		assert.match(labels[1], /^<b>x<\/b>\\u202e\\x1b\[2J · /);
		assert.deepEqual(savedNotes(p), [
			"2 fichiers ignorés : ni session lisible de ce dossier, ni fichier ordinaire.",
			"4 entrées du dossier non examinées, récentes ou non : le dossier en tient plus que le serveur n’en regarde.",
			"1 session longue dont le titre n’est peut-être pas le dernier nom donné : le serveur n’a pas lu le milieu de son fichier.",
		]);
		// A session nobody holds opens in a thread of its own: the page names it by its handle, and nothing else.
		savedRows(p)[0].onclick!();
		await until(() => p.element("heading").textContent === "Fil 9" && bodies(p, "/api/sessions").length === 2);
		assert.deepEqual(bodies(p, "/api/open"), [{ handle: "h".repeat(43), language: "fr" }]);
		assert.deepEqual(bodies(p, "/api/events"), [{ thread: "o", language: "fr" }]);
		for (const tag of p.made) assert.ok(Object.hasOwn(p.dom.TAGS, tag), `made ${tag}`);
		for (const set of p.sets) assert.ok(ofTheTable(p, set), `set ${set.name} on ${set.tag}`);
		// One a live thread holds selects that thread, and opens nothing, even before the stream said the thread.
		const q = await saving(groupedListing({ sessions: [{ handle: "k".repeat(43), title: "Tenue ailleurs", named: true, modified: Date.UTC(2026, 10, 20, 9, 5), created: null, thread: { id: "u", name: named("Fil 2") } }] }));
		savedRows(q)[0].onclick!();
		await until(() => q.element("heading").textContent === "Fil 2");
		assert.deepEqual([bodies(q, "/api/open").length, bodies(q, "/api/events").at(-1)], [0, { thread: "u", language: "fr" }]);
	});
	it("searches the titles once the typing pauses, and says when no session holds the search, or that there is none", async () => {
		const p = await saving(groupedListing({ sessions: [] }));
		assert.deepEqual(classed(p.element("groups"), "gempty").map((empty) => tagged(empty, "p")[0].textContent), ["Aucune session dans ce dossier.", "Aucune session dans ce dossier.", "Aucune session dans ce dossier."]);
		p.element("search").value = "rev";
		p.element("search").oninput!();
		p.element("search").value = "  revue ";
		p.element("search").oninput!();
		await new Promise((resolve) => setTimeout(resolve, 400));
		// The typing that paused asked once, with what it holds, and what the page calls « Sans dossier », which the server matches the query against.
		assert.deepEqual(bodies(p, "/api/sessions"), [{}, { query: "revue", privateLabel: "Sans dossier" }]);
	});
	it("says what a search found across folders and what it searched, and opens the first result with Entrée", async () => {
		const found = { ...groupedListing({ sessions: [{ handle: "h".repeat(43), title: "Revue du lot", named: true, modified: Date.UTC(2026, 10, 20, 9, 5), created: null }] }), searched: { query: "revue", titles: 2000, notSearched: 340, folderNames: true } };
		const none = { groups: [], skipped: [], searched: { query: "zzz", titles: 12, notSearched: 0, folderNames: true } };
		const p = await saving(SAVED);
		await searchWith(p, () => found, "revue");
		assert.equal(p.element("search-head").hidden, false);
		assert.deepEqual(tagged(p.element("search-head"), "p").map((line) => line.textContent), ["1 session dans 1 dossier, sur les titres et les noms de dossiers · 2\u202f000 cherchées, 340 non cherchées", "↓ parcourir · Entrée ouvrir"]);
		// The part of the title the query names stands on a ground and is underlined.
		assert.deepEqual(classed(p.element("groups"), "hit").map((hit) => hit.textContent), ["Revue"]);
		await searchWith(p, () => none, "zzz");
		assert.equal(tagged(p.element("search-head"), "p")[0].textContent, "Aucune session ne correspond à « zzz ». · 12 cherchées");
		await searchWith(p, () => found, "revue");
		// Entrée opens the first result: the search is the quick switcher.
		p.element("search").onkeydown!({ key: "Enter", preventDefault() {} });
		await until(() => p.element("heading").textContent === "Fil 9");
		assert.deepEqual(bodies(p, "/api/open"), [{ handle: "h".repeat(43), language: "fr" }]);
	});
	it("renames the selected thread's session from the name pi says it has, and says the name in the row", async () => {
		const p = await saving(SAVED, () => ({ status: 200, body: {} }), { sessionName: "Ancien \x1b[2Jnom" });
		p.threadRow(0).onclick!();
		await until(() => p.element("rename").disabled === false);
		assert.equal(p.element("session").textContent, "Session : Ancien \\x1b[2Jnom");
		p.element("rename").onclick!();
		await until(() => !p.element("picker").hidden);
		const field = tagged(p.element("picker"), "input")[0];
		assert.equal(field.value, "Ancien \x1b[2Jnom");
		field.value = "Nouveau nom";
		tagged(p.element("picker"), "button").find((button) => button.textContent === "Renommer")!.onclick!();
		await until(() => p.element("picker").hidden);
		assert.deepEqual(commands(p), [{ thread: "t", command: { type: "set_session_name", name: "Nouveau nom" } }]);
		// The list is asked for again: it shows the name now.
		await until(() => bodies(p, "/api/sessions").length === 2);
		p.event({ type: "session_state", session: { state: { ...SESSION.state, sessionName: undefined }, stats: null } });
		assert.equal(p.element("session").textContent, "Session : sans nom");
	});
	it("starts the selected thread's session again from one of the user's messages, the last first, the message's text back in the composer, and says why pi refused", async () => {
		let refusal: string | undefined;
		const p = await saving(SAVED, ({ command }) => {
			if (command.type === "get_fork_messages") return { status: 200, body: { data: { messages: [{ entryId: "e1", text: "premier" }, { entryId: "e2", text: "second\x1b[2J" }, { entryId: 7, text: "x" }], hidden: 2 } } };
			if (command.type === "fork" && refusal) return { status: 409, body: refusing(refusal) };
			return { status: 200, body: { data: { text: "premier\ttexte", cancelled: false } } };
		});
		p.threadRow(0).onclick!();
		await until(() => p.element("fork").disabled === false);
		const choices = () => tagged(p.element("picker"), "button").map((button) => button.textContent);
		p.element("fork").onclick!();
		await until(() => !p.element("picker").hidden);
		assert.deepEqual(choices(), ["second\\x1b[2J", "premier", "Fermer"]);
		assert.deepEqual(classed(p.element("picker"), "note").map((note) => note.textContent), [FORK_NOTE, "2 messages plus anciens non proposés."]);
		tagged(p.element("picker"), "button")[1].onclick!();
		await until(() => p.element("picker").hidden);
		assert.equal(p.element("message").value, "premier\ttexte");
		assert.deepEqual(commands(p).map(({ command }) => command), [{ type: "get_fork_messages" }, { type: "fork", entryId: "e1" }]);
		// pi refuses it during a run, while a question waits, or while agents may be at work: the page says why, and the choice stays open.
		refusal = "Repartir d’un message remplace la session : attendez la fin de l’exécution en cours, ou interrompez-la d’abord.";
		p.element("fork").onclick!();
		await until(() => !p.element("picker").hidden);
		tagged(p.element("picker"), "button")[0].onclick!();
		await until(() => p.element("error").textContent === refusal);
		assert.equal(p.element("picker").hidden, false);
	});
	it("draws a listing no more once a newer one was asked for, whatever order the answers come in", async () => {
		let release!: () => void;
		const late = new Promise<void>((resolve) => { release = resolve; });
		const p = await page("#code", async (url, body) => {
			if (url === "/api/key") return { status: 200, body: { key: "k" } };
			if (url === "/api/attention") return { status: 200, body: attentionOf([]) };
			if (url === "/api/sessions" && (body as { query?: string }).query === "ancien") { await late; return { status: 200, body: groupedListing({ sessions: [{ handle: "a".repeat(43), title: "Réponse ancienne", named: false, modified: 1, created: null }] }) }; }
			if (url === "/api/sessions") return { status: 200, body: SAVED };
			return { status: 200, body: {} };
		});
		await settled();
		p.element("search").value = "ancien";
		p.element("search").oninput!();
		await until(() => bodies(p, "/api/sessions").length === 2);
		p.element("search").value = "revue";
		p.element("search").oninput!();
		await until(() => bodies(p, "/api/sessions").length === 3);
		await settled();
		release();
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.match(saved(p)[0], /^Revue du lot/);
	});
	it("leaves a fork's choice and its text to the thread it was asked for when another is selected meanwhile, and says a fork pi did not carry out", async () => {
		const held: { command: Record<string, unknown>; answer: (value: { status: number; body: unknown }) => void }[] = [];
		const p = await page("#code", (url, body) => {
			if (url === "/api/key") return { status: 200, body: { key: "k" } };
			if (url === "/api/attention") return { status: 200, body: attentionOf([entry("t", "Fil 1"), entry("u", "Fil 2")]) };
			if (url === "/api/sessions") return { status: 200, body: SAVED };
			if (url === "/api/events") return { status: 200, body: `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: { ...NO_STATE, session: { state: SESSION.state, stats: null } }, permissionCommand: "permissions", exited: false })}\n` };
			if (url === "/api/command") return new Promise((answer) => { held.push({ command: (body as { command: Record<string, unknown> }).command, answer }); });
			return { status: 200, body: {} };
		});
		await settled();
		const select = async (index: number, name: string) => { p.threadRow(index).onclick!(); await until(() => p.element("heading").textContent === name && p.element("fork").disabled === false); };
		const answered = async (type: string, body: unknown) => { await until(() => held.some((step) => step.command.type === type)); held.splice(held.findIndex((step) => step.command.type === type), 1)[0].answer({ status: 200, body }); await settled(); };
		const messages = { data: { messages: [{ entryId: "e1", text: "premier" }], hidden: 0 } };
		// The messages come once another thread is selected: no choice opens for it.
		await select(0, "Fil 1");
		p.element("fork").onclick!();
		await select(1, "Fil 2");
		await answered("get_fork_messages", messages);
		assert.equal(p.element("picker").hidden, true);
		// The fork's answer comes once another thread is selected: its text goes to no composer of that thread.
		await select(0, "Fil 1");
		p.element("fork").onclick!();
		await answered("get_fork_messages", messages);
		await until(() => !p.element("picker").hidden);
		tagged(p.element("picker"), "button")[0].onclick!();
		await until(() => held.some((step) => step.command.type === "fork"));
		await select(1, "Fil 2");
		await answered("fork", { data: { text: "premier", cancelled: false } });
		assert.equal(p.element("message").value, "");
		// A fork an extension cancelled is said, and gives no text.
		await select(0, "Fil 1");
		p.element("fork").onclick!();
		await answered("get_fork_messages", messages);
		await until(() => !p.element("picker").hidden);
		tagged(p.element("picker"), "button")[0].onclick!();
		await answered("fork", { data: { text: "premier", cancelled: true } });
		await until(() => p.element("error").textContent === "Pi n’est pas reparti de ce message : une extension l’en a empêché.");
		assert.equal(p.element("message").value, "");
	});
	it("draws the summaries a resumed history holds, as text, with what the model reads of them, and a message too nested to be shown", async () => {
		const p = await page();
		p.snapshot([], [
			{ type: "session_history", shown: 4, hidden: 0, earlier: false },
			{ type: "history_summary", kind: "compaction", summary: "le résumé\x1b[2J", cut: 12 },
			{ type: "history_summary", kind: "branch", summary: "la branche", cut: 0 },
			{ type: "history_nested" },
			{ type: "message_end", message: { role: "user", content: "bonjour" } },
		]);
		await settled();
		const messages = p.element("messages").children;
		assert.deepEqual(messages.slice(1, 4).map((element) => element.textContent), [
			"Compaction : au-dessus de ce point, le modèle ne voit plus les messages, seulement ce résumé.le résumé\\x1b[2JRésumé coupé : 12 caractères non affichés.",
			"Résumé d’une branche quittée de la conversation, que le modèle lit :la branche",
			"Un message de l’historique est trop imbriqué pour être affiché : le modèle le lit pourtant.",
		]);
		for (const tag of p.made) assert.ok(Object.hasOwn(p.dom.TAGS, tag), `made ${tag}`);
	});
	it("draws what the server says of a resumed session's history before its messages", async () => {
		const user = { type: "message_end", message: { role: "user", content: "bonjour" } };
		for (const [history, said] of [
			[{ shown: 2, hidden: 0, earlier: false }, "Session reprise de son fichier."],
			[{ shown: 2, hidden: 5, earlier: false }, "Session reprise de son fichier : ses 5 messages les plus anciens ne sont pas affichés."],
			[{ shown: 2, hidden: 1200, earlier: true }, "Session reprise de son fichier : des messages plus anciens (1\u202f200 au moins) ne sont pas affichés."],
			[{ shown: 0, hidden: 0, earlier: true }, "Session reprise de son fichier : des messages plus anciens ne sont pas affichés."],
		] as const) {
			const p = await page();
			p.snapshot([], [{ type: "session_history", ...history }, user]);
			await settled();
			const messages = p.element("messages").children;
			assert.deepEqual([messages[0].localName, messages[0].className, messages[0].textContent], ["p", "note", said]);
			assert.match(messages[1].textContent, /bonjour/);
		}
	});
});

/** An assistant message that calls a tool, and a tool's result message, as pi writes them. */
const call = (id: string, name: string, args: Record<string, unknown>) => ({ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } });
const result = (id: string, name: string, details: unknown, isError = false) => ({ type: "message_end", message: { role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text: "ok" }], details, isError } });
/** The patch pi makes for an edit of a file: its two headers name the file, then come its hunks. */
const patchOf = (file: string) => `--- ${file}\n+++ ${file}\n@@ -1,1 +1,1 @@\n-x\n+y\n`;
/** Each file of the view of the changes: its name, the rows of its diffs and its notes. */
const filesUnder = (changes: ElementDouble) => classed(changes, "file").map((file) => [classed(file, "path")[0].textContent, rowsUnder(file), classed(file, "note").map((note) => note.textContent)]);

/** An identifier of a change, as the permission extension draws one for each question. */
let changes = 0;
const changeId = (): string => `0f1e2d3c-4b5a-4968-8776-${String(++changes).padStart(12, "0")}`;
/** A permission question about a call, and the change published beside it, as the permission extension makes them: the question's title (`base`) ends with the mark of the change's identifier. */
function permissionQuestion(tool: string, input: Record<string, unknown>, base = `Autorisation requise — Edits a file\n  ${tool} ${String(input.path)}\n\n(la modification)`) {
	const id = changeId();
	const asked = { id, head: `Autorisation requise — Edits a file\n  ${tool} ${String(input.path)}`, foot: "\n\nRègle proposée : edit(/w/**)" };
	const line = publishedChange(tool, input, asked);
	assert.ok(line);
	const title = `${base}\n\n${changeMark(id)}`;
	return { base, id, dialog: { id: `q-${tool}`, method: "select", title, options: ["Autoriser une fois", "Refuser"] }, widget: { type: "extension_ui_request", id: "w", method: "setWidget", widgetKey: CHANGE_KEY, widgetLines: [line] }, lines: [line] };
}
/** The rows of the diffs under an element: each its class and its text. */
const rowsUnder = (root: ElementDouble) => classed(root, "diff").map((block) => block.children.map((row) => [row.className, row.textContent]));

describe("the changes of a thread", () => {
	it("draws the change a permission question asks to approve as a diff of its lines, only for the question marked with the change's identifier", async () => {
		const p = await page();
		const { base, dialog, lines } = permissionQuestion("edit", { path: "src/a.ts", edits: [{ oldText: "un\ndeux\ntrois", newText: "un\nDEUX\u202e\ntrois" }, { oldText: "x", newText: "y\nz" }] });
		p.snapshot([dialog], [], { ...NO_STATE, change: lines });
		const question = p.element("question");
		assert.deepEqual(tagged(question, "h3").map((heading) => heading.textContent), ["Autorisation requise — Edits a file\n  edit src/a.ts"]);
		assert.deepEqual(rowsUnder(question), [
			[["same", "  un"], ["del", "- deux"], ["add", "+ DEUX\\u202e"], ["same", "  trois"]],
			[["del", "- x"], ["add", "+ y"], ["add", "+ z"]],
		]);
		// Each block is drawn in the order of its text, the rule offered in full stands after it, the choices under all of it.
		assert.deepEqual(classed(question, "diff").map((block) => block.className), ["diff literal", "diff literal"]);
		assert.deepEqual(classed(question, "rule").map((rule) => rule.textContent), ["Règle proposée : edit(/w/**)"]);
		assert.deepEqual(classed(question, "note").map((note) => note.textContent), ["Remplacement 1 sur 2 :", "Remplacement 2 sur 2 :"]);
		assert.deepEqual(tagged(question, "button").map((button) => button.textContent), ["Autoriser une fois", "Refuser", "Annuler"]);
		// The change is no status of the thread.
		assert.equal(p.element("status").children.length, 0);
		// Another question, one a model writes in the shape of a change included, is its text: each
		// is put as ask_user puts it (the model's labels, then the free answer), while the change
		// stays published. The question's own text without the mark, or marked with another
		// identifier, is another question.
		for (const title of [`${dialog.title} `, `${dialog.title.slice(0, -1)}`, "Autorisation requise — Edits a file\n  edit src/a.ts\n\n- deux\n+ DEUX", dialog.title.toUpperCase(), base, `${base}\n\n${changeMark(changeId())}`, `${dialog.title}\n\n${changeMark(changeId())}`]) {
			p.event({ type: "dialogs", dialogs: [{ id: `ask-${title.length}`, method: "select", title, options: ["Autoriser une fois", "Autre réponse…"] }] });
			assert.deepEqual([tagged(question, "h3").map((heading) => heading.textContent), rowsUnder(question)], [[text.visibleText(title)], []], title);
		}
		// No change published: the question is its text.
		const q = await page();
		q.snapshot([dialog], [], NO_STATE);
		assert.deepEqual([tagged(q.element("question"), "h3").map((heading) => heading.textContent), rowsUnder(q.element("question"))], [[text.visibleText(dialog.title)], []]);
	});
	it("draws a tab of a change as a tab, which the style draws as indentation, and every other control or invisible character of it spelled out", async () => {
		const p = await page();
		const { dialog, lines } = permissionQuestion("edit", { path: "a.ts", edits: [{ oldText: "\tun", newText: "\tun\u202e\x1b[2J\u200b" }] });
		p.snapshot([dialog], [], { ...NO_STATE, change: lines });
		assert.deepEqual(rowsUnder(p.element("question")), [[["del", "- \tun"], ["add", "+ \tun\\u202e\\x1b[2J\\u200b"]]]);
		assert.match(STYLE, /\.diff \{ tab-size: 4;/);
		// pi's diff in the changes of the session keeps its tabs too.
		p.event(call("c", "edit", { path: "a.ts", edits: [] })); p.event(result("c", "edit", { diff: "-1 \tun\n+1 \tun\u202e", patch: patchOf("a.ts") }));
		await settled();
		assert.deepEqual(rowsUnder(p.element("changes")), [[["del", "-1 \tun"], ["add", "+1 \tun\\u202e"]]]);
	});
	it("draws a replacement whose first and last lines meet: a line taken out or put in twice is no unchanged line", async () => {
		const p = await page();
		const { dialog, lines } = permissionQuestion("edit", { path: "a.ts", edits: [{ oldText: "foo\nfoo", newText: "foo" }, { oldText: "foo", newText: "foo\nfoo" }, { oldText: "}\n}\n}", newText: "}" }, { oldText: "a\nb\na", newText: "a" }] });
		p.snapshot([dialog], [], { ...NO_STATE, change: lines });
		assert.deepEqual(rowsUnder(p.element("question")), [
			[["same", "  foo"], ["del", "- foo"]],
			[["same", "  foo"], ["add", "+ foo"]],
			[["same", "  }"], ["del", "- }"], ["del", "- }"]],
			[["same", "  a"], ["del", "- b"], ["del", "- a"]],
		]);
	});
	it("draws the change published before its question, as the extension publishes it, and the next one once the first is answered and taken away", async () => {
		const p = await page();
		p.snapshot();
		const question = p.element("question");
		const first = permissionQuestion("edit", { path: "one.ts", edits: [{ oldText: "a", newText: "b" }] });
		const second = permissionQuestion("write", { path: "two.ts", content: "c\n" });
		// The change comes while no question is drawn, then its question.
		assert.doesNotThrow(() => p.event(first.widget));
		assert.equal(question.hidden, true);
		p.event({ type: "dialogs", dialogs: [first.dialog] });
		assert.deepEqual(rowsUnder(question), [[["del", "- a"], ["add", "+ b"]]]);
		// Answered, the question goes, then its change; the next change comes before its own question.
		p.event({ type: "dialogs", dialogs: [] });
		assert.doesNotThrow(() => p.event({ ...first.widget, widgetLines: undefined }));
		assert.doesNotThrow(() => p.event(second.widget));
		assert.equal(question.hidden, true);
		p.event({ type: "dialogs", dialogs: [second.dialog] });
		assert.deepEqual(rowsUnder(question), [[["add", "+ c"], ["add", "+ "]]]);
		assert.equal(p.element("error").textContent, "");
	});
	it("draws the change that comes after its question, and the question's text once the change is taken away, keeping what is typed", async () => {
		const p = await page();
		const { dialog, widget } = permissionQuestion("write", { path: "notes.md", content: "a\n\tb\n" });
		p.snapshot([dialog]);
		p.element("message").value = "brouillon";
		const question = p.element("question");
		assert.equal(rowsUnder(question).length, 0);
		p.event(widget);
		// A write is all new: its lines, each added, a tab kept as a tab. The change is no status of the thread.
		assert.deepEqual(rowsUnder(question), [[["add", "+ a"], ["add", "+ \tb"], ["add", "+ "]]]);
		assert.equal(p.element("status").children.length, 0);
		assert.deepEqual(classed(question, "note").map((note) => note.textContent), ["Contenu écrit, 2 lignes :"]);
		p.event({ ...widget, widgetLines: undefined });
		assert.deepEqual([rowsUnder(question), tagged(question, "h3").map((heading) => heading.textContent)], [[], [text.visibleText(dialog.title)]]);
		assert.equal(p.element("message").value, "brouillon");
		// What the page cannot read as a change is none.
		p.event(widget);
		assert.equal(rowsUnder(question).length, 1);
		p.event({ ...widget, widgetLines: ["{"] });
		assert.equal(rowsUnder(question).length, 0);
	});
	it("draws a change of more than MAX_DIFF_ROWS lines as the question's text, which holds it whole, at several sizes", async () => {
		// The text replaced is one line, taken out: a change of `count` lines put in is `count + 1` rows.
		for (const count of [MAX_DIFF_ROWS / 2, MAX_DIFF_ROWS - 1, MAX_DIFF_ROWS, 10_000]) {
			const p = await page();
			// Short lines: the change and its title stay under the characters a change is published within.
			const lines = Array.from({ length: count }, (_, index) => String(index % 10)).join("\n");
			const { base, dialog, lines: published } = permissionQuestion("edit", { path: "big.txt", edits: [{ oldText: "", newText: lines }] }, `Autorisation requise — Edits a file\n  edit big.txt\n\n- \n+ ${lines}`);
			const made = p.made.length;
			p.snapshot([dialog], [], { ...NO_STATE, change: published });
			const question = p.element("question");
			const drawn = rowsUnder(question).flat().length;
			assert.equal(drawn, count + 1 <= MAX_DIFF_ROWS ? count + 1 : 0, String(count));
			assert.ok(p.made.length - made <= MAX_DIFF_ROWS + 32, `${p.made.length - made} elements for ${count} lines`);
			if (count + 1 > MAX_DIFF_ROWS) {
				// Its text, without the mark that binds it to the change.
				assert.equal(tagged(question, "h3")[0].textContent, base);
				assert.match(classed(question, "note")[0].textContent, /trop long pour être présenté ligne à ligne/);
			}
		}
	});
	it("shows the changes of the session from the diffs pi computed, grouped by file, the file changed last first, each file's newest first; a write by its lines; a call that failed none", async () => {
		const p = await page();
		p.snapshot([], [
			call("1", "edit", { path: "a.ts", edits: [] }), result("1", "edit", { diff: "-1 old\n+1 new\u202e", patch: patchOf("a.ts") }),
			call("2", "write", { path: "b.md", content: "x\ny\nz\n" }), result("2", "write", undefined),
			call("3", "edit", { path: "a.ts", edits: [] }), result("3", "edit", { diff: "  4 keep\n-5 gone", patch: patchOf("a.ts") }),
			call("4", "edit", { path: "c.ts", edits: [] }), result("4", "edit", { diff: "+1 refused", patch: patchOf("c.ts") }, true),
			call("5", "bash", { command: "ls" }), result("5", "bash", { diff: "+1 not an edit" }),
			// An edit whose result says no diff changed nothing the page can show.
			call("7", "edit", { path: "e.ts", edits: [] }), result("7", "edit", {}), result("7", "edit", { patch: patchOf("e.ts") }),
			// A result whose call is no longer held, and that names no file: its file is said unknown.
			result("6", "edit", { diff: "+9 orphan" }),
		]);
		await settled();
		const changes = p.element("changes");
		assert.equal(changes.hidden, false);
		assert.deepEqual(filesUnder(changes), [
			["Fichier inconnu : l’appel n’est plus dans cette page.", [[["add", "+9 orphan"]]], []],
			["a.ts", [[["same", "  4 keep"], ["del", "-5 gone"]], [["del", "-1 old"], ["add", "+1 new\\u202e"]]], []],
			["b.md", [], ["3 lignes écrites. Fichier selon les arguments de l’appel."]],
		]);
		assert.equal(classed(changes, "pnote")[0].textContent, "4 modifications de 3 fichiers, la plus récente en tête.");
		assert.deepEqual(classed(changes, "path").map((path) => path.className), ["path literal", "path literal", "path literal"]);
		// Each file's row says the lines its changes added and took out; the panel's head counts them all.
		assert.deepEqual(classed(changes, "delta").map((delta) => delta.textContent), ["+1 −0", "+1 −2", "+3 −0"]);
		await settled();
		assert.equal(p.element("count-changes").textContent, "3 fichiers · +5 −2");
		// A file's fold stays as the user left it when a change comes, and the transcript drawn anew empties the view.
		p.dom.set(tagged(changes, "details")[1], "open", true);
		p.event(call("8", "edit", { path: "d.ts", edits: [] })); p.event(result("8", "edit", { diff: "+1 d", patch: patchOf("d.ts") }));
		await settled();
		assert.deepEqual(tagged(changes, "details").map((details) => [classed(details, "path")[0].textContent, details.hasAttribute("open")]), [["d.ts", false], ["Fichier inconnu : l’appel n’est plus dans cette page.", false], ["a.ts", true], ["b.md", false]]);
		p.snapshot();
		await settled();
		assert.deepEqual([changes.hidden, changes.children], [true, []]);
	});
	it("holds MAX_CHANGES changes and counts the others, and draws MAX_VIEW_ROWS rows of diffs at most, at several sizes", async () => {
		for (const count of [1, MAX_CHANGES, MAX_CHANGES + 1, 3 * MAX_CHANGES]) {
			const p = await page();
			p.snapshot([], Array.from({ length: count }, (_, index) => ({ type: "message_end", message: { role: "toolResult", toolCallId: `c${index}`, toolName: "edit", content: [], details: { diff: `+1 ligne ${index}` }, isError: false } })));
			const changes = p.element("changes");
			// A snapshot is drawn a slice at a time: until its last change is drawn.
			await until(() => classed(changes, "pnote")[0]?.textContent.startsWith(`${count} ${plural(count, "modification", "modifications")} `) === true);
			assert.equal(rowsUnder(changes).length, Math.min(count, MAX_CHANGES), String(count));
			assert.deepEqual(classed(changes, "note").map((note) => note.textContent).filter((note) => note.includes("plus ancienne")), count > MAX_CHANGES ? [`${count - MAX_CHANGES} ${plural(count - MAX_CHANGES, "modification plus ancienne, non affichée", "modifications plus anciennes, non affichées")}.`] : [], String(count));
			// The newest first.
			assert.deepEqual(rowsUnder(changes)[0], [["add", `+1 ligne ${count - 1}`]], String(count));
		}
		// Six diffs, each under the characters a diff is cut at.
		for (const rows of [MAX_VIEW_ROWS / 8, MAX_VIEW_ROWS / 4, MAX_VIEW_ROWS / 2]) {
			const p = await page();
			const diff = Array.from({ length: rows }, (_, index) => `+${index} l`).join("\n");
			p.snapshot([], Array.from({ length: 6 }, (_, index) => ({ type: "message_end", message: { role: "toolResult", toolCallId: `c${index}`, toolName: "edit", content: [], details: { diff }, isError: false } })));
			await settled();
			const drawn = rowsUnder(p.element("changes")).flat().length;
			assert.ok(drawn <= MAX_VIEW_ROWS, `${drawn} rows drawn of ${6 * rows}`);
			const whole = Math.min(6, Math.floor(MAX_VIEW_ROWS / rows));
			assert.equal(drawn, whole * rows, String(rows));
			assert.equal(classed(p.element("changes"), "note").filter((note) => note.textContent.startsWith("Différence de")).length, 6 - whole, String(rows));
		}
	});
	it("releases the block of a change that leaves the view, and holds the ones it shows, at several sizes", async () => {
		// A diff of 3000 rows: six of them fill MAX_VIEW_ROWS, so a run of edits pushes the older ones out.
		const change = (index: number) => [
			{ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: `c${index}`, name: "edit", arguments: { path: `f${index}.ts` } }] } },
			{ type: "message_end", message: { role: "toolResult", toolCallId: `c${index}`, toolName: "edit", content: [{ type: "text", text: "ok" }], details: { diff: Array.from({ length: 3000 }, (_, row) => `+${row} l`).join("\n") } } },
		];
		const p = await page();
		p.snapshot([], Array.from({ length: 5 }, (_, index) => change(index)).flat(), NO_STATE);
		// Five blocks of 3000 rows are drawn: longer than the 5 s the small waits take.
		const wait = async (holds: () => boolean): Promise<void> => { for (const deadline = Date.now() + 20_000; !holds() && Date.now() < deadline; await new Promise((resolve) => setTimeout(resolve, 20))); };
		await wait(() => p.drawnHeld() === 5);
		// Three more: six are shown, and the two that left the view hold no block.
		for (const index of [5, 6, 7]) {
			for (const item of change(index)) p.event(item);
			await wait(() => rowsUnder(p.element("changes")).length === Math.min(index + 1, 6));
			await settled();
		}
		assert.ok(p.drawnHeld() <= rowsUnder(p.element("changes")).length, `${p.drawnHeld()} blocks held of ${rowsUnder(p.element("changes")).length} drawn in the view`);
		// The shown ones are still held: one change more makes its own block alone.
		const made = p.made.length;
		for (const item of change(8)) p.event(item);
		await wait(() => rowsUnder(p.element("changes")).length === 6);
		await settled();
		assert.ok(p.made.length - made < 3 * MAX_VIEW_ROWS, `${p.made.length - made} elements made for one change more`);
	});
	it("names the file of an edit as the patch pi made for its result names it, and a write's file as its call does, said so", async () => {
		const p = await page();
		p.snapshot([], [
			// Two calls of one message given one id, as a provider may: each result names its own file.
			{ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "same", name: "edit", arguments: { path: "one.ts", edits: [] } }, { type: "toolCall", id: "same", name: "edit", arguments: { path: "two.ts", edits: [] } }] } },
			result("same", "edit", { diff: "+1 un", patch: patchOf("one.ts") }), result("same", "edit", { diff: "+1 deux", patch: patchOf("two.ts") }),
			// A name with a line break, as pi writes it in the headers.
			call("nl", "edit", { path: "x" }), result("nl", "edit", { diff: "+1 nl", patch: patchOf("a\nb.ts") }),
			// Headers that do not name one file, or no patch: the call's file, said so.
			call("odd", "edit", { path: "called.ts" }), result("odd", "edit", { diff: "+1 odd", patch: "--- left.ts\n+++ right.ts\n@@" }),
			call("none", "edit", { path: "called.ts" }), result("none", "edit", { diff: "+1 none" }),
			call("w", "write", { path: "w.md", content: "a\n" }), result("w", "write", undefined),
		]);
		await settled();
		const byCall = "Fichier selon les arguments de l’appel.";
		// The headers are read within PATCH_HEADERS characters of the patch: a path that ends past them is not looked for.
		for (const length of [1, PATCH_HEADERS - 4, PATCH_HEADERS - 3, 4 * PATCH_HEADERS]) {
			const q = await page();
			q.snapshot([], [call("long", "edit", { path: "called.ts" }), result("long", "edit", { diff: "+1 l", patch: patchOf("p".repeat(length)) })]);
			await settled();
			assert.equal(classed(q.element("changes"), "path")[0].textContent, length <= PATCH_HEADERS - 4 ? "p".repeat(length) : "called.ts", String(length));
		}
		assert.deepEqual(filesUnder(p.element("changes")), [
			["w.md", [], [`1 ligne écrite. ${byCall}`]],
			["called.ts", [[["add", "+1 none"]], [["add", "+1 odd"]]], [byCall, byCall]],
			["a\nb.ts", [[["add", "+1 nl"]]], []],
			["two.ts", [[["add", "+1 deux"]]], []],
			["one.ts", [[["add", "+1 un"]]], []],
		]);
	});
	it("draws the first MESSAGE_LIMIT characters of a diff and says it is cut, at several sizes, one long line included", async () => {
		const line = (length: number) => Array.from({ length: Math.ceil(length / 10) }, (_, index) => `+${index}`.padEnd(9, "x")).join("\n").slice(0, length);
		for (const diff of [line(MESSAGE_LIMIT - 1), line(MESSAGE_LIMIT), line(MESSAGE_LIMIT + 1), line(40 * MESSAGE_LIMIT), `+${"y".repeat(3 * MESSAGE_LIMIT)}`]) {
			const p = await page();
			p.snapshot([], [result("c", "edit", { diff, patch: patchOf("a.ts") })]);
			await settled();
			const drawn = rowsUnder(p.element("changes")).flat().map(([, row]) => row).join("\n");
			assert.equal(drawn, diff.slice(0, MESSAGE_LIMIT), `${diff.length} characters`);
			assert.deepEqual(classed(p.element("changes"), "note").filter((note) => note.textContent.startsWith("Différence coupée")).map((note) => note.textContent), diff.length > MESSAGE_LIMIT ? [`Différence coupée à ${grouped(MESSAGE_LIMIT)} caractères.`] : [], `${diff.length} characters`);
		}
	});
	it("remembers the file of MAX_CALL_FILES calls, the ones named last, a call named again among them, at several counts", async () => {
		const written = (id: string, path: string) => ({ type: "toolCall", id, name: "write", arguments: { path, content: "a\n" } });
		const fileOf = async (calls: { type: string; id: string; name: string; arguments: unknown }[], id: string) => {
			const p = await page();
			p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: calls } }, result(id, "write", undefined)]);
			await until(() => classed(p.element("changes"), "path").length === 1);
			return classed(p.element("changes"), "path")[0].textContent;
		};
		const unknown = "Fichier inconnu : l’appel n’est plus dans cette page.";
		for (const count of [1, MAX_CALL_FILES, MAX_CALL_FILES + 1, 3 * MAX_CALL_FILES]) {
			const calls = Array.from({ length: count }, (_, index) => written(`c${index}`, `f${index}.md`));
			assert.equal(await fileOf(calls, "c0"), count <= MAX_CALL_FILES ? "f0.md" : unknown, String(count));
			assert.equal(await fileOf(calls, `c${count - 1}`), `f${count - 1}.md`, String(count));
		}
		// Named again after the second, the first is the newer of the two: the second goes first.
		const again = [written("c0", "f0.md"), written("c1", "f1.md"), written("c0", "f0.md"), ...Array.from({ length: MAX_CALL_FILES - 1 }, (_, index) => written(`d${index}`, `g${index}.md`))];
		assert.deepEqual([await fileOf(again, "c0"), await fileOf(again, "c1")], ["f0.md", unknown]);
	});
	it("draws MAX_VIEW_CHARS characters of diffs at most, a diff past them said, and makes the block of a diff once, at several sizes", async () => {
		/** A diff of `length` characters, in lines of a thousand. */
		const diffOf = (length: number, mark: string) => Array.from({ length: length / 1000 }, () => `+${mark}`.padEnd(999, "z")).join("\n").padEnd(length, "z");
		for (const [length, count] of [[MESSAGE_LIMIT / 4, 40], [MESSAGE_LIMIT / 2, 20], [MESSAGE_LIMIT, 20]] as const) {
			const p = await page();
			p.snapshot([], Array.from({ length: count }, (_, index) => result(`c${index}`, "edit", { diff: diffOf(length, String(index)), patch: patchOf(`f${index}.ts`) })));
			const changes = p.element("changes");
			await until(() => classed(changes, "pnote")[0]?.textContent.startsWith(`${count} ${plural(count, "modification", "modifications")} `) === true);
			const drawn = rowsUnder(changes).reduce((sum, block) => sum + block.map(([, row]) => row).join("\n").length, 0);
			const whole = Math.min(count, Math.floor(MAX_VIEW_CHARS / length));
			assert.ok(drawn <= MAX_VIEW_CHARS, `${drawn} characters drawn`);
			assert.equal(rowsUnder(changes).length, whole, String(length));
			assert.equal(classed(changes, "note").filter((note) => note.textContent.startsWith("Différence de")).length, count - whole, String(length));
			// One change more: the view is drawn anew, and only its own block is made.
			const made = p.made.length;
			p.event(result("more", "edit", { diff: "+1 more", patch: patchOf("more.ts") }));
			await until(() => classed(changes, "pnote")[0]?.textContent.startsWith(`${count + 1} ${plural(count + 1, "modification", "modifications")} `) === true);
			// The card of the result, which no call of the transcript holds, is a ledger line of its own: a constant cost.
			assert.ok(p.made.length - made < 3 * count + 80, `${p.made.length - made} elements made for one change more`);
		}
	});
	it("says that a record too long for the page, or the records a snapshot left out, may hold changes it does not list", async () => {
		const p = await page();
		p.snapshot();
		p.event({ type: "record_skipped", recordType: "extension_ui_request", length: 5_000_000, refused: true });
		await settled();
		assert.equal(p.element("changes").hidden, true);
		p.event({ type: "record_skipped", recordType: "message_end", length: 5_000_000 });
		p.event({ type: "record_skipped", recordType: "message_end", length: 6_000_000 });
		await settled();
		const notes = () => classed(p.element("changes"), "note").map((note) => note.textContent);
		assert.equal(p.element("changes").hidden, false);
		assert.ok(notes().includes("2 enregistrements de pi trop longs pour cette page, non lus : une modification qu’ils porteraient n’est pas listée."), JSON.stringify(notes()));
		const older = "Seuls les messages récents sont conservés : les modifications des plus anciens ne sont pas listées.";
		assert.equal(notes().includes(older), false);
		for (const truncated of [true, false]) {
			p.event({ type: "snapshot", dialogs: [], events: [result("c", "edit", { diff: "+1 a", patch: patchOf("a.ts") })], state: NO_STATE, permissionCommand: "permissions", exited: false, truncated });
			await settled();
			assert.equal(notes().includes(older), truncated, String(truncated));
			assert.equal(notes().some((note) => note.includes("non lu")), false);
		}
	});
});

describe("the turns of the transcript, the atelier and the bar", () => {
	const user = (text: string, timestamp: number) => ({ type: "message_end", message: { role: "user", content: text, timestamp } });
	const said = (content: unknown[], timestamp: number) => ({ type: "message_end", message: { role: "assistant", content, timestamp } });
	const groups = (p: Awaited<ReturnType<typeof page>>) => p.element("messages").children.filter((child) => child.className === "group");
	const digest = (group: ElementDouble) => tagged(group, "summary")[0].textContent;
	it("puts each turn of the assistant in a group whose head is its digest once it ended, the running turn and the last finished one open, an earlier one folded", async () => {
		const p = await page();
		p.snapshot();
		const turn = (at: number, calls: [string, string][]) => {
			p.event(user("vas-y", at));
			p.event({ type: "agent_start" });
			p.event(said([{ type: "text", text: "je lis" }, ...calls.map(([id, name]) => ({ type: "toolCall", id, name, arguments: { path: "a" } }))], at + 1000));
			p.event(said([{ type: "thinking", thinking: "donc" }, { type: "text", text: "fini" }], at + 125_000));
		};
		turn(10_000, [["r1", "read"], ["r2", "read"], ["g1", "grep"]]);
		assert.deepEqual(groups(p).map((group) => [digest(group), group.hasAttribute("open")]), [["Tour en cours · 4 activités · 2 lectures · 1 recherche · 1 réflexion", true]]);
		// The user's message stands on its own, before the turn.
		assert.deepEqual(p.element("messages").children.map((child) => child.className), ["msg-user", "group"]);
		p.event({ type: "agent_settled" });
		assert.deepEqual(groups(p).map((group) => [digest(group), group.hasAttribute("open")]), [["Tour fini · 4 activités · 2 lectures · 1 recherche · 1 réflexion · 2 min 05", true]]);
		turn(200_000, [["b1", "bash"]]);
		p.event({ type: "agent_settled" });
		// The turn before the last finished one folds to its digest.
		assert.deepEqual(groups(p).map((group) => group.hasAttribute("open")), [false, true]);
		turn(400_000, [["b2", "bash"]]);
		assert.deepEqual(groups(p).map((group) => group.hasAttribute("open")), [false, true, true]);
		p.event({ type: "agent_settled" });
		assert.deepEqual(groups(p).map((group) => [digest(group).split(" · ")[0], group.hasAttribute("open")]), [["Tour fini", false], ["Tour fini", false], ["Tour fini", true]]);
		// Détails holds every fold open: a turn that ends folds nothing.
		p.element("details").onclick!();
		await settled();
		turn(600_000, [["b3", "bash"]]);
		p.event({ type: "agent_settled" });
		assert.deepEqual(groups(p).map((group) => group.hasAttribute("open")), [true, true, true, true]);
		// A turn of a resumed history, with no run, ends at the next message of the user's.
		const q = await page();
		q.snapshot([], [said([{ type: "text", text: "avant" }], 5), user("après", 9)]);
		assert.deepEqual(groups(q).map(digest), ["Tour fini · 0 activité"]);
		assert.deepEqual(q.element("messages").children.map((child) => child.className), ["group", "msg-user"]);
	});
	it("lists the commands that run in the atelier, with their last line or how long they have been silent, and its panels say when they hold nothing", async () => {
		const p = await page();
		p.snapshot();
		await settled();
		assert.deepEqual(["agents", "commands"].map((id) => p.element(id).textContent), ["Aucun agent en arrière-plan.", "Aucune commande ne tourne."]);
		const now = Date.now();
		p.snapshot([], [{ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "w", name: "bash", arguments: { command: "tail -f gate.log" } }, { type: "toolCall", id: "r", name: "bash", arguments: { command: "make‮" } }, { type: "toolCall", id: "x", name: "read", arguments: { path: "a" } }] } }], {
			...NO_STATE, running: true, calls: [{ id: "w", name: "bash", state: "running", startedAt: now - 12 * 60_000, outputAt: now - 3 * 60_000 - 5000 }, { id: "r", name: "bash", state: "running", startedAt: now - 1000, outputAt: now - 500, tail: "ok 41\n" }, { id: "x", name: "read", state: "running", startedAt: now }],
		});
		await settled();
		const rows = classed(p.element("commands"), "cmdrow").map((row) => [classed(row, "mono")[0].textContent, classed(row, "meta")[0].textContent, classed(row, "peek")[0].textContent]);
		assert.deepEqual(rows, [["$ tail -f gate.log", "12 min · en attente", "silencieuse depuis 3 min · aucune sortie"], ["$ make\\u202e", "moins d’une minute", "ok 41"]]);
		assert.equal(p.element("count-background").textContent, "2 commandes");
		// The bar's run line says it in words, and the end of the ledger the same sentence.
		assert.equal(p.element("runline").textContent, "En cours · moins d’une minute · 2 commandes tournent");
		assert.deepEqual([p.element("runline-end").hidden, p.element("runline-end").textContent], [false, "En cours · moins d’une minute · 2 commandes tournent"]);
	});
	it("says in the bar what waits, shows the question pill while a question waits, and the triage jumps while a card fails or waits, each going to the next such card", async () => {
		const p = await page();
		const { dialog, lines } = permissionQuestion("edit", { path: "src/a.ts", edits: [{ oldText: "a", newText: "b\nc" }] });
		p.snapshot([dialog, { id: "q2", method: "confirm", title: "Encore ?" }], [
			{ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "e", name: "edit", arguments: { path: "src/a.ts" } }, { type: "toolCall", id: "f", name: "bash", arguments: { command: "false" } }, { type: "toolCall", id: "g", name: "bash", arguments: { command: "false" } }] } },
			{ type: "tool_execution_start", toolCallId: "e", toolName: "edit", args: {} },
		], { ...NO_STATE, change: lines, running: true });
		await settled();
		assert.equal(p.element("runline").textContent, "En cours · moins d’une minute · 1 modification attend votre décision");
		assert.equal(classed(p.element("runline"), "waiting")[0].textContent, "1 modification attend votre décision");
		assert.deepEqual(["goto-question", "next-error", "next-wait"].map((id) => p.element(id).hidden), [false, true, false]);
		// The pill focuses the question's first choice: Enter or a click answers it, no key of the page's own.
		const focused = p.focused.length;
		p.element("goto-question").onclick!();
		await settled();
		assert.deepEqual(p.focused.slice(focused), ["button"]);
		for (const id of ["f", "g"]) {
			p.event({ type: "tool_execution_start", toolCallId: id, toolName: "bash", args: {} });
			p.event({ type: "tool_execution_update", toolCallId: id, toolName: "bash", args: {}, partialResult: { content: [] } });
			p.event({ type: "tool_execution_end", toolCallId: id, toolName: "bash", result: { content: [{ type: "text", text: "exit 1" }] }, isError: true });
		}
		await settled();
		assert.equal(p.element("next-error").hidden, false);
		// Each jump goes to the next failed card, from the first again past the last, and focuses its line.
		const scrolled: string[] = [];
		const [, failedOne, failedTwo] = classed(p.element("messages"), "card");
		failedOne.scrollIntoView = () => { scrolled.push("f"); };
		failedTwo.scrollIntoView = () => { scrolled.push("g"); };
		for (let jump = 0; jump < 3; jump++) p.element("next-error").onclick!();
		await settled();
		assert.deepEqual(scrolled, ["f", "g", "f"]);
		assert.deepEqual(p.focused.slice(-3), ["summary", "summary", "summary"]);
		// The questions answered and nothing failing or waiting, the pill and the jumps go.
		p.event({ type: "dialogs", dialogs: [] });
		p.event({ type: "child_exit", code: 0, signal: null });
		await settled();
		assert.deepEqual(["goto-question", "next-wait"].map((id) => p.element(id).hidden), [true, true]);
	});
	it("heads a question with what it asks and how many wait behind it, numbers its choices by the style alone, and says that no key answers", async () => {
		const p = await page();
		const { dialog, lines } = permissionQuestion("edit", { path: "src/a.ts", edits: [{ oldText: "un\ndeux", newText: "un\nDEUX\ntrois" }] });
		p.snapshot([dialog, { id: "q2", method: "confirm", title: "Encore ?" }], [], { ...NO_STATE, change: lines });
		const question = p.element("question");
		assert.deepEqual(classed(question, "qhead")[0].children.map((child) => child.textContent), ["", "Autorisation demandée", "modifier src/a.ts · +2 −1", "Question 1 sur 2 · la suivante attend derrière"]);
		assert.deepEqual(classed(question, "qnote").map((note) => note.textContent), ["Les numéros orientent la liste ; aucune touche ne répond à une question."]);
		// The numbers are the style's: a choice says its words and nothing else.
		assert.deepEqual(tagged(classed(question, "choices")[0], "button").map((button) => button.textContent), ["Autoriser une fois", "Refuser", "Annuler"]);
		assert.match(STYLE, /\.choices button::before \{ counter-increment: choice; content: counter\(choice\) \/ "";/);
		// Answered, the next one says it is the last.
		p.event({ type: "dialogs", dialogs: [{ id: "q2", method: "confirm", title: "Encore ?" }] });
		assert.deepEqual(classed(question, "qhead")[0].children.map((child) => child.textContent), ["", "Question en attente", "Question 1 sur 1"]);
	});
	it("names the control that answers nothing unlike every choice of the question, whatever a model calls its choices", async () => {
		const p = await composing(NO_STATE);
		const buttons = () => tagged(classed(p.element("question"), "choices")[0], "button");
		for (const [at, options, cancel] of [[1, ["Annuler", "Oui"], "Annuler sans répondre"], [2, ["Annuler", "Annuler sans répondre", "Annuler sans répondre (2)"], "Annuler sans répondre (3)"], [3, ["Oui"], "Annuler"]] as const) {
			p.event({ type: "dialogs", dialogs: [{ id: `q${at}`, method: "select", title: "Lequel ?", options }] });
			assert.deepEqual(buttons().map((button) => button.textContent), [...options, cancel]);
		}
		p.event({ type: "dialogs", dialogs: [{ id: "q4", method: "select", title: "Lequel ?", options: ["Annuler", "Oui"] }] });
		buttons()[0].onclick!();
		buttons()[2].onclick!();
		await until(() => answers(p).length === 2);
		assert.deepEqual(answers(p).map((step) => (step.fetch!.body as { response: unknown }).response), [{ type: "extension_ui_response", id: "q4", value: "Annuler" }, { type: "extension_ui_response", id: "q4", cancelled: true }]);
	});
	it("counts what comes while the reader is away from the end of the transcript, and brings them back to it", async () => {
		const p = await page();
		p.snapshot();
		const scroller = p.element("scroll") as ElementDouble & { scrollTop: number; scrollHeight: number; clientHeight: number; onscroll?: () => void };
		Object.assign(scroller, { scrollTop: 0, scrollHeight: 2000, clientHeight: 500 });
		scroller.onscroll!();
		assert.deepEqual([p.element("backto").hidden, p.element("backto-text").textContent], [false, "Revenir à la fin"]);
		p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "a" }] } });
		p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "b" }] } });
		assert.equal(p.element("backto-text").textContent, "Revenir à la fin · 2 lignes nouvelles");
		p.element("backto").onclick!();
		await settled();
		assert.deepEqual([scroller.scrollTop, p.element("backto").hidden], [2000, true]);
		// At the end, what comes is kept in view.
		scroller.scrollHeight = 2600;
		p.event({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "c" }] } });
		assert.deepEqual([scroller.scrollTop, p.element("backto").hidden], [2600, true]);
	});
	it("opens the atelier at a panel from its chips, folds it from the bar or its head, and opens the sheet of a narrow window, which selecting a thread closes", async () => {
		const p = await composing({ ...NO_STATE, widgets: [{ key: "sepia-todo", lines: ["☑ a", "☐ b"] }] });
		await settled();
		assert.deepEqual(tagged(p.element("chips"), "button").map((chip) => chip.textContent), ["1/2"]);
		p.element("rail-toggle").onclick!();
		await settled();
		assert.equal(p.element("rail-toggle").getAttribute("aria-pressed"), "false");
		p.dom.set(p.element("p-todo"), "open", false);
		tagged(p.element("rail-chips"), "button")[0].onclick!();
		await settled();
		assert.deepEqual([p.element("rail-toggle").getAttribute("aria-pressed"), p.element("p-todo").hasAttribute("open")], ["true", true]);
		p.element("rail-fold").onclick!();
		await settled();
		assert.equal(p.element("rail-toggle").getAttribute("aria-pressed"), "false");
		p.element("sheet").onclick!();
		await settled();
		assert.equal(p.element("sheet").getAttribute("aria-pressed"), "true");
		p.threadRow(1).onclick!();
		await until(() => p.element("sheet").getAttribute("aria-pressed") === "false");
	});
	it("puts a message in pi's queue with « Mettre en file » during a run, and sends it as a prompt out of one", async () => {
		const sent: Record<string, unknown>[] = [];
		const p = await composing(NO_STATE, ({ command }) => { sent.push(command); return { status: 200, body: { data: {} } }; });
		p.element("message").value = "plus tard";
		p.element("queue-send").onclick!();
		await until(() => sent.length === 1);
		p.event({ type: "agent_start" });
		p.element("message").value = "ensuite";
		p.element("queue-send").onclick!();
		await until(() => sent.length === 2);
		assert.deepEqual(sent, [{ type: "prompt", message: "plus tard" }, { type: "prompt", message: "ensuite", streamingBehavior: "followUp" }]);
		assert.equal(p.element("send-label").textContent, "Orienter");
	});
});

describe("the ended reads of a ledger", () => {
	const ended = (id: string, name: string) => [
		{ type: "tool_execution_start", toolCallId: id, toolName: name, args: {} },
		{ type: "tool_execution_end", toolCallId: id, toolName: name, result: { content: [{ type: "text", text: "x" }] }, isError: false },
	];
	it("fold, two or more in a row, into one line that says how many and of which kinds, and unfolds to their lines; a running, waiting or failed call is never folded into it", async () => {
		const p = await page();
		p.snapshot();
		const calls: [string, string][] = [["r1", "read"], ["g1", "grep"], ["l1", "ls"], ["b1", "bash"], ["r2", "read"], ["r3", "read"], ["f1", "find"], ["r4", "read"]];
		p.event({ type: "message_end", message: { role: "assistant", content: calls.map(([id, name]) => ({ type: "toolCall", id, name, arguments: { path: "a" } })) } });
		const [ledger] = classed(p.element("messages"), "ledger");
		const lines = () => ledger.children.map((line) => (line.className === "card grouped" ? `${classed(line, "kind")[0].textContent} (${classed(line, "key")[0].textContent}): ${classed(classed(line, "lines")[0], "kind").map((kind) => kind.textContent).join(", ")}` : `${classed(line, "kind")[0].textContent} ${classed(line, "state")[0].textContent}`));
		// A command that ended well is no read: it ends a run.
		for (const [id, name] of [["r1", "read"], ["g1", "grep"], ["l1", "ls"], ["b1", "bash"], ["r2", "read"]]) for (const record of ended(id, name)) p.event(record);
		// r3 runs, f1 fails, r4 has not started: none of them is folded.
		p.event({ type: "tool_execution_start", toolCallId: "r3", toolName: "read", args: {} });
		p.event({ type: "tool_execution_update", toolCallId: "r3", toolName: "read", args: {}, partialResult: { content: [] } });
		p.event({ type: "tool_execution_start", toolCallId: "f1", toolName: "find", args: {} });
		p.event({ type: "tool_execution_end", toolCallId: "f1", toolName: "find", result: { content: [{ type: "text", text: "non" }] }, isError: true });
		await settled();
		assert.deepEqual(lines(), ["3 lectures terminées (lecture ×1 · recherche ×1 · dossier ×1): Lecture, Recherche, Dossier", "Commande Terminé", "Lecture Terminé", "Lecture En cours", "Fichiers Erreur", "Lecture Prévu"]);
		// r3 ends: it joins the read before it.
		for (const record of ended("r3", "read").slice(1)) p.event(record);
		await settled();
		assert.deepEqual(lines().slice(2), ["2 lectures terminées (lecture ×2): Lecture, Lecture", "Fichiers Erreur", "Lecture Prévu"]);
		// The line of grouped reads unfolds to its lines, and Détails opens it with the others.
		const group = classed(ledger, "grouped")[0];
		assert.equal(tagged(group, "details")[0].hasAttribute("open"), false);
		p.element("details").onclick!();
		await settled();
		assert.equal(tagged(group, "details")[0].hasAttribute("open"), true);
	});
});

it("draws the shared Ultracode observation after reconnect and updates its stop state", async () => {
 const lines = ["Ultracode 12345678 · interrupted", "Coordinator tools 2/4", "/ultracode status · /ultracode stop"];
 const p = await composing({ ...NO_STATE, widgets: [{ key: "sepia-ultracode-run", lines }] });
 assert.ok(p.element("status").textContent.includes(lines.join("\n")));
 p.event({ type: "extension_ui_request", method: "setWidget", widgetKey: "sepia-ultracode-run", widgetLines: ["Ultracode stopped"] });
 assert.ok(p.element("status").textContent.includes("Ultracode stopped"));
});

it("keeps agent shutdown protocol metadata out of the visible status panel", async () => {
 const p = await composing(NO_STATE);
 p.event({ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-agent-stopped-v1:worker", statusText: undefined });
 assert.equal(p.element("status").textContent, "");
});

it("restores work details and swaps Enter and Alt+Enter during an active run", async () => {
	const p = await composing(NO_STATE, undefined, undefined, { queueEnter: 1, openDetails: 1 });
	assert.equal(p.element("details").getAttribute("aria-pressed"), "true");
	p.event({ type: "agent_start" });
	assert.match(p.element("keys").textContent, /Entrée pour mettre en file/);
	for (const altKey of [false, true]) {
		p.element("message").value = "message";
		assert.ok(press(p, "Enter", { altKey }).prevented);
		await until(() => p.element("message").value === "");
	}
	assert.deepEqual(commands(p).map(item => item.command.streamingBehavior), ["followUp", "steer"]);
});
