import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { startGui } from "../../gui/server.ts";
import { startBrowser } from "./browser.ts";
import { LONG_NAME, serve } from "../fixtures/gui-scripted.ts";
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

/** A click of the button of a theme, once the page's root holds it and the button is pressed. */
async function chooseTheme(browser: Awaited<ReturnType<typeof startBrowser>>, theme: "system" | "light" | "dark"): Promise<void> {
	await inTheSettings(browser, "appearance", `theme-${theme}`);
	await browser.until(`document.documentElement.getAttribute("data-theme") === "${theme}" && document.getElementById("theme-${theme}").getAttribute("aria-pressed") === "true"`);
	await closeTheSettings(browser);
}

/** The settings opened by the gear of the panel's foot, a tab shown, and one of its buttons clicked, where it is drawn. */
async function inTheSettings(browser: Awaited<ReturnType<typeof startBrowser>>, tab: string, button: string): Promise<void> {
	await browser.evaluate(`if (document.getElementById("settings-modal").hidden) document.getElementById("gear").click(); true`);
	await browser.until(`document.getElementById("settings-box").getClientRects().length > 0`);
	await browser.evaluate(`document.getElementById("tab-${tab}").click(); true`);
	await browser.until(`document.getElementById("${button}").getClientRects().length > 0`);
	await browser.evaluate(`document.getElementById("${button}").click(); true`);
}

/** The settings closed by their button. */
async function closeTheSettings(browser: Awaited<ReturnType<typeof startBrowser>>): Promise<void> {
	await browser.evaluate(`document.getElementById("settings-close").click(); true`);
	await browser.until(`document.getElementById("settings-modal").hidden && !document.getElementById("main").inert`);
}

/** The page has opened: it has its key, knows the folders, and shows the new session's draft or the session whose question waits. */
const OPENED = `(!document.getElementById("new").disabled && document.getElementById("heading").textContent !== "Conversations")`;

/**
 * A function of the page that measures what is drawn under an element, the element included, as
 * the browser computes it: each text's colour against the ground it stands on (the background of
 * the nearest element that has one), faded into that ground by the opacity of its element and of
 * every element around it, at WCAG's 4.5:1; the placeholder of a field on the field's ground,
 * at 4.5:1; and a field's border, which alone shows the field, against the field's ground and
 * the ground around it, at WCAG's 3:1 for what identifies a control. It gives the number
 * measured, each measure below its bound, and the fields measured. A text that is not drawn,
 * or in a control that is disabled (which WCAG leaves out), is not measured. An element the page
 * hides (`hidden`) that is drawn all the same is said among the measures below their bound.
 */
const MEASURE = `((root) => {
	const rgb = (value) => { const match = /^rgba?\\((\\d+), (\\d+), (\\d+)(?:, ([\\d.]+))?\\)$/.exec(value); return match ? { channels: match.slice(1, 4).map(Number), alpha: match[4] === undefined ? 1 : Number(match[4]) } : null; };
	const luminance = ({ channels }) => { const [r, g, b] = channels.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
	const ratio = (one, other) => { const [lighter, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a); return (lighter + 0.05) / (darker + 0.05); };
	const groundOf = (element) => { let ground = element; while (ground && rgb(getComputedStyle(ground).backgroundColor)?.alpha === 0) ground = ground.parentElement; return ground ?? document.documentElement; };
	const opacityOf = (element) => { let opacity = 1; for (let node = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity); return opacity; };
	const nameOf = (element) => element.localName + (element.id ? "#" + element.id : "") + (typeof element.className === "string" && element.className ? "." + element.className.split(" ").join(".") : "");
	const below = []; const fields = []; let count = 0;
	const measure = (element, color, ground, least, what) => {
		const back = getComputedStyle(ground).backgroundColor;
		const [fore, behind] = [rgb(color), rgb(back)];
		if (!fore || !behind || fore.alpha !== 1 || behind.alpha !== 1) { below.push(what + ": " + color + " on " + back); return; }
		count++;
		const opacity = opacityOf(element);
		const drawn = { channels: fore.channels.map((channel, at) => opacity * channel + (1 - opacity) * behind.channels[at]) };
		const measured = ratio(drawn, behind);
		if (measured < least) below.push(what + ": " + measured.toFixed(2) + ":1, " + color + (opacity < 1 ? " at opacity " + opacity : "") + " on " + back);
	};
	for (const element of [root, ...root.querySelectorAll("*")]) {
		// What the page hides is not drawn, whatever display a rule of the style gives it.
		if (element.hidden && element.getClientRects().length > 0) below.push(nameOf(element) + " is drawn though the page hides it");
		if (element.getClientRects().length === 0 || getComputedStyle(element).visibility !== "visible" || element.closest(":disabled") !== null) continue;
		if ([...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim() !== "")) measure(element, getComputedStyle(element).color, groundOf(element), 4.5, nameOf(element) + " " + JSON.stringify(element.textContent.slice(0, 40)));
		if (!element.matches("textarea, input, select")) continue;
		fields.push(nameOf(element));
		// Native controls draw their value without a text node; select's selected option is not a DOM text box.
		if (!element.matches("input[type=checkbox], input[type=radio]")) measure(element, getComputedStyle(element).color, groundOf(element), 4.5, nameOf(element) + " value");
		if (element.placeholder) measure(element, getComputedStyle(element, "::placeholder").color, groundOf(element), 4.5, nameOf(element) + " placeholder");
		for (const ground of [groundOf(element), groundOf(element.parentElement)]) measure(element, getComputedStyle(element).borderTopColor, ground, 3, nameOf(element) + " border on " + nameOf(ground));
	}
	return { count, below, fields };
})`;
type Measured = { count: number; below: string[]; fields: string[] };

/**
 * Each enabled button drawn under its own hover, the mouse moved over it as a user moves it: what
 * MEASURE finds under it, with the buttons the browser did not take as hovered.
 */
async function hovered(browser: Awaited<ReturnType<typeof startBrowser>>, skipped = ""): Promise<Measured & { hovered: number }> {
	const buttons = await browser.evaluate<number[]>(`[...document.querySelectorAll("button")].flatMap((button, at) => (button.disabled || button.getClientRects().length === 0 || (${JSON.stringify(skipped)} !== "" && button.matches(${JSON.stringify(skipped)})) ? [] : [at]))`);
	const all: Measured & { hovered: number } = { count: 0, below: [], fields: [], hovered: 0 };
	for (const at of buttons) {
		const measure = async () => {
			const { x, y } = await browser.evaluate<{ x: number; y: number }>(`(() => { const button = document.querySelectorAll("button")[${at}]; button.scrollIntoView({ block: "center" }); const box = button.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
			await browser.hover(x, y);
			return browser.evaluate<Measured & { name: string; hover: boolean }>(`(() => { const button = document.querySelectorAll("button")[${at}]; return { ...${MEASURE}(button), name: button.id || button.textContent, hover: button.matches(":hover") }; })()`);
		};
		// A redraw of the page (a record of a stream) may put another button in the place of the one
		// just hovered, which the browser takes as hovered at its next look: the mouse is moved
		// over the button where it stands again until it is, for a second at most.
		let measured = await measure();
		for (const until = Date.now() + 1000; !measured.hover && Date.now() < until;) {
			await new Promise((done) => setTimeout(done, 50));
			measured = await measure();
		}
		if (measured.hover) all.hovered++; else all.below.push(`${measured.name}: not hovered`);
		all.count += measured.count;
		all.below.push(...measured.below.map((line) => `hovered ${measured.name}: ${line}`));
	}
	await browser.hover(0, 0);
	return all;
}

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

async function studioBrowser(sandbox: Sandbox) {
	const env = childEnvironment(sandbox);
	const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: args => {
		const pi = piStart([...args, "--model", "fake/main"]);
		return { program: pi.program, args: pi.args };
	} });
	const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
	const element = (selector: string) => "document.querySelector(" + JSON.stringify(selector) + ")";
	const click = async (selector: string) => browser.evaluate(element(selector) + ".click(); true");
	const named = async (root: string, label: string) => {
		const button = "[...document.querySelectorAll(" + JSON.stringify(root + " button") + ")].find(b => b.textContent === " + JSON.stringify(label) + ")";
		await browser.until("!!" + button + "?.getClientRects().length && !" + button + "?.disabled");
		await browser.evaluate(button + ".click(); true");
	};
	const enter = async (selector: string, text: string) => browser.evaluate("(() => { const field = " + element(selector) +
		"; field.value = " + JSON.stringify(text) + "; field.dispatchEvent(new Event('input',{bubbles:true})); })()");
	const answer = async (text: string) => browser.until(element("#send-label") + ".textContent === 'Envoyer' && " +
		element("#messages") + ".textContent.includes(" + JSON.stringify(text) + ")", 45_000);
	const rect = async (selector: string) => browser.evaluate<{ x: number; y: number; width: number; height: number }>(
		element(selector) + ".getBoundingClientRect().toJSON()");
	const center = async (selector: string) => {
		const { x, y, width, height } = await rect(selector);
		return [x + width / 2, y + height / 2] as const;
	};
	const choose = async (selector: string, value: string) => browser.evaluate("(() => { const field = " + element(selector) +
		"; field.value = " + JSON.stringify(value) + "; field.dispatchEvent(new Event('change', { bubbles: true })); })()");
	const includes = (selector: string, value: string) => browser.until(element(selector) + "?.textContent.includes(" + JSON.stringify(value) + ")", 45_000);
	return { gui, browser, element, enter, click, named, answer, rect, center, choose, includes };
}

describe("the GUI in a real browser", { timeout: 180_000 }, () => {
	it("Studio GUI previews a chat-built composer, retains placement on refinement and reviews execution separately", async () => {
		const widget = {
			id: "writing", title: "Rédaction", slot: "workshop", chrome: "plain",
			colors: { paper: "#e8f7ed", accent: "#246058", darkPaper: "#123430", darkAccent: "#8ae2cc" },
			computed: [{ key: "ratio", op: "percent", args: ["{{words}}", "{{local.goal}}"] }],
			body: { kind: "stack", children: [
				{ kind: "slider", label: "Objectif", key: "goal", min: 1, max: 10, initial: 4 },
				{ kind: "badge", text: "Objectif atteint", when: { key: "ratio", atLeast: 100 } },
				{ kind: "button", action: "insert", position: "wrap", text: "**", suffix: "**", label: "Accentuer" },
				{ kind: "component", key: "more", label: "Objectif personnalisé", inputs: ["words", "local.goal", "selection"],
					script: "if(selection!==null) return selection.toUpperCase(); if(event==='add') state.n=(state.n??0)+1; return h('row',null, h('text',null,'Ratio ',data.words??0,'/',local.goal+(state.n??0)), h('button',{event:'add'},'Ajouter un mot'),h('button',{transform:'upper'},'Capitales'))" },
			] },
		};
		const sandbox = createSandbox({ script: { lead: [
			{ tool: "compose_ui", args: { action: "inspect" } },
			{ tool: "compose_ui", args: { action: "component_help" } },
			{ tool: "compose_ui", args: { action: "propose", changes: { widgets: [widget], variants: [
				{ name: "Compact", changes: { layout: { density: "compact" } } },
				{ name: "Lecture", changes: { layout: { font: "serif" } } },
			] } } },
			{ text: "Premier aperçu prêt." },
			{ tool: "compose_ui", args: { action: "inspect" } },
			{ tool: "compose_ui", args: { action: "propose", changes: {
				layout: { regions: { composer: { paper: "#143d33", accent: "#aff0cb" } } },
				edit: [{ id: widget.id, path: [2], set: { label: "Gras", shortcut: "gras", look: { emphasis: "primary", icon: "write" } } }],
			} } },
			{ tool: "compose_ui", args: { action: "inspect_settings" } },
			{ tool: "compose_ui", args: { action: "propose_settings", changes: { shellTimeout: 30000 } } },
			{ text: "Seconde proposition prête." },
		] } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => {
			const pi = piStart([...args, "--model", "fake/main"]);
			return { program: pi.program, args: pi.args };
		} });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		const draft = async (text: string) => browser.evaluate(`(() => {
			const field = document.getElementById("message");
			field.value = ${JSON.stringify(text)};
			field.dispatchEvent(new Event("input", { bubbles: true }));
			return true;
		})()`);
		const click = async (selector: string) => browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
		const named = async (root: string, label: string) => browser.evaluate(`[...document.querySelectorAll(${JSON.stringify(root + " button")})].find(b => b.textContent === ${JSON.stringify(label)}).click(); true`);
		const answer = async (text: string) => browser.until(`document.getElementById("send-label").textContent === "Envoyer" && document.getElementById("messages").textContent.includes(${JSON.stringify(text)})`, 45_000);
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.until(`!document.getElementById("message").disabled`);
			await draft("Ajoute un objectif de rédaction et un bouton de mise en forme.");
			await click("#studio-compose");
			await named("#studio-bar", "Widget JavaScript");
			await named("#studio-bar", "Atelier");
			await browser.until(`document.getElementById("message").value.includes("component_help")`);
			const request = await browser.evaluate<string>(`document.getElementById("message").value`);
			assert.match(request, /^Ajoute un objectif.*\n\n.*compose_ui.*\(workshop\)/);
			await click("#send");
			await answer("Premier aperçu prêt.");
			assert.equal(await browser.evaluate(`document.querySelectorAll(".studio-widget").length`), 0);
			await browser.evaluate(`(() => {
				const variant = document.querySelector("#studio-offer .studio-variant select");
				variant.value = "1";
				variant.dispatchEvent(new Event("change", { bubbles: true }));
				const location = document.querySelector("#studio-offer .studio-location select");
				location.value = "composer";
				location.dispatchEvent(new Event("change", { bubbles: true }));
			})()`);
			assert.equal(await browser.evaluate(`document.querySelector("#studio-bar .studio-variant select").value`), "1");
			await click("#studio-offer .primary");
			await browser.until(`!!document.querySelector("#studio-composer input[type=range]")`);
			const result = `document.querySelector("#studio-composer .sc-output")?.textContent`;
			assert.equal(await browser.evaluate(result), "");
			await named("#studio-composer", "Essayer le code");
			await browser.until(result + '?.includes("Ratio 0/4")');
			await named("#studio-composer", "Ajouter un mot");
			await browser.until(result + '?.includes("Ratio 0/5")');
			await named("#studio-bar", "Ajuster avec l’IA");
			await browser.until(`document.getElementById("studio-context").textContent.includes("Composition jointe")`);
			await browser.evaluate(`document.getElementById("message").value += " Change le libellé et limite les commandes à 30 secondes."; document.getElementById("composer").requestSubmit(); true`);
			await answer("Seconde proposition prête.");
			assert.equal(await browser.evaluate(`document.querySelectorAll("#studio-composer .studio-widget").length`), 0);
			await click("#studio-bar .primary");
			await browser.until(`document.getElementById("studio-composer").textContent.includes("Gras")`);
			assert.equal(await browser.evaluate(`!!document.querySelector("#studio-composer .sw-emphasis-primary button svg")`), true);
			assert.equal(await browser.evaluate(`document.getElementById("studio-layout").classList.contains("ui-font-serif")`), true);
			assert.equal(await browser.evaluate(`document.querySelector("#studio-bar .studio-variant")`), null);
			assert.equal(await browser.evaluate(`getComputedStyle(document.getElementById("message")).backgroundColor`), "rgb(20, 61, 51)");
			await click("#studio-bar .primary");
			await browser.until(`document.getElementById("studio-bar").textContent.includes("Interface enregistrée")`);
			await click("#execution-offer .primary");
			const proposed = '#panel-harness .harness-suggested input';
			await browser.until(`document.querySelector("${proposed}")?.value === "30000"`);
			await browser.evaluate(`(() => { const field = document.querySelector("${proposed}"); field.value = "25000"; field.dispatchEvent(new Event("input")); })()`);
			await click("#panel-harness .harness-save");
			await browser.until(`document.querySelector(".harness-notice").textContent.includes("Enregistré")`);
			await closeTheSettings(browser);
			await draft("Avant //gr");
			await browser.until(`!!document.querySelector("#studio-shortcuts button")`);
			await browser.evaluate(`document.getElementById("message").dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", cancelable: true, bubbles: true }))`);
			assert.equal(await browser.evaluate(`document.getElementById("message").value`), "Avant ****");
			await draft("Un petit exemple");
			assert.equal(await browser.evaluate(result), "");
			await named("#studio-composer", "Activer");
			await browser.until(result + '?.includes("Ratio 3/4")');
			const visible = `document.querySelector("#studio-composer .sw-badge").getClientRects().length > 0`;
			assert.equal(await browser.evaluate(visible), false);
			await browser.evaluate(`(() => {
				const input = document.querySelector("#studio-composer input[type=range]");
				input.value = "3";
				input.dispatchEvent(new Event("input"));
				input.dispatchEvent(new Event("change"));
				document.getElementById("message").setSelectionRange(3, 8);
			})()`);
			await browser.until(visible);
			await browser.until(result + '?.includes("Ratio 3/3")');
			await named("#studio-composer", "Sélection · Capitales");
			await browser.until(`document.getElementById("studio-selection").textContent.includes("PETIT")`);
			assert.equal(await browser.evaluate(`document.getElementById("message").value`), "Un petit exemple");
			await named("#studio-selection", "Remplacer la sélection");
			await browser.until(`document.getElementById("message").value === "Un PETIT exemple"`);
			await named("#studio-selection", "Annuler le remplacement");
			await browser.until(`document.getElementById("message").value === "Un petit exemple"`);
			await named("#studio-composer", "Gras");
			await browser.until(`document.getElementById("message").value === "Un **petit** exemple"`);
			const colour = `getComputedStyle(document.querySelector("#studio-composer .studio-widget")).backgroundColor`;
			await browser.systemScheme("light");
			await browser.until(`matchMedia("(prefers-color-scheme: light)").matches`);
			const day = await browser.evaluate(colour);
			await browser.systemScheme("dark");
			await browser.until(`${colour} !== ${JSON.stringify(day)}`);
			await browser.viewport(390, 720);
			assert.equal(await browser.evaluate(`document.getElementById("studio-composer").scrollWidth <= document.getElementById("studio-composer").clientWidth + 1`), true);
			await named("#studio-bar", "Annuler");
			await browser.until(`!document.querySelector("#studio-composer .studio-widget")`);
			await named("#studio-bar", "Rétablir");
			await browser.until(`document.querySelector("#studio-composer input[type=range]")?.value === "3"`);
			await browser.until(result + '?.includes("Ratio 3/3")');
			await named("#studio-composer", "Suspendre");
			await browser.until(result + ' === ""');
			await named("#studio-bar", "Annuler");
			await browser.until(`!document.querySelector("#studio-composer .studio-widget")`);
			assert.equal(await browser.evaluate(`document.getElementById("message").value`), "Un **petit** exemple");
			assert.equal(await browser.evaluate(`document.getElementById("error").textContent`), "");
			await browser.evaluate(`document.getElementById("gear").click(); true`);
			await browser.until(`document.querySelector('#panel-harness input[aria-label="Durée maximale (ms)"]')?.value === "25000"`);
			await click("#tab-studio");
			await named("#panel-studio", "Source");
			const overview = { id: "overview", slot: "page", title: "Accueil", body: { kind: "button", action: "focus", label: "Retour" } };
			await browser.evaluate(`(() => {
				const field = document.querySelector("#panel-studio input[type=file]");
				const files = new DataTransfer();
				files.items.add(new File([${JSON.stringify(JSON.stringify({ layout: {}, widgets: [widget, overview] }))}], "writing.json", { type: "application/json" }));
				field.files = files.files;
				field.dispatchEvent(new Event("change"));
			})()`);
			await browser.until(`document.getElementById("panel-studio").textContent.includes("Composition chargée")`);
			assert.equal(await browser.evaluate(`document.querySelectorAll(".studio-widget").length`), 0);
			assert.equal(await browser.evaluate(`document.getElementById("panel-studio").scrollWidth <= document.getElementById("panel-studio").clientWidth + 1`), true);
			await named("#panel-studio", "Ajouter seulement les widgets");
			await browser.until(`!!document.querySelector("#panel-studio .se-reference select")`);
			await browser.evaluate(`document.querySelector("#panel-studio .se-reference select").focus(); true`);
			assert.equal(await browser.evaluate(`document.querySelector("#panel-studio .se-reference select").textContent.includes("Mots du brouillon")`), true);
			await named("#panel-studio", "Aperçu");
			await browser.until(`!!document.querySelector("#studio-workshop input[type=range]")`);
			await browser.until(`document.querySelector("#studio-view .studio-widget") && !document.querySelector(".dock").getClientRects().length`);
			// A full-page preview can hide the composer, but the session menu
			// still opens its panels there. Closing one preserves the preview.
			await click("#session-menu-label");
			await click("#rename");
			assert.equal(await browser.evaluate(`!!document.querySelector("#picker input")?.getClientRects().length`), true);
			await named("#picker", "Annuler");
			await browser.until(`document.querySelector("#studio-view .studio-widget") && !document.querySelector(".dock").getClientRects().length`);
			await named("#studio-view", "Retour");
			await browser.until(`document.activeElement.id === "message"`);
			await named("#studio-bar", "Écarter");
			await browser.until(`!document.querySelector("#studio-workshop .studio-widget")`);
			assert.equal(await browser.evaluate(`document.getElementById("message").value`), "Un **petit** exemple");

			await browser.viewport(1440, 960);
			await click("#studio-home");
			await browser.until(`!!document.querySelector("#panel-studio .se-design")`);
			await browser.evaluate(`[...document.querySelectorAll(".se-design")].find(b => b.textContent.startsWith("Prise de parole")).click(); true`);
			await browser.until(`!!document.querySelector("#studio-view .sc-bar")`);
			await named("#studio-view", "Essayer le code");
			await browser.until(`!!document.querySelector("#studio-view canvas")`);
			const output = `document.querySelector("#studio-view .sc-output").textContent`;
			await browser.until(output + '.includes("3 / 420 mots")');
			await browser.evaluate(`(() => {
				const slider = document.querySelector("#studio-view input[type=range]");
				slider.focus();
				slider.value = "2";
				slider.dispatchEvent(new Event("input"));
				slider.dispatchEvent(new Event("change"));
			})()`);
			await browser.until(output + '.includes("3 / 280 mots")');
			await browser.until(`document.activeElement === document.querySelector("#studio-view input[type=range]")`);
			await click("#studio-compose");
			await named("#studio-bar", "Cibler un élément");
			await named("#studio-view", "Réinitialiser");
			await browser.until(`document.getElementById("message").value.includes("compose_ui")`);
			const picked = await browser.evaluate<string>(`document.getElementById("message").value`);
			assert.match(picked, /^Un \*\*petit\*\* exemple\n\n.*rehearsal.*\[\]/);
			assert.doesNotMatch(picked, /state\.minutes|selection|script:/);
			await named("#studio-tabs", "Répétition");
			await browser.until(`document.querySelector("#studio-view input[type=range]")?.value === "2"`);
			await browser.until(output + '.includes(" / 280 mots")');
			await named("#studio-bar", "Écarter");
			await draft("Modifier ici");
			await click("#studio-compose");
			await named("#studio-bar", "Cibler un élément");
			await click("#send");
			await browser.until(`document.getElementById("message").value.includes("compose_ui")`);
			assert.match(await browser.evaluate<string>(`document.getElementById("message").value`), /^Modifier ici\n\n.*\(composer\)/);
		} finally { await browser.close(); await gui.close(); }
	});
	it("Studio arranges the user's widgets without moving a plugin and links the writing desk to the draft", async () => {
		const sandbox = createSandbox({ script: { lead: [
			{ tool: "compose_ui", args: { action: "propose", changes: { widgets: [
				{ id: "p", slot: "sidebar", title: "Plan", body: { kind: "text", text: "Premier texte" } },
				{ id: "q", slot: "header", title: "Notes", body: { kind: "text", text: "Second texte" } },
			] } } },
			{ text: "Deux widgets à placer." },
			{ tool: "compose_ui", args: { action: "propose_example", changes: { id: "sepia-desk", version: "1.0.0", language: "fr" } } },
			{ tool: "compose_ui", args: { action: "manage_plugin", changes: { operation: "install", id: "sepia-desk", version: "1.0.0" } } },
			{ text: "Bureau installé." },
			{ tool: "compose_ui", args: { action: "propose_example", changes: { id: "sepia-brief", version: "1.0.0", language: "fr" } } },
			{ tool: "compose_ui", args: { action: "manage_plugin", changes: { operation: "install", id: "sepia-brief", version: "1.0.0", mode: "empty" } } },
			{ text: "Formulaire activé pour les nouveaux brouillons." },
		] } });
		const { gui, browser, element, enter, click, named, answer, center, choose, includes } = await studioBrowser(sandbox);
		const bar = "#studio-bar", deck = "#studio-deck", view = "#studio-view";
		try {
			await browser.viewport(1440, 960);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.until("!document.getElementById('message').disabled");
			await enter("#message", "Propose deux widgets.");
			await click("#send");
			await answer("Deux widgets à placer.");
			await named(bar, "Aperçu");
			await named(bar, "Appliquer");
			await includes(bar, "Interface enregistrée");
			await enter("#message", "Installe aussi le bureau de rédaction.");
			await click("#send");
			await includes("#studio-test", "Bureau de rédaction · 1.0.0");
			await named("#studio-test", "Installer, autoriser et répondre");
			await answer("Bureau installé.");
			await includes(deck, "Cadrer le texte");
			await click("#studio-compose");
			await named(bar, "Organiser les widgets");
			assert.equal(await browser.evaluate("document.querySelectorAll('.sa-chip').length"), 2);
			const source = ".sa-chip[aria-label='Plan · p']", other = ".sa-chip[aria-label='Notes · q']";
			await browser.drag(...await center(source), ...await center(other));
			await browser.until(element(source) + ".nextElementSibling === " + element(other));
			await named(bar, "Annuler");
			await browser.until(element(source) + ".parentElement !== " + element(other) + ".parentElement");
			await choose(".sa-board select", "tabs");
			await browser.drag(...await center(other), ...await center(source));
			await includes(".sa-zones", "Plan · Notes");
			await browser.evaluate(element(".sa-group") + ".scrollIntoView({block:'center'})");
			await browser.drag(...await center(other), ...await center(source));
			await browser.until(element(other) + ".nextElementSibling === " + element(source));
			await named(bar, "Annuler");
			await browser.until(element(source) + ".nextElementSibling === " + element(other));
			await named(bar, "Aperçu");
			await named("#studio-sidebar .sw-tabs", "Notes");
			await named(bar, "Appliquer");
			await includes(bar, "Interface enregistrée");
			await named(deck, "Cadrer le texte");
			await enter(view + " [aria-label='Sujet']", "Le retour des martinets");
			await enter(view + " [aria-label='Pour qui écris-tu ?']", "Les voisins");
			await enter(view + " [aria-label='Notes personnelles']", "Note de travail privée");
			await choose(view + " select[aria-label='Format']", "Lettre");
			await includes(view, "Public · Les voisins");
			await named(deck, "Préparer le plan");
			const message = element("#message") + ".value";
			const draft = await browser.evaluate<string>(message);
			assert.match(draft, /^Prépare un plan[\s\S]*Le retour des martinets[\s\S]*Les voisins[\s\S]*Lettre$/);
			assert.doesNotMatch(draft, /Note de travail privée/);

			// A new tab uses the same installed layout, but neither the linked
			// fields, the unshared note nor the prepared text belong to it.
			const topic = element(view + " [aria-label='Sujet']") + ".value";
			const note = element(view + " [aria-label='Notes personnelles']") + ".value";
			const selectTab = async (target: string, draftTab: boolean) => {
				await click(target);
				const tab = ".conversation-tab[aria-selected='true']" + (draftTab ? ".draft" : ":not(.draft)");
				await browser.until("!!" + element(tab) + " && !" + element("#message") + ".disabled");
			};
			await selectTab(".conversation-new", true);
			assert.equal(await browser.evaluate(message), "");
			await named(deck, "Cadrer le texte");
			assert.equal(await browser.evaluate(topic), "");
			assert.equal(await browser.evaluate(note), "");
			await enter(view + " [aria-label='Sujet']", "Le marché des fleurs");
			await enter(view + " [aria-label='Notes personnelles']", "Seconde note temporaire");
			await named(view, "Préparer le plan");
			const second = await browser.evaluate<string>(message);
			assert.match(second, /Le marché des fleurs/);
			assert.doesNotMatch(second, /martinets|Les voisins|Seconde note/);
			await selectTab(".conversation-tab:not(.draft)", false);
			assert.equal(await browser.evaluate(message), draft);
			await named(deck, "Cadrer le texte");
			assert.equal(await browser.evaluate(topic), "Le retour des martinets");
			assert.equal(await browser.evaluate(note), "Note de travail privée");
			await selectTab(".conversation-tab.draft", true);
			assert.equal(await browser.evaluate(message), second);
			await named(deck, "Cadrer le texte");
			assert.equal(await browser.evaluate(topic), "Le marché des fleurs");
			assert.equal(await browser.evaluate(note), "Seconde note temporaire");
			await browser.viewport(390, 844);
			await includes("#studio-switch", "Écran étroit");
			await selectTab(".conversation-tab:not(.draft)", false);
			assert.equal(await browser.evaluate(element(deck + " .studio-widget")), null);
			assert.equal(await browser.evaluate(message), draft);
			assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= 390"), true);
			await browser.viewport(1440, 960);
			await includes(deck, "Cadrer le texte");
			await enter("#message", "Active le formulaire pour les brouillons vides.");
			await click("#send");
			await includes("#studio-test", "Composeur à l’activation · Brouillon vide");
			await named("#studio-test", "Installer, autoriser et répondre");
			await answer("Formulaire activé pour les nouveaux brouillons.");
			await includes("#studio-switch", "Préparer une demande · Brouillon vide");
			await enter(deck + " [aria-label='Sujet de la demande']", "Les martinets");
			await named(deck, "En bref");
			await includes(deck, "Cadrer le texte");
			assert.equal(await browser.evaluate(message), "En bref · Les martinets");
			assert.equal(await browser.evaluate("document.activeElement === " + element("#message")), true);
			await named(deck, "Cadrer le texte");
			assert.equal(await browser.evaluate(element(view + " [aria-label='Notes personnelles']") + ".value"), "Note de travail privée");
			assert.equal(await browser.evaluate(element("#error") + ".textContent"), "");
		} finally { await browser.close(); await gui.close(); }
	});
	it("Studio guided Creator installs the public Pomodoro and its guest, checks the live window and preserves private inputs", async () => {
		const samples = (id: string, version: string) => [
			{ tool: "compose_ui", args: { action: "plugin_examples", changes: { language: "fr", id } } },
			{ tool: "compose_ui", args: { action: "propose_example", changes: { id, version, language: "fr" } } },
			{ tool: "compose_ui", args: { action: "manage_plugin", changes: { operation: "install", id, version } } },
		];
		const sandbox = createSandbox({ script: { lead: [
			...samples("sepia-focus", "1.1.0"),
			{ tool: "compose_ui", args: { action: "manage_plugin", changes: { operation: "verify", id: "sepia-focus", version: "1.1.0" } } },
			{ tool: "compose_ui", args: { action: "manage_plugin", changes: {
				operation: "configure", id: "sepia-focus", version: "1.1.0", settings: [{ key: "focus-timer.show-words", value: false }],
			} } },
			{ text: "Minuteur vérifié." }, ...samples("sepia-intent", "1.0.0"),
			{ tool: "compose_ui", args: { action: "suggest_ui", changes: { idea: "Comparer les séances.", slot: "view" } } },
			{ text: "Objectif intégré." },
		] } });
		const { gui, browser, element, enter, click, named, answer, center, choose, includes } = await studioBrowser(sandbox);
		const bar = "#studio-bar", panel = "#panel-studio", timer = "#studio-floating", area = "#studio-test";
		const goal = " input[aria-label='Quel est votre objectif pour cette séance ?']";
		try {
			await browser.viewport(1440, 960);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.until("!document.getElementById('message').disabled");
			await enter("#message", "Installe un Pomodoro.");
			await click("#studio-compose");
			await named(bar, "Ajuster les dimensions");
			const [x, y] = await center(".ss-sessions");
			await browser.drag(x, y, x + 36, y);
			await browser.until(element("#fils") + ".getBoundingClientRect().width === 340");
			await named(bar, "Annuler les réglages");
			await browser.until(element("#fils") + ".getBoundingClientRect().width === 304 && !" + element(".ss-sessions"));
			await click("#studio-compose");
			await named(bar, "Création guidée");
			await choose(".sg-choices select[aria-label='Point de départ']", "timer");
			await choose(".sg-choices select[aria-label='Résultat attendu']", "install");
			await enter(".sg-creator textarea", "Utilise la version intégrée puis masque le nombre de mots.");
			await click(".sg-creator summary");
			const reviewed = await browser.evaluate<string>(element(".sg-creator details p") + ".textContent");
			assert.match(reviewed, /25 minutes/);
			assert.match(reviewed, /manage_plugin.*verify/);
			await named(bar, "Ajouter au brouillon");
			assert.equal(await browser.evaluate(element("#message") + ".value"), "Installe un Pomodoro.\n\n" + reviewed);
			await click("#send");
			await includes(area, "Concentration · 1.1.0");
			assert.equal(await browser.evaluate(element(".sf-panel")), null);
			await named(area, "Installer, autoriser et répondre");
			await includes(timer, "Concentration · 1/4");
			await includes(timer, "25:00");
			await named(area, "Relever l’état");
			await includes(area, "Widgets montés 1/1");
			await named(area, "Partager ce bilan");
			await includes(area, "L’IA propose de régler Concentration · 1.1.0");
			await includes(area, "Mots du brouillon");
			const wordCount = element("#studio-floating .sw-text") + "?.getClientRects().length";
			await browser.until(wordCount + " > 0");
			await named(area, "Appliquer ces préférences et répondre");
			await answer("Minuteur vérifié.");
			await browser.until(wordCount + " === 0");
			await named(timer, "Démarrer");
			await named(timer, "Pause");
			await named(timer, "Passer à la pause");
			await includes(timer, "Pause · 1/3");
			await includes(timer, "05:00");
			await named(timer, "Passer la pause");
			await includes(timer, "Concentration · 2/4");
			await enter("#message", "Ajoute un objectif par fil et suggère un widget pour comparer mes séances.");
			await click("#send");
			await includes(area, "Cap de la séance · 1.0.0");
			await named(area, "Installer, autoriser et répondre");
			await answer("Objectif intégré.");
			await includes("#messages .sg-offer", "Comparer les séances.");
			await choose("#messages .sg-offer select", "page");
			await named("#messages .sg-offer", "Personnaliser cette idée");
			await browser.until(element(".sg-creator textarea") + "?.value === 'Comparer les séances.'");
			assert.equal(await browser.evaluate(element(".sg-creator select[aria-label='Où l’afficher']") + ".value"), "page");
			await named(bar, "Fermer");
			await named("#messages .sg-offer", "Ignorer cette suggestion");
			assert.equal(await browser.evaluate(element("#message") + ".value"), "");
			await browser.until("!!" + element(timer + goal));
			await enter(timer + goal, "Essai privé");
			assert.equal(await browser.evaluate(element("#studio-workshop" + goal)), null);
			await click("#studio-home");
			await named(panel, "Extensions");
			await named(panel, "Bilan local");
			await includes(".sp-runtime", "Widgets montés 1/1");
			assert.doesNotMatch(await browser.evaluate<string>(element(panel) + ".textContent"), /Essai privé/);
			await click(".sp-preferences > summary");
			await choose(".sp-preferences select", "on");
			await named(panel, "Enregistrer mes préférences");
			await includes(panel, "Préférences enregistrées");
			await browser.until(wordCount + " > 0");
			await named(panel, "Mettre en pause");
			await browser.until(element("#studio-workshop" + goal) + "?.value === 'Essai privé'");
			assert.equal(await browser.evaluate(element(".sf-panel")), null);
			assert.equal(await browser.evaluate(element("#error") + ".textContent"), "");
		} finally { await browser.close(); await gui.close(); }
	});
	it("Studio Creator installs, verifies, adapts and restores a linked workspace with separate decisions", async () => {
		const id = "atelier";
		const pack = (version: string, prefix: string) => ({
			format: "sepia.plugin/1", id, name: "Atelier", version, description: "Écrire sur un sujet.",
			composer: { rows: [["@extras"], ["editor"], ["create", "model", "send", "abort"]],
				variants: [{ when: "narrow", rows: [["editor"], ["create", "send", "abort"]] }] },
			widgets: [
				{ id: "notes", title: "Carnet", slot: "floating", scope: "thread", publish: ["topic"],
					body: { kind: "stack", children: [
						{ kind: "field", label: "Sujet", key: "topic", initial: "Mars" },
						{ kind: "badge", text: "Mode étroit", when: { key: "{{narrow}}", equals: true } },
					] } },
				{ id: "extras", title: "Repères", slot: "actions", scope: "thread",
					body: { kind: "split", key: "size", label: "Sujet et conseils", children: [
						{ kind: "outlet", label: "Accueil", entries: [{ widget: "summary" }] },
						{ kind: "text", text: "Utilise un titre bref." },
					] } },
				{ id: "summary", title: "Résumé", slot: "sidebar", scope: "thread", links: [{ from: "notes", field: "topic", key: "theme" }],
					body: { kind: "text", text: prefix + " {{local.theme}}" } },
			],
		});
		const first = pack("1.0.0", "Sur"), second = pack("1.1.0", "Avec");
		const manage = (operation: string, version = first.version) =>
			({ tool: "compose_ui", args: { action: "manage_plugin", changes: { operation, id, version } } });
		const sandbox = createSandbox({ script: { lead: [
			{ tool: "compose_ui", args: { action: "propose_plugin", changes: first } },
			manage("install"), manage("verify"), { text: "Atelier prêt." },
			{ tool: "compose_ui", args: { action: "propose_plugin", changes: second } },
			manage("install", second.version), { tool: "compose_ui", args: { action: "plugin_versions" } },
			{ tool: "compose_ui", args: { action: "propose_version", changes: { source: "history", id, version: first.version } } },
			manage("install"), { text: "Atelier restauré." },
		] } });
		const { gui, browser, element, enter, click, named, answer, includes, center } = await studioBrowser(sandbox);
		const area = "#studio-test", field = "#studio-floating input[aria-label='Sujet']";
		const install = () => named(area, "Installer, autoriser et répondre");
		try {
			await browser.viewport(1440, 960);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.until("!document.getElementById('message').disabled");
			await enter("#message", "Installe un atelier et vérifie-le.");
			await click("#send");
			await includes(area, "Atelier · 1.0.0");
			assert.equal(await browser.evaluate(element(field)), null);
			await install();
			await includes("#studio-deck", "Sur Mars");
			await named(area, "Relever l’état");
			await includes(area, "Widgets montés 3/3");
			await includes(area, "Composeur de l’extension utilisé");
			await named(area, "Partager ce bilan");
			await answer("Atelier prêt.");
			const handle = "#studio-deck .sw-handle";
			const [left, top] = await center(handle);
			await browser.drag(left, top, left + 55, top);
			await browser.until("Number(" + element(handle) + ".getAttribute('aria-valuenow')) > 50");
			await enter(field, "Orion");
			await includes("#studio-deck", "Sur Orion");
			await enter("#message", "Change de version puis reviens à la précédente.");
			await browser.evaluate("(() => {const draft = document.getElementById('message'); draft.focus(); draft.setSelectionRange(2, 8, 'backward')})()");
			await browser.viewport(420, 900);
			await includes("#studio-switch", "Écran étroit");
			await browser.until("!!" + element("#studio-floating .sw-badge") + "?.getClientRects().length");
			assert.equal(await browser.evaluate("!!document.querySelector('#studio-deck .studio-widget, #studio-actions .studio-widget')"), false);
			assert.equal(await browser.evaluate("['#message','#send','#abort'].every(s => document.querySelectorAll(s).length === 1 && document.querySelector('#studio-deck '+s))"), true);
			assert.equal(await browser.evaluate("document.getElementById('studio-deck').scrollWidth <= 420"), true);
			await browser.viewport(1440, 960);
			await includes("#studio-deck", "Sur Orion");
			await browser.until("!" + element("#studio-floating .sw-badge") + ".getClientRects().length");
			assert.deepEqual(await browser.evaluate("(() => { const f=document.getElementById('message'); return [f === document.activeElement, f.selectionStart, f.selectionEnd, f.selectionDirection] })()"),
				[true, 2, 8, "backward"]);
			await click("#studio-deck #send");
			await includes(area, "Atelier · 1.1.0");
			await install();
			await includes("#studio-deck", "Avec Orion");
			await includes(area, "Retour de 1.1.0 à 1.0.0");
			await install();
			await answer("Atelier restauré.");
			await includes("#studio-deck", "Sur Orion");
			assert.equal(await browser.evaluate(element(field) + ".value"), "Orion");
			assert.equal(await browser.evaluate(element("#error") + ".textContent"), "");
		} finally { await browser.close(); await gui.close(); }
	});
	it("Studio Creator tests and repairs a plugin, moves real controls and docks a floating widget with a pointer", async () => {
		const manifest = (script: string) => ({
			format: "sepia.plugin/1", id: "writer", name: "Rédaction", version: "1.0.0", description: "Écrire avec un compteur de mots.",
			composer: { rows: [["@instructions", "model", "level"], ["attachments"], ["editor"], ["create", "send"]] },
			widgets: [
				{ id: "instructions", title: "Style", slot: "actions", chrome: "quiet", body: { kind: "button", label: "Concis", action: "insert", text: "Réponds en bref." } },
				{ id: "measures", title: "Repères", slot: "floating", frame: { x: 52, y: 38, width: 280, height: 230 },
					body: { kind: "component", key: "size", label: "Mesure", inputs: ["words"], actions: ["details"], script } },
			],
		});
		const broken = manifest("if(event==='watch') throw Error('private-detail'); return h('button',{event:'watch'},'Watch')");
		const fixed = manifest("return h('stack',null,h('text',null,'Mots · ',data.words??0),h('button',{action:'native',target:'details'},'Ouvrir'))");
		const sandbox = createSandbox({ script: { lead: [
			{ tool: "compose_ui", args: { action: "plugin_help" } },
			{ tool: "compose_ui", args: { action: "check_plugin", changes: broken } },
			{ tool: "compose_ui", args: { action: "propose_plugin", changes: broken } },
			{ text: "Premier module prêt." },
			{ tool: "compose_ui", args: { action: "test_plugin", changes: broken } },
			{ tool: "compose_ui", args: { action: "check_plugin", changes: fixed } },
			{ tool: "compose_ui", args: { action: "test_plugin", changes: fixed } },
			{ tool: "compose_ui", args: { action: "propose_plugin", changes: fixed } },
			{ text: "Module corrigé." },
			{ text: "Message envoyé depuis le composeur personnalisé." },
		] } });
		const { gui, browser, element, enter, click, named, answer, rect, center } = await studioBrowser(sandbox);
		const floating = "#studio-floating .sf-panel", bar = "#studio-bar", panel = "#panel-studio";
		try {
			await browser.viewport(1440, 960);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.until("!document.getElementById('message').disabled");
			await enter("#message", "Fais-moi un atelier d’écriture.");
			await click("#studio-compose");
			await named(bar, "Créer une extension avec l’IA");
			await browser.until(element("#message") + ".value.includes('check_plugin')");
			await click("#send");
			await answer("Premier module prêt.");
			await named(bar, "Aperçu");
			await click(".sp-review > summary");
			await named(".sp-review", "Tester en isolation");
			await browser.until(element(".sp-review .sp-error") + "?.textContent.includes('erreur')");
			assert.doesNotMatch(await browser.evaluate<string>(element(".sp-error") + ".textContent"), /private-detail/);
			assert.equal(await browser.evaluate(element(floating)), null);
			await named(".sp-review", "Joindre la source et le diagnostic");
			await browser.until(element("#message") + ".value.includes('propose_plugin')");
			await click("#send");
			const pending = element("#studio-test") + ".textContent.includes('private-detail')";
			await browser.until(pending, 45_000);
			// Returning to the GUI after a disconnect selects the waiting thread.
			await browser.reload();
			await browser.until(`document.getElementById("connection").textContent.startsWith(${JSON.stringify(NO_KEY)})`);
			// A snapshot can carry a proposal and a trial before the Studio store is loaded.
			const delayed = await browser.holdResource(gui.origin + "/api/studio");
			try {
				await browser.navigate(gui.url);
				await browser.until(OPENED);
				await browser.until(pending, 10_000);
				assert.equal(delayed.requested(), true, "the store request was held");
				assert.equal(await browser.evaluate(element("#error") + ".textContent"), "");
			} finally { await delayed.release(); }
			await browser.until(element("#studio-bar .primary") + "?.disabled === false");
			await named("#studio-test", "Tester et répondre à l’IA");
			await browser.until(element("#studio-test") + ".textContent.includes('Mots ·')", 45_000);
			await named("#studio-test", "Tester et répondre à l’IA");
			await answer("Module corrigé.");
			assert.equal(await browser.evaluate(element("#studio-test") + ".hidden"), true);
			await named(bar, "Aperçu");
			await click(".sp-review > summary");
			await named(".sp-review", "Tester en isolation");
			await browser.until(element(".sp-review .se-success") + "?.textContent.includes('Vérification réussie')");
			await named(".sp-review", "Autoriser dans l’aperçu");
			await browser.until("!!" + element("#studio-deck #send"));
			assert.equal(await browser.evaluate(element(".sc-output") + ".textContent"), "");
			await named(floating, "Essayer le code");
			await browser.until(element(".sc-output") + ".textContent.includes('Mots · 0')");
			await named(bar, "Installer en pause");
			await browser.until("!" + element(floating) + " && !!" + element("#studio-standard #send"));
			await named(bar, "Gérer les extensions");
			await named(panel, "Autoriser et activer");
			await browser.until("!!" + element("#studio-deck #send"));
			await named(panel, "Modifier le composeur");
			await browser.until("!!" + element(".sd-strip .sd-custom"));
			await browser.evaluate(element(".sd-outline") + ".scrollIntoView({block:'center'}); true");
			await browser.drag(...await center(".sd-strip .sd-custom"), ...await center(".sd-strip .sd-part"));
			await browser.until(element(".sd-strip button") + ".textContent === 'Modèle'");
			assert.equal(await browser.evaluate("document.activeElement.textContent"), "Style");
			await closeTheSettings(browser);
			assert.equal(await browser.evaluate(element(".sc-output") + ".textContent"), "");
			assert.equal(await browser.evaluate(element("#send") + ".form === " + element("#composer")), true);
			assert.equal(await browser.evaluate("document.querySelectorAll('#message, #send, #abort').length"), 3);
			assert.ok((await rect("#studio-switch #abort")).height > 0);
			await browser.evaluate(`(async () => {
				const image = document.createElement('canvas');
				image.width = image.height = 2;
				const data = new DataTransfer();
				data.items.add(new File([await new Promise(resolve => image.toBlob(resolve))], 'draft.png', {type: 'image/png'}));
				document.getElementById('message').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
			})()`);
			await browser.until("!!" + element("#studio-deck .sd-row > #images canvas"));
			await named("#studio-switch", "Composeur d’origine");
			await browser.until("!!" + element("#studio-entry #images canvas"));
			await named("#studio-switch", "Retrouver ma composition");
			await browser.until("!!" + element("#studio-deck .sd-row > #images canvas"));
			await click("#images button");
			await browser.until("!" + element("#images canvas"));
			await named(floating, "Activer");
			await named("#studio-deck", "Concis");
			await browser.until(element(".sc-output") + "?.textContent.includes('Mots · 3')");
			await named(floating, "Basculer les détails · Ouvrir");
			await browser.until(element("#details") + ".getAttribute('aria-pressed') === 'true'");
			assert.equal(await browser.evaluate(element("#studio-access") + ".hidden"), true);
			const before = await rect(floating);
			const [x, y] = await center(".sf-move");
			await browser.drag(x, y, x + 65, y + 42);
			const moved = await rect(floating);
			assert.ok(moved.x > before.x + 55 && moved.y > before.y + 32);
			await browser.drag(...await center(".sf-resize"), moved.x + moved.width + 37, moved.y + moved.height + 24);
			assert.ok((await rect(floating)).width > before.width + 30);
			await named(floating, "Garder");
			await browser.until(element(bar) + ".textContent.includes('Interface enregistrée')");
			assert.equal(await browser.evaluate(element("#message") + ".value"), "Réponds en bref.");
			await click("#studio-deck #send");
			await answer("Message envoyé depuis le composeur personnalisé.");
			await browser.reload();
			await browser.until(`document.getElementById("connection").textContent.startsWith(${JSON.stringify(NO_KEY)})`);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.until("!!" + element(floating));
			assert.ok((await rect(floating)).width > before.width + 30);
			const canvas = await rect("#studio-floating");
			await browser.drag(...await center(".sf-move"), canvas.x + canvas.width / 2, canvas.y + 15);
			await browser.until("!!" + element("#studio-header .sc-bar") + " && !" + element(floating));
			assert.equal(await browser.evaluate(element(".sf-guides")), null);
			await browser.viewport(420, 900);
			await browser.systemScheme("dark");
			await browser.until(element("#main") + ".getBoundingClientRect().width <= 420");
			assert.equal(await browser.evaluate("['#studio-deck', '#studio-header', '.dock'].every(s => {const a=document.querySelector(s); return a.scrollWidth <= a.clientWidth + 1;})"), true);
			await enter("#message", "Déjà écrit");
			await click("#studio-compose");
			await named(bar, "Gérer les extensions");
			await named(panel, "Exemples");
			await named(".sp-catalog .sp-card:nth-of-type(2)", "Examiner l’installation");
			await click(".sp-review > summary");
			await named(".sp-review", "Autoriser dans l’aperçu");
			await browser.until("!!" + element("#studio-deck input"));
			assert.equal((await rect("#message")).height, 0);
			assert.equal((await rect("#send")).height, 0);
			assert.ok((await rect("#abort")).height > 0);
			await enter("#studio-deck input", "Orion");
			await named("#studio-deck", "En bref");
			await browser.until(element("#message") + ".value.includes('Orion')");
			assert.equal(await browser.evaluate(element("#message") + ".value"), "Déjà écrit\n\nEn bref · Orion");
			assert.ok((await rect("#message")).height > 0);
			await named(bar, "Écarter");
			await browser.until("!!" + element("#studio-deck #send"));

			// A full page hides the dock. Its one-shot approval still has to be
			// visible. Only acceptance leaves the page and opens the real picker.
			await click("#studio-compose");
			await named(bar, "Gérer les extensions");
			await named(panel, "Source");
			await enter("#panel-studio textarea", JSON.stringify({ layout: {}, widgets: [{
				id: "shortcuts", slot: "page", title: "Accueil", body: { kind: "button", action: "native", target: "profile", label: "Profil" },
			}] }));
			await named(panel, "Ajouter seulement les widgets");
			await named(panel, "Aperçu");
			await browser.until("!!" + element("#studio-view.studio-page .studio-widget"));
			assert.equal((await rect(".dock")).height, 0);
			await named("#studio-view", "Choisir un profil · Profil");
			await named("#studio-access", "Refuser");
			assert.equal((await rect(".dock")).height, 0);
			assert.equal(await browser.evaluate(element("#picker") + ".hidden"), true);
			await named("#studio-view", "Choisir un profil · Profil");
			await named("#studio-access", "Autoriser une fois");
			await named("#picker", "Fermer");
			await named(bar, "Écarter");
			assert.equal(await browser.evaluate(element("#message") + ".value"), "Déjà écrit\n\nEn bref · Orion");
			assert.equal(await browser.evaluate(element("#error") + ".textContent"), "");
		} finally { await browser.close(); await gui.close(); }
	});
	it("displays a real pi text stream before replacing it with one final answer", async () => {
		const answer = "Preview begins. " + "More text follows. ".repeat(9) + "Final marker.";
		const sandbox = createSandbox({ script: { lead: [{ text: answer }] } });
		const env = { ...childEnvironment(sandbox), SEPIA_FAKE_SLOW_STREAM: "1" };
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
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
			await browser.until(OPENED);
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
			await browser.until(OPENED);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			await browser.evaluate(`document.getElementById("message").value = "go"; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("fini"))`);
			await browser.evaluate(`document.getElementById("details").click(); true`);
			// Every element under what the page draws is of a tag of dom.js's table, with attributes that table gives it.
			const seen = await browser.evaluate<{ outside: string[]; links: string[][]; title: string; tags: string[] }>(`(async () => {
				const { TAGS } = await import("/dom.js");
				const outside = []; const tags = new Set();
				for (const id of ["groups", "messages", "active", "status", "question", "todo", "picker"]) for (const element of document.getElementById(id).querySelectorAll("*")) {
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

	it("makes a pasted image a canvas of 2000 pixels at most, sends it by Enter under its share of a message, which pi is handed whole, and refuses a file dropped outside the composer", async () => {
		const sandbox = createSandbox({ script: { lead: [{ echoImages: "images : " }] } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			// A noisy picture of 3000 × 2000 pixels, pasted as a screenshot is: too long, and too heavy as
			// PNG. Its first rows are transparent, which a JPEG cannot keep.
			const taken = await browser.evaluate<boolean>(`(async () => {
				const canvas = new OffscreenCanvas(3000, 2000);
				const context = canvas.getContext("2d");
				const pixels = context.createImageData(3000, 2000);
				let seed = 7;
				for (let at = 0; at < pixels.data.length; at++) { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; pixels.data[at] = at % 4 === 3 ? (at < 4 * 3000 * 100 ? 0 : 255) : seed >>> 24; }
				context.putImageData(pixels, 0, 0);
				const transfer = new DataTransfer();
				transfer.items.add(new File([await canvas.convertToBlob({ type: "image/png" })], "bruit.png", { type: "image/png" }));
				const paste = new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true });
				document.getElementById("message").dispatchEvent(paste);
				return paste.defaultPrevented;
			})()`);
			assert.equal(taken, true);
			await browser.until(`document.querySelectorAll("#images canvas").length === 1 && !document.getElementById("images").textContent.includes("Préparation")`, 120_000);
			const [width, height] = await browser.evaluate<number[]>(`(() => { const canvas = document.querySelector("#images canvas"); return [canvas.width, canvas.height]; })()`);
			assert.ok(width <= 2000 && height <= 2000 && Math.abs(width / height - 1.5) < 0.01, `${width} × ${height}`);
			// A file or a link dragged or dropped anywhere but the composer is refused, at each step of the
			// drag: the browser would open it in place of the page.
			const outside = await browser.evaluate<boolean[]>(`(() => {
				const file = new DataTransfer();
				file.items.add(new File(["x"], "notes.txt", { type: "text/plain" }));
				const link = new DataTransfer();
				link.setData("text/uri-list", "https://example.com/");
				return [file, link].flatMap((transfer) => ["dragenter", "dragover", "drop"].map((name) => { const event = new DragEvent(name, { dataTransfer: transfer, bubbles: true, cancelable: true }); document.getElementById("messages").dispatchEvent(event); return event.defaultPrevented; }));
			})()`);
			assert.deepEqual(outside, [true, true, true, true, true, true]);
			// A link dropped on the composer is refused, and said.
			const onComposer = await browser.evaluate<[boolean, string]>(`(() => {
				const link = new DataTransfer();
				link.setData("text/uri-list", "https://example.com/");
				const event = new DragEvent("drop", { dataTransfer: link, bubbles: true, cancelable: true });
				document.getElementById("message").dispatchEvent(event);
				return [event.defaultPrevented, document.getElementById("error").textContent];
			})()`);
			assert.deepEqual(onComposer, [true, "Un lien déposé ne s’ajoute pas au message : collez son adresse."]);
			// Enter sends the text with its image; what the page sent is read on its way.
			await browser.evaluate(`(() => {
				const original = window.fetch;
				window.fetch = (url, init) => { if (url === "/api/command") window.sentBody = init.body; return original(url, init); };
				document.getElementById("message").value = "décris";
				document.getElementById("message").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
				return true;
			})()`);
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("images : "))`, 60_000);
			const sent = await browser.evaluate<{ type: string; length: number; head: number[]; digest: string; images: number; corner: number[] }>(`(async () => {
				const { command } = JSON.parse(window.sentBody);
				const [image] = command.images;
				const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(image.data)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
				// The image sent, decoded again: what stood transparent.
				const bytes = Uint8Array.from(atob(image.data), (character) => character.charCodeAt(0));
				const bitmap = await createImageBitmap(new Blob([bytes], { type: image.mimeType }));
				const check = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
				check.drawImage(bitmap, 0, 0);
				return { type: image.mimeType, length: image.data.length, head: [...bytes.subarray(0, 8)], digest, images: document.querySelectorAll("#images canvas").length, corner: [...check.getImageData(5, 5, 1, 1).data] };
			})()`);
			assert.ok(sent.length <= (3 * 1024 * 1024) / 4, `${sent.length} characters`);
			assert.deepEqual(sent.head.slice(0, sent.type === "image/png" ? 8 : 3), sent.type === "image/png" ? [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] : [0xff, 0xd8, 0xff]);
			assert.equal(sent.images, 0, "the image sent left the composer");
			// Too heavy as PNG, it went as JPEG, on white where it was transparent.
			assert.equal(sent.type, "image/jpeg");
			assert.ok(sent.corner.slice(0, 3).every((channel) => channel > 240) && sent.corner[3] === 255, `the corner is ${sent.corner}`);
			const shown = await browser.evaluate<{ text: string; images: number }>(`({ text: document.getElementById("messages").textContent, images: document.querySelectorAll("img").length })`);
			// The model was handed the image the page made, byte for byte; the page draws none from a record.
			assert.ok(shown.text.includes(`images : ${sent.type} ${sent.digest}`), shown.text.slice(0, 400));
			assert.match(shown.text, /décris\n?\[Image de [\d ]+ Kio, non affichée\]/);
			assert.equal(shown.images, 0);
		} finally { await browser.close(); await gui.close(); }
	});

	it("draws the change a permission question asks to approve as a diff, live, approved it is made and refused it is not, a question of the model shaped like a change asked once the change is taken away stays text, and the session's changes are listed, each row in the order of its text", async () => {
		// The model's question reads like the permission question of the edit, and comes once that
		// question is answered and its change taken away: it is drawn as its text. That a question
		// drawn while a change is published is a diff only under the change's own title is held by
		// the page's unit tests, which put such a question beside the change.
		const shaped = "Autorisation requise — Edits a file\n  edit notes.txt\n\n- trois\n+ TROIS";
		const sandbox = createSandbox({
			script: { lead: [
				{ tool: "edit", args: { path: "notes.txt", edits: [{ oldText: "un\ndeux", newText: "un\nDEUX \u05e9\u05dc\u05d5\u05dd > x" }] } },
				{ tool: "edit", args: { path: "notes.txt", edits: [{ oldText: "trois", newText: "TROIS" }] } },
				{ tool: "ask_user", args: { question: shaped, options: [{ label: "Autoriser une fois" }] } },
				{ text: "fini" },
			] },
			files: { "notes.txt": "un\ndeux\ntrois\n" },
		});
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		const rows = `[...document.querySelectorAll("#question .diff span")].map((row) => [row.className, row.textContent])`;
		const notes = () => readFileSync(path.join(sandbox.project, "notes.txt"), "utf8");
		const choose = (label: string) => browser.evaluate(`[...document.querySelectorAll("#question button")].find((button) => button.textContent === ${JSON.stringify(label)}).click(); true`);
		try {
			// Every text the line of the connection shows, kept from the start of the page: a stream
			// that failed and was taken again says so there, and a diff it then drew came from the snapshot.
			await browser.beforeEachDocument(`(() => {
				const said = [];
				Object.defineProperty(window, "sepiaConnection", { value: said });
				new MutationObserver(() => { const line = document.getElementById("connection"); if (line && said.at(-1) !== line.textContent) said.push(line.textContent); }).observe(document, { childList: true, characterData: true, subtree: true });
			})()`);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			await browser.evaluate(`document.getElementById("message").value = "go"; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`document.querySelectorAll("#question .diff span").length > 0`);
			if (process.env.SEPIA_GUI_SHOTS) { mkdirSync(process.env.SEPIA_GUI_SHOTS, { recursive: true }); await browser.screenshot(path.join(process.env.SEPIA_GUI_SHOTS, "change-question.png")); }
			assert.deepEqual(await browser.evaluate(rows), [["same", "  un"], ["del", "- deux"], ["add", `+ DEUX ${HEBREW.slice(0, 4)} > x`]]);
			assert.match(await browser.evaluate<string>(`document.querySelector("#question h3").textContent`), /^Autorisation requise — .*\n {2}edit notes\.txt$/s);
			// The diff is drawn in the order of its text, as the question is.
			const added = await browser.evaluate<number[] | null>(edges("#question .diff span.add", `${HEBREW.slice(0, 4)} > x`));
			assert.ok(added && inOrder(added), `the added row draws ${JSON.stringify(added)}`);
			assert.equal(notes(), "un\ndeux\ntrois\n");
			await choose("Autoriser une fois");
			// The next question is the second edit's: refused, it is not made.
			await browser.until(`JSON.stringify(${rows}) === ${JSON.stringify(JSON.stringify([["del", "- trois"], ["add", "+ TROIS"]]))}`);
			assert.equal(notes(), `un\nDEUX ${HEBREW.slice(0, 4)} > x\ntrois\n`);
			await choose("Refuser");
			// The model's question shaped like a change is its text.
			await browser.until(`document.querySelector("#question h3")?.textContent === ${JSON.stringify(shaped)}`);
			assert.equal(await browser.evaluate(`document.querySelectorAll("#question .diff").length`), 0);
			await choose("Autoriser une fois");
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("fini"))`);
			assert.equal(notes(), `un\nDEUX ${HEBREW.slice(0, 4)} > x\ntrois\n`);
			// The session's changes: the edit made, from the diff pi computed; the refused one is none.
			await browser.until(`!document.getElementById("changes").hidden`);
			await browser.evaluate(`document.querySelector("#changes details").open = true; true`);
			if (process.env.SEPIA_GUI_SHOTS) await browser.screenshot(path.join(process.env.SEPIA_GUI_SHOTS, "changes-view.png"));
			const listed = await browser.evaluate<{ files: string[]; rows: string[][] }>(`({ files: [...document.querySelectorAll("#changes .path")].map((path) => path.textContent), rows: [...document.querySelectorAll("#changes .diff span")].map((row) => [row.className, row.textContent]) })`);
			assert.deepEqual(listed.files, ["notes.txt"]);
			assert.deepEqual(listed.rows.filter(([kind]) => kind !== "same"), [["del", "-2 deux"], ["add", `+2 DEUX ${HEBREW.slice(0, 4)} > x`]]);
			// The view draws each row in the order of its text too.
			const viewed = await browser.evaluate<number[] | null>(edges("#changes .diff span.add", `${HEBREW.slice(0, 4)} > x`));
			assert.ok(viewed && inOrder(viewed), `the Changes view draws ${JSON.stringify(viewed)}`);
			// Each change and each question came on the stream the page followed from the start: it never failed and was taken again.
			const said = await browser.evaluate<string[]>(`window.sepiaConnection`);
			assert.deepEqual(said.filter((line) => line.includes("interrompue")), [], JSON.stringify(said));
			assert.equal(await browser.evaluate(`document.getElementById("error").textContent`), "");
		} finally { await browser.close(); await gui.close(); }
	});

	it("draws the agent's task list in the atelier, its height bounded so that it scrolls, keeps it while a question waits, and says the thread's model under the composer", async () => {
		const todos = Array.from({ length: 40 }, (_, index) => ({ content: `étape ${index}`, status: index === 0 ? "in_progress" : "pending" }));
		const sandbox = createSandbox({ script: { lead: [{ tool: "todo", args: { todos } }, { tool: "bash", args: { command: "touch made.txt" } }, { text: "fini" }] } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			// A draft has no thread yet: the first send makes it, and the row under the composer then says its model and its mode.
			await browser.evaluate(`document.getElementById("message").value = "go"; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`document.getElementById("model").textContent === "Modèle : fake/main" && document.getElementById("permissions").textContent === "Mode : demander"`);
			// The question about the write comes once the list is set: the atelier keeps the list while it waits, though the extension puts it away.
			await browser.until(`!document.getElementById("question").hidden`);
			await browser.until(`!document.getElementById("todo").hidden && document.getElementById("todo").textContent.includes("étape 39")`);
			await browser.evaluate(`[...document.querySelectorAll("#question button")].find((button) => button.textContent === "Refuser").click(); true`);
			await browser.until(`document.getElementById("question").hidden && !document.getElementById("todo").hidden && document.getElementById("todo").textContent.includes("étape 39")`);
			const box = await browser.evaluate<{ client: number; scroll: number; overflow: string; inRail: boolean; lines: number }>(`(() => {
				const todo = document.getElementById("todo");
				return { client: todo.clientHeight, scroll: todo.scrollHeight, overflow: getComputedStyle(todo).overflowY, inRail: document.getElementById("atelier").contains(todo), lines: todo.textContent.split("étape").length - 1 };
			})()`);
			// Forty steps are drawn, in a panel of the atelier shorter than they are, which scrolls.
			assert.equal(box.lines, 40);
			assert.ok(box.scroll > box.client && box.client > 0 && box.client < 400, JSON.stringify(box));
			assert.deepEqual([box.overflow, box.inRail], ["auto", true]);
			assert.equal(existsSync(path.join(sandbox.project, "made.txt")), false);
			// The model of the thread, and each model offered for it, is a name: drawn in the order of its text.
			await browser.evaluate(`document.getElementById("model").click(); true`);
			await browser.until(`!document.getElementById("picker").hidden && document.querySelectorAll("#picker .choices button").length > 0`);
			const drawn = await browser.evaluate<string[]>(`[document.getElementById("model"), document.querySelector("#picker .choices button")].map((element) => getComputedStyle(element).unicodeBidi + " " + getComputedStyle(element).direction)`);
			assert.deepEqual(drawn, ["bidi-override ltr", "bidi-override ltr"]);
		} finally { await browser.close(); await gui.close(); }
	});

	it("notifies of a thread the page does not show that asks a question or ends a run, and of none it shows, under the page's own stub of the notifications, asked for on a click alone; and marks the list", async () => {
		const sandbox = createSandbox({ script: { lead: [{ tool: "bash", args: { command: "touch made.txt" } }, { text: "fini" }] } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		/** A request of the API, as another page of the server would make it. */
		const api = async (route: string, data: unknown) => (await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) })).json() as Promise<Record<string, unknown>>;
		/** The row of the panel that draws a thread, as the page reads it: its title, then its state in words. */
		const rowOf = (id: string) => `(async () => { const row = (await import("/panel.js")).rowOfThread(${JSON.stringify(id)}); return row ? [row.querySelector(".sname").textContent, row.querySelector(".word")?.textContent ?? "", row.getAttribute("aria-current")] : null; })()`;
		/** Whether a thread's row holds, `row` being [title, state, aria-current], and `also` too. */
		const rowIs = (id: string, holds: string, also = "true") => `(async () => { const row = await ${rowOf(id)}; return row !== null && (${holds}) && (${also}); })()`;
		type Made = { title: string; options: { body: string; tag: string } };
		try {
			// The page's notifications are a stub of its own, in place before any script of the page: none reaches the system.
			await browser.beforeEachDocument(`(() => {
				const made = []; let asked = 0;
				class Notifications { static permission = "default"; static async requestPermission() { asked++; Notifications.permission = "granted"; return "granted"; } constructor(title, options) { made.push({ title, options: { ...options } }); } }
				Object.defineProperty(window, "Notification", { value: Notifications, configurable: true, writable: true });
				Object.defineProperty(window, "sepiaNotifications", { value: { made, asked: () => asked } });
			})()`);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			assert.deepEqual(await browser.evaluate(`[window.sepiaNotifications.asked(), document.getElementById("notify").textContent, document.getElementById("notify").disabled]`), [0, "Activer les notifications", false]);
			await inTheSettings(browser, "notifications", "notify");
			await browser.until(`document.getElementById("notify").textContent === "Notifications activées" && document.getElementById("notify").disabled`);
			assert.equal(await browser.evaluate(`window.sepiaNotifications.asked()`), 1);
			await closeTheSettings(browser);
			// Two threads made by another page; the second is the one this page shows.
			const first = String((await api("new", { path: sandbox.project })).id);
			const second = String((await api("new", { path: sandbox.project })).id);
			await browser.until(rowIs(second, "true"));
			await browser.evaluate(`(async () => { (await import("/panel.js")).rowOfThread(${JSON.stringify(second)}).click(); })()`);
			await browser.until(rowIs(second, `row[2] === "true"`, `!document.getElementById("message").disabled`));
			// The first thread, which the page does not show, asks; another page's prompt started it.
			await api("command", { thread: first, command: { type: "prompt", message: "go" } });
			await browser.until(rowIs(first, `row[1] === "question en attente"`, "window.sepiaNotifications.made.length === 1"));
			// « À traiter » holds it, naming its folder.
			assert.match(await browser.evaluate<string>(`document.querySelector("#triage .srow").textContent`), /question en attente.*project/);
			// Interrupted, its run ends while the page does not show it.
			await api("command", { thread: first, command: { type: "abort" } });
			await browser.until(rowIs(first, `row[1] === "fini, non vu"`, "window.sepiaNotifications.made.length === 2"));
			// The thread on screen asks, and ends its run: the page shows it, and says nothing more.
			await browser.evaluate(`document.getElementById("message").value = "go"; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(rowIs(second, `row[1] === "question en attente"`, `!document.getElementById("question").hidden`));
			await browser.evaluate(`[...document.querySelectorAll("#question button")].find((button) => button.textContent === "Refuser").click(); true`);
			await browser.until(rowIs(second, `row[1] === "ouvert"`, `[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("fini"))`));
			assert.deepEqual(await browser.evaluate<Made[]>(`window.sepiaNotifications.made`), [
				{ title: "sepia · Fil 1 · project", options: { body: "Une question attend votre réponse.", tag: `sepia-${first}` } },
				{ title: "sepia · Fil 1 · project", options: { body: "L’exécution est terminée.", tag: `sepia-${first}` } },
			]);
			// Selecting the thread clears the mark of its run.
			await browser.evaluate(`(async () => { (await import("/panel.js")).rowOfThread(${JSON.stringify(first)}).click(); })()`);
			await browser.until(rowIs(first, `row[1] === "ouvert" && row[2] === "true"`));
			assert.equal(await browser.evaluate(`window.sepiaNotifications.made.length`), 2);
		} finally { await browser.close(); await gui.close(); }
		assert.equal(existsSync(path.join(sandbox.project, "made.txt")), false);
	});

	it("draws the page in Clair or Sombre whatever the system asks, follows the system in Système, and keeps the choice across a reload", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "fini" }] } });
		const gui = await startGui({ cwd: sandbox.project, env: childEnvironment(sandbox), launch: () => { throw new Error("no thread is made"); } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		/** The ground of the page and of its side bar, as the browser computes them. */
		const grounds = () => browser.evaluate<string[]>(`[document.documentElement, document.querySelector("aside")].map((element) => getComputedStyle(element).backgroundColor)`);
		const LIGHT = ["rgb(251, 246, 228)", "rgb(244, 235, 207)"];
		const DARK = ["rgb(28, 26, 21)", "rgb(34, 31, 25)"];
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			// A page that kept nothing opens in Système.
			assert.deepEqual(await browser.evaluate(`[document.documentElement.getAttribute("data-theme"), document.cookie]`), ["system", ""]);
			for (const system of ["light", "dark"] as const) {
				await browser.systemScheme(system);
				for (const [theme, expected] of [["light", LIGHT], ["dark", DARK], ["system", system === "light" ? LIGHT : DARK]] as const) {
					await chooseTheme(browser, theme);
					assert.deepEqual(await grounds(), expected, `${theme} under a ${system} system`);
				}
			}
			// Sombre outlives a reload under a light system: the page, which lost its key, opens in it,
			// and its first frame is drawn in it, before any script of the page but theme.js has run.
			await chooseTheme(browser, "dark");
			await browser.systemScheme("light");
			await browser.beforeEachDocument(`requestAnimationFrame(() => { window.firstFrame = [document.documentElement.getAttribute("data-theme"), getComputedStyle(document.documentElement).backgroundColor]; })`);
			// Hold the actual theme request: fast local imports can otherwise beat the first
			// frame even when render blocking is broken. Let the browser render the parsed,
			// styled document for 300 ms, then deliver the unchanged production module.
			const theme = await browser.holdResource(gui.origin + "/theme.js");
			try {
				await browser.reload();
				await browser.until(`document.readyState === "interactive" && getComputedStyle(document.documentElement).backgroundColor === ${JSON.stringify(LIGHT[0])}`);
				assert.equal(theme.requested(), true, "the theme request was held");
				await browser.evaluate(`new Promise(resolve => setTimeout(resolve, 300))`);
				assert.equal(await browser.evaluate(`window.firstFrame`), undefined, "no frame before the retained theme arrives");
			} finally { await theme.release(); }
			await browser.until(`document.getElementById("connection").textContent.startsWith(${JSON.stringify(NO_KEY)}) && window.firstFrame !== undefined`);
			assert.deepEqual(await browser.evaluate(`[document.documentElement.getAttribute("data-theme"), document.cookie, document.getElementById("theme-dark").getAttribute("aria-pressed")]`), ["dark", "sepia-theme=dark", "true"]);
			assert.deepEqual(await grounds(), DARK);
			assert.deepEqual(await browser.evaluate(`window.firstFrame`), ["dark", DARK[0]], "the first frame");
		} finally { await browser.close(); await gui.close(); }
	});

	it("opens the settings with Ctrl+, from the composer, walks their tabs by the keyboard, keeps the focus in them and the page behind them out of reach, says the versions, and gives the focus back as Échap closes them", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "fini" }] } });
		const gui = await startGui({ cwd: sandbox.project, env: childEnvironment(sandbox), launch: () => { throw new Error("no thread is made"); } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		const version = (file: string) => String(JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8")).version);
		const where = () => browser.evaluate<string>(`document.activeElement.id + " " + document.querySelector("#settings-tabs [aria-selected='true']").id`);
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			// The page opened on a new session's draft, its field focused.
			assert.equal(await browser.evaluate(`document.activeElement.id`), "message");
			await browser.evaluate(keyOn(`document.getElementById("message")`, { key: ",", ctrlKey: true }));
			await browser.until(`document.getElementById("settings-box").getClientRects().length > 0 && document.activeElement.id === "tab-appearance"`);
			assert.deepEqual(await browser.evaluate(`["fils", "main", "atelier"].map((id) => document.getElementById(id).inert)`), [true, true, true]);
			const walked: string[] = [];
			for (const step of [...Array(8).fill("ArrowDown"), "ArrowUp", "Home", "End"]) {
				await browser.evaluate(keyOn("document.activeElement", { key: step }));
				walked.push(await where());
			}
			assert.deepEqual(walked, ["tab-language tab-language", "tab-notifications tab-notifications", "tab-providers tab-providers", "tab-harness tab-harness", "tab-studio tab-studio", "tab-shortcuts tab-shortcuts", "tab-about tab-about", "tab-appearance tab-appearance", "tab-about tab-about", "tab-appearance tab-appearance", "tab-about tab-about"]);
			// The versions of the package and of the pi it runs, as the server read them.
			await browser.until(`document.getElementById("about").textContent.includes("pi ${version("../../node_modules/@earendil-works/pi-coding-agent/package.json")}")`);
			assert.match(await browser.evaluate<string>(`document.getElementById("about").textContent`), new RegExp(`^sepia ${version("../../package.json").replaceAll(".", "\\.")}pi `));
			// The page behind is out of reach: its field takes no focus, and nothing of it is under the pointer.
			await browser.evaluate(`document.getElementById("message").focus(); true`);
			assert.equal(await where(), "tab-about tab-about");
			assert.equal(await browser.evaluate(`(() => { const box = document.getElementById("message").getBoundingClientRect(); const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return document.getElementById("main").contains(at); })()`), false);
			// Tab goes round their controls.
			const round: string[] = [];
			for (let step = 0; step < 3; step++) { await browser.evaluate(keyOn("document.activeElement", { key: "Tab" })); round.push(await browser.evaluate<string>(`document.activeElement.id`)); }
			assert.deepEqual(round, ["panel-about", "settings-close", "tab-about"]);
			// The page's own keys act on nothing behind them: Ctrl+K gives the search no focus.
			await browser.evaluate(keyOn("document.activeElement", { key: "k", ctrlKey: true }));
			assert.equal(await browser.evaluate(`document.activeElement.id`), "tab-about");
			await browser.evaluate(keyOn("document.activeElement", { key: "Escape" }));
			await browser.until(`document.getElementById("settings-modal").hidden && document.activeElement.id === "message" && !document.getElementById("main").inert`);
			// A key held as they close: Échap's repeated presses are taken once they are closed, and so is its release.
			/** Whether a key event of `type` dispatched on the composer reaches it: the window takes and stops what it drops. */
			const reaches = (type: string, init: Record<string, unknown>) => `(() => { const field = document.getElementById("message"); let reached = false; const heard = () => { reached = true; }; field.addEventListener(${JSON.stringify(type)}, heard); field.dispatchEvent(new KeyboardEvent(${JSON.stringify(type)}, { bubbles: true, cancelable: true, ...${JSON.stringify(init)} })); field.removeEventListener(${JSON.stringify(type)}, heard); return reached; })()`;
			assert.equal(await browser.evaluate(reaches("keydown", { key: "Escape", repeat: true })), false);
			assert.equal(await browser.evaluate(reaches("keyup", { key: "Escape" })), false);
			assert.equal(await browser.evaluate(reaches("keydown", { key: "Escape", repeat: true })), true, "released, the key is the page's again");
			// Entrée pressed on « Fermer », whose activation closes them: its repeats send nothing of the draft.
			await browser.evaluate(`document.getElementById("message").value = "ne pas envoyer"; true`);
			await browser.evaluate(keyOn(`document.getElementById("message")`, { key: ",", ctrlKey: true }));
			await browser.until(`!document.getElementById("settings-modal").hidden`);
			assert.equal(await browser.evaluate(`(() => { const close = document.getElementById("settings-close"); close.focus(); const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }); close.dispatchEvent(event); close.click(); return event.defaultPrevented; })()`), false);
			await browser.until(`document.getElementById("settings-modal").hidden && document.activeElement.id === "message"`);
			assert.equal(await browser.evaluate(reaches("keydown", { key: "Enter", repeat: true })), false);
			await new Promise((resolve) => setTimeout(resolve, 300));
			assert.equal(await browser.evaluate(`document.getElementById("message").value`), "ne pas envoyer");
		} finally { await browser.close(); await gui.close(); }
	});

	it("speaks the browser's language when the user chose none, speaks a choice at once without loading the page again, and opens in it after a reload, from its first frame", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "fini" }] } });
		const gui = await startGui({ cwd: sandbox.project, env: childEnvironment(sandbox), launch: () => { throw new Error("no thread is made"); } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser"), "en").catch(async (error: unknown) => { await gui.close(); throw error; });
		/** The page's language, its button pressed, a text of index.html, one a module draws and one of the server. */
		const spoken = () => browser.evaluate<unknown[]>(`[document.documentElement.lang, ["system", "en", "fr"].filter((choice) => document.getElementById("language-" + choice).getAttribute("aria-pressed") === "true"), document.getElementById("send-label").textContent, document.getElementById("permissions").textContent, document.title]`);
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			assert.deepEqual(await browser.evaluate(`navigator.languages`), ["en"]);
			assert.deepEqual(await spoken(), ["en", ["system"], "Send", "Mode: unknown", "sepia · Conversations"]);
			// Chromium's Intl writes what node's does, at the bounds of each form: what the unit tests hold in node holds in the browser.
			const SAMPLES = `const back = w.language(); const said = ["fr", "en"].flatMap((language) => { w.useLanguage(language); return [...[0, 1, 2, 1234, 1000000, 1.5].map((count) => w.t("kinds.lines", { count })), ...[1, 1023, 1024].map((count) => w.t("unit.bytes", { count })), w.timeOfDay(new Date(2026, 0, 5, 9, 5)), w.weekday(new Date(2026, 0, 5)), w.dayOfMonth(new Date(2026, 0, 5), false), w.dayOfMonth(new Date(2025, 11, 31), true), w.cost(0.12), w.cost(1234.5), w.size(1536 * 1024)]; }); w.useLanguage(back); return said;`;
			const inChromium = await browser.evaluate<string[]>(`(async () => { const w = await import("/words.js"); return (function (w) { ${SAMPLES} })(w); })()`);
			const inNode = new Function("w", SAMPLES)(await import("../../gui/page/words.js")) as string[];
			assert.equal(inNode.length, 32);
			assert.deepEqual(inChromium, inNode);
			// Français, chosen: spoken at once and kept in the browser, the page not loaded again, its key kept.
			const href = await browser.evaluate<string>(`location.href`);
			await browser.evaluate(`window.notReloaded = true; true`);
			await inTheSettings(browser, "language", "language-fr");
			await browser.until(`document.getElementById("language-fr").getAttribute("aria-pressed") === "true"`);
			// The settings stay open on their tab, in French at once.
			assert.deepEqual(await browser.evaluate(`[document.getElementById("settings-modal").hidden, document.getElementById("tab-language").getAttribute("aria-selected"), document.getElementById("settings-title").textContent]`), [false, "true", "Réglages"]);
			await closeTheSettings(browser);
			assert.deepEqual(await browser.evaluate(`[window.notReloaded, location.href, document.cookie, document.getElementById("error").textContent, document.getElementById("connection").textContent]`), [true, href, "sepia-language=fr", "", "Nouvelle session : rien n’est créé avant le premier envoi."]);
			assert.deepEqual(await spoken(), ["fr", ["fr"], "Envoyer", "Mode : inconnu", "sepia · Conversations"]);
			// Opened again, the page speaks French from its first frame, the browser's English aside.
			await browser.beforeEachDocument(`requestAnimationFrame(() => { window.firstFrame = [document.documentElement.lang, document.getElementById("send-label").textContent]; })`);
			await browser.reload();
			await browser.until(`window.firstFrame !== undefined && document.getElementById("connection").textContent.startsWith("Cette page n’a pas de clé")`);
			assert.deepEqual(await browser.evaluate(`window.firstFrame`), ["fr", "Envoyer"], "the first frame");
			assert.deepEqual(await spoken(), ["fr", ["fr"], "Envoyer", "Mode : inconnu", "sepia · Conversations"]);
		} finally { await browser.close(); await gui.close(); }
	});

	it("switches a page with a thread live, French to English and back: no word of the language left on screen, the thread, the draft and the key kept", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "plover" }, { text: "xyzzy" }] } });
		// A literal folder name stays untranslated, including in owned labels that interpolate it.
		// Use a non-word here, as for the model's text, so the census can inspect every label.
		const projectName = "plugh";
		const project = path.join(path.dirname(sandbox.project), projectName);
		renameSync(sandbox.project, project); sandbox.project = project;
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		/** The words of each language alone, from its catalog: a text that holds one is that language's. */
		const wordsOf = (catalog: Record<string, unknown>) => new Set(Object.values(catalog).flatMap((entry) => (typeof entry === "string" ? [entry] : Object.values(entry as Record<string, string>))).flatMap((text) => String(text).replace(/\{\w+\}/g, " ").toLowerCase().match(/[\p{L}’']{3,}/gu) ?? []));
		const { EN } = await import("../../gui/page/en.js");
		const { FR } = await import("../../gui/page/fr.js");
		const [english, french] = [wordsOf(EN), wordsOf(FR)];
		assert.ok(!english.has(projectName) && !french.has(projectName), "the literal folder name is in neither catalog");
		const only = { fr: [...french].filter((word) => !english.has(word)), en: [...english].filter((word) => !french.has(word)) };
		/** Every text the page shows, and the attributes a reader is shown, but what the user, the model and the extensions wrote, and the names of the languages. */
		const left = (language: "fr" | "en") => browser.evaluate<string[]>(`(() => {
			const only = new Set(${JSON.stringify(only.fr)}.concat([])); const words = ${JSON.stringify(language)} === "fr" ? new Set(${JSON.stringify(only.fr)}) : new Set(${JSON.stringify(only.en)});
			const theirs = (element) => element.closest(".msg-user, .prose, .literal, pre, #status, #language-en, #language-fr, #model strong, .ctitle, .crumb, .sname, .gname, .fname");
			const hold = (text) => (text.toLowerCase().match(/[\\p{L}’']{3,}/gu) ?? []).some((word) => words.has(word));
			const found = [];
			const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) if (node.parentElement.getClientRects().length > 0 && !theirs(node.parentElement) && hold(node.textContent)) found.push(node.textContent);
			for (const element of document.querySelectorAll("[title], [aria-label], [placeholder]")) for (const name of ["title", "aria-label", "placeholder"]) { const value = element.getAttribute(name); if (value && !theirs(element) && hold(value)) found.push(name + ": " + value); }
			if (hold(document.title)) found.push("title: " + document.title);
			return found;
		})()`);
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			await browser.evaluate(`document.getElementById("message").value = "frotz"; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`document.getElementById("messages").textContent.includes("plover") && document.getElementById("connection").textContent === "Connecté à ce fil"`);
			// A draft being typed.
			await browser.evaluate(`const message = document.getElementById("message"); message.value = "blorb"; message.dispatchEvent(new Event("input")); window.notReloaded = true; true`);
			assert.equal(await browser.evaluate(`document.querySelector("#model strong").textContent`), "fake/main", "the model identifier stays literal");
			assert.deepEqual(await left("en"), [], "the French page holds no English word");
			for (const [choice, word, ready] of [["en", "fr", "Connected to this thread"], ["fr", "en", "Connecté à ce fil"]] as const) {
				await inTheSettings(browser, "language", `language-${choice}`);
				await browser.until(`document.documentElement.lang === "${choice}"`);
				await closeTheSettings(browser);
				assert.equal(await browser.evaluate(`document.getElementById("error").textContent`), "", `the switch to ${choice} said nothing`);
				await browser.until(`document.documentElement.lang === "${choice}" && document.getElementById("connection").textContent === ${JSON.stringify(ready)} && document.getElementById("messages").textContent.includes("plover")`);
				assert.deepEqual(await left(word), [], `no word of ${word} left after ${choice}`);
				assert.equal(await browser.evaluate(`document.querySelector("#model strong").textContent`), "fake/main", "switching language preserves the model identifier");
				assert.deepEqual(await browser.evaluate(`[window.notReloaded, document.getElementById("message").value]`), [true, "blorb"]);
			}
			// The key is the one traded: the thread still answers what is sent.
			await browser.evaluate(`document.getElementById("message").value = "gnusto"; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`document.getElementById("messages").textContent.includes("xyzzy")`);
		} finally { await browser.close(); await gui.close(); }
	});

	it("keeps the choice in one cookie of the host, so that the GUI started again on another port opens in it", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "fini" }] } });
		// The second start is a test's second server of the agent directory, which holds the first's port meanwhile.
		const start = (secondServer?: true) => startGui({ cwd: sandbox.project, env: childEnvironment(sandbox), secondServer, launch: () => { throw new Error("no thread is made"); } });
		const first = await start();
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await first.close(); throw error; });
		let second: Awaited<ReturnType<typeof startGui>> | undefined;
		try {
			await browser.systemScheme("light");
			await browser.navigate(first.url);
			await browser.until(OPENED);
			await chooseTheme(browser, "dark");
			// The system picks the port of each start, as `sepia self gui` without --port has it: another one while the first holds its own.
			second = await start(true);
			assert.notEqual(new URL(second.url).port, new URL(first.url).port);
			await browser.navigate(second.url);
			await browser.until(OPENED);
			assert.deepEqual(await browser.evaluate(`[document.documentElement.getAttribute("data-theme"), document.getElementById("theme-dark").getAttribute("aria-pressed"), getComputedStyle(document.documentElement).backgroundColor]`), ["dark", "true", "rgb(28, 26, 21)"]);
			// The one cookie the browser keeps: the theme's, for every path of the host, a year, sent to the host's own pages alone, and readable by the page.
			const cookies = await browser.cookies();
			assert.deepEqual(cookies.map(({ name, value, domain, path: where, httpOnly, secure, session, sameSite }) => ({ name, value, domain, where, httpOnly, secure, session, sameSite })), [
				{ name: "sepia-theme", value: "dark", domain: "127.0.0.1", where: "/", httpOnly: false, secure: false, session: false, sameSite: "Strict" },
			]);
			const year = cookies[0].expires - Date.now() / 1000;
			assert.ok(year > 365 * 86400 - 600 && year <= 365 * 86400, `${year} seconds left`);
		} finally { await browser.close(); await first.close(); await second?.close(); }
	});

	it("draws the answer pi is writing at AA contrast in Clair and in Sombre, measured while it streams", async () => {
		const answer = ["Une réponse **en cours**, avec du `code` et un [lien](https://example.com/).", "", "> Une citation.", "", "Elle continue encore un peu. ".repeat(10)].join("\n");
		const sandbox = createSandbox({ script: { lead: [{ text: answer }] } });
		const env = { ...childEnvironment(sandbox), SEPIA_FAKE_SLOW_STREAM: "1" };
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.evaluate(`document.getElementById("new").click(); true`);
			await browser.until(`!document.getElementById("message").disabled`);
			await browser.evaluate(`document.getElementById("message").value = "go"; document.getElementById("composer").requestSubmit(); true`);
			// The preview holds the answer's label, its bold, its code and the host of its link.
			await browser.until(`document.querySelector("#active .host") !== null`);
			for (const [theme, system] of [["light", "dark"], ["dark", "light"]] as const) {
				await browser.systemScheme(system);
				await chooseTheme(browser, theme);
				const preview = await browser.evaluate<Measured & { streaming: boolean }>(`({ ...${MEASURE}(document.getElementById("active")), streaming: !document.getElementById("messages").textContent.includes("Elle continue") })`);
				assert.ok(preview.streaming, "the answer is still being written");
				assert.ok(preview.count >= 5, `${preview.count} texts of the preview measured`);
				assert.deepEqual(preview.below, [], theme);
			}
			await browser.until(`document.getElementById("messages").textContent.includes("Elle continue") && document.getElementById("active").textContent === ""`);
		} finally { await browser.close(); await gui.close(); }
	});

	it("draws a thread in Clair and in Sombre with each of its texts at AA contrast on the ground it stands on", async () => {
		const answer = ["# Palette", "", "Un paragraphe avec du **gras**, de l'*italique*, du `code` et un [lien](https://example.com/).", "", "> Une citation.", "", "- un", "- deux", "", "```sh", "echo bonjour", "```", "", "| a | b |", "|---|---|", "| 1 | 2 |"].join("\n");
		const sandbox = createSandbox({ script: { lead: [{ text: answer, tool: "read", args: { path: "notes.txt" } }, { tool: "bash", args: { command: "touch made.txt" } }, { text: "fini" }] }, files: { "notes.txt": "contenu\n" } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			// Two threads, the second shown, each with an answer, a card ended, a card that waits and its
			// question: the list holds a thread shown and one that is not, each with its mark.
			for (const count of [1, 2]) {
				await browser.evaluate(`document.getElementById("new").click(); true`);
				await browser.until(`document.getElementById("folder-control").hidden === false && !document.getElementById("message").disabled`);
				await browser.evaluate(`document.getElementById("message").value = "go"; document.getElementById("composer").requestSubmit(); true`);
				await browser.until(`!document.getElementById("question").hidden && document.querySelectorAll("#messages .card").length === 2 && document.querySelectorAll("#groups .srow.live").length === ${count} && document.querySelector("#groups .srow[aria-current='true'] .word.input") !== null`);
			}
			await browser.until(`[...document.querySelectorAll("#groups .srow.live")].every((row) => row.querySelector(".word.input") !== null)`);
			await browser.evaluate(`document.getElementById("details").click(); true`);
			for (const [theme, system] of [["light", "dark"], ["dark", "light"]] as const) {
				await browser.systemScheme(system);
				await chooseTheme(browser, theme);
				// The top of the page, as the hovers of the theme before left it scrolled.
				await browser.evaluate(`window.scrollTo(0, 0); true`);
				const texts = await browser.evaluate<Measured>(`${MEASURE}(document.body)`);
				assert.ok(texts.count > 50, `${texts.count} texts measured`);
				assert.ok(texts.fields.includes("textarea#message"), `the fields measured: ${texts.fields.join(", ")}`);
				assert.deepEqual(texts.below, [], theme);
				if (process.env.SEPIA_GUI_SHOTS) { mkdirSync(process.env.SEPIA_GUI_SHOTS, { recursive: true }); await browser.screenshot(path.join(process.env.SEPIA_GUI_SHOTS, `theme-${theme}.png`)); }
				// Each enabled button under the mouse, its ground the quiet accent: the thread shown and the one that is not, a theme, a question's answers, a copy.
				const under = await hovered(browser);
				assert.ok(under.hovered > 10, `${under.hovered} buttons hovered`);
				assert.deepEqual(under.below, [], `${theme}, hovered`);
			}
			await browser.evaluate(`[...document.querySelectorAll("#question button")].find((button) => button.textContent === "Refuser").click(); true`);
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("fini"))`);
		} finally { await browser.close(); await gui.close(); }
		assert.equal(existsSync(path.join(sandbox.project, "made.txt")), false);
	});
	it("offers after an @ the paths the thread's tool calls named, drawn in the order of their text, writes the one chosen by the keys as text, and holds back a name that does not show as itself", async () => {
		const named = `${HEBREW}.md`;
		const sandbox = createSandbox({ script: { lead: [{ calls: [{ tool: "read", args: { path: "notes.txt" } }, { tool: "inconnu", args: { path: named } }, { tool: "inconnu", args: { file_path: "docs\u200b/plan.md" } }] }, { text: "fini" }, { echo: "reçu : " }] }, files: { "notes.txt": "contenu précieux\n" } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		/** Text typed at the caret of the composer, as the browser types it: the field fires its input. */
		const typeText = (text: string) => browser.evaluate(`(() => { const field = document.getElementById("message"); field.focus(); return document.execCommand("insertText", false, ${JSON.stringify(text)}); })()`);
		const key = (name: string) => browser.evaluate<boolean>(`(() => { const event = new KeyboardEvent("keydown", { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true }); document.getElementById("message").dispatchEvent(event); return event.defaultPrevented; })()`);
		const offered = `[...document.querySelectorAll("#mentions .choices button")].map((button) => button.textContent)`;
		try {
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			await browser.evaluate(`document.getElementById("new").click()`);
			await browser.until(`!document.getElementById("message").disabled`);
			await browser.evaluate(`document.getElementById("message").value = "go"; document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("fini"))`);
			assert.equal(await browser.evaluate(`document.getElementById("mentions").hidden`), true);
			assert.equal(await typeText("voir @"), true);
			await browser.until(`!document.getElementById("mentions").hidden`);
			if (process.env.SEPIA_GUI_SHOTS) { mkdirSync(process.env.SEPIA_GUI_SHOTS, { recursive: true }); await browser.screenshot(path.join(process.env.SEPIA_GUI_SHOTS, "mentions.png")); }
			const list = await browser.evaluate<{ offered: string[]; notes: string[]; outside: string[]; current: string[]; bidi: string[]; requests: number }>(`(async () => {
				const { TAGS } = await import("/dom.js");
				const outside = [];
				for (const element of document.getElementById("mentions").querySelectorAll("*")) {
					if (!Object.hasOwn(TAGS, element.localName)) { outside.push(element.localName); continue; }
					for (const { name } of element.attributes) if (!TAGS[element.localName].includes(name)) outside.push(element.localName + " " + name);
				}
				const buttons = [...document.querySelectorAll("#mentions .choices button")];
				return {
					offered: buttons.map((button) => button.textContent), notes: [...document.querySelectorAll("#mentions .note")].map((note) => note.textContent), outside,
					current: buttons.map((button) => button.getAttribute("aria-current")), bidi: buttons.map((button) => getComputedStyle(button).unicodeBidi + " " + getComputedStyle(button).direction),
					requests: performance.getEntriesByType("resource").length,
				};
			})()`);
			// The one seen last first; the name with an invisible character is counted, never offered.
			assert.deepEqual(list.offered, [named, "notes.txt"]);
			assert.deepEqual(list.current, ["true", "false"]);
			assert.deepEqual(list.notes, ["Chemins déjà vus dans ce fil · ↑ ↓ : choisir · Entrée : insérer, ou envoyer tel quel · Tab : insérer · Échap : fermer", "1 nom vu non proposé : la page ne l’écrirait pas tel qu’il est (caractère invisible, de contrôle, non attribué ou incomplet, nom trop long, guillemet en tête, ou guillemet dans un nom écrit entre guillemets)."]);
			assert.deepEqual(list.outside, []);
			assert.deepEqual(list.bidi, ["bidi-override ltr", "bidi-override ltr"]);
			// A path is drawn in the order of its text: its right-to-left letters do not reorder it, nor mirror its >.
			const drawn = await browser.evaluate<number[] | null>(edges("#mentions .choices button", HEBREW));
			assert.ok(drawn && inOrder(drawn), `the path offered draws ${JSON.stringify(drawn)}`);
			// Down and Up choose; the list is filtered as typed, and Enter writes the one chosen in place of what was typed.
			const current = `[...document.querySelectorAll("#mentions .choices button")].map((button) => button.getAttribute("aria-current"))`;
			assert.equal(await key("ArrowDown"), true);
			assert.deepEqual(await browser.evaluate(current), ["false", "true"]);
			assert.equal(await key("ArrowUp"), true);
			assert.deepEqual(await browser.evaluate(current), ["true", "false"]);
			await typeText("NO");
			await browser.until(`JSON.stringify(${offered}) === ${JSON.stringify(JSON.stringify(["notes.txt"]))}`);
			assert.equal(await key("Enter"), true);
			const written = await browser.evaluate<{ value: string; caret: number; focused: boolean; hidden: boolean }>(`(() => { const field = document.getElementById("message"); return { value: field.value, caret: field.selectionStart, focused: document.activeElement === field, hidden: document.getElementById("mentions").hidden }; })()`);
			assert.deepEqual(written, { value: "voir @notes.txt ", caret: 16, focused: true, hidden: true });
			// A name with a space is written in quotes; nothing was asked of the server meanwhile.
			await typeText("et @");
			await browser.until(`!document.getElementById("mentions").hidden`);
			assert.equal(await key("Enter"), true);
			assert.equal(await browser.evaluate(`document.getElementById("message").value`), `voir @notes.txt et @"${named}" `);
			assert.equal(await browser.evaluate(`performance.getEntriesByType("resource").length`), list.requests);
			// What was written leaves as the message's text, which the model receives as it is.
			assert.equal(await key("Enter"), true);
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("reçu : voir @notes.txt"))`);
			assert.ok((await browser.evaluate<string>(`document.getElementById("messages").textContent`)).includes(`reçu : voir @notes.txt et @"${named}"`));
		} finally { await browser.close(); await gui.close(); }
		assert.deepEqual(readdirSync(sandbox.project).sort(), ["notes.txt"]);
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
				await browser.until(OPENED);
				// The tab's address has lost its code, and the server has told a new address.
				assert.equal(await browser.evaluate("location.href"), `${gui.origin}/`);
				assert.equal(announced.length, 1);
				// A reloaded page has no key, and says where to open it again.
				await browser.reload();
				await browser.until(`document.getElementById("connection").textContent.startsWith(${JSON.stringify(NO_KEY)})`);
				// The next address, opened in the same tab, changes its fragment alone.
				await browser.evaluate(`location.href = ${JSON.stringify(announced[0])}; true`);
				await browser.until(OPENED);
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

/** A key dispatched to an element of the page as a browser does it: the window hears it first, in the capture phase. */
const keyOn = (target: string, init: Record<string, unknown>) => `(() => { const target = ${target}; target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...${JSON.stringify(init)} })); return true; })()`;
/** A text typed in the folder's popover, then Entrée. */
const typedPath = (value: string) => `(() => { const field = document.querySelector("#folder-popover input"); field.value = ${JSON.stringify(value)}; field.dispatchEvent(new Event("input")); field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return true; })()`;
/** The group of the panel a label names, as an expression of the page. */
const groupNamed = (label: string) => `[...document.querySelectorAll("#groups .fgroup")].find((group) => group.querySelector(".gname")?.textContent === ${JSON.stringify(label)})`;

describe("the panel of sessions across folders in a real browser", { timeout: 300_000 }, () => {
	it("opens a draft with Alt+N, checks a typed path (refused, then taken), asks before the home folder, starts the session at its first send in its folder's group, and adds a folder a program proposes on a click alone", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "fini" }] } });
		const other = path.join(path.dirname(sandbox.project), "autre");
		const proposed = path.join(path.dirname(sandbox.project), "propose");
		mkdirSync(other); mkdirSync(proposed);
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		const api = async (route: string, data: unknown) => (await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) })).json() as Promise<Record<string, unknown>>;
		try {
			await browser.viewport(1440, 900);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			// Alt+N: a draft in the folder the server started in, which is no group yet; nothing is made.
			await browser.evaluate(keyOn("document.body", { key: "n", code: "KeyN", altKey: true }));
			await browser.until(`!document.getElementById("folder-control").hidden && document.getElementById("folder-chosen").textContent === "project" && document.getElementById("where").textContent === "Travaillera dans ~/project"`);
			assert.equal(await browser.evaluate(`document.querySelector("#groups .fgroup.pending .srow[aria-current='true'] .sname").textContent`), "Nouvelle session — brouillon, pas encore envoyée");
			assert.deepEqual(((await api("threads", {})).threads as unknown[]).length, 0);
			// Ctrl+O opens the popover; a path that is not there is refused as the server says it, then one that is is taken.
			await browser.evaluate(keyOn("document.getElementById('message')", { key: "o", code: "KeyO", ctrlKey: true }));
			await browser.until(`!document.getElementById("folder-popover").hidden && document.activeElement === document.querySelector("#folder-popover input")`);
			await browser.evaluate(typedPath(path.join(other, "nulle")));
			await browser.until(`document.querySelector("#folder-popover .fp-error")?.textContent === "Ce chemin n’existe pas."`);
			await browser.evaluate(typedPath(other));
			await browser.until(`document.getElementById("folder-chosen").textContent === "autre" && document.getElementById("folder-popover").hidden`);
			// Enter, then Enter again and « Envoyer » while the server makes the thread (its answer held 1.5 s by the page's own fetch): one thread, one prompt.
			await browser.evaluate(`window.made = []; const fetched = window.fetch; window.fetch = async (url, init) => { if (String(url).endsWith("/api/new")) { window.made.push(init.body); await new Promise((resolve) => setTimeout(resolve, 1500)); } return fetched(url, init); }; true`);
			await browser.evaluate(`document.getElementById("message").value = "go"; true`);
			await browser.evaluate(keyOn("document.getElementById('message')", { key: "Enter" }));
			await browser.until(`window.made.length === 1 && document.getElementById("send-state").textContent === "La session se crée : le message part dès qu’elle existe."`);
			await browser.evaluate(keyOn("document.getElementById('message')", { key: "Enter" }));
			await browser.evaluate(`document.getElementById("composer").requestSubmit(); true`);
			await browser.until(`document.getElementById("error").textContent === "La session se crée : le message part dès qu’elle existe."`);
			// The first send starts the thread in that folder: its row is live, current, in the folder's group.
			await browser.until(`[...document.querySelectorAll("#messages article")].some((article) => article.textContent.includes("fini")) && ${groupNamed("autre")}?.querySelector(".srow.live[aria-current='true']") !== null && ${groupNamed("autre")} !== undefined`);
			assert.equal(await browser.evaluate(`document.getElementById("folder-control").hidden`), true);
			assert.match(await browser.evaluate<string>(`document.getElementById("heading").textContent`), /^autre › /);
			assert.ok(((await api("folders", {})).folders as { path: string }[]).some((folder) => folder.path === other));
			assert.deepEqual([await browser.evaluate(`window.made.length`), ((await api("threads", {})).threads as unknown[]).length], [1, 1]);
			// The home folder is asked about before it is used: « Non » keeps the draft where it was.
			await browser.evaluate(keyOn("document.body", { key: "n", code: "KeyN", altKey: true }));
			await browser.until(`!document.getElementById("folder-control").hidden`);
			await browser.evaluate(keyOn("document.getElementById('message')", { key: "o", code: "KeyO", ctrlKey: true }));
			await browser.until(`!document.getElementById("folder-popover").hidden`);
			await browser.evaluate(typedPath("~"));
			await browser.until(`document.querySelector("#folder-popover .fp-confirm p")?.textContent.includes(${JSON.stringify(path.dirname(sandbox.project))})`);
			await browser.evaluate(`[...document.querySelectorAll("#folder-popover button")].find((button) => button.textContent === "Non").click(); true`);
			await browser.until(`document.querySelector("#folder-popover .fp-confirm") === null && document.getElementById("folder-chosen").textContent === "autre"`);
			// Échap closes the popover, the composer hears nothing of it.
			await browser.evaluate(keyOn("document.getElementById('message')", { key: "Escape" }));
			await browser.until(`document.getElementById("folder-popover").hidden`);
			// A folder a program proposes is added on the click alone.
			await gui.propose(proposed);
			await browser.until(`!document.getElementById("proposals").hidden && document.getElementById("proposals").textContent.includes("~/propose")`);
			assert.equal(((await api("folders", {})).folders as { path: string }[]).some((folder) => folder.path === proposed), false);
			await browser.evaluate(`[...document.querySelectorAll("#proposals button")].find((button) => button.textContent === "Ajouter").click(); true`);
			await browser.until(`${groupNamed("propose")} !== undefined && document.getElementById("proposals").hidden`);
		} finally { await browser.close(); await gui.close(); }
	});
	it("keeps a folder's name, pin and fold across a reload and agreed with another page, opens « À traiter » with Alt+Maj+↓, the first result with Ctrl+K then Entrée, renames with F2, opens the « … » with Maj+F10, and deletes a session « Sans dossier » once confirmed", async () => {
		const sandbox = createSandbox({ script: { lead: [{ text: "fini" }] } });
		const env = childEnvironment(sandbox);
		const gui = await startGui({ cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args) => { const pi = piStart([...args, "--model", "fake/main"]); return { program: pi.program, args: pi.args }; } });
		const browser = await startBrowser(path.join(path.dirname(sandbox.project), "browser")).catch(async (error: unknown) => { await gui.close(); throw error; });
		const api = async (route: string, data: unknown) => (await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) })).json() as Promise<Record<string, unknown>>;
		const head = (label: string) => `${groupNamed(label)}?.querySelector(".gfold")`;
		try {
			await browser.viewport(1440, 900);
			await browser.navigate(gui.url);
			await browser.until(OPENED);
			// Another page starts two sessions: one in the project, one « Sans dossier »; each run ends unseen.
			const project = String((await api("new", { path: sandbox.project })).id);
			await api("command", { thread: project, command: { type: "prompt", message: "Revue du lot" } });
			await browser.until(`document.querySelectorAll("#triage .srow").length === 1`);
			const own = String((await api("new", { private: true })).id);
			await api("command", { thread: own, command: { type: "prompt", message: "Question jq" } });
			await browser.until(`document.querySelectorAll("#triage .srow").length === 2`);
			// Alt+Maj+↓ opens the first of « À traiter ».
			await browser.evaluate(keyOn("document.body", { key: "ArrowDown", altKey: true, shiftKey: true }));
			await browser.until(`document.getElementById("heading").textContent === "project › Revue du lot"`);
			// The session « Sans dossier » ends: it is saved, and deleted once its confirmation said what goes.
			await api("end", { thread: own });
			await browser.until(`${groupNamed("Sans dossier")}?.querySelector(".srow.saved") != null`);
			await browser.evaluate(`${groupNamed("Sans dossier")}.querySelector(".srowi .rmore").click(); true`);
			await browser.until(`[...${groupNamed("Sans dossier")}.querySelectorAll(".menu button")].some((button) => button.textContent === "Supprimer…")`);
			await browser.evaluate(`[...${groupNamed("Sans dossier")}.querySelectorAll(".menu button")].find((button) => button.textContent === "Supprimer…").click(); true`);
			await browser.until(`/^Supprimer cette session et son dossier privé \\? Les fichiers que l’agent y a écrits \\(\\d+ fichiers?, .+\\) partent avec\\. Cette action ne s’annule pas\\.$/.test(document.querySelector(".confirm p")?.textContent ?? "")`);
			await browser.evaluate(`[...document.querySelectorAll(".confirm button")].find((button) => button.textContent === "Supprimer").click(); true`);
			await browser.until(`${groupNamed("Sans dossier")}?.querySelector(".srow.saved") == null && document.querySelector(".confirm") === null`);
			// F2 on a group's head renames it; the server keeps the name.
			await browser.evaluate(`${head("project")}.focus(); true`);
			await browser.evaluate(keyOn(`${head("project")}`, { key: "F2" }));
			await browser.until(`document.querySelector("#groups .rename input") !== null`);
			await browser.evaluate(`(() => { const field = document.querySelector("#groups .rename input"); field.value = "Mon projet"; field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return true; })()`);
			await browser.until(`${groupNamed("Mon projet")} !== undefined`);
			const id = ((await api("folders", {})).folders as { id: string; name: string | null }[]).find((folder) => folder.name === "Mon projet")!.id;
			// Maj+F10 opens its « … »: pinned, then folded by its chevron.
			await browser.evaluate(`${head("Mon projet")}.focus(); true`);
			await browser.evaluate(keyOn(`${head("Mon projet")}`, { key: "F10", shiftKey: true }));
			await browser.until(`[...document.querySelectorAll("#groups .menu button")].some((button) => button.textContent === "Épingler")`);
			await browser.evaluate(`[...document.querySelectorAll("#groups .menu button")].find((button) => button.textContent === "Épingler").click(); true`);
			await browser.until(`${head("Mon projet")}?.textContent.includes("épinglé")`);
			await browser.evaluate(`${head("Mon projet")}.click(); true`);
			await browser.until(`${head("Mon projet")}?.getAttribute("aria-expanded") === "false"`);
			// Another page renames it: this one agrees.
			await api("folders/change", { id, name: "Projet B" });
			await browser.until(`${groupNamed("Projet B")} !== undefined`);
			// A reload keeps the name, the pin and the fold: the page reloaded has no key, and opens at the next address.
			await browser.reload();
			await browser.until(`document.getElementById("connection").textContent.startsWith(${JSON.stringify(NO_KEY)})`);
			await browser.navigate(gui.url);
			await browser.until(`${OPENED} && ${groupNamed("Projet B")} !== undefined`);
			// The page opened on a new session's draft in the folder it was started for, which the group shows open around its row; the server kept the fold.
			assert.deepEqual(await browser.evaluate(`[${head("Projet B")}.getAttribute("aria-expanded"), ${head("Projet B")}.textContent.includes("épinglé"), ${groupNamed("Projet B")}.querySelector(".srow[aria-current='true']") !== null, document.getElementById("folder-chosen").textContent]`), ["true", true, true, "Projet B"]);
			assert.equal(((await api("folders", {})).folders as { id: string; folded: boolean }[]).find((folder) => folder.id === id)?.folded, true);
			// Ctrl+K, a query, Entrée: the first result opens.
			await browser.evaluate(keyOn("document.body", { key: "k", code: "KeyK", ctrlKey: true }));
			await browser.until(`document.activeElement === document.getElementById("search")`);
			await browser.evaluate(`(() => { const search = document.getElementById("search"); search.value = "Revue"; search.dispatchEvent(new Event("input")); return true; })()`);
			await browser.until(`!document.getElementById("search-head").hidden && document.querySelector("#groups .hit")?.textContent === "Revue"`);
			await browser.evaluate(keyOn("document.getElementById('search')", { key: "Enter" }));
			await browser.until(`document.getElementById("heading").textContent === "Projet B › Revue du lot"`);
			// Échap in the search gives the list back.
			await browser.evaluate(keyOn("document.getElementById('search')", { key: "Escape" }));
			await browser.until(`document.getElementById("search").value === "" && document.getElementById("search-head").hidden`);
			// Échap with the popover of a draft open closes it, and the composer, which would interrupt, hears nothing.
			await browser.evaluate(`window.asked = []; const fetched = window.fetch; window.fetch = (url, init) => { window.asked.push(String(url)); return fetched(url, init); }; true`);
			await browser.evaluate(keyOn("document.body", { key: "n", code: "KeyN", altKey: true }));
			await browser.evaluate(keyOn("document.getElementById('message')", { key: "o", code: "KeyO", ctrlKey: true }));
			await browser.until(`!document.getElementById("folder-popover").hidden`);
			await browser.evaluate(keyOn("document.getElementById('message')", { key: "Escape" }));
			await browser.until(`document.getElementById("folder-popover").hidden`);
			assert.deepEqual(await browser.evaluate(`window.asked.filter((url) => url.includes("/api/command"))`), []);
		} finally { await browser.close(); await gui.close(); }
	});
});

describe("the design of the GUI in a real browser, on a scripted thread", { timeout: 300_000 }, () => {
	// In French and in English: the words of one language are longer than the other's, and a column must hold both.
	for (const language of ["fr", "en"] as const) it(`draws every part of the page — the ledger, the turns, the atelier, the bar, the chips, the question, the queue, the dock — at AA in Clair and in Sombre, at 1440, 900 and 420 pixels, with no element outside the page's table and nothing wider than its column, in ${language}`, async () => {
		const site = await serve(false);
		const browser = await startBrowser(mkdtempSync(path.join(tmpdir(), "sepia-gui-design-")), language).catch((error: unknown) => { site.close(); throw error; });
		try {
			for (const [width, height] of [[1440, 900], [900, 900], [420, 900]] as const) {
				await browser.viewport(width, height);
				// A page loaded anew at each width: an address that differs in its fragment alone would not load it again.
				await browser.navigate(site.url.replace("/#", `/?width=${width}#`));
				await browser.until(`${OPENED} && document.querySelectorAll("#triage .srow").length > 0`);
				await browser.evaluate(`document.querySelectorAll("#triage .srow")[0].click(); true`);
				await browser.until(`!document.getElementById("message").disabled && document.querySelectorAll("#messages .card").length > 10 && document.querySelectorAll("#commands .cmdrow").length === 2`);
				// Every fold open: the bodies of the cards, the queue's messages and the files of the changes are drawn too.
				await browser.evaluate(`document.getElementById("details").click(); for (const details of document.querySelectorAll("#queue details, #changes details")) details.open = true; true`);
				const shape = await browser.evaluate<{ outside: string[]; wide: string[]; sideways: boolean; parts: Record<string, unknown> }>(`(async () => {
					const { TAGS } = await import("/dom.js");
					const outside = [];
					for (const id of ["triage", "pinned", "groups", "rail-triage", "proposals", "migration", "messages", "status", "question", "queue", "todo", "changes", "agents", "commands", "chips", "rail-chips", "context-panel", "runline", "runline-end", "context", "picker"]) for (const element of document.getElementById(id).querySelectorAll("*")) {
						if (!Object.hasOwn(TAGS, element.localName)) { outside.push(element.localName); continue; }
						for (const { name } of element.attributes) if (!TAGS[element.localName].includes(name)) outside.push(element.localName + " " + name);
					}
					// A box that is no run of text and stands wider than its column would make the page scroll sideways or cut what it holds.
					const wide = [...document.querySelectorAll("aside *, .dock *, #scroll *, .bar *, .chips *")].filter((element) => {
						if (getComputedStyle(element).display === "inline" || element.closest("svg")) return false;
						const box = element.getBoundingClientRect(); const column = element.closest("aside, .dock, #scroll, .bar, .chips").getBoundingClientRect();
						return box.width > 0 && box.right > column.right + 1;
					}).map((element) => element.localName + "." + element.getAttribute("class"));
					const shown = (selector) => { const element = document.querySelector(selector); return element !== null && element.getClientRects().length > 0; };
					const diffs = document.querySelector("#question .diffs");
					const icon = document.querySelector("#messages .card .kicon svg.ic");
					return { outside, wide, sideways: document.documentElement.scrollWidth > innerWidth, parts: {
						// An icon is drawn: made in the namespace of SVG, it has a size of its own.
						icon: icon.namespaceURI === "http://www.w3.org/2000/svg" && icon.getBoundingClientRect().width === 16,
						// The whole change at a wide window; in a narrow one, a well that scrolls, 16 em, then 10 em high at most.
						well: diffs.scrollHeight > diffs.clientHeight + 1 ? Math.round(diffs.clientHeight / parseFloat(getComputedStyle(diffs).fontSize)) : "whole",
						ledger: shown("#messages .ledger .card"), nested: shown("#messages .nested .card"), digest: shown("#messages .group > summary"),
						// A peek that says something stands under a folded card alone: every fold is open here.
						peek: [...document.querySelectorAll("#messages .peek")].some((peek) => peek.textContent !== "" && peek.getClientRects().length > 0),
						question: shown("#question .diffblock .add"), queue: shown("#queue .qbody li"), runline: shown("#runline-end"), pill: shown("#goto-question"),
						rail: shown("#commands .cmdrow"), chips: shown("#chips .chip"),
					} };
				})()`);
				assert.deepEqual([shape.outside, shape.wide, shape.sideways], [[], [], false], String(width));
				const expected = width < 720 ? { rail: false, chips: true, well: 10 } : width < 1200 ? { rail: true, chips: false, well: 16 } : { rail: true, chips: false, well: "whole" };
				assert.deepEqual(shape.parts, { icon: true, ledger: true, nested: true, digest: true, peek: false, question: true, queue: true, runline: true, pill: true, ...expected }, String(width));
				for (const [theme, system] of [["light", "dark"], ["dark", "light"]] as const) {
					await browser.systemScheme(system);
					await chooseTheme(browser, theme);
					const texts = await browser.evaluate<Measured>(`${MEASURE}(document.body)`);
					assert.ok(texts.count > 150, `${texts.count} texts measured at ${width}`);
					assert.deepEqual(texts.below, [], `${theme} at ${width}`);
					if (width === 1440) {
						// « Revenir à la fin » goes once a hover brings the end of the transcript into view: it is no button to stay under the mouse.
						const under = await hovered(browser, "#backto");
						assert.ok(under.hovered > 30, `${under.hovered} buttons hovered`);
						assert.deepEqual(under.below, [], `${theme} at ${width}, hovered`);
						// The native menu's body is measured only while open, and its actions have their own hover.
						await browser.evaluate(`document.getElementById("session-menu-label").click(); true`);
						assert.equal(await browser.evaluate(`document.getElementById("session-menu").open`), true);
						const menu = await hovered(browser, "button:not(.session-actions button)");
						assert.ok(menu.hovered >= 1);
						assert.deepEqual(menu.below, [], `${theme} session menu`);
						await browser.evaluate(keyOn("document.body", { key: "Escape" }));
						await browser.until(`!document.getElementById("session-menu").open`);
						assert.equal(await browser.evaluate(`document.activeElement.id`), "session-menu-label");
					}
					// The settings over the page, opened by Ctrl+,: each of their tabs at AA, nothing of theirs outside the page's table, wider than their box or out of the window.
					await browser.evaluate(keyOn("document.body", { key: ",", ctrlKey: true }));
					await browser.until(`document.getElementById("settings-box").getClientRects().length > 0`);
					const auditSettings = async (state: string, fields = 0) => {
						const settings = await browser.evaluate<Measured & { outside: string[]; wide: string[]; inWindow: boolean }>(`(async () => {
							const { TAGS } = await import("/dom.js");
							const box = document.getElementById("settings-box");
							const outside = [];
							// Only the Studio previews carry a palette. Keep arbitrary style attributes out of TAGS.
							const colors = ["bg", "bg-side", "bg-card", "bg-raise", "fg", "fg-dim", "line", "line-soft", "edge", "danger", "accent", "accent-quiet", "on-accent"];
							const previewPalette = element => {
								if (!element.matches("#panel-studio .se-designs > button.se-design")) return false;
								const style = element.style;
								return style.length === colors.length && colors.every(key =>
									!style.getPropertyPriority("--" + key) &&
									/^light-dark[(]#[0-9a-f]{6}, #[0-9a-f]{6}[)]$/i.test(style.getPropertyValue("--" + key)));
							};
							for (const id of ["shortcut-list", "about", "provider-manager", "provider-import", "provider-profiles", "provider-grants", "panel-harness", "panel-studio"]) for (const element of document.getElementById(id).querySelectorAll("*")) {
								if (!Object.hasOwn(TAGS, element.localName)) { outside.push(element.localName); continue; }
								for (const { name } of element.attributes) {
									if (name === "style" && previewPalette(element)) continue;
									if (!TAGS[element.localName].includes(name)) outside.push(element.localName + " " + name);
								}
							}
							const frame = box.getBoundingClientRect();
							const wide = [...box.querySelectorAll("*")].filter((element) => getComputedStyle(element).display !== "inline" && !element.closest("svg") && element.getClientRects().length > 0 && element.getBoundingClientRect().right > frame.right + 1).map((element) => element.localName + "#" + element.id + "." + element.getAttribute("class"));
							return { ...${MEASURE}(box), outside, wide, inWindow: frame.left >= 0 && frame.top >= 0 && frame.right <= innerWidth && frame.bottom <= innerHeight };
						})()`);
						assert.ok(settings.count > 3, `${settings.count} texts measured in ${state}`);
						assert.ok(settings.fields.length >= fields, `${settings.fields.length} fields measured in ${state}, expected at least ${fields}`);
						assert.deepEqual([settings.below, settings.outside, settings.wide, settings.inWindow], [[], [], [], true], `the settings' ${state}, ${theme} at ${width}, ${language}`);
					};
					/** Click the ordinary translated UI control, never a private module action or a credential endpoint. */
					const clickSetting = async (root: string, key: string) => {
						await browser.until(`(async () => { const { t } = await import("/i18n.js"); return [...document.querySelectorAll(${JSON.stringify(root)} + " button")].some(button => button.textContent === t(${JSON.stringify(key)}) && !button.disabled); })()`);
						await browser.evaluate(`(async () => { const { t } = await import("/i18n.js"); const control = [...document.querySelectorAll(${JSON.stringify(root)} + " button")].find(button => button.textContent === t(${JSON.stringify(key)})); if (!control || control.disabled) throw new Error("Missing settings control: " + ${JSON.stringify(key)}); control.click(); return true; })()`);
					};
					for (const tab of ["appearance", "language", "notifications", "providers", "harness", "studio", "shortcuts", "about"]) {
						await browser.evaluate(`document.getElementById("tab-${tab}").click(); true`);
						await browser.until(`!document.getElementById("panel-${tab}").hidden`);
						if (tab === "providers") {
							await browser.until(`(async () => { const { t } = await import("/i18n.js"); return document.querySelectorAll("#provider-manager .provider-row").length === 2 && document.getElementById("provider-grants").textContent.includes(t("grants.ui.empty")) && [...document.querySelectorAll("#provider-profiles button")].some(button => button.textContent === t("profiles.add")); })()`);
						}
						if (tab === "studio") await browser.until('document.querySelector("#panel-studio .se-starter") !== null');
						if (tab === "harness") await browser.until('document.querySelector("#panel-harness input") !== null');
						await auditSettings(tab, tab === "harness" ? 17 : tab === "studio" ? 1 : 0);
						if (tab !== "providers") continue;
						// The public fixture supplies one custom destination with one model, and a stored builtin account.
						await clickSetting("#provider-manager .provider-row", "provider.edit");
						await browser.until(`document.querySelectorAll("#provider-manager .provider-model").length === 1 && document.querySelector("#provider-manager input[type=password]") !== null`);
						await auditSettings("custom provider and model editor", 9);
						await clickSetting("#provider-manager", "provider.cancel");
						await clickSetting("#provider-manager", "provider.add");
						await browser.until(`(async () => { const { t } = await import("/i18n.js"); return document.querySelectorAll("#provider-manager select").length === 3 && [...document.querySelectorAll("#provider-manager button")].some(button => button.textContent === t("provider.login")); })()`);
						await auditSettings("builtin provider editor and sign-in offer", 4);
						await clickSetting("#provider-manager", "provider.cancel");
						await clickSetting("#provider-profiles", "profiles.add");
						await browser.until(`document.querySelectorAll("#provider-profiles .profile-editor input").length === 4 && document.querySelectorAll("#provider-profiles .profile-editor select").length === 1`);
						// Only local form values: cancellation below makes no save, discovery or authentication call.
						await browser.evaluate(`(() => { const fields = document.querySelectorAll("#provider-profiles .profile-editor input"); for (const [at, value] of ["Design profile", "anthropic", "claude-sonnet", "anthropic/claude-sonnet"].entries()) { fields[at].value = value; fields[at].dispatchEvent(new Event("input", { bubbles: true })); } return true; })()`);
						await auditSettings("profile editor and classifier preview", 5);
						await clickSetting("#provider-profiles", "dialogs.cancel");
					}
					await browser.evaluate(keyOn("document.activeElement", { key: "Escape" }));
					await browser.until(`document.getElementById("settings-modal").hidden`);
				}
				if (width === 420) {
					// The question open, the field and « Interrompre » stand in the window, the dock not scrolled; the row of the thread's state folds behind « … », a click opening it and another folding it.
					const narrow = `(() => { const inside = (id) => { const box = document.getElementById(id).getBoundingClientRect(); return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight; }; return { question: !document.getElementById("question").hidden, field: inside("message"), abort: inside("abort"), dock: document.querySelector(".dock").scrollTop, row: document.getElementById("permissions").getClientRects().length > 0 }; })()`;
					assert.deepEqual(await browser.evaluate(narrow), { question: true, field: true, abort: true, dock: 0, row: false });
					await browser.evaluate(`document.getElementById("more").click(); true`);
					await browser.until(`document.getElementById("permissions").getClientRects().length > 0`);
					await browser.evaluate(`document.getElementById("session-menu-label").click(); true`);
					await browser.until(`document.getElementById("compact").getClientRects().length > 0`);
					await browser.evaluate(`document.getElementById("more").click(); true`);
					await browser.until(`document.getElementById("permissions").getClientRects().length === 0`);
					// The sheet of a narrow window: the threads, the sessions and the atelier, over the thread.
					await browser.evaluate(`document.getElementById("sheet").click(); true`);
					await browser.until(`document.getElementById("commands").getClientRects().length > 0 && document.getElementById("groups").getClientRects().length > 0`);
					const sheet = await browser.evaluate<Measured>(`${MEASURE}(document.body)`);
					assert.deepEqual(sheet.below, [], "the sheet");
				}
			}
		} finally { await browser.close(); site.close(); }
	});
	for (const language of ["fr", "en"] as const) it(`draws the panel — « À traiter », a folded group, the filter line, a search hit, the folder's popover, the proposals, the old folders found, a deletion's confirmation — at AA in Clair and in Sombre, at 1440, at 900 as a rail and as a sheet, and at 420 open, nothing wider than its column, in ${language}`, async () => {
		const site = await serve(false);
		const browser = await startBrowser(mkdtempSync(path.join(tmpdir(), "sepia-gui-panel-")), language).catch((error: unknown) => { site.close(); throw error; });
		/** The states of the panel each audit is made in, one after the other. */
		const STATES: [string, string, string][] = [
			["the overview", "true", "document.querySelectorAll('#triage .srow').length === 4 && document.querySelector('#groups .folded .fs') !== null && !document.getElementById('proposals').hidden && !document.getElementById('migration').hidden"],
			["the filter line", "document.querySelector('#triage .runningline').click(), true", "!document.getElementById('filter-line').hidden"],
			["a search hit", "document.querySelector('#filter-line button').click(), (() => { const search = document.getElementById('search'); search.value = 'carte'; search.dispatchEvent(new Event('input')); return true; })()", "!document.getElementById('search-head').hidden && document.querySelector('#groups .hit') !== null"],
			["a deletion's confirmation", "(() => { const search = document.getElementById('search'); search.value = ''; search.dispatchEvent(new Event('input')); return true; })()", "document.getElementById('search-head').hidden"],
			["", "document.querySelector('#groups .fgroup.private .srowi:has(.srow.saved) .rmore').click(), true", "document.querySelector('#groups .menu') !== null"],
			["", `[...document.querySelectorAll('#groups .menu button')].find((button) => button.textContent === ${JSON.stringify(language === "fr" ? "Supprimer…" : "Delete…")}).click(), true`, "document.querySelectorAll('.confirm button').length === 2"],
			// The page opened on the session whose question waits: the draft is opened by the « + » of the folder whose name is long, which a control must cut.
			["the folder's control", `[...document.querySelectorAll('#groups .iconbtn')].find((button) => button.title.includes(${JSON.stringify(LONG_NAME)})).click(), true`, `!document.getElementById('folder-control').hidden && document.getElementById('folder-chosen').textContent === ${JSON.stringify(LONG_NAME)}`],
			["the folder's popover", "document.getElementById('folder-control').click(), true", "!document.getElementById('folder-popover').hidden"],
		];
		try {
			for (const [width, sheet] of [[1440, false], [900, false], [900, true], [420, true]] as const) {
				await browser.viewport(width, 900);
				await browser.navigate(site.url.replace("/#", `/?width=${width}${sheet ? "sheet" : ""}#`));
				await browser.until(`${OPENED} && document.querySelectorAll("#triage .srow").length > 0`);
				if (sheet) { await browser.evaluate(`document.getElementById("sheet").click(); true`); await browser.until(`document.getElementById("triage").getClientRects().length > 0`); }
				const at = `${width}${sheet ? " sheet" : ""}`;
				// The rail of a middle-sized window: one button for each session of « À traiter », the panel put away.
				const rail = await browser.evaluate<{ rail: number; panel: boolean }>(`({ rail: [...document.querySelectorAll("#rail-triage button")].filter((button) => button.getClientRects().length > 0).length, panel: document.getElementById("triage").getClientRects().length > 0 })`);
				assert.deepEqual(rail, width === 900 && !sheet ? { rail: 4, panel: false } : { rail: 0, panel: true }, at);
				// The panel's column at a wide window, a rail at a middle-sized one, a sheet over the thread when opened, the window's width under 720.
				const column = await browser.evaluate<number>(`Math.round(document.getElementById("fils").getBoundingClientRect().width)`);
				// Under 720 the panel takes the window's width, the page's scroll bar aside.
				const whole = await browser.evaluate<number>(`document.documentElement.clientWidth`);
				assert.equal(column, width === 1440 ? 304 : width === 900 ? (sheet ? 320 : 64) : whole, at);
				for (const [name, act, ready] of STATES) {
					if (width === 900 && !sheet && name !== "the overview") continue;
					await browser.evaluate(act);
					await browser.until(ready);
					if (name === "") continue;
					const shape = await browser.evaluate<{ outside: string[]; wide: string[] }>(`(async () => {
						const { TAGS } = await import("/dom.js");
						const outside = [];
						for (const id of ["triage", "pinned", "groups", "rail-triage", "proposals", "migration", "filter-chips", "filter-line", "search-head", "folder-popover", "firstrun", "notice"]) for (const element of document.getElementById(id).querySelectorAll("*")) {
							if (!Object.hasOwn(TAGS, element.localName)) { outside.push(element.localName); continue; }
							for (const { name } of element.attributes) if (!TAGS[element.localName].includes(name)) outside.push(element.localName + " " + name);
						}
						// The panel, the dock with the folder's control and its popover (which stands over the dock, within it), and the bar.
						const wide = [...document.querySelectorAll("#fils *, .dock *, .bar *")].filter((element) => {
							if (getComputedStyle(element).display === "inline" || element.closest("svg")) return false;
							const box = element.getBoundingClientRect(); const column = (element.parentElement.closest("#folder-popover") ?? element.closest("#fils, .dock, .bar")).getBoundingClientRect();
							return box.width > 0 && box.right > column.right + 1;
						}).map((element) => element.localName + "." + element.getAttribute("class"));
						return { outside, wide };
					})()`);
					assert.deepEqual([shape.outside, shape.wide], [[], []], `${name} at ${at}`);
					for (const [theme, system] of [["light", "dark"], ["dark", "light"]] as const) {
						await browser.systemScheme(system);
						await chooseTheme(browser, theme);
						const texts = await browser.evaluate<Measured>(`${MEASURE}(document.body)`);
						assert.deepEqual(texts.below, [], `${name}, ${theme} at ${at}`);
					}
				}
				// A path is drawn left to right in a run of its own, whatever its letters.
				const bidi = await browser.evaluate<string[]>(`[...document.querySelectorAll("#fils .path")].slice(0, 1).map((element) => getComputedStyle(element).unicodeBidi + " " + getComputedStyle(element).direction)`);
				if (width !== 900 || sheet) assert.deepEqual(bidi, ["isolate ltr"], at);
			}
		} finally { await browser.close(); site.close(); }
	});
});
