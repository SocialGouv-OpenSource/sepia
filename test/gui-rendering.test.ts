import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { printable } from "../extensions/shared/visible.ts";
import { copiedAsDrawn, editableText, messageBlocks, putText, showsAsItself, visibleText, withoutColours } from "../gui/page/text.js";

describe("GUI text rendering", () => {
	it("writes HTML and remote images as text without invoking an HTML sink", () => {
		const element = { textContent: "", set innerHTML(_value: string) { throw new Error("HTML sink"); } };
		const text = '<img src="https://outside.example/a" onerror="alert(1)"><script>bad()</script>';
		assert.equal(putText(element, text), element); assert.equal(element.textContent, text);
		const folder = new URL("../gui/page/", import.meta.url);
		const modules = readdirSync(folder).filter((name) => name.endsWith(".js"));
		assert.ok(modules.includes("app.js") && modules.includes("dom.js"), modules.join(", "));
		for (const name of modules) assert.doesNotMatch(readFileSync(new URL(name, folder), "utf8"), /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, name);
	});
	it("makes terminal escapes, carriage returns and bidi overrides visible", () => {
		const text = "a\x1b[2J\x1b]8;;https://evil\x07link\rhidden\u202ereversed\u2066x\x9b31m";
		assert.equal(visibleText(text), "a\\x1b[2J\\x1b]8;;https://evil\\x07link\\x0dhidden\\u202ereversed\\u2066x\\x9b31m");
		// A line feed stays; a tab is spelled out as printable() spells it, but in a text the user edits.
		assert.equal(visibleText("é漢字\n\ttexte"), "é漢字\n\\x09texte");
		assert.equal(editableText("é漢字\n\ttexte\x1b\u200b"), "é漢字\n\ttexte\\x1b\\u200b");
	});
	it("spells out every character printable() of the package spells out, and no other", () => {
		// Zero-width characters, line and paragraph separators and the byte order mark hide or move text in a page too.
		assert.equal(visibleText("a\u200bb\u200cc\u200dd\u200ee\u200ff\u2028g\u2029h\ufeffi"), "a\\u200bb\\u200cc\\u200dd\\u200ee\\u200ff\\u2028g\\u2029h\\ufeffi");
		// Every code point, those beyond the first plane included (tags, variation selectors), and every lone surrogate.
		for (let code = 0; code <= 0x10ffff; code++) {
			const text = `a${String.fromCodePoint(code)}b`;
			if (visibleText(text) !== printable(text)) assert.fail(`U+${code.toString(16).padStart(4, "0")}: ${JSON.stringify(visibleText(text))} where printable() gives ${JSON.stringify(printable(text))}`);
		}
		assert.equal(visibleText(undefined), "");
	});
	it("takes the colours off a status and leaves every other control to be shown", () => {
		assert.equal(withoutColours("\x1b[39m\x1b[2mdemander\x1b[22;39m"), "demander");
		assert.equal(withoutColours("\x1b[38;5;5m⏵⏵ éditions acceptées\x1b[39m"), "⏵⏵ éditions acceptées");
		assert.equal(withoutColours("\x1b[38:2::255:0:0mrouge\x1b[m"), "rouge");
		// An erase, a link, a sequence left open and the one-byte CSI are no colours.
		assert.equal(visibleText(withoutColours("\x1b[2Ja\x1b]8;;https://evil\x07b\x9b31mc\x1b[31")), "\\x1b[2Ja\\x1b]8;;https://evil\\x07b\\x9b31mc\\x1b[31");
		// What taking a sequence out brings together is shown, never run.
		assert.equal(visibleText(withoutColours("\x1b\x1b[m[2J")), "\\x1b[2J");
		assert.equal(withoutColours(undefined), "");
	});
	it("reads a message as blocks of their kind: text, reasoning, a tool call with its id and arguments, and what is no text, said", () => {
		const blocks = messageBlocks({ content: [{ type: "text", text: "<b>text</b>" }, { type: "thinking", thinking: "reason" }, { type: "toolCall", id: "c1", name: "write", arguments: { path: "<path>" } }, { type: "image", data: "remote" }, null] });
		assert.deepEqual(blocks, [
			{ kind: "text", text: "<b>text</b>" }, { kind: "thinking", text: "reason" }, { kind: "call", id: "c1", tool: "write", arguments: { path: "<path>" } },
			{ kind: "other", text: "[Image non affichée]" }, { kind: "other", text: "[Contenu non textuel]" },
		]);
		// An image the server sent is what it weighed: said by its size, never drawn.
		assert.deepEqual(messageBlocks({ content: [{ type: "image", omitted: true, bytes: 0 }, { type: "image", omitted: true, bytes: 1 }, { type: "image", omitted: true, bytes: 1_234_567 }, { type: "image", omitted: true, bytes: -1 }, { type: "image", omitted: true, bytes: "9" }] }).map((block) => (block as { text: string }).text), [
			"[Image de 0 Kio, non affichée]", "[Image de 1 Kio, non affichée]", "[Image de 1\u202f206 Kio, non affichée]", "[Image non affichée]", "[Image non affichée]",
		]);
		assert.deepEqual(messageBlocks({ content: "plain" }), [{ kind: "text", text: "plain" }]);
		assert.deepEqual([messageBlocks(undefined), messageBlocks({ content: { type: "text" } })], [[], []]);
	});
	it("copies as drawn only a text of which nothing is spelled out but a tab and a line feed", () => {
		assert.equal(copiedAsDrawn("a\tb\nc é 漢字 😀"), true);
		for (const hidden of ["\x1b[2J", "\r", "\u200b", "\u202e", "\u2028", "\ufeff", "\u{e0041}", "\x7f"]) assert.equal(copiedAsDrawn(`a${hidden}b`), false, JSON.stringify(hidden));
		// A tab and a line feed are what showsAsItself() refuses besides.
		assert.deepEqual([showsAsItself("a\tb"), showsAsItself("a\nb"), showsAsItself("https://example.com/é")], [false, false, true]);
	});
});
