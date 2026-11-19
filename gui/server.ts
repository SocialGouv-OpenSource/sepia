import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { readRegularFile } from "../extensions/shared/regular-file.ts";
import { ThreadChild, type Launch } from "./child.ts";
import { type RecordData } from "./dialogs.ts";
import { GuiError, object } from "./protocol.ts";
import { allowedRequest, CSP, sameSecret } from "./security.ts";

const PACKAGE_ROOT = fileURLToPath(new URL("../", import.meta.url));
const SCRIPT = "text/javascript; charset=utf-8";
/** The files the page is made of, by the path the page asks for them at; `strip` is a TypeScript module served as JavaScript. */
const PAGE = new Map<string, { file: URL; type: string; strip?: true }>([
	["/", { file: new URL("./page/index.html", import.meta.url), type: "text/html; charset=utf-8" }],
	["/app.js", { file: new URL("./page/app.js", import.meta.url), type: SCRIPT }],
	["/text.js", { file: new URL("./page/text.js", import.meta.url), type: SCRIPT }],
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
	events: RecordData[];
	bytes: number;
	truncated: boolean;
	active?: RecordData;
	clients: Set<ServerResponse>;
}

async function body(request: IncomingMessage): Promise<unknown> {
	let text = "";
	request.setEncoding("utf8");
	for await (const chunk of request) {
		text += chunk;
		if (text.length > 256_000) throw new GuiError(413, "Requête trop volumineuse.");
	}
	try { return JSON.parse(text); } catch { throw new GuiError(400, "JSON invalide."); }
}

/** The records a snapshot keeps: what the page shows of a conversation once it is over. */
const KEPT = new Set(["message_end", "extension_ui_request"]);

/** A secret of the server's, for the URL of the page or for its requests. */
function secret(): string { return randomBytes(32).toString("base64url"); }

function json(response: ServerResponse, status: number, value: unknown): void {
	response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
	response.end(JSON.stringify(value));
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
	const cwd = options.cwd ?? process.cwd();
	const env: NodeJS.ProcessEnv = { ...(options.env ?? process.env), PI_OFFLINE: "1" };
	// A GUI launched inside an agent's shell is a new lead, not a member of its team.
	for (const name of Object.keys(env)) if (options.env === undefined && name.startsWith("PI_CLAW_")) delete env[name];
	let origin = "";
	let ending = false;
	let count = 0;
	// Node looks for requests past their time once in this many milliseconds: 30 000 unless told.
	const server = createServer({ connectionsCheckingInterval: 1_000 }, async (request, response) => {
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
			if (ending) throw new GuiError(503, "Le serveur s’arrête.");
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
			const data = await body(request);
			if (!object(data)) throw new GuiError(400, "Objet JSON requis.");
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
				const thread = { id: randomUUID(), name: `Fil ${++count}`, events: [], bytes: 0, truncated: false, clients: new Set<ServerResponse>() } as unknown as Thread;
				// A child's error output is the server's own: its console, under the name of the thread.
				thread.child = new ThreadChild({ launch: options.launch ?? checkoutLaunch, cwd, env, requestMs: options.requestMs, log: (line) => console.error(`[${thread.name}] ${line}`), emit(record) {
					// A record passed over that the page would not have kept is said on the console alone.
					const passedOver = record.type === "record_skipped";
					if (passedOver && !KEPT.has(String(record.recordType))) return;
					if (record.type === "message_update" || record.type === "message_start") thread.active = record;
					if (record.type === "message_end") thread.active = undefined;
					if (passedOver || KEPT.has(String(record.type))) {
						thread.events.push(record); thread.bytes += JSON.stringify(record).length;
						while (thread.bytes > 8_000_000 || thread.events.length > 1000) { thread.bytes -= JSON.stringify(thread.events.shift()).length; thread.truncated = true; }
					}
					for (const client of thread.clients) stream(client, record);
				} });
				starting.add(thread.child);
				try { await thread.child.trust(options.packageRoot ?? PACKAGE_ROOT); } finally { starting.delete(thread.child); }
				if (ending) { await thread.child.stop(); throw new GuiError(503, "Le serveur s’arrête."); }
				threads.set(thread.id, thread);
				json(response, 201, { id: thread.id, name: thread.name, permissionCommand: thread.child.permissionCommand }); return;
			}
			const thread = typeof data.thread === "string" ? threads.get(data.thread) : undefined;
			if (!thread) throw new GuiError(404, "Fil introuvable.");
			if (route === "/api/events") {
				if (thread.clients.size >= 8) throw new GuiError(429, "Trop de pages ouvertes pour ce fil.");
				response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8" });
				thread.clients.add(response);
				stream(response, { type: "snapshot", events: thread.events, active: thread.active, dialogs: thread.child.dialogs.replay(), exited: thread.child.exited, permissionCommand: thread.child.permissionCommand, truncated: thread.truncated });
				const heartbeat = setInterval(() => stream(response, { type: "heartbeat" }), 15_000);
				response.on("close", () => { clearInterval(heartbeat); thread.clients.delete(response); });
				return;
			}
			if (route === "/api/command") { json(response, 200, { data: await thread.child.command(data.command) }); return; }
			if (route === "/api/answer") { thread.child.dialogs.answer(data.response); json(response, 200, {}); return; }
			if (route === "/api/end") {
				await thread.child.stop();
				for (const client of thread.clients) client.end();
				threads.delete(thread.id); json(response, 200, {}); return;
			}
			throw new GuiError(404, "Adresse introuvable.");
		} catch (error) {
			if (response.headersSent || response.destroyed) { response.destroy(); return; }
			json(response, error instanceof GuiError ? error.status : 500, { error: error instanceof GuiError ? error.message : "Erreur du serveur." });
		}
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
				for (const thread of threads.values()) for (const client of thread.clients) client.end();
				threads.clear();
				const stopped = new Promise<void>((resolve) => server.close(() => resolve()));
				server.closeAllConnections(); await stopped;
			})();
			return closing;
		},
	};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2);
	if (args.length !== 0 && (args.length !== 2 || args[0] !== "--port" || !/^\d+$/.test(args[1]) || Number(args[1]) > 65535)) {
		console.error("Usage : node gui/server.ts [--port N]"); process.exitCode = 1;
	} else {
		try {
			const gui = await startGui({ port: args.length ? Number(args[1]) : 0, announce: (url) => console.log(`Cette adresse a servi. Pour une autre page, ou une page rechargée, qui perd sa clé :\n${url}`) });
			console.log(`Ouvrez cette adresse privée dans votre navigateur ; elle ne sert qu’une fois :\n${gui.url}`);
			for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void gui.close(); });
		} catch { console.error("Impossible de démarrer l’interface locale."); process.exitCode = 1; }
	}
}
