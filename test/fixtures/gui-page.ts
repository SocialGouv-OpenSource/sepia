/**
 * The page's modules as a browser loads them, in node, on a DOM double.
 *
 * A specifier `/x.js` of a page module is the page's `gui/page/x.js`, as the server serves it
 * at that path. Each page is a graph of modules of its own: every module it loads carries a
 * `?page=N` of its own, so that no state of a module is shared between two pages. The globals
 * a browser gives a page (`document`, `location`, `history`, `fetch`, `addEventListener`,
 * `navigator`, `createImageBitmap`) are the page's own double: each module of the page's folder
 * is given them as module bindings. What the page copies goes to the double's clipboard, and is
 * seen in order with its requests.
 *
 * The document double holds the elements of `index.html` by their id, with their tag and their
 * attributes, and refuses an id it does not have. It throws on every HTML sink (`innerHTML`,
 * `outerHTML`, `insertAdjacentHTML`, `setHTMLUnsafe`, `document.write`), and records every
 * element made, every attribute set, through a method or a property that reflects one, and
 * every element given the focus. A field holds its value and its caret, which a value set puts at
 * its end, as a browser does.
 *
 * The browser's notifications are a double too (`Notifications`): the permission the browser gives
 * the page, what asking for it gives, and each notification the page makes, seen in order with its
 * requests; or no notifications at all, as in a browser without them. The tab of the page is on
 * screen until a test hides it (`document.visibilityState`).
 *
 * The cookies the browser keeps for the page's host are a jar the test gives and reads (`Jar`,
 * made by `cookieJar()`), which two pages may share as two tabs of one browser do; or
 * `"refused"`, a browser that throws a SecurityError at every use of `document.cookie`; or
 * `"ignored"`, one that reads none and keeps none written, as one whose settings block the site's
 * cookies does. The page has no other storage. The document's root is the `<html>` element of
 * index.html (`document.documentElement`), with its attributes, and the document tells its
 * listeners when the tab comes on screen or leaves it (`visibilitychange`).
 *
 * An image is a file double that says its size and its dimensions (`ImageFile`): the page's
 * `createImageBitmap` decodes it to those dimensions, or refuses one marked `unreadable`, once its `decoded` promise, if any, settles. A
 * canvas encodes what it holds as a blob of its type that starts with that type's bytes, of the
 * size `encode` gives for its dimensions, its type and its quality.
 *
 * Where the page is drawn is a double too (`Where`): the scheme of its address (`http:` unless
 * told, `wails:` in the desktop application's window), what its `window` holds besides (`go`, the
 * application's bindings, and `runtime`, Wails' runtime, which `desktopWindow()` makes: each call
 * recorded, each answer the test's), and whether its window has the focus. The window's listeners
 * are lists, each event heard by every one; a click (`click`) is given an element of the page and
 * tells whether the page prevented what it would do. An element knows the element it was put in,
 * and finds the link it stands in (`closest("a[href]")`), as a click on it does.
 */
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const FOLDER = new URL("../../gui/page/", import.meta.url);
const HTML = readFileSync(new URL("index.html", FOLDER), "utf8");
const ENVIRONMENTS = Symbol.for("sepia.gui.page");
const environments = new Map<string, Environment>();
(globalThis as unknown as Record<symbol, unknown>)[ENVIRONMENTS] = environments;

/** What node resolved for a module of a page: who imports, by which specifier, which file (or URL that is no file). */
export type Resolution = { page: string; importer: string; specifier: string; file: string };
const resolutions: Resolution[] = [];

const withoutQuery = (url: URL): string => (url.protocol === "file:" ? fileURLToPath(url) : `${url.protocol}${url.pathname}`);

registerHooks({
	resolve(specifier, context, nextResolve) {
		const importer = context.parentURL === undefined ? undefined : new URL(context.parentURL);
		const page = importer?.searchParams.get("page");
		if (importer === undefined || page === null || page === undefined) return nextResolve(specifier, context);
		let url: URL;
		let format: string | null | undefined;
		if (/^\/[\w-]+\.js$/.test(specifier)) url = new URL(`.${specifier}`, FOLDER);
		else {
			const resolved = nextResolve(specifier, context);
			url = new URL(resolved.url);
			format = resolved.format;
		}
		resolutions.push({ page, importer: withoutQuery(importer), specifier, file: withoutQuery(url) });
		if (url.protocol === "file:") url.searchParams.set("page", page);
		return { url: url.href, format, shortCircuit: true };
	},
	load(url, context, nextLoad) {
		const loaded = nextLoad(url, context);
		const address = new URL(url);
		const page = address.searchParams.get("page");
		if (page === null || !address.href.startsWith(FOLDER.href)) return loaded;
		const source = typeof loaded.source === "string" ? loaded.source : Buffer.from(loaded.source as Uint8Array).toString("utf8");
		// On the module's first line, before its own text: the lines keep their numbers.
		const globals = `const { document, location, history, fetch, addEventListener, navigator, createImageBitmap, Notification, Worker, window } = globalThis[Symbol.for("sepia.gui.page")].get(${JSON.stringify(page)}); `;
		return { ...loaded, source: globals + source, shortCircuit: true };
	},
});

type Environment = { document: DocumentDouble; location: { hash: string; pathname: string; protocol: string; reload(): void }; history: { replaceState(...args: unknown[]): void }; fetch(url: string, init: { headers: Record<string, string>; body: string; signal?: AbortSignal }): Promise<unknown>; addEventListener(name: string, listener: (event?: unknown) => void, capture?: boolean): void; navigator: { clipboard: { writeText(text: string): Promise<void> }; languages?: readonly string[] }; createImageBitmap(file: ImageFile): Promise<{ width: number; height: number; close(): void }>; Notification: unknown; Worker?: unknown; window: Record<string, unknown> };

/**
 * Where the page is drawn: the scheme of its address (`http:` unless told), what its window holds
 * besides (`go` and `runtime`, as the desktop application's window gives them), whether that
 * window has the focus (it has unless told), and the theme the document's root is served with
 * (`data-theme` on `<html>`, as the application writes it; none unless told), and the languages
 * the browser says the user prefers (`navigator.languages`; `["fr-FR", "fr"]` unless told, none at
 * all when told `"absent"`), and the language choice and the system's language the application
 * writes on the root in its window (`data-language`, `data-language-system`; none unless told).
 */
export type Where = { components?: { Worker: unknown; engine: Uint8Array }; protocol?: string; go?: unknown; runtime?: unknown; focused?: boolean; theme?: string; languages?: readonly string[] | "absent"; language?: string; languageSystem?: string };
/** A call the page made of a binding of the application or of Wails' runtime: its name and its arguments. */
export type BindingCall = { name: string; args: unknown[] };
/** The bindings of the desktop application, by name. */
export const BINDING_NAMES = ["Code", "PickFolder", "Notify", "OpenExternal", "SetTheme", "OpenInBrowser", "Brought", "SetLanguage"] as const;
/** What a binding answers a call: its value, or a promise of it, or it throws. */
export type BindingAnswers = Partial<Record<(typeof BINDING_NAMES)[number], (...args: unknown[]) => unknown>>;

/**
 * The window of the desktop application as a page meets it: `go.main.Desktop` with each binding
 * (but the ones `without` names), each call recorded and answered as `answers` says (a code
 * `window-code`, a cancelled dialog, nothing else by default), and Wails' runtime, whose
 * `EventsOn` keeps each handler for `emit` and whose `Quit` is recorded.
 */
export function desktopWindow(answers: BindingAnswers = {}, without: readonly string[] = []) {
	const calls: BindingCall[] = [];
	const handlers = new Map<string, ((...data: unknown[]) => void)[]>();
	const defaults: BindingAnswers = { Code: () => "window-code", PickFolder: () => "" };
	const Desktop: Record<string, unknown> = {};
	for (const name of BINDING_NAMES) {
		if (without.includes(name)) continue;
		Desktop[name] = async (...args: unknown[]) => { calls.push({ name, args }); return (answers[name] ?? defaults[name])?.(...args) ?? null; };
	}
	const runtime: Record<string, unknown> = {
		EventsOn(event: string, handler: (...data: unknown[]) => void) { calls.push({ name: "EventsOn", args: [event] }); handlers.set(event, [...(handlers.get(event) ?? []), handler]); return () => {}; },
		Quit() { calls.push({ name: "Quit", args: [] }); },
	};
	for (const name of without) delete runtime[name];
	return {
		go: { main: { Desktop } }, runtime, calls,
		/** An event the application emits, with its data, as Wails hands it to each handler. */
		emit(event: string, ...data: unknown[]) { for (const handler of handlers.get(event) ?? []) handler(...data); },
	};
}

/**
 * The browser's notifications as a page meets them: the permission it gives the page, and what
 * asking for it gives (`answer`, granted unless told); `absent` is a browser without them.
 */
export type Notifications = { permission: "default" | "granted" | "denied"; answer?: "granted" | "denied" } | "absent";

/**
 * The cookies a browser keeps for the page's host: each name with its value, in the order
 * `document.cookie` reads them, and every text the page wrote to `document.cookie`, whole. A
 * cookie written replaces every one of its name, at the end. `"refused"` is a browser that throws
 * at each use of `document.cookie`, `"ignored"` one that reads none and keeps none written.
 */
export type Jar = { cookies: [string, string][]; written: string[] } | "refused" | "ignored";
/** A jar that holds these cookies, and nothing written yet. */
export const cookieJar = (cookies: [string, string][] = []): Jar => ({ cookies, written: [] });
/** What a browser that refuses the page its cookies throws at each use of them. */
const REFUSED = () => new DOMException("The operation is insecure.", "SecurityError");

/** A stream of the server's that stays open, to which a test writes records as the server would, a line each. */
export class Feed {
	private controller!: ReadableStreamDefaultController<Uint8Array>;
	readonly stream = new ReadableStream<Uint8Array>({ start: (controller) => { this.controller = controller; } });
	push(...records: unknown[]): void { for (const record of records) this.controller.enqueue(new TextEncoder().encode(`${JSON.stringify(record)}\n`)); }
	/** The end of the stream, as when the server closes it: the page reads what was pushed, then is cut. */
	close(): void { this.controller.close(); }
}

/** An attribute the page set, or took away (`false`), on an element of a tag. */
export type AttributeSet = { tag: string; name: string; value: string | boolean };
/** A file the page is pasted or dropped: its type, its bytes, and the dimensions it decodes to. */
export type ImageFile = { name: string; type: string; size: number; width: number; height: number; unreadable?: true; decoded?: Promise<void> };
/** The bytes a canvas of these dimensions encodes to, as `type` at `quality`. */
export type Encode = (width: number, height: number, type: string, quality: number | undefined) => number;
/** What a canvas was asked to encode, in order: its dimensions, the type and the quality. */
export type Encoded = { width: number; height: number; type: string; quality: number | undefined };
type Records = { made: string[]; sets: AttributeSet[]; focused: string[]; focusedElements: ElementDouble[]; encode: Encode; encoded: Encoded[] };
/** The bytes each type of image starts with. */
const MAGIC: Record<string, number[]> = { "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image/jpeg": [0xff, 0xd8, 0xff] };
/** A PNG of one byte a pixel, a JPEG of a quarter of a byte a pixel at full quality. */
export const ENCODE: Encode = (width, height, type, quality) => (type === "image/png" ? width * height : Math.ceil((width * height * (quality ?? 0.92)) / 4));

/** A text-only element: any HTML sink fails, whatever branch of the page uses it. */
export class ElementDouble {
	readonly localName: string;
	children: ElementDouble[] = [];
	/** The element this one was put in, if any. */
	parentElement: ElementDouble | null = null;
	private text = "";
	private written = "";
	/** The caret, or the selection, of a field: a value set puts the caret at its end, as a browser does. */
	selectionStart = 0;
	selectionEnd = 0;
	get value(): string { return this.written; }
	set value(value: string) { this.written = String(value ?? ""); this.selectionStart = this.selectionEnd = this.written.length; }
	setSelectionRange(start: number, end: number): void { this.selectionStart = start; this.selectionEnd = end; }
	/** The page asks the list of paths, and the choice in it, to be in view: nothing scrolls here. */
	scrollIntoView(): void {}
	onclick?: () => void;
	oninput?: () => void;
	onchange?: () => void;
	checked = false;
	onfocus?: () => void;
	onblur?: () => void;
	onsubmit?: (event: { preventDefault(): void }) => void;
	onkeydown?: (event: unknown) => void;
	onpaste?: (event: unknown) => void;
	ondragenter?: (event: unknown) => void;
	ondragover?: (event: unknown) => void;
	ondrop?: (event: unknown) => void;
	readonly attributes = new Map<string, string>();
	private readonly records: Records;
	constructor(records: Records, localName: string) { this.records = records; this.localName = localName; }
	get tagName(): string { return this.localName.toUpperCase(); }
	get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(""); }
	set textContent(value: string) { this.text = String(value ?? ""); this.release(this.children); this.children = []; }
	set innerHTML(_value: string) { throw new Error("HTML sink: innerHTML"); }
	set outerHTML(_value: string) { throw new Error("HTML sink: outerHTML"); }
	insertAdjacentHTML(): never { throw new Error("HTML sink: insertAdjacentHTML"); }
	setHTMLUnsafe(): never { throw new Error("HTML sink: setHTMLUnsafe"); }
	append(...children: ElementDouble[]): void { this.adopt(children); this.children.push(...children); }
	prepend(...children: ElementDouble[]): void { this.adopt(children); this.children.unshift(...children); }
	replaceChildren(...children: ElementDouble[]): void { this.release(this.children.filter((child) => !children.includes(child))); this.adopt(children); this.text = ""; this.children = children; }
	private adopt(children: ElementDouble[]): void { for (const child of children) if (child instanceof ElementDouble) child.parentElement = this; }
	/** Children taken out of this element stand in none any more, as a browser takes them out of the document. */
	private release(children: ElementDouble[]): void { for (const child of children) if (child instanceof ElementDouble && child.parentElement === this) child.parentElement = null; }
	/** Whether the element stands in the document: its parents lead to the `<html>` of index.html. */
	get isConnected(): boolean {
		let node: ElementDouble = this;
		while (node.parentElement !== null) node = node.parentElement;
		return node.localName === "html";
	}
	/** The link this element stands in, itself included: the one selector the page asks for. */
	closest(selector: string): ElementDouble | null {
		if (selector !== "a[href]") throw new Error(`The double finds no element by ${selector}`);
		for (let node: ElementDouble | null = this; node !== null; node = node.parentElement) if (node.localName === "a" && node.hasAttribute("href")) return node;
		return null;
	}
	setAttribute(name: string, value: unknown): void { this.records.sets.push({ tag: this.localName, name, value: String(value) }); this.attributes.set(name, String(value)); }
	removeAttribute(name: string): void { this.records.sets.push({ tag: this.localName, name, value: false }); this.attributes.delete(name); }
	toggleAttribute(name: string, force?: boolean): boolean {
		const on = force ?? !this.attributes.has(name);
		this.records.sets.push({ tag: this.localName, name, value: on });
		if (on) this.attributes.set(name, ""); else this.attributes.delete(name);
		return on;
	}
	getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
	hasAttribute(name: string): boolean { return this.attributes.has(name); }
	/** Whether `other` is this element or stands in it. */
	contains(other: unknown): boolean {
		for (let node = other instanceof ElementDouble ? other : null; node !== null; node = node.parentElement) if (node === this) return true;
		return false;
	}
	/**
	 * The focus given, as a browser gives it: the element before loses it, this one has it; but an
	 * element that stands in an inert one takes no focus, and nothing changes.
	 */
	focus(): void {
		for (let node: ElementDouble | null = this; node !== null; node = node.parentElement) if (node.hasAttribute("inert")) return;
		const before = this.records.focusedElements.at(-1);
		this.records.focused.push(this.localName);
		this.records.focusedElements.push(this);
		if (before !== this) { before?.onblur?.(); this.onfocus?.(); }
	}
	/** A canvas's drawing: what it was drawn, which the test does not look into. */
	getContext(kind: string) {
		if (this.localName !== "canvas" || kind !== "2d") throw new Error(`no ${kind} context on a ${this.localName}`);
		return { fillStyle: "", fillRect() {}, drawImage() {}, scale() {}, clearRect() {}, beginPath() {}, arc() {},
			moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {} };
	}
	/** A canvas's image as a blob of its type, of the bytes `encode` gives for it. */
	toBlob(callback: (blob: Blob | null) => void, type = "image/png", quality?: number): void {
		const width = Number(this.getAttribute("width") ?? 300);
		const height = Number(this.getAttribute("height") ?? 150);
		this.records.encoded.push({ width, height, type, quality });
		const magic = MAGIC[type];
		const size = Math.max(magic.length, this.records.encode(width, height, type, quality));
		const bytes = new Uint8Array(size);
		bytes.set(magic);
		setTimeout(() => callback(new Blob([bytes], { type })), 0);
	}
	// The properties that reflect an attribute: setting one sets the attribute, and is recorded so.
	get className(): string { return this.getAttribute("class") ?? ""; }
	set className(value: string) { this.setAttribute("class", value); }
	get id(): string { return this.getAttribute("id") ?? ""; }
	set id(value: string) { this.setAttribute("id", value); }
	get type(): string { return this.getAttribute("type") ?? ""; }
	set type(value: string) { this.setAttribute("type", value); }
	get placeholder(): string { return this.getAttribute("placeholder") ?? ""; }
	set placeholder(value: string) { this.setAttribute("placeholder", value); }
	get disabled(): boolean { return this.hasAttribute("disabled"); }
	set disabled(value: boolean) { this.toggleAttribute("disabled", Boolean(value)); }
	get hidden(): boolean { return this.hasAttribute("hidden"); }
	set hidden(value: boolean) { this.toggleAttribute("hidden", Boolean(value)); }
}

class DocumentDouble {
	private readonly records: Records;
	private readonly byId: Map<string, ElementDouble>;
	private readonly jar: Jar;
	/** The document's own listeners, by event. */
	readonly listeners = new Map<string, ((event?: unknown) => void)[]>();
	/** The `<html>` element of index.html, with its attributes. */
	readonly documentElement: ElementDouble;
	constructor(records: Records, byId: Map<string, ElementDouble>, jar: Jar) {
		this.records = records; this.byId = byId; this.jar = jar;
		this.documentElement = new ElementDouble(records, "html");
		for (const [, name, value] of (/<html\b([^>]*)>/.exec(HTML)?.[1] ?? "").matchAll(/\s([a-z-]+)(?:="([^"]*)")?/g)) this.documentElement.attributes.set(name, value ?? "");
	}
	/** The cookies of the page's host, as a browser reads them to a page. */
	get cookie(): string {
		if (this.jar === "refused") throw REFUSED();
		return this.jar === "ignored" ? "" : this.jar.cookies.map(([name, value]) => `${name}=${value}`).join("; ");
	}
	/** A cookie written: its name and value, before the first `;`, replace every cookie of that name. */
	set cookie(text: string) {
		if (this.jar === "refused") throw REFUSED();
		if (this.jar === "ignored") return;
		this.jar.written.push(String(text));
		const pair = String(text).split(";")[0];
		const name = pair.slice(0, pair.indexOf("=")).trim();
		this.jar.cookies = [...this.jar.cookies.filter(([other]) => other !== name), [name, pair.slice(pair.indexOf("=") + 1).trim()]];
	}
	addEventListener(name: string, listener: (event?: unknown) => void): void { this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]); }
	getElementById(id: string): ElementDouble {
		const element = this.byId.get(id);
		if (!element) throw new Error(`index.html has no element #${id}`);
		return element;
	}
	/** The element that has the focus: the one given it last, or none. */
	get activeElement(): ElementDouble | null { return this.records.focusedElements.at(-1) ?? null; }
	/** Whether the tab of the page is on screen: a test hides it. */
	visibilityState: "visible" | "hidden" = "visible";
	/** Whether the page's window has the focus: a test takes it away. */
	focused = true;
	hasFocus(): boolean { return this.focused; }
	createElement(tag: string): ElementDouble { this.records.made.push(tag); return new ElementDouble(this.records, tag); }
	/** An element of an icon, made in the namespace of SVG, as the page makes the elements of its icons. */
	createElementNS(namespace: string, tag: string): ElementDouble {
		if (namespace !== "http://www.w3.org/2000/svg") throw new Error(`no element is made in ${namespace}`);
		this.records.made.push(tag);
		return new ElementDouble(this.records, tag);
	}
	write(): never { throw new Error("HTML sink: document.write"); }
	writeln(): never { throw new Error("HTML sink: document.writeln"); }
}

/** The elements HTML writes with no end tag. */
const VOID = new Set(["meta", "link", "input", "br", "img", "hr"]);

/** The elements of index.html that have an id, with the attributes it writes them with, each knowing the element it stands in. */
function elementsOfTheHtml(records: Records): Map<string, ElementDouble> {
	const byId = new Map<string, ElementDouble>();
	const open: ElementDouble[] = [];
	for (const [, closing, tag, attributes] of HTML.matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/g)) {
		if (closing === "/") {
			while (open.length > 0 && open.pop()!.localName !== tag);
			continue;
		}
		const element = new ElementDouble(records, tag);
		element.parentElement = open.at(-1) ?? null;
		if (!VOID.has(tag)) open.push(element);
		for (const [, name, value] of attributes.matchAll(/\s([a-z-]+)(?:="([^"]*)")?/g)) element.attributes.set(name, value ?? "");
		const id = element.attributes.get("id");
		if (id !== undefined) byId.set(id, element);
	}
	return byId;
}

/** What the page asked of the server, and what the history of its tab was told, in order. */
export type Seen = { fetch?: { url: string; headers: Record<string, string>; body: unknown }; replaceState?: unknown[]; copied?: string; asked?: "notifications"; notified?: { title: string; options: unknown }; reloaded?: true };
/** A thread state with nothing set, as a new thread's snapshot carries it. */
export const NO_STATE = { statuses: [], widgets: [], change: null, running: false, compacting: false, calls: [], queue: { steering: [], followUp: [], hidden: 0 }, session: { state: null, stats: null }, exit: null };

/** The URL of a module of the page's folder, in the graph of page `page`. */
const moduleOf = (name: string, page: string): string => `${new URL(name, FOLDER).href}?page=${page}`;
let pages = 0;

/** What the server answers a request of the page: its status and its body, or a promise of them. */
export type Answer = (url: string, body: unknown) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;

/** What the server streams to a page that follows the attention of its threads and has nothing more to say: a snapshot of `threads`. */
export const attentionOf = (threads: unknown[] = []): string => `${JSON.stringify({ type: "snapshot", threads })}\n`;

/**
 * A page loaded from app.js, as index.html loads it, at an address whose fragment is `hash`;
 * `answer` is the server, by the URL a request goes to and the body it is sent, at once or
 * later. A body given as a text is a stream of it that stays open, as the server's stream of a
 * thread does, and a `Feed` is a stream the test writes to. `encode` gives the bytes a canvas
 * encodes to; `notifications` are the browser's, and `jar` the cookies it keeps for the page's host.
 */
export async function page(hash = "", answer?: Answer, encode: Encode = ENCODE, notifications: Notifications = { permission: "default" }, jar: Jar = cookieJar(), where: Where = {}) {
	const instance = String(++pages);
	const records: Records = { made: [], sets: [], focused: [], focusedElements: [], encode, encoded: [] };
	const byId = elementsOfTheHtml(records);
	const seen: Seen[] = [];
	const listeners = new Map<string, ((event?: unknown) => void)[]>();
	const heard = (name: string, event?: unknown) => { for (const listener of listeners.get(name) ?? []) listener(event); };
	const location = { hash, pathname: "/", protocol: where.protocol ?? "http:", reload() { seen.push({ reloaded: true }); } };
	const document = new DocumentDouble(records, byId, jar);
	document.focused = where.focused ?? true;
	if (where.theme !== undefined) document.documentElement.attributes.set("data-theme", where.theme);
	if (where.language !== undefined) document.documentElement.attributes.set("data-language", where.language);
	if (where.languageSystem !== undefined) document.documentElement.attributes.set("data-language-system", where.languageSystem);
	/** Each use the page made of the browser's notifications: what it read of them, asked, or made. */
	const touched: string[] = [];
	const window: Record<string, unknown> = {};
	if (where.go !== undefined) window.go = where.go;
	if (where.runtime !== undefined) window.runtime = where.runtime;
	const browser = notifications === "absent" ? undefined : { ...notifications };
	/** The browser's notifications the page made, in order: a test clicks one by its `onclick`. */
	const notificationsMade: { onclick: (() => void) | null }[] = [];
	environments.set(instance, {
		Worker: where.components?.Worker,
		document,
		location,
		history: { replaceState(...args: unknown[]) { seen.push({ replaceState: args }); } },
		async fetch(url, init) {
			if (url === "/studio-js/quickjs.wasm" && where.components) {
				if (init.body || init.headers) throw new Error("Runtime files must never carry API credentials.");
				return new Response(new Uint8Array(where.components.engine), { headers: { "content-type": "application/wasm" } });
			}
			if (!answer) throw new Error("No request is needed to render a snapshot");
			const sent = JSON.parse(init.body);
			seen.push({ fetch: { url, headers: init.headers, body: sent } });
			// A request the page aborts fails as a browser's does, whatever the answer the test holds.
			const signal = init.signal;
			const aborted = () => new DOMException("The operation was aborted.", "AbortError");
			if (signal?.aborted) throw aborted();
			const given = Promise.resolve(answer(url, sent));
			const { status, body } = signal === undefined ? await given : await Promise.race([given, new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(aborted()), { once: true }))]);
			const stream = body instanceof Feed ? body.stream : typeof body === "string" ? new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode(body)); } }) : undefined;
			return { ok: status === 200, status, json: async () => body, body: stream };
		},
		addEventListener(name, listener) { listeners.set(name, [...(listeners.get(name) ?? []), listener]); },
		navigator: { clipboard: { async writeText(text) { seen.push({ copied: text }); } }, ...(where.languages === "absent" ? {} : { languages: Object.freeze([...(where.languages ?? ["fr-FR", "fr"])]) }) },
		async createImageBitmap(file) {
			// A file the test holds is decoded once the test lets it go.
			if (!(file instanceof Blob) && file.decoded !== undefined) await file.decoded;
			// A file the window gave of a gesture is a real File, which decodes to 16 × 12.
			if (file instanceof Blob) return { width: 16, height: 12, close() {} };
			if (file.unreadable) throw new Error("The source image could not be decoded.");
			return { width: file.width, height: file.height, close() {} };
		},
		window,
		Notification: browser === undefined ? undefined : class {
			static get permission() { touched.push("permission"); return browser.permission; }
			static async requestPermission() {
				touched.push("requestPermission");
				seen.push({ asked: "notifications" });
				browser.permission = browser.answer ?? "granted";
				return browser.permission;
			}
			/** What the page runs when the user clicks the notification. */
			onclick: (() => void) | null = null;
			constructor(title: string, options: unknown) { touched.push("new"); seen.push({ notified: { title, options: JSON.parse(JSON.stringify(options)) } }); notificationsMade.push(this); }
		},
	});
	await import(moduleOf("app.js", instance));
	const threads = await import(moduleOf("threads.js", instance)) as { event(record: unknown): void };
	const dom = await import(moduleOf("dom.js", instance)) as { TAGS: Record<string, readonly string[]>; THEMES: readonly string[]; make(tag: string, attributes?: Record<string, unknown>, text?: unknown): ElementDouble; set(element: ElementDouble, name: string, value: unknown): ElementDouble; link(raw: unknown): { anchor: ElementDouble; whole: ElementDouble } | undefined; applyTheme(theme: unknown): void; keepTheme(theme: unknown): boolean };
	const review = await import(moduleOf("review.js", instance)) as { drawnHeld(): number; changeCount(): number };
	const panel = await import(moduleOf("panel.js", instance)) as { threadIds(): string[]; rowOfThread(id: string): ElementDouble | undefined };
	return {
		seen, ...records, dom, jar, drawnHeld: () => review.drawnHeld(),
		/** Each use the page made of the browser's notifications, in order. */
		touched,
		/** The browser's notifications the page made, in order. */
		notifications: notificationsMade,
		/** The page's root, the `<html>` element. */
		root: document.documentElement,
		/** What node resolved for the modules of this page, as they were linked. */
		resolutions: resolutions.filter((resolution) => resolution.page === instance),
		/** The address of the tab gets another fragment, as when an address is opened in it. */
		open(fragment: string) { location.hash = fragment; heard("hashchange"); },
		/** An event of the window, as each listener of the page hears it. */
		window(name: string, event: unknown) { heard(name, event); },
		/** The events of the window the page listens to, by name, with how many listeners each. */
		listened: () => new Map([...listeners].map(([name, list]) => [name, list.length])),
		/** A click of a button of the mouse (the main one unless told) on an element, as the window's listeners hear it first: whether the page prevented what it would do. */
		click(target: unknown, type: "click" | "auxclick" = "click", button = 0): boolean {
			let prevented = false;
			const event = { type, button, target, preventDefault() { prevented = true; }, stopImmediatePropagation() { stopped = true; } };
			let stopped = false;
			heard(type, event);
			for (const listener of document.listeners.get(type) ?? []) {
				if (stopped) break;
				listener(event);
			}
			return prevented;
		},
		/** The page's window gets the focus, or loses it. */
		focus(focused: boolean) { document.focused = focused; },
		/** The tab of the page is put on screen, or hidden, and the document says so to its listeners. */
		shown(visible: boolean) { document.visibilityState = visible ? "visible" : "hidden"; for (const listener of document.listeners.get("visibilitychange") ?? []) listener(); },
		/** The permission to notify, as the browser gives it now; none in a browser without notifications. */
		permission: () => browser?.permission,
		element: (id: string) => byId.get(id)!,
		/** The panel's rows of the live threads, in the order the attention stream said them first. */
		threadRows: (): ElementDouble[] => panel.threadIds().flatMap((id) => { const row = panel.rowOfThread(id); return row === undefined ? [] : [row]; }),
		/** The panel's row of the thread the attention stream said `index`-th: a click on it selects the thread. */
		threadRow: (index: number): ElementDouble => {
			const row = panel.rowOfThread(panel.threadIds()[index]);
			if (row === undefined) throw new Error(`the panel draws no row for thread ${index} (${panel.threadIds().join(", ")})`);
			return row;
		},
		/** A module of this page's graph, the very one its other modules use. */
		module: (name: string): Promise<unknown> => import(moduleOf(name, instance)),
		snapshot(dialogs: unknown[] = [], events: unknown[] = [], state: unknown = NO_STATE) { threads.event({ type: "snapshot", dialogs, events, state, permissionCommand: "permissions", exited: false }); },
		event(value: unknown) { threads.event(value); },
	};
}
