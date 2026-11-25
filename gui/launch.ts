import { realpathSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { runsFromAStore } from "../extensions/shared/carrier.ts";
import type { Launch } from "./child.ts";
import { GuiError } from "./protocol.ts";

/** The word the carrier's launcher starts the server with: the server then reads the folders of later shortcuts on its standard input. */
export const LAUNCHED = "--launched";
/** What a line of the launcher holds at most, its line end included: `dossier\t`, a path of 4096 bytes, and room. */
export const MAX_LAUNCHER_LINE = 4110;
/** What the server says of a line of the launcher it does not take: never the line itself. */
export const LAUNCHER_LINE_IGNORED = "ligne du lanceur ignorée";
/** What the server says of a folder the launcher proposes that the check refuses: never the folder. */
export const LAUNCHER_FOLDER_REFUSED = "dossier proposé par le lanceur refusé";

/** Internal CLI configuration is captured once by the host, never by a request. */
export function launchOptions(args: readonly string[], packageRoot: string, checkout: Launch): { port: number; packageRoot: string; launch: Launch; launched: boolean } {
	const values = new Map<string, string>();
	let launched = false;
	for (let i = 0; i < args.length; i += 2) {
		const name = args[i];
		if (name === LAUNCHED && !launched) {
			// The one word that stands alone.
			launched = true;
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
		return { port: Number(port), packageRoot, launch: checkout, launched };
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
	return { port: Number(port), packageRoot: pkg, launch, launched };
}

const LAUNCHER_LINE = /^dossier\t(\/[^\0\n]*)\n$/;

/**
 * Reads the folders the launcher hands the server on its standard input, one line each,
 * `dossier\t<absolute path>\n` of MAX_LAUNCHER_LINE bytes at most: each path is a proposal
 * (`propose`), which the page's click alone adds; anything else is said by a fixed text and
 * dropped. Nothing of a line is said: a folder is the user's, and the server's outputs go to a
 * journal. The proposals are made one at a time, in the order of the lines. The answer stops
 * the reading.
 */
export function readLauncherLines(input: NodeJS.ReadableStream & { destroy?: () => void }, propose: (path: string) => Promise<unknown>, say: (text: string) => void): () => void {
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let held: Buffer[] = [];
	let size = 0;
	let skipping = false;
	let order: Promise<unknown> = Promise.resolve();
	const line = (bytes: Buffer) => {
		let text: string;
		try { text = decoder.decode(bytes); } catch { say(LAUNCHER_LINE_IGNORED); return; }
		const matched = LAUNCHER_LINE.exec(text);
		if (matched === null) { say(LAUNCHER_LINE_IGNORED); return; }
		const path = matched[1];
		order = order.then(() => propose(path)).catch(() => say(LAUNCHER_FOLDER_REFUSED));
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
					// Too long to be a line of the launcher: said once, and dropped to its end.
					skipping = true;
					held = [];
					say(LAUNCHER_LINE_IGNORED);
				} else held.push(piece);
			}
			if (end < 0) return;
			if (!skipping) line(Buffer.concat(held));
			held = [];
			size = 0;
			skipping = false;
			from = end + 1;
		}
	};
	const ended = () => {
		if (size > 0) say(LAUNCHER_LINE_IGNORED);
		held = [];
		size = 0;
	};
	input.on("data", data);
	input.on("end", ended);
	return () => {
		input.removeListener("data", data);
		input.removeListener("end", ended);
		input.destroy?.();
	};
}
