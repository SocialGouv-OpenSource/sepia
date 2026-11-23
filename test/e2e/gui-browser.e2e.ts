import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { startGui } from "../../gui/server.ts";
import { startBrowser } from "./browser.ts";
import { createSandbox, type Sandbox } from "./harness.ts";
import { packageUnderTest, piStart } from "../pi-under-test.ts";

/** Visible right-to-left letters on each side of `>`: the bidi algorithm draws them, `>` included, from right to left, and mirrors it into `<`. */
const HEBREW = "\u05e9\u05dc\u05d5\u05dd > \u05e7\u05d5\u05d1\u05e5";
/** An invisible strong right-to-left mark on each side of `>`. */
const MARKED = "tee \u061c>\u061c notes.txt";
const NO_KEY = "Cette page n’a pas de clé";

/** The whole environment of a child: the sandbox's home and agent directory, and the scripted model. */
function childEnvironment(sandbox: Sandbox): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {
		PATH: process.env.PATH, HOME: path.dirname(sandbox.project), TMPDIR: process.env.TMPDIR,
		LANG: "C.UTF-8", PI_OFFLINE: "1", PI_CODING_AGENT_DIR: sandbox.agentDir, SEPIA_FAKE_SCRIPT: sandbox.env.SEPIA_FAKE_SCRIPT,
	};
	if (process.env.XDG_DATA_HOME !== undefined) env.XDG_DATA_HOME = process.env.XDG_DATA_HOME;
	return env;
}

/**
 * The left edge of each character of `text` that is no blank, in the first element `selector`
 * names whose text holds it: in the order of the text when the page draws it in that order.
 */
function edges(selector: string, text: string): string {
	return `(() => {
		const element = [...document.querySelectorAll(${JSON.stringify(selector)})].find((node) => node.textContent.includes(${JSON.stringify(text)}));
		if (!element) return null;
		const node = [...element.childNodes].find((child) => child.nodeType === 3 && child.textContent.includes(${JSON.stringify(text)}));
		const from = node.textContent.indexOf(${JSON.stringify(text)});
		const edges = [];
		for (let at = from; at < from + ${text.length}; at++) {
			if (/\\s/.test(node.textContent[at])) continue;
			const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + 1);
			edges.push(range.getBoundingClientRect().left);
		}
		return edges;
	})()`;
}
const inOrder = (lefts: number[]): boolean => lefts.every((left, index) => index === 0 || left > lefts[index - 1]);

/** Every file under a folder, as bytes. */
function files(folder: string): { file: string; bytes: Buffer }[] {
	return readdirSync(folder, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile()).map((entry) => {
		const file = path.join(entry.parentPath, entry.name);
		return { file, bytes: readFileSync(file) };
	});
}
/** The files that hold a text, written as UTF-8 or as UTF-16. */
function holding(folder: string, text: string): string[] {
	return files(folder).filter(({ bytes }) => bytes.includes(Buffer.from(text, "utf8")) || bytes.includes(Buffer.from(text, "utf16le"))).map(({ file }) => path.relative(folder, file));
}

describe("the GUI in a real browser", { timeout: 180_000 }, () => {
	it("displays a real pi text stream before replacing it with one final answer", async () => {
		const answer = "Preview begins. " + "More text follows. ".repeat(9) + "Final marker.";
		const sandbox = createSandbox({ script: { lead: [{ text: answer }] } });
		const env = { ...childEnvironment(sandbox), SEPIA_FAKE_SLOW_STREAM: "1" };
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		try {
			await browser.navigate(gui.url);
			await browser.until(`document.getElementById("connection").textContent.includes("prêt")`);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			await browser.evaluate(`(() => {
				const active = document.getElementById("active");
				new MutationObserver((records) => {
					if (records.some(record => Array.from(record.addedNodes).some(node => node.textContent.includes("Preview begins.")))) active.dataset.sawPreview = "yes";
				}).observe(active, { childList: true });
				document.getElementById("message").value = "go";
				document.getElementById("composer").requestSubmit();
				return true;
			})()`);
			await browser.until(`document.getElementById("active").dataset.sawPreview === "yes"`);
			await browser.until(`document.getElementById("messages").textContent.includes("Final marker.")`);
			assert.equal(await browser.evaluate(`document.getElementById("active").textContent`), "");
			assert.equal(await browser.evaluate(`Array.from(document.querySelectorAll("#messages p")).filter(node => node.textContent === ${JSON.stringify(answer)}).length`), 1);
		} finally { await browser.close(); await gui.close(); }
	});
	it("draws a command in the order of its text, in a question, its rules and a tool call, and spells out its invisible characters", async () => {
		const sandbox = createSandbox({ script: { lead: [{ tool: "bash", args: { command: `echo ${HEBREW}.txt` } }, { tool: "bash", args: { command: MARKED } }, { text: "fini" }] }, files: { "notes.txt": "contenu précieux\n" } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		try {
			await browser.navigate(gui.url);
			await browser.until(`document.getElementById("connection").textContent.includes("prêt")`);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			await browser.evaluate(`document.getElementById("message").value = ${JSON.stringify(`go ${HEBREW}`)}; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`!document.getElementById("question").hidden && document.querySelector("#question h3").textContent.includes(${JSON.stringify(HEBREW)})`);
			if (process.env.SEPIA_GUI_SHOTS) { mkdirSync(process.env.SEPIA_GUI_SHOTS, { recursive: true }); await browser.screenshot(path.join(process.env.SEPIA_GUI_SHOTS, "hebrew-question.png")); }
			// Prose keeps the bidi algorithm: the message of the user is drawn out of the order of its
			// text, which says that the measure sees a reordering.
			const prose = await browser.evaluate<number[] | null>(edges("#messages pre:not(.literal)", HEBREW));
			assert.ok(prose && !inOrder(prose), `the user's message draws ${JSON.stringify(prose)}`);
			// A tool call's arguments are folded in its card: Détails opens it.
			await browser.evaluate(`document.getElementById("details").click(); true`);
			await browser.until(`document.querySelector("#messages .card details")?.open === true`);
			const call = await browser.evaluate<number[] | null>(edges("#messages .card pre.literal", HEBREW));
			assert.ok(call && inOrder(call), `the tool call draws ${JSON.stringify(call)}`);
			const question = await browser.evaluate<number[] | null>(edges("#question h3", HEBREW));
			assert.ok(question && inOrder(question), `the question draws ${JSON.stringify(question)}`);
			const rules = await browser.evaluate<string[]>(`[...document.querySelectorAll("#question button")].map((button) => button.textContent).filter((text) => text.includes(${JSON.stringify(HEBREW)}))`);
			assert.ok(rules.length > 0, "a rule is offered for the line");
			for (const rule of rules) {
				const drawn = await browser.evaluate<number[] | null>(edges("#question button", rule));
				assert.ok(drawn && inOrder(drawn), `${rule} draws ${JSON.stringify(drawn)}`);
			}
			await browser.evaluate(`[...document.querySelectorAll("#question button")].find((button) => button.textContent === "Refuser").click(); true`);
			// The marks are spelled out, in the question and in the rules it offers.
			await browser.until(`document.querySelector("#question h3")?.textContent.includes("tee \\\\u061c>\\\\u061c notes.txt")`);
			if (process.env.SEPIA_GUI_SHOTS) await browser.screenshot(path.join(process.env.SEPIA_GUI_SHOTS, "marked-question.png"));
			assert.equal(await browser.evaluate(`document.getElementById("question").textContent.includes("\\u061c")`), false);
			await browser.evaluate(`[...document.querySelectorAll("#question button")].find((button) => button.textContent === "Refuser").click(); true`);
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("fini"))`);
		} finally { await browser.close(); await gui.close(); }
		assert.deepEqual(readdirSync(sandbox.project).sort(), ["notes.txt"]);
		assert.equal(readFileSync(path.join(sandbox.project, "notes.txt"), "utf8"), "contenu précieux\n");
	});

	it("draws a hostile answer with no element or attribute outside the page's table, and a link of an http(s) address alone", async () => {
		const hostile = [
			"# Titre <script>document.title = 'script'</script>", "<img src=x onerror=\"document.title = 'image'\"> <iframe src=\"https://evil.example/\"></iframe> <a href=\"https://evil.example/\">brut</a>",
			"[ok](https://example.com/chemin?q=1) [js](javascript:alert) [appel](javascript:alert(1)) [data](data:text/html,<b>x</b>) [user](https://a@evil.example/) [rel](/api/key) ![image](https://evil.example/x.png)",
			"", "- **gras** *penché* `code` <style>body{display:none}</style>", "  > cité <svg onload=x>", "", "| <b>a</b> | b |", "|:-:|--:|", "| [t](https://example.org/) | <details open> |", "",
			"```html", "<script>document.title = 'code'</script>", "```", "", "fini",
		].join("\n");
		const sandbox = createSandbox({ script: { lead: [{ text: hostile }] } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		try {
			await browser.navigate(gui.url);
			await browser.until(`document.getElementById("connection").textContent.includes("prêt")`);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			await browser.evaluate(`document.getElementById("message").value = "go"; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("fini"))`);
			await browser.evaluate(`document.getElementById("details").click(); true`);
			// Every element under what the page draws is of a tag of dom.js's table, with attributes that table gives it.
			const seen = await browser.evaluate<{ outside: string[]; links: string[][]; title: string; tags: string[] }>(`(async () => {
				const { TAGS } = await import("/dom.js");
				const outside = []; const tags = new Set();
				for (const id of ["threads", "messages", "active", "status", "question"]) for (const element of document.getElementById(id).querySelectorAll("*")) {
					tags.add(element.localName);
					if (!Object.hasOwn(TAGS, element.localName)) { outside.push(element.localName); continue; }
					for (const { name } of element.attributes) if (!TAGS[element.localName].includes(name)) outside.push(element.localName + " " + name);
				}
				const links = [...document.querySelectorAll("a")].map((link) => [link.getAttribute("href"), link.getAttribute("rel"), link.getAttribute("target"), link.textContent, link.nextElementSibling.textContent]);
				return { outside, links, title: document.title, tags: [...tags].sort() };
			})()`);
			assert.deepEqual(seen.outside, []);
			assert.deepEqual(seen.links, [["https://example.com/chemin?q=1", "noopener noreferrer", "_blank", "ok", " (example.com)"], ["https://example.org/", "noopener noreferrer", "_blank", "t", " (example.org)"]]);
			assert.equal(seen.title, "sepia · Conversations");
			for (const tag of ["h1", "ul", "li", "strong", "em", "code", "blockquote", "table", "th", "td", "pre", "a"]) assert.ok(seen.tags.includes(tag), `${tag} in ${seen.tags.join(" ")}`);
			// What the answer wrote as HTML or as a refused address is its text, on screen.
			const text = await browser.evaluate<string>(`document.getElementById("messages").textContent`);
			for (const shown of ["<script>document.title = 'script'</script>", "<a href=\"https://evil.example/\">brut</a>", "[js](javascript:alert)", "[user](https://a@evil.example/)", "![image](https://evil.example/x.png)", "<details open>"]) assert.ok(text.includes(shown), shown);
		} finally { await browser.close(); await gui.close(); }
	});

	it("keeps the key in the page's memory: what the browser writes of the address it opened opens nothing", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "fini" }] } });
		const announced: string[] = [];
		const gui = await startGui({ cwd: sandbox.project, env: childEnvironment(sandbox), launch: () => { throw new Error("no thread is made"); }, announce: (url) => announced.push(url) });
		const first = new URL(gui.url).hash.slice(1);
		const trade = async (code: string) => (await fetch(`${gui.origin}/api/key`, { method: "POST", headers: { Origin: gui.origin, "Content-Type": "application/json" }, body: JSON.stringify({ code }) })).status;
		try {
			const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser"));
			try {
				await browser.navigate(gui.url);
				await browser.until(`document.getElementById("connection").textContent.includes("prêt")`);
				// The tab's address has lost its code, and the server has told a new address.
				assert.equal(await browser.evaluate("location.href"), `${gui.origin}/`);
				assert.equal(announced.length, 1);
				// A reloaded page has no key, and says where to open it again.
				await browser.reload();
				await browser.until(`document.getElementById("connection").textContent.startsWith(${JSON.stringify(NO_KEY)})`);
				// The next address, opened in the same tab, changes its fragment alone.
				await browser.evaluate(`location.href = ${JSON.stringify(announced[0])}; true`);
				await browser.until(`document.getElementById("connection").textContent.includes("prêt")`);
				assert.equal(await browser.evaluate("location.href"), `${gui.origin}/`);
				assert.equal(announced.length, 2);
			} finally { await browser.close(); }
			// The browser wrote the address it was opened at: the scan sees what it writes.
			assert.notDeepEqual(holding(browser.profile, first), [], "the profile holds the first address");
			assert.deepEqual(holding(browser.profile, gui.key), []);
			// Each address the browser was given has served, and opens nothing now.
			for (const code of [first, new URL(announced[0]).hash.slice(1)]) assert.equal(await trade(code), 403);
		} finally { await gui.close(); }
	});
});
