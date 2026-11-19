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
function page() {
	const elements = new Map<string, Element>();
	const context = createContext({
		document: { getElementById(id: string) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); }, createElement() { return new Element(); } },
		location: { hash: "" }, ...text,
		fetch() { throw new Error("No request is needed to render a snapshot"); },
	});
	const script = readFileSync(new URL("../gui/page/app.js", import.meta.url), "utf8").replace(/^import .*;\n/, "");
	runInContext(script, context);
	return {
		element: (id: string) => elements.get(id)!,
		snapshot(dialogs: unknown[] = [], events: unknown[] = []) { context.packet = { type: "snapshot", dialogs, events, permissionCommand: "permissions", exited: false }; runInContext("event(packet)", context); },
		event(value: unknown) { context.packet = value; runInContext("event(packet)", context); },
	};
}

describe("GUI page behavior", () => {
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
			{ type: "extension_ui_request", method: "setStatus", statusKey: "claw-mode", statusText: "\x1b[39m\x1b[2mdemander\x1b[22;39m" },
			{ type: "extension_ui_request", method: "setWidget", widgetKey: "claw-todo", widgetLines: ["\x1b[38;5;5m☐ écrire\x1b[39m", "\x1b[38:2::255:0:0mfait\x1b[m\x1b[2J\x1b]8;;https://evil\x07lien\x1b[31"] },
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
