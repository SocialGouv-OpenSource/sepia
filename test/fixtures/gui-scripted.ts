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
import { defaults, groups, limits } from "../../extensions/shared/harness.ts";
import { blankDesign } from "../../extensions/shared/studio-design.ts";
import { PAGE, ROUTES } from "../../gui/server.ts";
import { componentAsset } from "../../gui/studio-assets.ts";
import { CSP } from "../../gui/security.ts";
import { CHANGE_KEY, changeMark, publishedChange } from "../../extensions/shared/change.ts";
import { answers } from "./gui-l9a-api.ts";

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
const id = "0f1e2d3c-4b5a-4968-8776-655443322110";
const title = `Autorisation requise — Modifie un fichier du projet\n  edit gui/page/dom.js\n\n(la modification)\n\n${changeMark(id)}`;
const head = "Autorisation requise — Modifie un fichier du projet\n  edit gui/page/dom.js";
const change = publishedChange("edit", editArgs, { id, head, foot: "" })!;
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
	statuses: [{ key: "sepia-mode-id", text: "default" }],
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
/** The name of a folder of 91 characters without a blank. */
export const LONG_NAME = "projet-de-migration-des-cles-litellm-vers-le-nouveau-coffre-et-sa-documentation-complete-v2";
/** Three folders and « Sans dossier », a folder a program proposes and an old folder found, as the server keeps them. */
const ids = { sepia: "f_AAAAAAAAAAAAAAAAAAAAAA", iterion: "f_BBBBBBBBBBBBBBBBBBBBBB", notes: "f_CCCCCCCCCCCCCCCCCCCCCC" };
export const folders = {
	folders: [
		{ id: ids.sepia, path: "/home/jo/lab/ai/pi-claw", name: "sepia", label: "sepia", pinned: true, order: 0, folded: false, exists: true, lastActivity: now - 2 * min, lastUsed: now - 2 * min, private: false },
		{ id: ids.iterion, path: "/home/jo/lab/ai/iterion", name: null, label: "iterion", pinned: false, order: null, folded: true, exists: true, lastActivity: now - 9 * min, lastUsed: now - 60 * min, private: false },
		// A folder whose own name is long and holds no blank, used last: a draft opens in it, its name in the folder's control, the popover and the bar.
		{ id: ids.notes, path: `/home/jo/lab/${LONG_NAME}`, name: null, label: LONG_NAME, pinned: false, order: null, folded: false, exists: true, lastActivity: now - 3 * 24 * 60 * min, lastUsed: now - min, private: false },
	],
	private: { id: "private", label: "Sans dossier", pinned: false, order: null, folded: false, lastActivity: now - min, lastUsed: now - min, private: true },
	home: "/home/jo",
	start: null,
	proposals: [{ id: "p_DDDDDDDDDDDDDDDDDDDDDD", path: "/home/jo/lab/ai/docs", label: "docs" }],
	migration: { folders: [{ id: "m_EEEEEEEEEEEEEEEEEEEEEE", path: "/home/jo/lab/old", label: "old", sessions: 4 }], more: 0 },
	notice: null,
};
const thread = (id: string, name: string, folder: string, title: string, minutes: number, fields: Record<string, unknown>) => ({ id, name, folder, session: `${id}-session`, title, lastActivity: now - minutes * min, input: false, working: false, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null, ...fields });
const threads = [
	thread("t1", "Fil 1", ids.sepia, "Cartes par type d’outil", 2, { input: true, working: true }),
	thread("t2", "Fil 2", "private", "Question rapide sur jq", 1, { input: true }),
	thread("t3", "Fil 3", ids.iterion, "Migration des clés LiteLLM", 9, { exited: true, code: 143 }),
	thread("t4", "Fil 4", ids.sepia, "Contraste des jetons du thème", 6, { done: true, endedAt: now - 6 * min }),
	thread("t5", "Fil 5", ids.sepia, "Relecture de la vague L9", 14, { working: true }),
	thread("t6", "Fil 6", ids.iterion, "Revue du moteur de workflows", 60, { working: true }),
];
const saved = (handle: string, title: string, minutes: number, folder: string, pinned = false) => ({ handle: handle.repeat(43), title, named: true, modified: now - minutes * min, created: null, folder, pinned });
const group = (folder: string, sessions: unknown[], more = 0) => ({ folder, sessions, more, unread: more, ignored: 0, unlooked: 0, unsure: 0 });
const sessions = { groups: [
	group(ids.sepia, [saved("a", "Paquet Debian et lanceur", 26 * 60, ids.sepia), saved("b", "Passation du renommage", 4 * 24 * 60, ids.sepia)], 12),
	group(ids.iterion, [saved("c", "Revue du moteur de workflows", 60, ids.iterion, true)]),
	group(ids.notes, [saved("d", "Idées pour la démo de sepia", 5 * 24 * 60, ids.notes)]),
	group("private", [saved("e", "Une question sur jq", 24 * 60, "private")]),
], skipped: [], searched: null };
/** What a search for « carte » finds: the titles that hold it, grouped by folder. */
const found = { groups: [group(ids.sepia, [saved("a", "Cartes du paquet Debian", 26 * 60, ids.sepia)]), group(ids.notes, [saved("d", "Idées de cartes pour la démo", 5 * 24 * 60, ids.notes)])], skipped: [], searched: { query: "carte", titles: 2000, notSearched: 340, folderNames: true } };
const ofTheThread = { folder: { id: ids.sepia, label: "sepia", path: "/home/jo/lab/ai/pi-claw", private: false }, session: "t1-session", title: "Cartes par type d’outil" };

/** A server of the page and its scripted thread, or of a new thread with nothing in it. */
export function serve(empty: boolean): Promise<{ url: string; close(): void }> {
	const server = createServer((request, response) => {
		response.setHeader("Content-Security-Policy", CSP);
		// A query only tells two loads of the page apart.
		const route = (request.url ?? "/").split("?")[0];
		if (!route.startsWith("/api/")) {
			const worker = componentAsset(route);
			if (worker) {
				response.writeHead(200, { "Content-Type": worker.type, "Content-Security-Policy": worker.policy }).end(worker.bytes);
				return;
			}
			const asset = PAGE.get(route);
			if (!asset) { response.writeHead(404).end(); return; }
			const text = readFileSync(fileURLToPath(asset.file), "utf8");
			response.writeHead(200, { "Content-Type": asset.type }).end(asset.strip ? stripTypeScriptTypes(text) : text);
			return;
		}
		if (!ROUTES.has(route)) { response.writeHead(404).end(); return; }
		const send = (body: unknown, open = false) => {
			response.writeHead(200, { "Content-Type": open ? "application/x-ndjson" : "application/json" });
			if (open) response.write(`${JSON.stringify(body)}\n`); else response.end(JSON.stringify(body));
		};
		const none = { ...folders, folders: [], proposals: [], migration: null, private: { ...folders.private, lastActivity: null, lastUsed: null } };
		let asked: Record<string, unknown> = {};
		request.on("data", (chunk: Buffer) => { try { asked = JSON.parse(chunk.toString("utf8")) as Record<string, unknown>; } catch { /* Not JSON: nothing asked. */ } });
		request.on("end", () => {
			if (route === "/api/key") send({ key: "k" });
			else if (route === "/api/attention") send({ type: "snapshot", threads: empty ? [] : threads, folders: empty ? none : folders }, true);
			else if (route === "/api/folders") send(empty ? none : folders);
			else if (route === "/api/sessions") send(empty ? { groups: [], skipped: [], searched: null } : typeof asked.query === "string" && asked.query !== "" ? found : sessions);
			else if (route === "/api/sessions/measure") send({ files: 3, bytes: 18_432, bounded: false, kept: false });
			else if (route === "/api/studio") send({ design: blankDesign(), values: {}, revision: 0, undo: 0, redo: 0, library: [] });
			else if (route === "/api/harness") send({ values: defaults, limits, groups, profiles: [] });
			else if (route === "/api/about") send({ sepia: "0.1.0", pi: "1.5.2", license: "MIT" });
			// Public synthetic projections only: no credential, provider request or login occurs.
			else if (route === "/api/providers") send(answers.providers);
			else if (route === "/api/providers/catalog") send(answers.providerCatalog);
			else if (route === "/api/profiles") send({ profiles: [], defaultId: null, writable: true, notices: [] });
			else if (route === "/api/grants/list") send({ revision: 0, grants: [] });
			else if (route === "/api/events") send(empty
				? { type: "snapshot", dialogs: [], events: [], state: { ...state, statuses: [], widgets: [], change: null, running: false, calls: [], queue: { steering: [], followUp: [], hidden: 0 }, session: { state: null, stats: null } }, permissionCommand: "permissions", exited: false, ...ofTheThread }
				: { type: "snapshot", dialogs: [permission, second], events, state, permissionCommand: "permissions", exited: false, ...ofTheThread }, true);
			else send({});
		});
	});
	return new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
		const address = server.address() as { port: number };
		resolve({ url: `http://127.0.0.1:${address.port}/#code`, close: () => { server.closeAllConnections(); server.close(); } });
	}));
}
