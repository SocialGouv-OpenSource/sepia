import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FR } from "../gui/page/fr.js";
import { said } from "../gui/page/said.js";
import * as contract from "./fixtures/gui-l9a-api.ts";
import { type ElementDouble, Feed, NO_STATE, page } from "./fixtures/gui-page.ts";

/** Until the page has taken every step it takes by itself. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
/** A command as the page sent it, but the name it gave its send (`send`), a new one each time. */
const unnamed = ({ send: _send, ...command }: Record<string, unknown>) => command;
async function until(holds: () => boolean): Promise<void> {
	for (const deadline = Date.now() + 5000; !holds(); await new Promise((resolve) => setTimeout(resolve, 5))) if (Date.now() > deadline) assert.fail("the page never got there");
}
const within = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(within)];
const classed = (root: ElementDouble, name: string) => within(root).filter((element) => element.className.split(" ").includes(name));
const tagged = (root: ElementDouble, tag: string) => within(root).filter((element) => element.localName === tag);
const text = (root: ElementDouble | undefined) => root?.textContent ?? "";
/** The body of a refusal as the server sends it, for the French text the page draws of it: the code the table draws so, without parameters. */
function refusing(text: string): { error: string; params: Record<string, never> } {
	const code = Object.keys(FR).find((key) => key.startsWith("said.") && FR[key] === text)?.slice("said.".length);
	assert.ok(code !== undefined, `no code reads ${text}`);
	return { error: code, params: {} };
}
type Page = Awaited<ReturnType<typeof page>>;
type Answer = { status: number; body: unknown };

/** The snapshot of a thread's stream, with its folder and its title, as the server sends it (`EVENTS_SNAPSHOT_GAINS`). */
function eventsOf(id: string): string {
	const thread = contract.threads.find((each) => each.id === id);
	const group = [...contract.folders.folders, contract.folders.private].find((folder) => folder.id === thread?.folder);
	// « Sans dossier » comes without a label, and a thread without a title with none: the page names both.
	const folder = group === undefined || group.private ? { id: "private", path: "/home/jo/.local/share/sepia/gui-private/AAAAAAAAAAAAAAAAAAAAAA", private: true } : { id: group.id, label: group.label, path: group.path, private: false };
	return `${JSON.stringify({ type: "snapshot", dialogs: [], events: [], state: NO_STATE, permissionCommand: "permissions", exited: false, folder, session: thread?.session ?? null, title: thread?.title ?? null })}\n`;
}

/**
 * A page of a server that keeps the three folders, « Sans dossier », a proposal and the old
 * folders of the contract, the threads of each kind, and their saved sessions; `answer` answers
 * every other route, after it was seen. The test writes to the attention stream (`feed`).
 */
async function panelPage({ folders = contract.folders as unknown, threads = contract.threads as unknown, sessions = contract.sessions as unknown, answer = (): Answer | Promise<Answer> | undefined => undefined }: { folders?: unknown; threads?: unknown; sessions?: unknown; answer?: (url: string, body: Record<string, unknown>) => Answer | Promise<Answer> | undefined } = {}) {
	const feed = new Feed();
	const p = await page("#code", (url, body) => {
		const given = answer(url, body as Record<string, unknown>);
		if (given !== undefined) return given;
		if (url === "/api/key") return { status: 200, body: { key: "k" } };
		if (url === "/api/attention") { feed.push({ type: "snapshot", threads, folders }); return { status: 200, body: feed }; }
		if (url === "/api/folders") return { status: 200, body: folders };
		if (url === "/api/sessions") return { status: 200, body: sessions };
		if (url === "/api/events") return { status: 200, body: eventsOf(String((body as { thread?: unknown }).thread)) };
		if (url === "/api/new") return { status: 200, body: contract.answers.made };
		return { status: 200, body: {} };
	});
	await settled();
	return { p, feed };
}
const bodies = (p: Page, route: string) => p.seen.flatMap((step) => (step.fetch?.url === route ? [JSON.parse(JSON.stringify(step.fetch.body))] : []));
const routes = (p: Page) => p.seen.flatMap((step) => (step.fetch ? [step.fetch.url] : []));
/** A row as it reads: its title, its state in words, and its folder where the list names it. */
const rowText = (row: ElementDouble) => [text(classed(row, "sname")[0]), ...classed(row, "word").map(text), ...classed(row, "fname").map(text)].filter((part) => part !== "").join(" · ");
const heads = (p: Page) => classed(p.element("groups"), "gfold");
const headOf = (p: Page, label: string) => heads(p).find((head) => text(classed(head, "gname")[0]) === label)!;
const groupOf = (p: Page, label: string) => classed(p.element("groups"), "fgroup").find((group) => text(classed(group, "gname")[0]) === label)!;
const buttonNamed = (root: ElementDouble, name: string) => tagged(root, "button").find((button) => text(button) === name || button.getAttribute("title") === name);
/** A key the window hears, as a browser hands it: `stopped` tells whether the page stopped it. */
function key(p: Page, fields: Record<string, unknown>) {
	const event = { key: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, target: undefined as unknown, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...fields };
	p.window("keydown", event);
	return event;
}

describe("the panel of sessions across folders", () => {
	it("draws « À traiter » across folders in its own list and tab stop — questions, then stopped, then ended, each the longest waiting first, each naming its folder — and counts what runs, « voir » filtering it", async () => {
		const { p } = await panelPage();
		const triage = p.element("triage");
		assert.equal(triage.hidden, false);
		const rows = classed(triage, "srow");
		assert.deepEqual(rows.map(rowText), [
			"Cartes par type d’outil · question en attente · sepia",
			"Question rapide sur jq · question en attente · Sans dossier",
			"Migration des clés LiteLLM · arrêté (code 1) · iterion",
			"Contraste des jetons du thème · fini, non vu · sepia",
		]);
		// A list of its own, one tab stop; the current session is marked by its row in its group alone.
		assert.equal(tagged(triage, "ul")[0].getAttribute("role"), "list");
		assert.deepEqual(rows.map((row) => row.getAttribute("tabindex")), ["0", "-1", "-1", "-1"]);
		assert.ok(rows.every((row) => row.getAttribute("aria-current") === null && row.getAttribute("role") === null));
		assert.equal(text(classed(triage, "tri-n")[0]), "4");
		assert.equal(p.element("sheet-mark").textContent, "4");
		const running = classed(triage, "runningline")[0];
		assert.equal(text(running), "2 en cours — sepia, iterion · voir");
		// ↓ in the card moves its own tab stop.
		rows[0].onkeydown!({ key: "ArrowDown", preventDefault() {} });
		assert.deepEqual(classed(p.element("triage"), "srow").map((row) => row.getAttribute("tabindex")), ["-1", "0", "-1", "-1"]);
		running.onclick!();
		await settled();
		assert.equal(p.element("filter-line").hidden, false);
		assert.equal(text(tagged(p.element("filter-line"), "span")[0]), "Filtre : En cours · 2 dossiers sans session de ce filtre");
		// The filter leaves « À traiter » whole.
		assert.equal(classed(p.element("triage"), "srow").length, 4);
		assert.deepEqual(heads(p).map((head) => text(classed(head, "gname")[0])), ["sepia", "iterion"]);
		buttonNamed(p.element("filter-line"), "Effacer")!.onclick!();
		await settled();
		assert.equal(p.element("filter-line").hidden, true);
		// The page opened on the first session of « À traiter » whose question waits; a row of « À traiter » opens its thread.
		assert.deepEqual(bodies(p, "/api/events"), [{ thread: "t1", language: "fr" }]);
		classed(p.element("triage"), "srow")[2].onclick!();
		await until(() => bodies(p, "/api/events").length === 2);
		assert.deepEqual(bodies(p, "/api/events").slice(1), [{ thread: "t3", language: "fr" }]);
		// The bar names the session's folder and its title, and where it works, its path in a run of its own.
		await until(() => p.element("heading").textContent === "iterion › Migration des clés LiteLLM");
		assert.equal(p.element("where").textContent, "Travaille dans ~/lab/ai/iterion");
		assert.equal(classed(p.element("where"), "path")[0].className, "path literal");
		// A thread of « Sans dossier »: the server sends its folder without a label, which the page names.
		classed(p.element("triage"), "srow")[1].onclick!();
		await until(() => bodies(p, "/api/events").length === 3);
		assert.deepEqual(bodies(p, "/api/events")[2], { thread: "t2", language: "fr" });
		await until(() => p.element("heading").textContent === "Sans dossier › Question rapide sur jq");
		assert.equal(p.element("where").textContent, "Travaille dans un dossier privé");
	});
	it("draws the folders in their order, pinned ones first and « Sans dossier » last, « Épinglées » apart, a folded group's summary, a path where it helps, and what a group did not read", async () => {
		const { p } = await panelPage();
		assert.deepEqual(heads(p).map((head) => [text(classed(head, "gname")[0]), head.getAttribute("aria-expanded"), head.getAttribute("role"), head.getAttribute("aria-level")]), [
			["sepia", "true", "treeitem", "1"], ["iterion", "false", "treeitem", "1"], ["Notes", "true", "treeitem", "1"], ["Sans dossier", "true", "treeitem", "1"],
		]);
		assert.ok(text(headOf(p, "sepia")).includes("épinglé"), "the pin is said in words");
		// The path where the label does not say it, in a run of its own, left to right.
		const path = classed(groupOf(p, "sepia"), "path")[0];
		assert.deepEqual([text(path), path.className], ["~/lab/ai/pi-claw", "path literal"]);
		assert.deepEqual(classed(groupOf(p, "Notes"), "path").map(text), ["~/notes"]);
		assert.equal(text(classed(groupOf(p, "Sans dossier"), "gpath")[0]), "un dossier privé par session");
		// « Épinglées » holds the pinned session, naming its folder.
		assert.deepEqual(classed(p.element("pinned"), "srow").map(rowText), ["Revue du moteur de workflow · iterion"]);
		// A folded group says what matters in it, sign and word.
		assert.deepEqual(classed(groupOf(p, "iterion"), "fs").map(text), ["1 arrêtée", "1 en cours"]);
		assert.equal(classed(groupOf(p, "iterion"), "srow").length, 0);
		// A group's live rows, then its saved ones; « Afficher N de plus »; a group past the budget says so.
		assert.deepEqual(classed(groupOf(p, "sepia"), "srow").map(rowText), ["Cartes par type d’outil · question en attente", "Contraste des jetons du thème · fini, non vu", "Relecture de la vague L9 · en cours", "Paquet Debian et lanceur", "Passation du renommage"]);
		assert.equal(text(classed(groupOf(p, "sepia"), "more")[0]), "Afficher 12 de plus");
		assert.match(text(classed(groupOf(p, "Notes"), "gnote")[0]), /^Ce dossier n’a pas été lu cette fois/);
		assert.equal(text(classed(p.element("groups"), "fgroup").at(-1)), text(groupOf(p, "Sans dossier")));
		// The current session's row alone carries aria-current, in its group.
		classed(groupOf(p, "sepia"), "srow")[0].onclick!();
		await until(() => classed(p.element("groups"), "srow").some((row) => row.getAttribute("aria-current") === "true"));
		assert.deepEqual(classed(p.element("groups"), "srow").filter((row) => row.getAttribute("aria-current") === "true").map(rowText), ["Cartes par type d’outil · question en attente"]);
		// In « À traiter » the current session is marked by its ground alone: its group's row is the one current for a screen reader.
		assert.ok(classed(p.element("triage"), "srow")[0].className.includes("current"));
		assert.equal(classed(p.element("triage"), "srow")[0].getAttribute("aria-current"), null);
		// « Afficher 12 de plus » asks that folder alone.
		classed(groupOf(p, "sepia"), "more")[0].onclick!();
		await until(() => bodies(p, "/api/sessions").some((body) => body.folder !== undefined));
		assert.deepEqual(bodies(p, "/api/sessions").at(-1), { folder: "f_AAAAAAAAAAAAAAAAAAAAAA", limit: 14 });
	});
	it("draws a folder's label and a title as text, every character that acts on a screen spelled out, and a label that does not show as itself in no notification", async () => {
		const hostile = "<img src=x onerror=alert(1)>‮\u0007";
		const folders = { ...contract.folders, folders: [{ ...contract.folders.folders[0], name: hostile, label: hostile }] };
		const { p } = await panelPage({ folders, sessions: { ...contract.sessions, groups: [{ ...contract.sessions.groups[0], sessions: [{ ...contract.sessions.groups[0].sessions[0], title: hostile }] }] } });
		const names = classed(p.element("groups"), "gname").map(text);
		assert.ok(names.includes("<img src=x onerror=alert(1)>\\u202e\\x07"), JSON.stringify(names));
		assert.ok(classed(p.element("groups"), "sname").map(text).includes("<img src=x onerror=alert(1)>\\u202e\\x07"));
		assert.ok(!p.made.includes("img"));
	});
	it("asks the server to rename, pin, fold and forget a folder from its « … », draws what it answers, and says its refusal", async () => {
		let refusal: string | undefined;
		const { p, feed } = await panelPage({ answer: (url, body) => {
			if (url === "/api/folders/change") return { status: 200, body: { folder: { ...contract.folders.folders[1], ...body, label: typeof body.name === "string" ? body.name : contract.folders.folders[1].label } } };
			if (url === "/api/folders/forget" && refusal) return { status: 409, body: refusing(refusal) };
			return undefined;
		} });
		const menuOf = async (label: string) => { buttonNamed(groupOf(p, label), `Actions du dossier ${label}`)!.onclick!(); await settled(); return classed(groupOf(p, label), "menu")[0]; };
		assert.deepEqual(tagged(await menuOf("iterion"), "button").map(text), ["Renommer…", "Épingler", "Déplier", "Retirer de la liste"]);
		// « Sans dossier » is neither renamed nor forgotten.
		assert.deepEqual(tagged(await menuOf("Sans dossier"), "button").map(text), ["Épingler", "Replier"]);
		buttonNamed(await menuOf("iterion"), "Renommer…")!.onclick!();
		await settled();
		const field = tagged(groupOf(p, "iterion"), "input")[0];
		assert.equal(field.value, "iterion");
		field.value = "  Iterion  ";
		field.onkeydown!({ key: "Enter", preventDefault() {}, stopPropagation() {} });
		await until(() => bodies(p, "/api/folders/change").length === 1);
		assert.deepEqual(bodies(p, "/api/folders/change"), [{ id: "f_BBBBBBBBBBBBBBBBBBBBBB", name: "Iterion" }]);
		await until(() => groupOf(p, "Iterion") !== undefined);
		// The chevron folds or unfolds; the server keeps it.
		headOf(p, "Iterion").onclick!();
		await until(() => bodies(p, "/api/folders/change").length === 2);
		assert.deepEqual(bodies(p, "/api/folders/change")[1], { id: "f_BBBBBBBBBBBBBBBBBBBBBB", folded: false });
		buttonNamed(await menuOf("sepia"), "Désépingler")!.onclick!();
		await until(() => bodies(p, "/api/folders/change").length === 3);
		assert.deepEqual(bodies(p, "/api/folders/change")[2], { id: "f_AAAAAAAAAAAAAAAAAAAAAA", pinned: false });
		// Another page renamed a folder: the stream's record draws it here too.
		feed.push({ type: "folders", folders: { ...contract.folders, folders: [contract.folders.folders[0], { ...contract.folders.folders[2], name: "Carnet", label: "Carnet" }] } });
		await until(() => groupOf(p, "Carnet") !== undefined);
		// The threads of a folder the record no longer names keep a group of their own: nothing is lost.
		assert.deepEqual(heads(p).map((head) => text(classed(head, "gname")[0])), ["sepia", "Carnet", "Dossier inconnu", "Sans dossier"]);
		refusal = "Une session de ce dossier est ouverte : terminez-la avant de retirer le dossier.";
		buttonNamed(await menuOf("Carnet"), "Retirer de la liste")!.onclick!();
		await until(() => p.element("error").textContent === refusal);
		assert.deepEqual(bodies(p, "/api/folders/forget"), [{ id: "f_CCCCCCCCCCCCCCCCCCCCCC" }]);
	});
	it("keeps one tab stop over the tree: ↓ ↑ Home End move it, → and ← unfold and fold a head, ← on a row goes to its head", async () => {
		const { p } = await panelPage({ answer: (url, body) => (url === "/api/folders/change" ? { status: 200, body: { folder: { ...contract.folders.folders[0], ...body } } } : undefined) });
		const items = () => [...classed(p.element("pinned"), "srow"), ...within(p.element("groups")).filter((element) => element.getAttribute("role") === "treeitem")];
		const stops = () => items().filter((item) => item.getAttribute("tabindex") === "0");
		assert.equal(stops().length, 1);
		assert.equal(items().filter((item) => item.getAttribute("tabindex") !== "0").every((item) => item.getAttribute("tabindex") === "-1"), true);
		// The tab stop is on the row of the thread the page opened on.
		const first = stops()[0];
		const at = items().indexOf(first);
		first.onkeydown!({ key: "ArrowDown", preventDefault() {} });
		assert.ok(p.focusedElements.at(-1) === items()[at + 1], "the focus is on the next item");
		assert.ok(stops()[0] === items()[at + 1], "the tab stop moved");
		items()[at + 1].onkeydown!({ key: "Home", preventDefault() {} });
		items()[0].onkeydown!({ key: "ArrowDown", preventDefault() {} });
		assert.ok(p.focusedElements.at(-1) === items()[1], "the focus is on items()[1]");
		items()[1].onkeydown!({ key: "End", preventDefault() {} });
		assert.ok(p.focusedElements.at(-1) === items().at(-1), "the focus is on items().at(-1)");
		items().at(-1)!.onkeydown!({ key: "Home", preventDefault() {} });
		assert.ok(p.focusedElements.at(-1) === items()[0], "the focus is on items()[0]");
		// ← on a row of sepia goes to its head; ← on the head folds it.
		const row = classed(groupOf(p, "sepia"), "srow")[0];
		row.onkeydown!({ key: "ArrowLeft", preventDefault() {} });
		assert.ok(p.focusedElements.at(-1) === headOf(p, "sepia"), "the focus is on headOf(p, 'sepia')");
		headOf(p, "sepia").onkeydown!({ key: "ArrowLeft", preventDefault() {} });
		await until(() => bodies(p, "/api/folders/change").length === 1);
		assert.deepEqual(bodies(p, "/api/folders/change"), [{ id: "f_AAAAAAAAAAAAAAAAAAAAAA", folded: true }]);
		// The focus comes back to the head the drawing replaced.
		await settled();
		assert.ok(p.focusedElements.at(-1) === headOf(p, "sepia"), "the focus is on headOf(p, 'sepia')");
	});
	it("hears its keys first: Alt+N a draft, Ctrl+K the search, Alt+Maj+↓ and ↑ round « À traiter », F2 and Maj+F10 only on an item of the tree, Échap closing without interrupting", async () => {
		const { p } = await panelPage();
		// The page opened on the first of « À traiter », whose question waits; Alt+Maj+↓ opens the next, then the one after, and Alt+Maj+↑ the one before.
		await until(() => bodies(p, "/api/events").length === 1);
		const down = key(p, { key: "ArrowDown", altKey: true, shiftKey: true });
		assert.deepEqual([down.prevented, down.stopped], [true, true]);
		await until(() => bodies(p, "/api/events").length === 2);
		key(p, { key: "ArrowDown", altKey: true, shiftKey: true });
		await until(() => bodies(p, "/api/events").length === 3);
		key(p, { key: "ArrowUp", altKey: true, shiftKey: true });
		await until(() => bodies(p, "/api/events").length === 4);
		assert.deepEqual(bodies(p, "/api/events").map((body) => body.thread), ["t1", "t2", "t3", "t2"]);
		// Ctrl+K gives the search the focus.
		key(p, { key: "k", ctrlKey: true });
		await settled();
		assert.ok(p.focusedElements.at(-1) === p.element("search"), "the focus is on p.element('search')");
		// F2 on an item of the tree renames it; on anything else, it is not the panel's.
		const elsewhere = key(p, { key: "F2", target: p.element("message") });
		assert.equal(elsewhere.stopped, false);
		key(p, { key: "F2", target: headOf(p, "iterion") });
		await settled();
		assert.equal(tagged(groupOf(p, "iterion"), "input").length, 1);
		key(p, { key: "Escape", target: tagged(groupOf(p, "iterion"), "input")[0] });
		await settled();
		assert.equal(tagged(groupOf(p, "iterion"), "input").length, 0);
		key(p, { key: "F10", shiftKey: true, target: headOf(p, "Notes") });
		await settled();
		assert.deepEqual(tagged(classed(groupOf(p, "Notes"), "menu")[0], "button").map(text), ["Renommer…", "Épingler", "Replier", "Retirer de la liste"]);
		const menuKey = key(p, { key: "ContextMenu", target: classed(groupOf(p, "sepia"), "srow")[0] });
		assert.equal(menuKey.stopped, true);
		await settled();
		// Échap closes the menu and interrupts nothing; a key that is not the panel's goes on.
		assert.equal(key(p, { key: "Escape", target: headOf(p, "Notes") }).stopped, true);
		await settled();
		assert.equal(classed(p.element("groups"), "menu").length, 0);
		assert.equal(key(p, { key: "Escape", target: p.element("message") }).stopped, false);
		// A menu open, Échap in the composer is still the composer's: it interrupts the run there.
		key(p, { key: "F10", shiftKey: true, target: headOf(p, "Notes") });
		await settled();
		assert.equal(key(p, { key: "Escape", target: p.element("message") }).stopped, false);
		// Ctrl+O is the browser's while no draft is open.
		assert.equal(key(p, { key: "o", ctrlKey: true }).stopped, false);
		assert.equal(key(p, { key: "a", target: headOf(p, "Notes") }).stopped, false);
		assert.deepEqual(bodies(p, "/api/command"), []);
		// Alt+N opens a draft.
		key(p, { key: "n", altKey: true });
		await settled();
		assert.equal(p.element("folder-control").hidden, false);
	});
	it("is ready once it knows the folders, from their route or from the attention stream: until then it is not « prêt », « Nouvelle session » stays off and Alt+N opens no draft, then a draft starts in the folder used last", async () => {
		const READY = "Serveur local prêt · ouvrez une session, ou commencez-en une.";
		const notReady = async (p: Page) => {
			assert.notEqual(p.element("connection").textContent, READY);
			assert.equal(p.element("new").disabled, true);
			// Alt+N, and the rail's « + », open no draft in a folder the page cannot know yet.
			assert.equal(key(p, { key: "n", altKey: true }).stopped, true);
			p.element("rail-new").onclick!();
			await settled();
			assert.deepEqual([p.element("folder-control").hidden, p.element("folder-chosen").textContent], [true, ""]);
			assert.ok(!classed(p.element("groups"), "sname").map(text).includes("Nouvelle session — brouillon, pas encore envoyée"), "no draft's row");
		};
		const ready = async (p: Page) => {
			// Ready, the page opens on the session whose question waits.
			await until(() => p.element("new").disabled === false && p.element("heading").textContent !== "");
			assert.equal(p.element("new").disabled, false);
			key(p, { key: "n", altKey: true });
			await settled();
			assert.deepEqual([p.element("folder-control").hidden, p.element("folder-chosen").textContent, p.element("where").textContent], [false, "sepia", "Travaillera dans ~/lab/ai/pi-claw"]);
		};
		// The folders' route answers first; the attention stream says nothing yet.
		{
			let route!: () => void;
			const answered = new Promise<void>((resolve) => { route = resolve; });
			const { p } = await panelPage({ answer: (url) => (url === "/api/folders" ? answered.then(() => ({ status: 200, body: contract.folders })) : url === "/api/attention" ? { status: 200, body: new Feed() } : undefined) });
			await notReady(p);
			route();
			await ready(p);
		}
		// The attention stream's snapshot brings them first; the folders' route never answers.
		{
			const stream = new Feed();
			const { p } = await panelPage({ answer: (url) => (url === "/api/folders" ? new Promise<never>(() => {}) : url === "/api/attention" ? { status: 200, body: stream } : undefined) });
			await notReady(p);
			stream.push({ type: "snapshot", threads: [], folders: contract.folders });
			await ready(p);
		}
	});
	it("opens a draft in the folder of the session on screen, makes nothing before its first send, then starts its thread there and sends the prompt", async () => {
		const { p } = await panelPage();
		// The thread on screen is in sepia: a draft starts there.
		classed(groupOf(p, "sepia"), "srow")[0].onclick!();
		await until(() => p.element("message").disabled === false && p.element("heading").textContent !== "" && classed(groupOf(p, "sepia"), "srow")[0].getAttribute("aria-current") === "true");
		const before = routes(p).length;
		p.element("new").onclick!();
		await settled();
		assert.deepEqual(routes(p).slice(before), [], "nothing is asked of the server before the first send");
		assert.equal(p.element("folder-control").hidden, false);
		assert.equal(p.element("folder-chosen").textContent, "sepia");
		assert.equal(p.element("heading").textContent, "sepia › Nouvelle session");
		assert.equal(p.element("where").textContent, "Travaillera dans ~/lab/ai/pi-claw");
		assert.deepEqual([p.element("message").disabled, p.element("send").disabled, p.element("abort").disabled, p.element("end").disabled], [false, false, true, true]);
		// The draft's row stands on top of its group, current.
		const draftRow = classed(groupOf(p, "sepia"), "srow")[0];
		assert.deepEqual([text(classed(draftRow, "sname")[0]), draftRow.getAttribute("aria-current")], ["Nouvelle session — brouillon, pas encore envoyée", "true"]);
		// Échap in the composer of a draft interrupts nothing.
		p.element("message").onkeydown!({ key: "Escape", preventDefault() {}, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });
		await settled();
		assert.deepEqual(bodies(p, "/api/command"), []);
		p.element("message").value = "Bonjour";
		p.element("composer").onsubmit!({ preventDefault() {} });
		await until(() => bodies(p, "/api/command").length === 1);
		assert.deepEqual(bodies(p, "/api/new"), [{ folder: "f_AAAAAAAAAAAAAAAAAAAAAA", language: "fr" }]);
		assert.deepEqual(bodies(p, "/api/command").map(unnamed), [{ thread: "t7", command: { type: "prompt", message: "Bonjour" } }]);
		assert.equal(bodies(p, "/api/events").at(-1)!.thread, "t7");
		assert.equal(p.element("folder-control").hidden, true);
		await until(() => p.element("message").value === "");
	});
	it("chooses the draft's folder in the popover: a typed path checked by the server, its refusal said, the home folder once confirmed, « Sans dossier », and Échap closes it without interrupting", async () => {
		const checks: Record<string, Answer> = {
			"/nulle/part": { status: 404, body: { error: "folder.missing", params: {} } },
			"~/lab/ai/docs": { status: 200, body: contract.answers.checked },
			"~": { status: 200, body: contract.answers.checkedHome },
		};
		const { p } = await panelPage({ answer: (url, body) => (url === "/api/folders/check" ? checks[String(body.path)] : undefined) });
		p.element("new").onclick!();
		await settled();
		// No thread on screen: the folder used last.
		assert.equal(p.element("folder-chosen").textContent, "sepia");
		p.element("folder-control").onclick!();
		await settled();
		assert.equal(p.element("error").textContent, "");
		const popover = p.element("folder-popover");
		assert.equal(popover.hidden, false);
		assert.equal(p.element("folder-control").getAttribute("aria-expanded"), "true");
		assert.deepEqual(classed(popover, "fp-name").map(text), ["sepia", "iterion", "Notes", "Choisir un dossier…", "Sans dossier — un dossier privé, créé pour cette session"]);
		assert.equal(text(classed(popover, "fp-foot")[0]), "Une session reste dans le dossier où elle commence : pi la reprend toujours là.");
		const field = () => tagged(p.element("folder-popover"), "input")[0];
		assert.ok(p.focusedElements.at(-1) === field(), "the focus is on field()");
		// Échap closes it and interrupts nothing.
		const escape = key(p, { key: "Escape", target: field() });
		await settled();
		assert.deepEqual([escape.stopped, p.element("folder-popover").hidden, bodies(p, "/api/command")], [true, true, []]);
		key(p, { key: "o", ctrlKey: true });
		await settled();
		assert.equal(p.element("folder-popover").hidden, false);
		const type = async (value: string) => { field().value = value; field().oninput!(); field().onkeydown!({ key: "Enter", preventDefault() {} }); await settled(); };
		await type("/nulle/part");
		assert.equal(text(classed(p.element("folder-popover"), "fp-error")[0]), "Ce chemin n’existe pas.");
		await type("~");
		assert.equal(text(classed(classed(p.element("folder-popover"), "fp-confirm")[0], "fp-confirm")[0].children[0]), said(contract.answers.checkedHome.confirm));
		buttonNamed(p.element("folder-popover"), "Oui, commencer ici")!.onclick!();
		await settled();
		assert.equal(p.element("folder-chosen").textContent, "jo");
		assert.equal(p.element("where").textContent, "Travaillera dans ~");
		p.element("folder-control").onclick!();
		await settled();
		await type("~/lab/ai/docs");
		assert.deepEqual(bodies(p, "/api/folders/check"), [{ path: "/nulle/part" }, { path: "~" }, { path: "~/lab/ai/docs" }]);
		assert.equal(p.element("folder-chosen").textContent, "docs");
		// A typed folder that is no group yet has a group of its own for the draft.
		assert.equal(text(classed(p.element("groups"), "gname")[0]), "docs");
		p.element("folder-control").onclick!();
		await settled();
		classed(p.element("folder-popover"), "fp-row").at(-1)!.onclick!();
		await settled();
		assert.equal(p.element("where").textContent, "Travaillera dans un dossier privé, créé à l’envoi");
		assert.equal(text(classed(groupOf(p, "Sans dossier"), "sname")[0]), "Nouvelle session — brouillon, pas encore envoyée");
		p.element("message").value = "Une question";
		p.element("composer").onsubmit!({ preventDefault() {} });
		await until(() => bodies(p, "/api/new").length === 1);
		assert.deepEqual(bodies(p, "/api/new"), [{ private: true, language: "fr" }]);
		// The home folder, confirmed, is sent as such.
		const { p: q } = await panelPage({ answer: (url, body) => (url === "/api/folders/check" ? checks[String(body.path)] : undefined) });
		q.element("new").onclick!();
		q.element("folder-control").onclick!();
		await settled();
		const qfield = tagged(q.element("folder-popover"), "input")[0];
		qfield.value = "~"; qfield.oninput!(); qfield.onkeydown!({ key: "Enter", preventDefault() {} });
		await settled();
		buttonNamed(q.element("folder-popover"), "Oui, commencer ici")!.onclick!();
		q.element("message").value = "go";
		q.element("composer").onsubmit!({ preventDefault() {} });
		await until(() => bodies(q, "/api/new").length === 1);
		assert.deepEqual(bodies(q, "/api/new"), [{ path: "/home/jo", confirmed: true, language: "fr" }]);
	});
	it("takes no answer of a typed path once another folder was chosen meanwhile", async () => {
		let release!: () => void;
		const late = new Promise<void>((resolve) => { release = resolve; });
		const { p } = await panelPage({ answer: (url) => (url === "/api/folders/check" ? late.then(() => ({ status: 200, body: contract.answers.checked })) as unknown as Answer : undefined) });
		p.element("new").onclick!();
		await settled();
		p.element("folder-control").onclick!();
		await settled();
		const field = tagged(p.element("folder-popover"), "input")[0];
		field.value = "~/lab/ai/docs"; field.oninput!(); field.onkeydown!({ key: "Enter", preventDefault() {} });
		await until(() => bodies(p, "/api/folders/check").length === 1);
		classed(p.element("folder-popover"), "fp-row").at(-1)!.onclick!();
		await settled();
		assert.equal(p.element("folder-chosen").textContent, "Sans dossier");
		release();
		await settled();
		assert.equal(p.element("folder-chosen").textContent, "Sans dossier");
	});
	it("deletes a session « Sans dossier » only, once its confirmation said what goes, and says the server's refusal", async () => {
		let refusal: string | undefined;
		const { p } = await panelPage({ answer: (url) => {
			if (url === "/api/sessions/measure") return { status: 200, body: contract.answers.measured };
			if (url === "/api/sessions/delete") return refusal ? { status: 409, body: refusing(refusal) } : { status: 200, body: contract.answers.deleted };
			return undefined;
		} });
		// An added folder's session has no « Supprimer… ».
		const actions = async (label: string, title: string) => { tagged(itemOf(label, title), "button")[1].onclick!(); await settled(); return tagged(classed(itemOf(label, title), "menu")[0], "button").map(text); };
		const itemOf = (label: string, title: string) => classed(groupOf(p, label), "srowi").find((item) => text(classed(item, "sname")[0]) === title)!;
		assert.deepEqual(await actions("sepia", "Paquet Debian et lanceur"), ["Ouvrir", "Épingler", "Renommer…"]);
		assert.deepEqual(await actions("Sans dossier", "Une question sur jq"), ["Ouvrir", "Épingler", "Renommer…", "Supprimer…"]);
		buttonNamed(itemOf("Sans dossier", "Une question sur jq"), "Supprimer…")!.onclick!();
		await until(() => classed(p.element("groups"), "confirm").length === 1 && tagged(classed(p.element("groups"), "confirm")[0], "button").length === 2);
		const confirm = classed(p.element("groups"), "confirm")[0];
		assert.equal(confirm.getAttribute("role"), "alertdialog");
		assert.equal(text(tagged(confirm, "p")[0]), "Supprimer cette session et son dossier privé ? Les fichiers que l’agent y a écrits (3 fichiers, 18 Kio) partent avec. Cette action ne s’annule pas.");
		assert.deepEqual(tagged(confirm, "button").map(text), ["Supprimer", "Garder"]);
		assert.deepEqual(bodies(p, "/api/sessions/measure"), [{ handle: "h4" }]);
		assert.deepEqual(bodies(p, "/api/sessions/delete"), [], "nothing is deleted before the confirmation");
		// « Garder » leaves it.
		buttonNamed(confirm, "Garder")!.onclick!();
		await settled();
		assert.equal(classed(p.element("groups"), "confirm").length, 0);
		// A refusal is said as the server says it, in the confirmation.
		refusal = "Cette session est ouverte dans un fil : terminez-le avant de la supprimer.";
		buttonNamed(itemOf("Sans dossier", "Une question sur jq"), "Actions de la session")!.onclick!();
		await settled();
		buttonNamed(itemOf("Sans dossier", "Une question sur jq"), "Supprimer…")!.onclick!();
		await until(() => tagged(classed(p.element("groups"), "confirm")[0] ?? p.element("groups"), "button").some((button) => text(button) === "Supprimer"));
		buttonNamed(classed(p.element("groups"), "confirm")[0], "Supprimer")!.onclick!();
		await until(() => text(classed(p.element("groups"), "said")[0]) === refusal);
		// What it takes away is measured again under the refusal, before « Supprimer » sends anything.
		await until(() => bodies(p, "/api/sessions/measure").length === 3 && tagged(classed(p.element("groups"), "confirm")[0], "p").length === 2);
		refusal = undefined;
		const listed = bodies(p, "/api/sessions").length;
		buttonNamed(classed(p.element("groups"), "confirm")[0], "Supprimer")!.onclick!();
		await until(() => bodies(p, "/api/sessions").length > listed);
		assert.deepEqual(bodies(p, "/api/sessions/delete"), [{ handle: "h4", kept: false }, { handle: "h4", kept: false }]);
		assert.equal(classed(p.element("groups"), "confirm").length, 0);
		// What went is said once it went.
		await until(() => text(p.element("notice")) === "Session supprimée, avec son dossier privé (3 fichiers, 18 Kio).");
		assert.equal(p.element("notice").hidden, false);
	});
	it("deletes nothing its confirmation did not say: a private folder said kept that would go is refused, measured again, and the new confirmation drawn under the refusal", async () => {
		const changed = "Ce que cette suppression emporte a changé depuis sa confirmation (son dossier privé reste, ou part avec elle) : rien n’a été supprimé.";
		let measures = 0;
		const { p } = await panelPage({ answer: (url, body) => {
			// The first measure says the folder stays; meanwhile the other session that named it is deleted.
			if (url === "/api/sessions/measure") return { status: 200, body: measures++ === 0 ? contract.answers.measuredKept : contract.answers.measured };
			if (url === "/api/sessions/delete") return (body as { kept: boolean }).kept ? { status: 409, body: refusing(changed) } : { status: 200, body: contract.answers.deleted };
			return undefined;
		} });
		const itemOf = () => classed(groupOf(p, "Sans dossier"), "srowi").find((item) => text(classed(item, "sname")[0]) === "Une question sur jq")!;
		buttonNamed(itemOf(), "Actions de la session")!.onclick!();
		await settled();
		buttonNamed(itemOf(), "Supprimer…")!.onclick!();
		await until(() => tagged(classed(p.element("groups"), "confirm")[0] ?? p.element("groups"), "button").length === 2);
		assert.equal(text(tagged(classed(p.element("groups"), "confirm")[0], "p")[0]), "Supprimer cette session ? Son dossier privé reste : un fil ou une autre session y travaille. Cette action ne s’annule pas.");
		buttonNamed(classed(p.element("groups"), "confirm")[0], "Supprimer")!.onclick!();
		await until(() => bodies(p, "/api/sessions/measure").length === 2 && tagged(classed(p.element("groups"), "confirm")[0], "p").length === 2);
		const confirm = classed(p.element("groups"), "confirm")[0];
		assert.deepEqual(tagged(confirm, "p").map(text), ["Supprimer cette session et son dossier privé ? Les fichiers que l’agent y a écrits (3 fichiers, 18 Kio) partent avec. Cette action ne s’annule pas.", changed]);
		assert.doesNotMatch(text(p.element("notice")), /Session supprimée/, "nothing is said deleted");
		buttonNamed(confirm, "Supprimer")!.onclick!();
		await until(() => text(p.element("notice")) === "Session supprimée, avec son dossier privé (3 fichiers, 18 Kio).");
		assert.deepEqual(bodies(p, "/api/sessions/delete"), [{ handle: "h4", kept: true }, { handle: "h4", kept: false }]);
	});
	it("says, when a session's private folder stays because a thread or another session works in it, that the session alone goes", async () => {
		const { p } = await panelPage({ answer: (url) => {
			if (url === "/api/sessions/measure") return { status: 200, body: contract.answers.measuredKept };
			if (url === "/api/sessions/delete") return { status: 200, body: { files: 0, bytes: 0, kept: true } };
			return undefined;
		} });
		const itemOf = () => classed(groupOf(p, "Sans dossier"), "srowi").find((item) => text(classed(item, "sname")[0]) === "Une question sur jq")!;
		buttonNamed(itemOf(), "Actions de la session")!.onclick!();
		await settled();
		buttonNamed(itemOf(), "Supprimer…")!.onclick!();
		await until(() => tagged(classed(p.element("groups"), "confirm")[0] ?? p.element("groups"), "button").length === 2);
		assert.equal(text(tagged(classed(p.element("groups"), "confirm")[0], "p")[0]), "Supprimer cette session ? Son dossier privé reste : un fil ou une autre session y travaille. Cette action ne s’annule pas.");
		buttonNamed(classed(p.element("groups"), "confirm")[0], "Supprimer")!.onclick!();
		await until(() => text(p.element("notice")) === "Session supprimée. Son dossier privé reste : un fil ou une autre session y travaille.");
	});
	it("draws the folders a program proposes and the old folders found, each added on a click alone, and the first run", async () => {
		const { p } = await panelPage({ answer: (url) => (url === "/api/folders/migration" ? { status: 200, body: { ...contract.folders, migration: null } } : undefined) });
		const proposal = p.element("proposals");
		assert.equal(text(tagged(proposal, "p")[0]), "Un programme de votre compte (le raccourci, ou un autre) propose le dossier ~/lab/ai/docs —");
		assert.equal(classed(proposal, "path")[0].className, "path literal");
		buttonNamed(proposal, "Ajouter")!.onclick!();
		await until(() => bodies(p, "/api/folders/proposal").length === 1);
		assert.deepEqual(bodies(p, "/api/folders/proposal"), [{ id: "p_DDDDDDDDDDDDDDDDDDDDDD", accept: true }]);
		const migration = p.element("migration");
		assert.equal(text(tagged(migration, "h2")[0]), "Des sessions d’anciens dossiers ont été retrouvées");
		assert.equal(text(tagged(migration, "li")[0]), "~/lab/old · 4 sessionsAjouter");
		buttonNamed(migration, "Tout ajouter")!.onclick!();
		await until(() => p.element("migration").hidden);
		assert.deepEqual(bodies(p, "/api/folders/migration"), [{ all: true }]);
		// The first run: no folder, no proposal, no session.
		const empty = { ...contract.folders, folders: [], proposals: [], migration: null, private: { ...contract.folders.private, lastActivity: null, lastUsed: null } };
		const { p: first } = await panelPage({ folders: empty, threads: [], sessions: { groups: [], skipped: [], searched: null } });
		assert.equal(first.element("firstrun").hidden, false);
		assert.equal(text(tagged(first.element("firstrun"), "p")[0]), "Pas encore de session.");
		assert.equal(first.element("triage").hidden, true);
		// A draft of the first run marks its folder control, so that it is seen before the first send.
		first.element("new").onclick!();
		await settled();
		assert.deepEqual([first.element("folder-control").hidden, first.element("folder-control").getAttribute("class")], [false, "fbtn first"]);
	});
	it("lists every session under the day it last changed in the chronological view, each naming its folder", async () => {
		const { p } = await panelPage();
		p.element("view-chrono").onclick!();
		await settled();
		assert.deepEqual([p.element("view-folders").getAttribute("aria-pressed"), p.element("view-chrono").getAttribute("aria-pressed")], ["false", "true"]);
		assert.ok(classed(p.element("groups"), "day").length > 0);
		// Each day's head says its words, never its id; its list is named the same.
		for (const day of classed(p.element("groups"), "day")) assert.ok(["Aujourd’hui", "Hier", "Cette semaine", "Plus tôt"].includes(text(day)), text(day));
		assert.ok(classed(p.element("groups"), "srow").every((row) => classed(row, "fname").length === 1));
		assert.equal(classed(p.element("groups"), "fgroup").length, 0);
	});
});

describe("the panel and the composer, held to what the user did last", () => {
	/** A request the test lets go when it says so: what the page does meanwhile is what is held. */
	function held<T>(value: T) {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		return { answer: gate.then(() => value) as unknown as Answer, release };
	}
	const waited = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
	const enter = (p: Page) => p.element("message").onkeydown!({ key: "Enter", preventDefault() {}, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false });
	it("makes one thread of a draft however often it is sent while its thread is made, and sends a thread's text once while pi has not taken it", async () => {
		const made = held({ status: 200, body: contract.answers.made });
		const prompt = held({ status: 200, body: {} });
		let commands = 0;
		const { p } = await panelPage({ answer: (url) => (url === "/api/new" ? made.answer : url === "/api/command" && commands++ === 0 ? prompt.answer : undefined) });
		p.element("new").onclick!();
		await settled();
		p.element("message").value = "Commit et pousse la branche";
		enter(p);
		await until(() => bodies(p, "/api/new").length === 1);
		// The composer says it, under its field: the line under the bar says the connection.
		assert.equal(p.element("send-state").textContent, "La session se crée : le message part dès qu’elle existe.");
		// Enter again, « Envoyer » and « Mettre en file » while the thread is made: no second thread.
		enter(p);
		await settled();
		assert.equal(p.element("error").textContent, "La session se crée : le message part dès qu’elle existe.");
		p.element("composer").onsubmit!({ preventDefault() {} });
		p.element("queue-send").onclick!();
		await settled();
		made.release();
		// The thread made holds the draft's text until pi took it: Enter there sends nothing more.
		await until(() => bodies(p, "/api/events").at(-1)?.thread === "t7" && bodies(p, "/api/command").length === 1);
		enter(p);
		await settled();
		assert.equal(p.element("error").textContent, "Un envoi est en cours dans ce fil : attendez qu’il soit parti.");
		prompt.release();
		await until(() => p.element("message").value === "");
		assert.deepEqual(bodies(p, "/api/new"), [{ folder: "f_AAAAAAAAAAAAAAAAAAAAAA", language: "fr" }]);
		assert.deepEqual(bodies(p, "/api/command").map(unnamed), [{ thread: "t7", command: { type: "prompt", message: "Commit et pousse la branche" } }]);
		// Once taken, a send goes again.
		p.element("message").value = "Et la suite";
		enter(p);
		await until(() => bodies(p, "/api/command").length === 2);
	});
	it("sends a thread's text once while pi has not taken it, whichever way it is sent", async () => {
		const prompt = held({ status: 200, body: {} });
		const { p } = await panelPage({ answer: (url) => (url === "/api/command" ? prompt.answer : undefined) });
		classed(groupOf(p, "sepia"), "srow")[0].onclick!();
		await until(() => p.element("message").disabled === false && p.element("heading").textContent !== "" && classed(groupOf(p, "sepia"), "srow")[0].getAttribute("aria-current") === "true");
		p.element("message").value = "Relance la suite";
		enter(p);
		await until(() => bodies(p, "/api/command").length === 1);
		// The thread's records give its controls back while the send is under way: the send still waits.
		p.element("send").disabled = false;
		enter(p);
		p.element("queue-send").onclick!();
		await settled();
		assert.equal(bodies(p, "/api/command").length, 1);
		assert.equal(p.element("error").textContent, "Un envoi est en cours dans ce fil : attendez qu’il soit parti.");
		prompt.release();
		await until(() => p.element("message").value === "");
	});
	it("starts a draft in the folder it was given, which the page may know nothing of yet, never in another", async () => {
		// The « + » of a group the folders record does not name yet.
		const threads = [{ ...contract.threads[4], id: "t50", folder: "f_ZZZZZZZZZZZZZZZZZZZZZZ", title: "Un fil d’un dossier qui vient d’être ajouté" }];
		const { p } = await panelPage({ threads });
		tagged(groupOf(p, "Dossier inconnu"), "button").find((button) => button.getAttribute("title") === "Nouvelle session dans Dossier inconnu")!.onclick!();
		await settled();
		assert.deepEqual([p.element("folder-chosen").textContent, p.element("where").textContent], ["Dossier inconnu", "Travaillera dans un dossier que la page ne connaît pas encore : le serveur le vérifie à l’envoi."]);
		p.element("message").value = "go";
		p.element("composer").onsubmit!({ preventDefault() {} });
		await until(() => bodies(p, "/api/new").length === 1);
		assert.deepEqual(bodies(p, "/api/new"), [{ folder: "f_ZZZZZZZZZZZZZZZZZZZZZZ", language: "fr" }]);
		// A typed path the server knows as a folder whose record has not reached the page.
		const { p: q } = await panelPage({ answer: (url) => (url === "/api/folders/check" ? { status: 200, body: { path: "/home/jo/lab/ai/docs", label: "docs", known: "f_DDDDDDDDDDDDDDDDDDDDDD", confirm: null } } : undefined) });
		q.element("new").onclick!();
		await settled();
		q.element("folder-control").onclick!();
		await settled();
		const field = tagged(q.element("folder-popover"), "input")[0];
		field.value = "~/lab/ai/docs"; field.oninput!(); field.onkeydown!({ key: "Enter", preventDefault() {} });
		await until(() => q.element("folder-chosen").textContent === "docs");
		assert.equal(q.element("where").textContent, "Travaillera dans ~/lab/ai/docs");
		q.element("message").value = "go";
		q.element("composer").onsubmit!({ preventDefault() {} });
		await until(() => bodies(q, "/api/new").length === 1);
		assert.deepEqual(bodies(q, "/api/new"), [{ folder: "f_DDDDDDDDDDDDDDDDDDDDDD", language: "fr" }]);
	});
	it("opens with Entrée in the search the first row of the answer to the text typed, never one of the listing drawn before it", async () => {
		const found = { groups: [{ folder: "private", sessions: [contract.sessions.groups[2].sessions[0]], more: 0, unread: 0, ignored: 0, unlooked: 0, unsure: 0 }], skipped: [], searched: { query: "jq", titles: 4, notSearched: 0, folderNames: false } };
		for (const delay of [0, 300]) {
			const { p } = await panelPage({ answer: (url, body) => {
				if (url === "/api/sessions" && body.query === "jq") return waited(100).then(() => ({ status: 200, body: found })) as unknown as Answer;
				if (url === "/api/open") return { status: 200, body: { ...contract.answers.made, id: "t9" } };
				return undefined;
			} });
			const search = p.element("search");
			search.value = "jq";
			search.oninput!();
			await waited(delay);
			search.onkeydown!({ key: "Enter", isComposing: false, preventDefault() {} });
			await until(() => bodies(p, "/api/events").at(-1)?.thread !== "t1");
			// The answer to « jq » holds its live thread first, then its saved session: never the pinned session of iterion.
			assert.deepEqual([bodies(p, "/api/open"), bodies(p, "/api/events").map((body) => body.thread)], [[], ["t1", "t2"]], String(delay));
		}
		// The text changed while the answer was awaited: Entrée opens nothing.
		const { p } = await panelPage({ answer: (url, body) => (url === "/api/sessions" && body.query === "jq" ? waited(100).then(() => ({ status: 200, body: found })) as unknown as Answer : undefined) });
		const search = p.element("search");
		search.value = "jq";
		search.onkeydown!({ key: "Enter", isComposing: false, preventDefault() {} });
		await until(() => bodies(p, "/api/sessions").some((body) => body.query === "jq"));
		search.value = "jq et yq";
		await waited(250);
		assert.deepEqual([bodies(p, "/api/open"), bodies(p, "/api/events")], [[], [{ thread: "t1", language: "fr" }]]);
	});
	it("lets a deletion's confirmation go once its saved row is no longer drawn, and measures again a deletion asked again", async () => {
		const { p, feed } = await panelPage({ answer: (url) => (url === "/api/sessions/measure" ? { status: 200, body: contract.answers.measured } : undefined) });
		const itemOf = () => classed(groupOf(p, "Sans dossier"), "srowi").find((item) => text(classed(item, "sname")[0]) === "Une question sur jq");
		const ask = async () => {
			buttonNamed(itemOf()!, "Actions de la session")!.onclick!();
			await settled();
			buttonNamed(itemOf()!, "Supprimer…")!.onclick!();
			await until(() => classed(p.element("groups"), "confirm").length === 1 && tagged(classed(p.element("groups"), "confirm")[0], "button").length === 2);
		};
		await ask();
		// Another page opens the session: a thread holds it, and the agent writes in its folder.
		feed.push({ type: "thread", thread: { id: "t20", name: { code: "thread.name", params: { number: 20 } }, folder: "private", session: "h4", title: "Une question sur jq", lastActivity: Date.now(), input: false, working: true, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null } });
		await settled();
		assert.equal(classed(p.element("groups"), "confirm").length, 0);
		feed.push({ type: "gone", id: "t20" });
		await waited(60);
		assert.equal(classed(p.element("groups"), "confirm").length, 0, "the confirmation of before does not come back");
		await ask();
		assert.deepEqual(bodies(p, "/api/sessions/measure"), [{ handle: "h4" }, { handle: "h4" }]);
		assert.deepEqual(bodies(p, "/api/sessions/delete"), []);
	});
	it("keeps a folder's name being written across the drawings of the panel, the focus where the user put it", async () => {
		const { p, feed } = await panelPage({ answer: (url, body) => (url === "/api/folders/change" ? { status: 200, body: { folder: { ...contract.folders.folders[2], name: body.name, label: body.name } } } : undefined) });
		key(p, { key: "F2", target: headOf(p, "Notes") });
		await settled();
		const field = () => tagged(groupOf(p, "Notes"), "input")[0];
		assert.ok(p.focusedElements.at(-1) === field(), "the renaming starts with the focus in its field");
		field().value = "Notes perso de travail";
		// As a browser does once the user typed.
		field().oninput?.();
		field().setSelectionRange(5, 5);
		// A record of the stream draws the panel again: the text, the focus and the caret stay.
		feed.push({ type: "folder_activity", id: "f_AAAAAAAAAAAAAAAAAAAAAA", lastActivity: Date.now() });
		await settled();
		assert.deepEqual([field().value, p.focusedElements.at(-1) === field(), field().selectionStart, field().selectionEnd], ["Notes perso de travail", true, 5, 5]);
		// The user goes to the composer: the next record leaves the focus there.
		p.element("message").focus();
		feed.push({ type: "folder_activity", id: "f_AAAAAAAAAAAAAAAAAAAAAA", lastActivity: Date.now() + 1000 });
		await settled();
		assert.ok(p.focusedElements.at(-1) === p.element("message"), "the focus stays in the composer");
		assert.equal(field().value, "Notes perso de travail");
		field().onkeydown!({ key: "Enter", preventDefault() {}, stopPropagation() {} });
		await until(() => bodies(p, "/api/folders/change").length === 1);
		assert.deepEqual(bodies(p, "/api/folders/change"), [{ id: "f_CCCCCCCCCCCCCCCCCCCCCC", name: "Notes perso de travail" }]);
	});
	it("leaves to the page a character Alt or Option makes with N or O, and takes Alt+N and Alt+O where the key makes none", async () => {
		const { p } = await panelPage();
		p.element("new").onclick!();
		await settled();
		p.element("folder-control").onclick!();
		await settled();
		const field = tagged(p.element("folder-popover"), "input")[0];
		// Option+N on a French Mac is a dead key for « ~ »; Option+O writes « œ ».
		assert.equal(key(p, { key: "Dead", code: "KeyN", altKey: true, target: field }).stopped, false);
		assert.equal(key(p, { key: "~", code: "KeyN", altKey: true, target: field }).stopped, false);
		assert.equal(key(p, { key: "œ", code: "KeyO", altKey: true, target: field }).stopped, false);
		await settled();
		assert.equal(p.element("folder-popover").hidden, false);
		// The letter itself, or a key that makes no character, is the panel's.
		assert.equal(key(p, { key: "o", code: "KeyO", altKey: true, target: field }).stopped, true);
		await settled();
		assert.equal(p.element("folder-popover").hidden, true);
		assert.equal(key(p, { key: "Unidentified", code: "KeyO", altKey: true }).stopped, true);
		await settled();
		assert.equal(p.element("folder-popover").hidden, false);
		const routesBefore = bodies(p, "/api/new").length;
		assert.equal(key(p, { key: "Unidentified", code: "KeyN", altKey: true }).stopped, true);
		assert.equal(bodies(p, "/api/new").length, routesBefore);
	});
	it("asks before the home folder wherever it comes from — a proposal, the old folders found, the starting folder — and sends it confirmed on « Oui »", async () => {
		const home = "Ouvrir une session dans tout votre dossier personnel (/home/jo) ?";
		const folders = { ...contract.folders, start: { path: "/home/jo", label: "jo" } };
		// No question waits: the page opens on a draft in the folder it was started for.
		const { p } = await panelPage({ folders, threads: [], answer: (url, body) => {
			if ((url === "/api/folders/proposal" || url === "/api/folders/migration") && body.confirmed !== true) return { status: 428, body: { error: "folder.home", params: { home: "/home/jo" } } };
			if (url === "/api/folders/migration") return { status: 200, body: { ...folders, migration: null } };
			if (url === "/api/new" && body.confirmed !== true) return { status: 428, body: { error: "folder.home", params: { home: "/home/jo" } } };
			return undefined;
		} });
		buttonNamed(p.element("proposals"), "Ajouter")!.onclick!();
		await until(() => text(tagged(classed(p.element("proposals"), "confirm")[0] ?? p.element("proposals"), "p").at(-1)) === home);
		buttonNamed(p.element("proposals"), "Oui, ajouter")!.onclick!();
		await until(() => bodies(p, "/api/folders/proposal").length === 2);
		assert.deepEqual(bodies(p, "/api/folders/proposal"), [{ id: "p_DDDDDDDDDDDDDDDDDDDDDD", accept: true }, { id: "p_DDDDDDDDDDDDDDDDDDDDDD", accept: true, confirmed: true }]);
		buttonNamed(p.element("migration"), "Tout ajouter")!.onclick!();
		await until(() => classed(p.element("migration"), "confirm").length === 1);
		// « Non » lets the question go, and nothing is added.
		buttonNamed(p.element("migration"), "Non")!.onclick!();
		await settled();
		assert.equal(classed(p.element("migration"), "confirm").length, 0);
		buttonNamed(p.element("migration"), "Tout ajouter")!.onclick!();
		await until(() => classed(p.element("migration"), "confirm").length === 1);
		buttonNamed(p.element("migration"), "Oui, ajouter")!.onclick!();
		await until(() => p.element("migration").hidden);
		assert.deepEqual(bodies(p, "/api/folders/migration"), [{ all: true }, { all: true }, { all: true, confirmed: true }]);
		// The starting folder is the home folder, the draft's: the first send is asked about in the folder's popover, then sent confirmed.
		assert.equal(p.element("folder-chosen").textContent, "jo");
		p.element("message").value = "go";
		enter(p);
		await until(() => !p.element("folder-popover").hidden);
		assert.equal(text(tagged(classed(p.element("folder-popover"), "fp-confirm")[0], "p")[0]), `${home} Confirmez, puis envoyez de nouveau.`);
		buttonNamed(p.element("folder-popover"), "Oui, commencer ici")!.onclick!();
		await settled();
		enter(p);
		await until(() => bodies(p, "/api/new").length === 2);
		assert.deepEqual(bodies(p, "/api/new"), [{ path: "/home/jo", language: "fr" }, { path: "/home/jo", confirmed: true, language: "fr" }]);
	});
	it("lets the question about the home folder go with the proposal it was asked about", async () => {
		const home = "Ouvrir une session dans tout votre dossier personnel (/home/jo) ?";
		const { p, feed } = await panelPage({ answer: (url) => (url === "/api/folders/proposal" ? { status: 428, body: { error: "folder.home", params: { home: "/home/jo" } } } : undefined) });
		buttonNamed(p.element("proposals"), "Ajouter")!.onclick!();
		await until(() => classed(p.element("proposals"), "confirm").length === 1);
		// Another page answered the proposal: it goes, and its question with it, for good.
		feed.push({ type: "folders", folders: { ...contract.folders, proposals: [] } });
		await settled();
		feed.push({ type: "folders", folders: contract.folders });
		await settled();
		assert.equal(p.element("proposals").hidden, false);
		assert.equal(classed(p.element("proposals"), "confirm").length, 0);
	});
});
