import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { readRegularFile } from "../extensions/shared/regular-file.ts";
import { AssistantPreview } from "./assistant-preview.ts";
import { ThreadChild, type Launch } from "./child.ts";
import { type RecordData } from "./dialogs.ts";
import { IMAGES_BASE64, MAX_IMAGES } from "./page/bounds.js";
import { GuiError, object } from "./protocol.ts";
import { allowedRequest, CSP, sameSecret } from "./security.ts";
import { launchOptions } from "./launch.ts";
import { untilShutdown } from "./shutdown.ts";
import { ThreadState } from "./thread-state.ts";

const PACKAGE_ROOT = fileURLToPath(new URL("../", import.meta.url));
const SCRIPT = "text/javascript; charset=utf-8";
const STOPPING = "Le serveur s’arrête.";
/**
 * The files the page is made of, by the path the page asks for them at; `strip` is a TypeScript
 * module served as JavaScript. The page's modules import each other by these paths (`/dom.js`),
 * and `test/gui-page.test.ts` walks that graph against this map.
 */
export const PAGE: ReadonlyMap<string, { file: URL; type: string; strip?: true }> = new Map<string, { file: URL; type: string; strip?: true }>([
	["/", { file: new URL("./page/index.html", import.meta.url), type: "text/html; charset=utf-8" }],
	["/app.js", { file: new URL("./page/app.js", import.meta.url), type: SCRIPT }],
	["/api.js", { file: new URL("./page/api.js", import.meta.url), type: SCRIPT }],
	["/attention.js", { file: new URL("./page/attention.js", import.meta.url), type: SCRIPT }],
	["/bounds.js", { file: new URL("./page/bounds.js", import.meta.url), type: SCRIPT }],
	["/cards.js", { file: new URL("./page/cards.js", import.meta.url), type: SCRIPT }],
	["/composer.js", { file: new URL("./page/composer.js", import.meta.url), type: SCRIPT }],
	["/controls.js", { file: new URL("./page/controls.js", import.meta.url), type: SCRIPT }],
	["/dialogs.js", { file: new URL("./page/dialogs.js", import.meta.url), type: SCRIPT }],
	["/dom.js", { file: new URL("./page/dom.js", import.meta.url), type: SCRIPT }],
	["/fold.js", { file: new URL("./page/fold.js", import.meta.url), type: SCRIPT }],
	["/images.js", { file: new URL("./page/images.js", import.meta.url), type: SCRIPT }],
	["/markdown.js", { file: new URL("./page/markdown.js", import.meta.url), type: SCRIPT }],
	["/mentions.js", { file: new URL("./page/mentions.js", import.meta.url), type: SCRIPT }],
	["/prose.js", { file: new URL("./page/prose.js", import.meta.url), type: SCRIPT }],
	["/settings.js", { file: new URL("./page/settings.js", import.meta.url), type: SCRIPT }],
	["/threads.js", { file: new URL("./page/threads.js", import.meta.url), type: SCRIPT }],
	["/transcript.js", { file: new URL("./page/transcript.js", import.meta.url), type: SCRIPT }],
	["/text.js", { file: new URL("./page/text.js", import.meta.url), type: SCRIPT }],
	["/theme.js", { file: new URL("./page/theme.js", import.meta.url), type: SCRIPT }],
	["/style.css", { file: new URL("./page/style.css", import.meta.url), type: "text/css; charset=utf-8" }],
	// The package's definition of what acts on a screen, which text.js imports: the very file,
	// at the URL its specifier resolves to from /text.js, so that the page and the dialogs of the
	// package spell out the same characters.
	["/extensions/shared/visible.ts", { file: new URL("../extensions/shared/visible.ts", import.meta.url), type: SCRIPT, strip: true }],
]);

/** The checkout's launcher is absolute, and Node is the current runtime, never a PATH name. */
export const checkoutLaunch: Launch = (args) => ({ program: process.execPath, args: [resolve(PACKAGE_ROOT, "bin/pi"), "-e", PACKAGE_ROOT, ...args] });

interface Thread {
	id: string;
	name: string;
	child: ThreadChild;
	/** The records kept for a snapshot, each with its bytes of JSON. */
	events: { record: RecordData; bytes: number }[];
	bytes: number;
	truncated: boolean;
	state: ThreadState;
	preview: AssistantPreview;
	previewTimer?: ReturnType<typeof setTimeout>;
	clients: Set<ServerResponse>;
	/** The asking of pi's state under way, and whether another was asked for meanwhile. */
	refreshing?: Promise<void>;
	again?: boolean;
	/** Whether a run ended while no page showed the thread, since a page last opened it. */
	unseen: boolean;
	/** What the attention streams were last sent of the thread, as JSON. */
	attention?: string;
}

function clearPreview(thread: Thread): void {
	clearTimeout(thread.previewTimer);
	thread.previewTimer = undefined;
	thread.preview.clear();
}

function publishPreview(thread: Thread): void {
	if (thread.previewTimer !== undefined || thread.clients.size === 0) return;
	thread.previewTimer = setTimeout(() => {
		thread.previewTimer = undefined;
		const preview = thread.preview.snapshot() ?? { type: "assistant_preview", blocks: [] };
		for (const client of thread.clients) stream(client, preview);
	}, 50);
}

/** The characters of a request's JSON. */
export const BODY_LIMIT = 256_000;
/**
 * The characters of a command's JSON when it carries images: the base64 of a message's images,
 * the other fields of MAX_IMAGES of them, and what any request may hold. Only a command that
 * carries images takes that room (`/api/command`).
 */
export const COMMAND_BODY_LIMIT = BODY_LIMIT + IMAGES_BASE64 + 64 * MAX_IMAGES;

/** A request's JSON, read to `limit` characters at most, and how many it had. */
async function body(request: IncomingMessage, limit: number): Promise<{ data: unknown; length: number }> {
	let text = "";
	request.setEncoding("utf8");
	for await (const chunk of request) {
		text += chunk;
		if (text.length > limit) throw new GuiError(413, "Requête trop volumineuse.");
	}
	try { return { data: JSON.parse(text), length: text.length }; } catch { throw new GuiError(400, "JSON invalide."); }
}

/** The records a snapshot keeps: what the page shows of a conversation once it is over. */
const KEPT = new Set(["message_end", "extension_ui_request"]);
/** The UI requests whose latest value per key the thread state holds: they are kept no other way. */
const HELD = new Set(["setStatus", "setWidget"]);
/**
 * The records of a child the page is sent, and no other: what it draws, and the steps of a run
 * and of its tool calls. A message's start and its updates reach it as the server's own
 * preview, and what pi answers of its session as the server's own `session_state` (refresh);
 * `agent_end`, `turn_end` and `entry_appended`, which repeat every message, are the server's alone.
 */
const FORWARDED = new Set([
	"message_end", "tool_execution_start", "tool_execution_update", "tool_execution_end", "extension_ui_request", "queue_update",
	"agent_start", "agent_settled", "compaction_start", "compaction_end", "auto_retry_start", "auto_retry_end",
	"child_exit", "record_skipped", "dialogs",
]);
/**
 * The bytes of JSON a snapshot holds at most. It is written at once, and a page that leaves
 * 16 MB of the server's writes unread is cut (`stream`) and reconnects to a snapshot: one past
 * the cut would reconnect for good. What the state, the questions and the preview leave is
 * filled with the kept records, the most recent first.
 */
export const SNAPSHOT_LIMIT = 12_000_000;
/** The pages a thread streams to at most, and the pages that follow the attention of the threads at most. */
export const MAX_PAGES = 8;

/** A secret of the server's, for the URL of the page or for its requests. */
function secret(): string { return randomBytes(32).toString("base64url"); }

function json(response: ServerResponse, status: number, value: unknown): void {
	response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
	response.end(JSON.stringify(value));
}

/** A thread as a page that joins it is sent it first. */
function snapshotOf(thread: Thread): RecordData {
	const snapshot = { type: "snapshot", events: [] as RecordData[], active: thread.preview.snapshot(), dialogs: thread.child.dialogs.replay(), state: thread.state.snapshot(), exited: thread.child.exited, code: thread.child.exitCode, signal: thread.child.exitSignal, permissionCommand: thread.child.permissionCommand, truncated: false };
	// Each record kept takes its bytes and a comma; `false` is the longer value `truncated` may take.
	let room = SNAPSHOT_LIMIT - Buffer.byteLength(JSON.stringify(snapshot));
	let first = thread.events.length;
	while (first > 0 && thread.events[first - 1].bytes + 1 <= room) room -= thread.events[--first].bytes + 1;
	snapshot.events = thread.events.slice(first).map((kept) => kept.record);
	snapshot.truncated = thread.truncated || first > 0;
	return snapshot;
}

/**
 * What a thread asks of the user's attention, from the server's own state of it and never from
 * what a model writes: a question waits (`input`), a run goes (`working`), a run ended while no
 * page showed the thread (`done`), its process ended (`exited`, with its status or its signal).
 * Its name is the server's own (`Fil N`).
 */
function attentionOf(thread: Thread): RecordData {
	return { id: thread.id, name: thread.name, input: thread.child.dialogs.waiting > 0, working: thread.state.runs(), done: thread.unseen, exited: thread.child.exited, code: thread.child.exitCode, signal: thread.child.exitSignal };
}

/**
 * Asks pi again for its state and for the stats of its session, held in the thread's state and
 * sent to its pages (`session_state`): pi says no change of its model over RPC. One asking at a
 * time; one asked for meanwhile follows it once. What pi does not answer is said on the server's
 * console, unless the thread is ending, and the state keeps what it held of that part.
 */
function refresh(thread: Thread): void {
	if (thread.refreshing) { thread.again = true; return; }
	thread.refreshing = (async () => {
		do {
			thread.again = false;
			if (thread.child.closing) return;
			const [state, stats] = await Promise.allSettled([thread.child.command({ type: "get_state" }), thread.child.command({ type: "get_session_stats" })]);
			if (thread.child.closing) return;
			thread.state.takeSession(state.status === "fulfilled" ? state.value : undefined, stats.status === "fulfilled" ? stats.value : undefined);
			for (const answer of [state, stats]) if (answer.status === "rejected") console.error(`[${thread.name}] Pi n’a pas redit l’état de sa session : ${answer.reason instanceof Error ? answer.reason.message : String(answer.reason)}`);
			const record = { type: "session_state", session: thread.state.snapshot().session };
			for (const client of thread.clients) stream(client, record);
		} while (thread.again);
	})().finally(() => { thread.refreshing = undefined; });
}

function stream(response: ServerResponse, record: RecordData): void {
	if (response.destroyed || response.writableEnded) return;
	// A slow tab reconnects to a snapshot instead of growing the server's write queue.
	if (response.writableLength > 16_000_000) { response.destroy(); return; }
	response.write(`${JSON.stringify(record)}\n`);
}

/**
 * `announce` is told each new one-time address, once the one before has opened a page: the
 * address a page that lost its key (a reload) is opened at again.
 */
export async function startGui(options: { port?: number; cwd?: string; env?: NodeJS.ProcessEnv; launch?: Launch; packageRoot?: string; requestMs?: number; announce?: (url: string) => void } = {}) {
	// The key never leaves the server but in the answer that trades a one-time code for it: the
	// browser writes the address it opens, fragment included, to its history and its sessions,
	// and a code written there has opened its page already.
	const key = secret();
	let code = secret();
	const threads = new Map<string, Thread>();
	const starting = new Set<ThreadChild>();
	/** The pages that follow the attention of every thread, each on one stream. */
	const attention = new Set<ServerResponse>();
	/**
	 * Sends the attention streams what a thread of the list now asks of the user, once it changed:
	 * a change of its state, not each record of its child.
	 */
	const noticed = (thread: Thread): void => {
		if (threads.get(thread.id) !== thread) return;
		const entry = attentionOf(thread);
		const text = JSON.stringify(entry);
		if (text === thread.attention) return;
		thread.attention = text;
		for (const page of attention) stream(page, { type: "thread", thread: entry });
	};
	const cwd = options.cwd ?? process.cwd();
	const env: NodeJS.ProcessEnv = { ...(options.env ?? process.env), PI_OFFLINE: "1" };
	// A GUI launched inside an agent's shell is a new lead, not a member of its team.
	for (const name of Object.keys(env)) if (options.env === undefined && name.startsWith("SEPIA_")) delete env[name];
	let origin = "";
	let ending = false;
	let count = 0;
	/** The requests read whole that act on the threads, until they are answered: a server that stops answers each before it closes the connections. */
	const acting = new Set<Promise<void>>();
	// Node looks for requests past their time once in this many milliseconds: 30 000 unless told.
	const server = createServer({ connectionsCheckingInterval: 1_000 }, async (request, response) => {
		let answered: (() => void) | undefined;
		response.setHeader("Content-Security-Policy", CSP);
		response.setHeader("X-Content-Type-Options", "nosniff");
		response.setHeader("Referrer-Policy", "no-referrer");
		response.setHeader("Cache-Control", "no-store");
		response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		response.setHeader("X-Frame-Options", "DENY");
		try {
			const route = request.url ?? "";
			const api = route.startsWith("/api/");
			if (!allowedRequest(request, origin, route === "/api/key" ? undefined : key, api)) throw new GuiError(403, "Accès refusé.");
			if (ending) throw new GuiError(503, STOPPING);
			if (!api) {
				const asset = PAGE.get(route);
				if (request.method !== "GET" || !asset) throw new GuiError(404, "Page introuvable.");
				const read = readRegularFile(fileURLToPath(asset.file), 512_000);
				if (!("text" in read)) throw new GuiError(500, "Page indisponible.");
				response.writeHead(200, { "Content-Type": asset.type }); response.end(asset.strip ? stripTypeScriptTypes(read.text) : read.text); return;
			}
			// POST makes browsers send Origin even for the event stream. EventSource cannot
			// carry our header; fetch reads these newline-delimited JSON records instead.
			if (request.method !== "POST") throw new GuiError(405, "Utilisez POST.");
			if (request.headers["content-type"] !== "application/json") throw new GuiError(415, "JSON requis.");
			const { data, length } = await body(request, route === "/api/command" ? COMMAND_BODY_LIMIT : BODY_LIMIT);
			// Nothing begins once the server stops: a body that arrives meanwhile starts no thread.
			if (ending) throw new GuiError(503, STOPPING);
			let settle!: () => void;
			const answering = new Promise<void>((resolve) => { settle = resolve; });
			acting.add(answering);
			answered = () => { acting.delete(answering); settle(); };
			if (!object(data)) throw new GuiError(400, "Objet JSON requis.");
			// Only a command that carries images takes their room: body() gave it to /api/command alone.
			if (length > BODY_LIMIT && !(object(data.command) && Object.hasOwn(data.command, "images"))) throw new GuiError(413, "Requête trop volumineuse.");
			if (route === "/api/key") {
				if (Object.keys(data).join(",") !== "code") throw new GuiError(400, "Code requis.");
				if (!sameSecret(data.code, code)) throw new GuiError(403, "Cette adresse a déjà servi : ouvrez la dernière adresse à usage unique que le serveur a affichée.");
				code = secret();
				options.announce?.(`${origin}/#${code}`);
				json(response, 200, { key }); return;
			}
			if (route === "/api/threads") {
				json(response, 200, { threads: [...threads.values()].map((thread) => ({ id: thread.id, name: thread.name, exited: thread.child.exited, questions: thread.child.dialogs.replay().length })) }); return;
			}
			if (route === "/api/new") {
				if (threads.size + starting.size >= 16) throw new GuiError(429, "Terminez un fil avant d’en créer un autre (limite : 16).");
				const thread = { id: randomUUID(), name: `Fil ${++count}`, events: [], bytes: 0, truncated: false, state: new ThreadState(), preview: new AssistantPreview(), clients: new Set<ServerResponse>(), unseen: false } as unknown as Thread;
				// A child's error output is the server's own: its console, under the name of the thread.
				thread.child = new ThreadChild({ launch: options.launch ?? checkoutLaunch, cwd, env, requestMs: options.requestMs, running: () => thread.state.runs(), log: (line) => console.error(`[${thread.name}] ${line}`), emit(record) {
					thread.state.take(record);
					// A run that ends while no page shows the thread is one nobody has seen end.
					if (record.type === "agent_settled" && thread.clients.size === 0) thread.unseen = true;
					noticed(thread);
					// A run that settled or a compaction that ended changed the context, the tokens, the cost.
					if (record.type === "agent_settled" || record.type === "compaction_end") refresh(thread);
					// A record passed over that the page would not have kept is said on the console alone.
					const passedOver = record.type === "record_skipped";
					if (record.type === "message_start") {
						clearPreview(thread);
						if (ending) return;
						thread.preview.start(record.message);
						for (const client of thread.clients) stream(client, thread.preview.snapshot() ?? { type: "assistant_preview", blocks: [] });
						return;
					}
					if (passedOver && record.recordType === "message_start") {
						clearPreview(thread);
						if (!ending) {
							thread.preview.start({ role: "assistant" });
							publishPreview(thread);
						}
						return;
					}
					if (record.type === "message_update" || (passedOver && record.recordType === "message_update")) {
						if (!ending && (passedOver ? thread.preview.miss() : thread.preview.update(record.assistantMessageEvent))) publishPreview(thread);
						return;
					}
					if (passedOver && !KEPT.has(String(record.recordType))) return;
					if (!FORWARDED.has(String(record.type))) return;
					if (record.type === "message_end" || record.type === "child_exit" || record.type === "agent_settled" || (passedOver && record.recordType === "message_end")) clearPreview(thread);
					if (passedOver || (KEPT.has(String(record.type)) && !HELD.has(String(record.method)))) {
						const bytes = Buffer.byteLength(JSON.stringify(record));
						thread.events.push({ record, bytes }); thread.bytes += bytes;
						while (thread.bytes > 8_000_000 || thread.events.length > 1000) { thread.bytes -= thread.events.shift()!.bytes; thread.truncated = true; }
					}
					for (const client of thread.clients) stream(client, record);
				} });
				starting.add(thread.child);
				try { await thread.child.trust(options.packageRoot ?? PACKAGE_ROOT); } finally { starting.delete(thread.child); }
				if (ending) { await thread.child.stop(); throw new GuiError(503, STOPPING); }
				threads.set(thread.id, thread);
				noticed(thread);
				json(response, 201, { id: thread.id, name: thread.name, permissionCommand: thread.child.permissionCommand }); return;
			}
			// A page's one stream carries every thread: a stream for each thread would take the
			// browser's six connections to the server, and its requests would wait behind them.
			if (route === "/api/attention") {
				if (attention.size >= MAX_PAGES) throw new GuiError(429, "Trop de pages ouvertes : fermez-en une.");
				response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8" });
				attention.add(response);
				stream(response, { type: "snapshot", threads: [...threads.values()].map(attentionOf) });
				const heartbeat = setInterval(() => stream(response, { type: "heartbeat" }), 15_000);
				response.on("close", () => { clearInterval(heartbeat); attention.delete(response); });
				return;
			}
			const thread = typeof data.thread === "string" ? threads.get(data.thread) : undefined;
			if (!thread) throw new GuiError(404, "Fil introuvable.");
			if (route === "/api/events") {
				if (thread.clients.size >= MAX_PAGES) throw new GuiError(429, "Trop de pages ouvertes pour ce fil.");
				response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8" });
				thread.clients.add(response);
				// A page that opens the thread shows it: a run that ended unseen is seen now.
				thread.unseen = false;
				noticed(thread);
				stream(response, snapshotOf(thread));
				refresh(thread);
				const heartbeat = setInterval(() => stream(response, { type: "heartbeat" }), 15_000);
				response.on("close", () => { clearInterval(heartbeat); thread.clients.delete(response); });
				return;
			}
			if (route === "/api/command") {
				const answer = await thread.child.command(data.command);
				// pi says no change of its model or of its thinking level over RPC: the state asks again.
				if (object(data.command) && (data.command.type === "set_model" || data.command.type === "set_thinking_level")) refresh(thread);
				json(response, 200, { data: answer }); return;
			}
			if (route === "/api/answer") { thread.child.dialogs.answer(data.response); json(response, 200, {}); return; }
			if (route === "/api/end") {
				await thread.child.stop();
				for (const client of thread.clients) client.end();
				threads.delete(thread.id);
				for (const page of attention) stream(page, { type: "gone", id: thread.id });
				json(response, 200, {}); return;
			}
			throw new GuiError(404, "Adresse introuvable.");
		} catch (error) {
			if (response.headersSent || response.destroyed) { response.destroy(); return; }
			// What fails while the server stops fails because it stops: the children it waited for are the ones it ended.
			if (ending && answered !== undefined) { json(response, 503, { error: STOPPING }); return; }
			json(response, error instanceof GuiError ? error.status : 500, { error: error instanceof GuiError ? error.message : "Erreur du serveur." });
		} finally { answered?.(); }
	});
	server.requestTimeout = 30_000;
	server.headersTimeout = 10_000;
	await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.port ?? 0, "127.0.0.1", () => { server.removeListener("error", reject); resolve(); }); });
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("No TCP address");
	origin = `http://127.0.0.1:${address.port}`;
	let closing: Promise<void> | undefined;
	return {
		origin, key,
		/** The one-time address that opens a page now. */
		get url(): string { return `${origin}/#${code}`; },
		close(): Promise<void> {
			if (closing) return closing;
			ending = true;
			closing = (async () => {
				await Promise.all([...threads.values()].map((thread) => thread.child.stop()).concat([...starting].map((child) => child.stop())));
				// Each request that acts on a thread answers before the connections are cut: once the
				// children are stopped, nothing it waits for is left.
				if (acting.size > 0) await Promise.all(acting);
				for (const thread of threads.values()) {
					clearPreview(thread);
					for (const client of thread.clients) client.end();
				}
				for (const page of attention) page.end();
				threads.clear();
				const stopped = new Promise<void>((resolve) => server.close(() => resolve()));
				server.closeAllConnections(); await stopped;
			})();
			return closing;
		},
	};
}

// node runs the file a link leads to, and keeps the link in the script it hands this one: the
// script is this server when it reaches this very file (a data root reached through a link).
if (process.argv[1] !== undefined && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	try {
		const configuration = launchOptions(process.argv.slice(2), PACKAGE_ROOT, checkoutLaunch);
		process.exitCode = await untilShutdown(async () => {
			const gui = await startGui({ ...configuration, announce: (url) => console.log(`Cette adresse a servi. Pour une autre page, ou une page rechargée, qui perd sa clé :\n${url}`) });
			console.log(`Ouvrez cette adresse privée dans votre navigateur ; elle ne sert qu’une fois :\n${gui.url}`);
			return gui;
		});
	} catch (error) { console.error(`Impossible de démarrer l’interface locale. ${error instanceof Error ? error.message : ""}`); process.exitCode = 1; }
}
