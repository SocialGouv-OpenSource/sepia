/**
 * A thread that shows every part of the page at once, written as the server would send it: turns
 * done and running, reads and searches, a reasoning, background agents and one's report, a script
 * with the calls it made, commands that run (one silent for twelve minutes), an edit that awaits
 * its decision with its change published beside its question, a second question behind it, pi's
 * queue, the task list, the session's model and context. And a server of its own that serves the
 * page as PAGE serves it and answers its API with that thread: what the screenshots of the design
 * and the browser's audit of every element draw.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { PAGE } from "../../gui/server.ts";
import { CSP } from "../../gui/security.ts";
import { CHANGE_KEY, publishedChange } from "../../extensions/shared/change.ts";

export const now = Date.now();
const min = 60_000;

const user = (text: string, at: number) => ({ type: "message_end", message: { role: "user", content: text, timestamp: at } });
const assistant = (content: unknown[], at: number) => ({ type: "message_end", message: { role: "assistant", content, timestamp: at } });
const call = (id: string, name: string, args: unknown) => ({ type: "toolCall", id, name, arguments: args });
const result = (id: string, name: string, text: string, details: unknown = {}, isError = false, extra: Record<string, unknown> = {}) => ({ type: "message_end", message: { role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text }], details, isError, timestamp: now, ...extra } });
const start = (id: string, name: string, args: unknown, parent?: string) => ({ type: "tool_execution_start", toolCallId: id, toolName: name, args, ...(parent ? { parentToolCallId: parent } : {}) });
const update = (id: string, name: string, text: string, details?: unknown, parent?: string) => ({ type: "tool_execution_update", toolCallId: id, toolName: name, args: {}, partialResult: { content: text ? [{ type: "text", text }] : [], details }, ...(parent ? { parentToolCallId: parent } : {}) });
const end = (id: string, name: string, text: string, isError = false, parent?: string, durationMs?: number) => ({ type: "tool_execution_end", toolCallId: id, toolName: name, result: { content: [{ type: "text", text }], details: {} }, isError, ...(parent ? { parentToolCallId: parent } : {}), ...(durationMs ? { durationMs } : {}) });

const fileLines = (count: number, prefix: string) => Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`).join("\n");
const editArgs = { path: "gui/page/dom.js", edits: [
	{ oldText: "\tcanvas: Object.freeze([\"width\", \"height\"]),\n});", newText: "\tcanvas: Object.freeze([\"width\", \"height\"]),\n\t// An icon of the page's own table, drawn by icon() alone: its path is never someone else's text.\n\tsvg: Object.freeze([\"class\", \"viewBox\", \"aria-hidden\"]),\n\tpath: Object.freeze([\"d\"]),\n});" },
	{ oldText: "// The images of a message: each its canvas, shown at its size (images.js).", newText: "// The images of a message: each its canvas, shown smaller than it is drawn (images.js)." },
	{ oldText: "\tconst element = document.createElement(tag);", newText: "\t// An element of an icon is made in the namespace of SVG.\n\tconst element = OF_AN_ICON.has(tag) ? document.createElementNS(SVG, tag) : document.createElement(tag);" },
] };
const title = "Autorisation requise — Modifie un fichier du projet\n  edit gui/page/dom.js\n\n(la modification)";
const head = "Autorisation requise — Modifie un fichier du projet\n  edit gui/page/dom.js";
const change = publishedChange("edit", editArgs, { title, head, foot: "" })!;
const permission = { id: "q1", method: "select", title, options: ["Autoriser une fois", "Toujours autoriser edit(gui/page/**) — cette session", "Toujours autoriser edit(gui/page/**) — enregistrer", "Refuser", "Refuser et dire pourquoi"] };
const second = { id: "q2", method: "select", title: "reviewer-b demande : faut-il garder la colonne « clé » ?", options: ["Oui", "Non"] };
const runs = [
	{ name: "reviewer-a", agent: "review", status: "running", background: true, activity: ["read gui/page/cards.js", "grep -n \"kindOf\" gui/page/*.js"] },
	{ name: "reviewer-b", agent: "review", status: "running", background: true, activity: ["read gui/page/dom.js"] },
	{ name: "tests-gui", agent: "test", status: "running", background: true, activity: ["bash node --test"] },
];

const events = [
	user("Regarde comment la page dessine les cartes et propose une table par type d'outil.", now - 30 * min),
	assistant([{ type: "text", text: "Je commence par lire la page actuelle et les enregistrements que pi envoie." }, call("r1", "read", { path: "gui/page/cards.js" }), call("r2", "read", { path: "gui/page/fold.js" }), call("g1", "grep", { pattern: "kindOf", path: "gui/page/" })], now - 29 * min),
	start("r1", "read", { path: "gui/page/cards.js" }), end("r1", "read", "x"), result("r1", "read", fileLines(187, "ligne")),
	start("r2", "read", { path: "gui/page/fold.js" }), end("r2", "read", "x"), result("r2", "read", fileLines(26, "ligne")),
	start("g1", "grep", { pattern: "kindOf" }), end("g1", "grep", "x"), result("g1", "grep", "cards.js:41: export function kindOf(call) {\ncards.js:58: const k = kindOf(args)"),
	assistant([call("x1", "bash", { command: "npm run lint" }), call("w1", "write", { path: ".env", content: "x" }), call("t1", "todo", { todos: [{ content: "Lire cards.js et les enregistrements imbriqués de pi", status: "completed" }, { content: "Écrire le test des cartes par type", status: "completed" }, { content: "Table KINDS et kindOf() dans cards.js", status: "in_progress" }, { content: "Icônes : icon() et la table fermée de dom.js", status: "pending" }, { content: "Mutations des gardes, puis la suite GUI", status: "pending" }] }), call("m1", "send_message", { to: "reviewer-a", message: "relis cards.js ligne 41" }), call("f1", "web_fetch", { url: "https://example.com/doc" })], now - 28 * min),
	start("x1", "bash", {}), update("x1", "bash", "1 problème"), end("x1", "bash", "1 problème", true), result("x1", "bash", "src/a.ts:3 problème\nCommand exited with code 1", {}, true),
	start("w1", "write", {}), end("w1", "write", "Denied by rule edit(**/.env)", true), result("w1", "write", "Denied by rule edit(**/.env)", {}, true),
	start("t1", "todo", {}), end("t1", "todo", "ok"), result("t1", "todo", "5 tâches", { todos: [{ content: "Lire cards.js et les enregistrements imbriqués de pi", status: "completed" }, { content: "Écrire le test des cartes par type", status: "completed" }, { content: "Table KINDS et kindOf() dans cards.js", status: "in_progress" }, { content: "Icônes : icon() et la table fermée de dom.js", status: "pending" }, { content: "Mutations des gardes, puis la suite GUI", status: "pending" }] }),
	start("m1", "send_message", {}), end("m1", "send_message", "remis"), result("m1", "send_message", "remis à reviewer-a"),
	start("f1", "web_fetch", {}), end("f1", "web_fetch", "Exemple"), result("f1", "web_fetch", "# Exemple\nUne page."),
	{ type: "extension_ui_request", method: "notify", message: "Mode : default" },
	assistant([{ type: "text", text: "La table **KINDS** donne à chaque appel un libellé, une icône et sa clé : une seule grille pour toutes les cartes." }], now - 27 * min - 55_000),
	user("Vas-y : écris la table, lance les relecteurs et les tests.", now - 14 * min),
	{ type: "agent_start" },
	assistant([
		{ type: "thinking", thinking: "Si une seule table par appel porte le libellé, l'icône et la clé, le dépliant ne dépend plus de l'outil : chaque carte est la même grille." },
		{ type: "text", text: "Chaque appel dit tout sur une seule ligne repliée : ce que c'était, son argument principal, sa mesure, son état." },
		call("a1", "agent", { tasks: [{ agent: "review", name: "reviewer-a", task: "relis cards.js" }, { agent: "review", name: "reviewer-b", task: "relis dom.js" }, { agent: "test", name: "tests-gui", task: "lance la suite" }], background: true }),
		call("s1", "codemode", { code: "// Read bounds.js and fold.js, then run the card tests.\nconst [bounds, fold] = await Promise.all([\n  tools.read({ path: \"gui/page/bounds.js\" }),\n  tools.read({ path: \"gui/page/fold.js\" }),\n]);\nconsole.log(`fold.js lu (${fold.split(\"\\n\").length} lignes)`);\nawait tools.grep({ pattern: \"forgetFolds\", path: \"gui/page/fold.js\" });" }),
	], now - 13 * min),
	start("a1", "agent", {}), update("a1", "agent", "0/3 agents done", { runs }), end("a1", "agent", "3 agents lancés"),
	result("a1", "agent", "3 agents lancés en arrière-plan", { runs }),
	start("s1", "codemode", {}), update("s1", "codemode", ""),
	start("n1", "read", { path: "gui/page/bounds.js" }, "s1"), end("n1", "read", fileLines(146, "l"), false, "s1", 40),
	start("n2", "read", { path: "gui/page/fold.js" }, "s1"), end("n2", "read", fileLines(26, "l"), false, "s1", 35),
	start("n3", "grep", { pattern: "forgetFolds", path: "gui/page/fold.js" }, "s1"),
	end("s1", "codemode", "fold.js lu (26 lignes)"),
	result("s1", "codemode", "fold.js lu (26 lignes)", {}, false, { nestedCalls: { calls: [{ id: "n1", name: "read", status: "ok" }, { id: "n2", name: "read", status: "ok" }, { id: "n3", name: "grep", status: "unfinished" }], complete: true } }),
	{ type: "message_end", message: { role: "custom", customType: "sepia-agent-result", content: "Background agent \"tests-gui\" (test) finished a turn.\n\n<result>\n61 tests passés, 1 échec : « a grep card groups its matches by file ».\n</result>", display: true, details: { name: "tests-gui", status: "completed" }, timestamp: now - 4 * min } },
	assistant([
		{ type: "text", text: "Les relecteurs tournent ; je lance la suite et le guetteur du gate, puis la modification de `dom.js`." },
		call("b1", "bash", { command: "node scripts/scratch.mjs node --test test/gui-page.test.ts test/gui-cards.test.ts" }),
		call("b2", "bash", { command: "tail -f .scratch/gate.log | grep -m1 \"exit status\"" }),
		call("e1", "edit", editArgs),
	], now - 3 * min),
	start("b1", "bash", {}), update("b1", "bash", "ok 38 - a bash card keeps the end of its running output\nok 39 - a read card shows its path\nok 40 - an edit card shows +N −M\nok 41 - a find card lists its paths\n"),
	start("b2", "bash", {}),
	start("e1", "edit", editArgs),
	{ type: "extension_ui_request", id: "w", method: "setWidget", widgetKey: CHANGE_KEY, widgetLines: [change] },
];
const state = {
	statuses: [{ key: "sepia-mode", text: "default" }],
	widgets: [{ key: "sepia-todo", lines: ["☑ Lire cards.js et les enregistrements imbriqués de pi", "☑ Écrire le test des cartes par type", "▶ Table KINDS et kindOf() dans cards.js", "☐ Icônes : icon() et la table fermée de dom.js", "☐ Mutations des gardes, puis la suite GUI"] }],
	change: [change], running: true, compacting: false,
	calls: [
		{ id: "b1", name: "bash", state: "running", startedAt: now - 72_000, outputAt: now - 2000, tail: "ok 39 - a read card shows its path\nok 40 - an edit card shows +N −M\nok 41 - a find card lists its paths\n", hidden: 3412 },
		{ id: "b2", name: "bash", state: "running", startedAt: now - 12 * min, outputAt: undefined },
		{ id: "e1", name: "edit", state: "started", startedAt: now - 40_000 },
	],
	queue: { steering: ["N'oublie pas la note dans GUIDE.md sur les cartes par type"], followUp: ["Ensuite, relance la suite GUI entière"], hidden: 0 },
	session: { state: { model: { provider: "opencode-go", id: "glm-5.3" }, thinkingLevel: "high", sessionName: "Cartes par type d'outil (D2)" }, stats: { tokens: { input: 60000, output: 2441, total: 62441 }, cost: 0.42, contextUsage: { tokens: 62441, contextWindow: 200000, percent: 31.2 } } },
	exit: null,
};
const threads = [
	{ id: "t1", name: "Fil 1", input: true, working: true, done: false, exited: false, code: null, signal: null },
	{ id: "t2", name: "Fil 2", input: false, working: true, done: false, exited: false, code: null, signal: null },
	{ id: "t3", name: "Fil 3", input: false, working: false, done: true, exited: false, code: null, signal: null },
	{ id: "t4", name: "Fil 4", input: false, working: false, done: false, exited: true, code: 143, signal: null },
];
const sessions = { groups: [{ folder: "f_AAAAAAAAAAAAAAAAAAAAAA", sessions: [
	{ handle: "a".repeat(43), title: "Palette et choix du thème (D1)", named: true, modified: now - 3 * 60 * min, created: null },
	{ handle: "b".repeat(43), title: "Attention entre les fils (L6)", named: true, modified: now - 5 * 60 * min, created: null },
	{ handle: "c".repeat(43), title: "État sous le compositeur (L3)", named: true, modified: now - 26 * 60 * min, created: null },
	{ handle: "d".repeat(43), title: "Lecture du transcript (L1)", named: true, modified: now - 4 * 24 * 60 * min, created: null },
].map((session) => ({ ...session, folder: "f_AAAAAAAAAAAAAAAAAAAAAA", pinned: false })), more: 0, unread: 0, ignored: 0, unlooked: 0, unsure: 0 }], skipped: [], searched: null };

/** A server of the page and its scripted thread, or of a new thread with nothing in it. */
export function serve(empty: boolean): Promise<{ url: string; close(): void }> {
	const server = createServer((request, response) => {
		response.setHeader("Content-Security-Policy", CSP);
		// A query only tells two loads of the page apart.
		const route = (request.url ?? "/").split("?")[0];
		if (!route.startsWith("/api/")) {
			const asset = PAGE.get(route);
			if (!asset) { response.writeHead(404).end(); return; }
			const text = readFileSync(fileURLToPath(asset.file), "utf8");
			response.writeHead(200, { "Content-Type": asset.type }).end(asset.strip ? stripTypeScriptTypes(text) : text);
			return;
		}
		const send = (body: unknown, open = false) => {
			response.writeHead(200, { "Content-Type": open ? "application/x-ndjson" : "application/json" });
			if (open) response.write(`${JSON.stringify(body)}\n`); else response.end(JSON.stringify(body));
		};
		if (route === "/api/key") send({ key: "k" });
		else if (route === "/api/attention") send({ type: "snapshot", threads: empty ? [{ ...threads[0], input: false, working: false }] : threads }, true);
		else if (route === "/api/sessions") send(empty ? { groups: [], skipped: [], searched: null } : sessions);
		else if (route === "/api/events") send(empty
			? { type: "snapshot", dialogs: [], events: [], state: { ...state, statuses: [], widgets: [], change: null, running: false, calls: [], queue: { steering: [], followUp: [], hidden: 0 }, session: { state: null, stats: null } }, permissionCommand: "permissions", exited: false }
			: { type: "snapshot", dialogs: [permission, second], events, state, permissionCommand: "permissions", exited: false }, true);
		else send({});
	});
	return new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
		const address = server.address() as { port: number };
		resolve({ url: `http://127.0.0.1:${address.port}/#code`, close: () => { server.closeAllConnections(); server.close(); } });
	}));
}
