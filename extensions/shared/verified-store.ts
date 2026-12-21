/**
 * A package that runs from a store of the standalone binary is, for as long as a process runs pi
 * on it, what the carrier verified when that process started.
 *
 * pi reads the package again at a reload, at /new, /resume and /fork, and when it starts a
 * subagent: its manifest, the extensions the manifest lists, what they import, the rules and the
 * instructions it ships. pi passes over an extension it does not find and drops one it cannot
 * load, and goes on: a source removed, moved or given the text of another, a manifest edited, the
 * store or its data root moved or removed under a live session would each have the next session
 * run without the permission checks. So the first load of the package in a process keeps what
 * the package holds outside its dependencies (`node_modules`), which the carrier has just
 * verified in full: a file by its size and its sha256, a link by the text it holds, a folder as a
 * folder. The package is held to that whenever pi is about to read it again: when a session is
 * shut down for a reload or for another session, when a session starts that is not the first of
 * the process, and before a subagent starts. A difference at a reload or at a session's start
 * ends the process with status 127, naming the first entry, in the order of their paths, that
 * is missing, has changed or was added; before a subagent, the subagent is not started and the
 * process goes on.
 *
 * Every extension of the package holds its sessions so, and each start also asks whether the
 * permission checks of this package are in the session: whichever extension of the package pi
 * did load ends a session pi started without them. A checkout is not held: editing its sources
 * and reloading is how it is worked on.
 *
 * What is kept lives on globalThis, as `state.ts` keeps what a conversation carries: each
 * extension is a module of its own, and a reload makes every module anew.
 */

import { readlinkSync, realpathSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { runsFromAStore } from "./carrier.ts";
import { entryPath, folderEntries } from "./folder-entries.ts";
import { desktopStore, digestOfRegularFile } from "./regular-file.ts";

/** The root of this package: two folders above this file. */
const PACKAGE_ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
/** The folder of the package's dependencies, at its root: not held here. */
const DEPENDENCIES = "node_modules";
/** The status a process ends with when its store changed, as the store's launcher ends at a source it does not know. */
export const STORE_CHANGED_STATUS = 127;
/** The moments pi reads the package again after a session is shut down: every reason but `quit`. */
const READ_AGAIN = new Set(["reload", "new", "resume", "fork"]);

/**
 * What the package holds, by the path of each entry from its root: the bytes of its names, each
 * byte one character, joined by `/`. The root itself, when it cannot be listed, is the empty
 * path.
 */
export type PackageEntries = Map<string, string>;

/** An entry as it is kept: a folder, a file by its size and its digest, a link by its text. */
function described(at: Buffer, kind: "file" | "directory" | "link" | "other", kept: string | undefined): string {
	if (kind === "directory") return "folder";
	if (kind === "link") {
		try {
			return `link ${readlinkSync(at, { encoding: "buffer" }).toString("latin1")}`;
		} catch (error) {
			return `unreadable ${(error as NodeJS.ErrnoException).code ?? String(error)}`;
		}
	}
	if (kind !== "file") return "other";
	// A file of another size than the one kept is not read: it has changed.
	const size = kept?.startsWith("file ") ? Number(kept.split(" ")[1]) : undefined;
	const digest = digestOfRegularFile(at, size);
	if ("problem" in digest) return digest.problem === "not a regular file" ? "other" : `unreadable ${digest.problem}`;
	return digest.sha256 === undefined ? `file ${digest.size}` : `file ${digest.size} ${digest.sha256}`;
}

/**
 * The entries of the package at `root`, its dependencies left out. Given what was kept, a file
 * whose size is not the one kept is described by its size alone.
 */
export function packageEntries(root: string, kept?: PackageEntries): PackageEntries {
	const found: PackageEntries = new Map();
	const visit = (folder: Buffer, prefix: string): void => {
		let listed: ReturnType<typeof folderEntries>;
		try {
			listed = folderEntries(folder);
		} catch (error) {
			found.set(prefix, `unlisted ${(error as NodeJS.ErrnoException).code ?? String(error)}`);
			return;
		}
		for (const entry of listed) {
			const name = entry.bytes.toString("latin1");
			if (prefix === "" && name === DEPENDENCIES) continue;
			const key = prefix === "" ? name : `${prefix}/${name}`;
			const at = entryPath(folder, entry.bytes);
			const what = described(at, entry.kind, kept?.get(key));
			found.set(key, what);
			if (what === "folder") visit(at, key);
		}
	};
	visit(Buffer.from(root, "utf8"), "");
	return found;
}

/** What an entry is, as a change is told. */
const KINDS: Record<string, string> = { folder: "a folder", file: "a file", link: "a symbolic link" };

/** Paths in the order a walk that lists each folder by the bytes of its names meets them. */
function byPath(left: string, right: string): number {
	const a = left === "" ? [] : left.split("/");
	const b = right === "" ? [] : right.split("/");
	for (let at = 0; at < Math.min(a.length, b.length); at++) {
		if (a[at] !== b[at]) return a[at] < b[at] ? -1 : 1;
	}
	return a.length - b.length;
}

/**
 * The first entry of the package at `root`, in the order of their paths, that is not what was
 * kept: missing, changed, or added; undefined when the package holds what was kept.
 */
export function firstChange(kept: PackageEntries, root: string): string | undefined {
	const now = packageEntries(root, kept);
	for (const key of [...new Set([...kept.keys(), ...now.keys()])].sort(byPath)) {
		const before = kept.get(key);
		const after = now.get(key);
		if (before === after) continue;
		const where = JSON.stringify(key === "" ? root : path.join(root, Buffer.from(key, "latin1").toString("utf8")));
		if (after?.startsWith("unlisted ")) return `${where} cannot be listed (${after.slice("unlisted ".length)})`;
		if (after === undefined) return `${where} is missing`;
		if (before === undefined) return `${where} was added`;
		if (after.startsWith("unreadable ")) return `${where} cannot be read (${after.slice("unreadable ".length)})`;
		const kind = (described: string): string => KINDS[described.split(" ")[0]] ?? "something else";
		return kind(before) === kind(after) ? `${where} has changed` : `${where} was ${kind(before)} and is now ${kind(after)}`;
	}
	return undefined;
}

/** What a process keeps of a store it runs from, by the root of its package. */
interface Held {
	entries: PackageEntries;
	/** The first session that started in the process: the load before it has just kept the entries. */
	firstStart: object | undefined;
	/** The events already answered: each extension of the package is handed the same one. */
	answered: WeakSet<object>;
}

const HELD = Symbol.for("sepia: the store of this process, as its start verified it");

function realOrSelf(target: string): string {
	try {
		return realpathSync(target);
	} catch {
		return target;
	}
}

/** The commands pi lists, each with the file it comes from. */
type Listed = { name?: unknown; sourceInfo?: { path?: unknown } }[];

/** How a package that runs from a store holds the sessions of its process to that store. */
export interface StoreHold {
	/** The root of the package, as the kernel reaches it. */
	root: string;
	/** The first entry that is not what this process verified, or undefined. */
	change(): string | undefined;
	/** At a session's start: the store as verified, unless it is the first start of the process, and the permission checks of this package registered in the session. */
	atSessionStart(event: object, pi: Pick<ExtensionAPI, "getCommands">): void;
	/** At a session's end before pi reads the package again: the store as verified. */
	atSessionShutdown(event: { reason?: unknown }): void;
}

function end(reason: string): never {
	process.stderr.write(`sepia: ${reason}\n`);
	process.exit(STORE_CHANGED_STATUS);
}

/**
 * The hold of the store this package runs from, made the first time it is asked for in the
 * process: what the package holds is kept then. Undefined for a package that runs from no store.
 */
export function holdToTheVerifiedStore(packageRoot: string = PACKAGE_ROOT): StoreHold | undefined {
	if (!desktopStore && !runsFromAStore(packageRoot)) return undefined;
	const root = realOrSelf(packageRoot);
	const stores = ((globalThis as Record<symbol, unknown>)[HELD] ??= new Map<string, Held>()) as Map<string, Held>;
	let held = stores.get(root);
	if (held === undefined) {
		held = { entries: packageEntries(root), firstStart: undefined, answered: new WeakSet() };
		stores.set(root, held);
	}
	const kept = held;
	const change = (): string | undefined => firstChange(kept.entries, root);
	const endIfChanged = (moment: string): void => {
		const changed = change();
		if (changed !== undefined) {
			end(`the store this process runs from is no longer what it verified when it started: ${changed}. ${moment} would read it again, so the process ends here rather than run a session without the checks it was started with. \`sepia self verify\` says what changed in the store.`);
		}
	};
	return {
		root,
		change,
		atSessionStart(event, pi) {
			if (kept.answered.has(event)) return;
			kept.answered.add(event);
			if (kept.firstStart === undefined) kept.firstStart = event;
			else endIfChanged("This session's start");
			const listed: unknown = pi.getCommands();
			const registered = (Array.isArray(listed) ? (listed as Listed) : []).some(
				(command) => typeof command.name === "string" && /^permissions(?::\d+)?$/.test(command.name) && typeof command.sourceInfo?.path === "string" && realOrSelf(command.sourceInfo.path).startsWith(`${root}${path.sep}`),
			);
			if (!registered) end(`the permission checks of ${JSON.stringify(root)} are not in this session: pi did not load them, and the session ends here rather than run without them.`);
		},
		atSessionShutdown(event) {
			if (typeof event.reason !== "string" || !READ_AGAIN.has(event.reason) || kept.answered.has(event)) return;
			kept.answered.add(event);
			endIfChanged(event.reason === "reload" ? "The reload" : `The ${event.reason} session`);
		},
	};
}

/** For an extension of the package: its sessions held to the store it runs from, as above, and the hold. Nothing for a checkout. */
export function holdSessionsToTheVerifiedStore(pi: ExtensionAPI): StoreHold | undefined {
	const hold = holdToTheVerifiedStore();
	if (hold === undefined) return undefined;
	pi.on("session_start", (event) => hold.atSessionStart(event, pi));
	pi.on("session_shutdown", (event) => hold.atSessionShutdown(event));
	return hold;
}
