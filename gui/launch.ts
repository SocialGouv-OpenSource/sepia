import { realpathSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { runsFromAStore } from "../extensions/shared/carrier.ts";
import type { Launch } from "./child.ts";
import { MAX_PROPOSALS } from "./folders.ts";
import { GuiError } from "./protocol.ts";

/** The word the carrier's launcher starts the server with: the server then reads the folders of later shortcuts on its standard input. */
export const LAUNCHED = "--launched";
/** The word the desktop application starts the server with: as LAUNCHED, and no starting folder — the draft takes the folder used last, the desktop being started from no project. */
export const DESKTOP = "--desktop";
/** What a line of the launcher holds at most, its line end included: `dossier\t`, a path of 4096 bytes, and room. */
export const MAX_LAUNCHER_LINE = 4110;
/** What the server says of a line of the launcher it does not take: never the line itself. */
export const LAUNCHER_LINE_IGNORED = "ligne du lanceur ignorée";
/** What the server says of a folder the launcher proposes that the check refuses: never the folder. */
export const LAUNCHER_FOLDER_REFUSED = "dossier proposé par le lanceur refusé";

/**
 * Internal CLI configuration is captured once by the host, never by a request. `start: false`
 * says the server takes no starting folder (DESKTOP).
 */
export function launchOptions(args: readonly string[], packageRoot: string, checkout: Launch): { port: number; packageRoot: string; launch: Launch; launched: boolean; start?: false } {
	const values = new Map<string, string>();
	let launched = false;
	let desktop = false;
	for (let i = 0; i < args.length; i += 2) {
		const name = args[i];
		if ((name === LAUNCHED || name === DESKTOP) && !launched) {
			// The words that stand alone: one of them, once.
			launched = true;
			desktop = name === DESKTOP;
			i -= 1;
			continue;
		}
		if (!["--port", "--launcher", "--package-root"].includes(name) || values.has(name) || args[i + 1] === undefined) throw new Error("Usage : sepia self gui [--port N].");
		values.set(name, args[i + 1]);
	}
	const port = values.get("--port") ?? "0";
	if (!/^\d+$/.test(port) || Number(port) > 65535) throw new Error("Le port doit être compris entre 0 et 65535.");
	const launcher = values.get("--launcher");
	const pkg = values.get("--package-root");
	if ((launcher === undefined) !== (pkg === undefined)) throw new Error("Le lanceur et le paquet doivent être fournis ensemble.");
	if (launcher === undefined || pkg === undefined) {
		if (runsFromAStore(resolve(packageRoot))) throw new Error("Démarrez cette interface avec sepia self gui.");
		return { port: Number(port), packageRoot, launch: checkout, launched, ...(desktop ? { start: false as const } : {}) };
	}
	if (!isAbsolute(launcher) || !isAbsolute(pkg)) throw new Error("Le lanceur et le paquet exigent des chemins absolus.");
	if (realpathSync(pkg) !== realpathSync(packageRoot)) throw new Error("Le paquet ne contient pas ce serveur GUI.");
	const identity = statSync(launcher);
	if (!identity.isFile() || (identity.mode & 0o111) === 0) throw new Error("Le lanceur n’est pas un fichier exécutable.");
	const launch: Launch = (threadArgs) => {
		// This detects a replacement between starts; it does not pin an executable or close
		// the same-user race between this look and spawn. Existing threads keep running.
		try {
			const current = statSync(launcher);
			if (current.dev !== identity.dev || current.ino !== identity.ino || current.size !== identity.size || current.mtimeMs !== identity.mtimeMs || current.ctimeMs !== identity.ctimeMs) throw new Error("changed");
		} catch { throw new GuiError(502, "Le lanceur a changé ou a été déplacé. Redémarrez l’interface avec sepia self gui."); }
		return { program: launcher, args: ["--pi=embedded", "--", ...threadArgs] };
	};
	return { port: Number(port), packageRoot: pkg, launch, launched, ...(desktop ? { start: false as const } : {}) };
}

const LAUNCHER_LINE = /^dossier\t(\/[^\0\n]*)\n$/;

/** What the server says of lines of the launcher it leaves while MAX_WAITING_LINES wait for their proposal: never the lines. */
export const LAUNCHER_LINES_DROPPED = "lignes du lanceur laissées : trop de dossiers en attente";
/**
 * The lines of the launcher that wait for their proposal at most: the proposals kept at most,
 * since a line past them would push an older proposal out. While a line waits, the input is not
 * read; a line past the bound in a piece already read is dropped and counted.
 */
export const MAX_WAITING_LINES = MAX_PROPOSALS;
/** The time within which each notice of the reader is said at most once more, the lines it stands for counted. */
export const LAUNCHER_NOTICE_MS = 10_000;

/**
 * Reads the folders the launcher hands the server on its standard input, one line each,
 * `dossier\t<absolute path>\n` of MAX_LAUNCHER_LINE bytes at most: each path is a proposal
 * (`propose`), which the page's click alone adds; anything else is said by a fixed text and
 * dropped. Nothing of a line is said: a folder is the user's, and the server's outputs go to a
 * journal. The proposals are made one at a time, in the order of the lines, each in a turn of
 * the event loop of its own; while one is made or waits, the input is not read, so that whatever
 * writes there waits on the pipe instead of filling the server's memory. Each notice is said at
 * once, then at most once per LAUNCHER_NOTICE_MS with the count of what it stands for. The answer
 * stops the reading: no proposal starts after it, and the notices left are said.
 */
export function readLauncherLines(input: NodeJS.ReadableStream & { destroy?: () => void }, propose: (path: string) => Promise<unknown>, say: (text: string) => void, noticeMs = LAUNCHER_NOTICE_MS): () => void {
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let held: Buffer[] = [];
	let size = 0;
	let skipping = false;
	let stopped = false;
	let proposing = false;
	const waiting: string[] = [];
	const notices = new Map<string, { more: number; timer: NodeJS.Timeout | undefined }>();
	// Called for a notice that is there: its timer, or the reader's stop.
	const flush = (text: string) => {
		const notice = notices.get(text) as { more: number; timer: NodeJS.Timeout | undefined };
		if (notice.more === 0) { notices.delete(text); return; }
		say(`${text} (${notice.more} de plus)`);
		notice.more = 0;
		if (!stopped) notice.timer = setTimeout(flush, noticeMs, text).unref();
	};
	const notice = (text: string) => {
		const known = notices.get(text);
		if (known !== undefined) { known.more += 1; return; }
		say(text);
		notices.set(text, { more: 0, timer: setTimeout(flush, noticeMs, text).unref() });
	};
	const next = async () => {
		// One loop at a time, whatever feeds a piece while the input is paused.
		if (proposing) return;
		proposing = true;
		try {
			while (waiting.length > 0) {
				// A turn of the loop between two proposals: a signal, a request and the reader's stop are not held behind the lines.
				await new Promise((resolve) => setImmediate(resolve));
				const path = waiting.shift();
				// The reader was stopped meanwhile: it emptied the lines that waited.
				if (path === undefined) break;
				try { await propose(path); } catch { notice(LAUNCHER_FOLDER_REFUSED); }
			}
		} finally { proposing = false; }
		input.resume();
	};
	const line = (bytes: Buffer) => {
		let text: string;
		try { text = decoder.decode(bytes); } catch { notice(LAUNCHER_LINE_IGNORED); return; }
		const matched = LAUNCHER_LINE.exec(text);
		if (matched === null) { notice(LAUNCHER_LINE_IGNORED); return; }
		if (waiting.length >= MAX_WAITING_LINES) { notice(LAUNCHER_LINES_DROPPED); return; }
		waiting.push(matched[1]);
	};
	const data = (chunk: Buffer | string) => {
		const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
		let from = 0;
		for (;;) {
			const end = bytes.indexOf(10, from);
			const piece = bytes.subarray(from, end < 0 ? bytes.length : end + 1);
			if (!skipping) {
				size += piece.length;
				if (size > MAX_LAUNCHER_LINE) {
					// Too long to be a line of the launcher: said, and dropped to its end.
					skipping = true;
					held = [];
					notice(LAUNCHER_LINE_IGNORED);
				} else held.push(piece);
			}
			if (end < 0) break;
			if (!skipping) line(Buffer.concat(held));
			held = [];
			size = 0;
			skipping = false;
			from = end + 1;
		}
		if (waiting.length > 0) {
			input.pause();
			void next();
		}
	};
	const ended = () => {
		if (size > 0) notice(LAUNCHER_LINE_IGNORED);
		held = [];
		size = 0;
	};
	input.on("data", data);
	input.on("end", ended);
	return () => {
		stopped = true;
		waiting.length = 0;
		input.removeListener("data", data);
		input.removeListener("end", ended);
		input.destroy?.();
		for (const [text, each] of [...notices]) {
			clearTimeout(each.timer);
			flush(text);
		}
	};
}
