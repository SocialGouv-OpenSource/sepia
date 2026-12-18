/** Read only explicitly addressed, saved transcripts from this project's existing stores.
 * The supervisor gives a strict worker its project's read-only /session, never a host path. */
import { getAgentDir, type ExtensionContext, type SessionEntry, type SessionManager } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { type BigIntStats, closeSync, fstatSync, lstatSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parsedAsPi } from "../permissions/json-file.ts";
import { dataRootOf } from "./data-root.ts";
import { folderReader, holdFolder, withRegularDescriptor } from "./regular-file.ts";

type ReadonlySessionManager = ExtensionContext["sessionManager"];
export type SourceSession = Pick<SessionManager, "getSessionId" | "getLeafId" | "getBranch" | "getSessionFile"> & {
	getEntries?(): SessionEntry[];
	current?(): boolean;
};
export interface ProjectSources {
	readonly self: string;
	canPublish?(): boolean;
	read(key: string): SourceSession | undefined;
	list(): { keys: string[]; partial: boolean };
}

const MAX_FILE = 8 << 20, MAX_RECORDS = 32_768, HEAD = 32 << 10;
export const PROJECT_SOURCE_LIMIT = 64;
const MAX_NAMES = 2048, MAX_HEADERS = 128, MAX_MS = 300, PUBLISH_RESERVE = 2048;
type Store = { scope: "cli" | "gui" | "strict"; dir: string };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const sessionId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);

export function validProjectKey(k: unknown): k is string {
	if (typeof k !== "string" || k.length > 167 || k.includes("..")) return false;
	const match = /^(?:cli|gui|strict)\/([a-zA-Z0-9][a-zA-Z0-9_.-]*\.jsonl)$/.exec(k);
	return !!match && match[1].length <= 160;
}

function stores(cwd: string, broker: boolean, agent: string): Store[] {
	if (broker) return cwd === "/project" ? [{ scope: "strict", dir: "/session" }] : [];
	const privateRoot = join(dataRootOf(process.env), "gui-private");
	if (cwd === privateRoot || cwd.startsWith(privateRoot + "/") || realpathSync(agent) !== agent) return [];
	// These are Pi and Sepia's existing naming conventions, not proof of project
	// identity. In particular /a/b and /a-b can share a CLI session directory.
	const encoded = "--" + cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-") + "--";
	const gui = createHash("sha256").update(cwd).digest("hex").slice(0, 32);
	return [
		{ scope: "cli", dir: join(agent, "sessions", encoded) },
		{ scope: "gui", dir: join(agent, "sepia", "gui-sessions", gui) },
	];
}

function inFolder<T>(dir: string, use: (base: string) => T): T | undefined {
	const fd = holdFolder(dir);
	try {
		const base = "/proc/self/fd/" + fd;
		const held = fstatSync(fd, { bigint: true });
		const current = () => {
			const named = lstatSync(dir, { bigint: true });
			return named.isDirectory() && named.dev === held.dev && named.ino === held.ino
				&& realpathSync(base) === dir && realpathSync(dir) === dir;
		};
		if (held.uid !== BigInt(process.getuid!()) || !current()) return;
		const result = use(base);
		return current() ? result : undefined;
	} finally { closeSync(fd); }
}

function generation(stat: BigIntStats) {
	if (!stat.isFile() || stat.nlink !== 1n || stat.uid !== BigInt(process.getuid!()) || stat.size <= 0n) return;
	return { size: Number(stat.size), time: stat.mtimeNs, stamp: [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join("/") };
}

const inspect = (file: string) => generation(lstatSync(file, { bigint: true }));

// A colliding CLI directory can hold another project's transcripts. Inspect only
// the header, through its newline, before authorizing any read of the body.
// Keep the descriptor pinned until the caller has finished validating the graph.
function pinned<T>(store: Store, name: string, cwd: string,
	use: (id: string, stamp: string, body: () => Buffer | undefined) => T, deadline = Infinity): T | undefined {
	return inFolder(store.dir, base => {
		const file = join(base, name), expected = join(store.dir, name);
		const before = inspect(file);
		if (!before) return;
		return withRegularDescriptor(file, (fd, read) => {
			const stable = () => generation(fstatSync(fd, { bigint: true }))?.stamp === before.stamp
				&& inspect(file)?.stamp === before.stamp && realpathSync("/proc/self/fd/" + fd) === expected;
			if (!stable()) return;
			const prefix = Buffer.allocUnsafe(Math.min(HEAD, before.size));
			let length = 0;
			while (length < prefix.length) {
				if (length % 256 === 0 && performance.now() > deadline) return;
				if (read(prefix, length, 1, length) !== 1) return;
				if (prefix[length++] === 10) break;
			}
			const header = prefix.subarray(0, length);
			const id = headerId(header, cwd);
			if (!id || !stable()) return;
			const result = use(id, before.stamp, () => {
				if (before.size > MAX_FILE) return;
				const bytes = Buffer.allocUnsafe(before.size);
				header.copy(bytes);
				for (let pos = length; pos < bytes.length;) {
					const n = read(bytes, pos, bytes.length - pos, pos);
					if (n <= 0) return;
					pos += n;
				}
				return stable() ? bytes : undefined;
			});
			return stable() ? result : undefined;
		});
	});
}

// A small JSONL file can still allocate millions of nested arrays. Check the
// ASCII structural bytes before decoding. Escaped quotes and punctuation in
// strings do not cost a level or a separator. parsedAsPi checks actual syntax.
function withinBudget(bytes: Buffer, reserve = 0): boolean {
	let quoted = false, depth = 0, separators = reserve;
	for (let i = 0; i < bytes.length; i++) {
		const byte = bytes[i];
		if (quoted && byte === 0x5c) { i++; continue; } // backslash escape
		if (byte === 0x22) { quoted = !quoted; continue; }
		if (quoted) continue;
		switch (byte) {
			case 0x5b: case 0x7b: // [ {
				if (++depth > 256) return false;
				break;
			case 0x5d: case 0x7d: // ] }
				if (--depth < 0) return false;
				break;
			case 0x2c: case 0x3a: break; // comma or colon
			default: continue;
		}
		if (++separators > (1 << 20)) return false;
	}
	return depth === 0 && !quoted;
}

function headerId(bytes: Buffer, cwd: string) {
	const end = bytes.indexOf(10);
	if (end < 1 || end >= HEAD || !withinBudget(bytes.subarray(0, end))) return;
	const first = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, end));
	if (first.startsWith("\ufeff")) return;
	const h = parsedAsPi(first);
	if (object(h) && h.type === "session" && h.version === 3 && h.cwd === cwd && sessionId(h.id)
		&& typeof h.timestamp === "string" && h.timestamp.length <= 64 && Number.isFinite(Date.parse(h.timestamp))) return h.id;
}

/** Validate all graph edges in file order before walking only the last saved branch. */
function snapshot(bytes: Buffer, key: string, id: string, current: () => boolean, publishing = false): SourceSession | undefined {
	if (publishing && (bytes.length + PUBLISH_RESERVE > MAX_FILE || bytes.at(-1) !== 10)) return;
	if (!withinBudget(bytes, publishing ? PUBLISH_RESERVE : 0)) return;
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
	const entries = new Map<string, SessionEntry>();
	let leaf: string | undefined, rows = 0;
	for (let at = bytes.indexOf(10) + 1; at < bytes.length;) {
		if (++rows > MAX_RECORDS) return;
		const end = bytes.indexOf(10, at);
		const line = decoder.decode(bytes.subarray(at, end < 0 ? bytes.length : end));
		at = end < 0 ? bytes.length : end + 1;
		if (line.startsWith("\ufeff")) return;
		if (!line.trim()) continue;
		const entry = parsedAsPi(line);
		if (!object(entry) || typeof entry.type !== "string" || entry.type === "session"
			|| typeof entry.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(entry.id) || entries.has(entry.id)
			|| (entry.parentId !== null && (typeof entry.parentId !== "string" || !entries.has(entry.parentId)))) return;
		leaf = entry.id;
		entries.set(leaf, entry as unknown as SessionEntry);
	}
	if (!leaf || (publishing && rows >= MAX_RECORDS)) return;
	const branch: SessionEntry[] = [];
	for (let at: string | null = leaf; at !== null;) {
		const entry: SessionEntry = entries.get(at)!;
		branch.push(entry);
		at = entry.parentId;
	}
	branch.reverse();
	return {
		current, getEntries: () => Array.from(entries.values()),
		getSessionId: () => id, getSessionFile: () => key, getLeafId: () => branch.at(-1)!.id,
		getBranch: from => from === undefined ? branch.slice() : branch.slice(0, branch.findIndex(e => e.id === from) + 1),
	};
}

type Candidate = { store: Store; key: string; name: string; time: bigint; stamp: string };

function listing(roots: Store[], cwd: string, self: string, id: string) {
	const deadline = performance.now() + MAX_MS;
	const candidates: Candidate[] = [], keys: string[] = [];
	let partial = false;
	for (const store of roots) {
		try {
			const found = inFolder(store.dir, base => {
				const reader = folderReader(base), files: Candidate[] = [];
				try {
					for (let count = 0; ; count++) {
						if (count >= MAX_NAMES || performance.now() > deadline) { partial = true; break; }
						const next = reader.next();
						if (!next) break;
						const name = next.name.toString("utf8"), key = store.scope + "/" + name;
						if (!next.isFile() || !validProjectKey(key) || key === self) continue;
						try {
							const stat = inspect(join(base, name));
							if (stat && stat.size <= MAX_FILE) files.push({ store, key, name, time: stat.time, stamp: stat.stamp });
							else if (stat) partial = true;
						} catch { partial = true; }
					}
				} finally { reader.close(); }
				return files;
			});
			if (found) candidates.push(...found);
			else partial = true;
		} catch (error) {
			// A project need not have both CLI and GUI sessions.
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") partial = true;
		}
	}
	candidates.sort((a, b) => a.time === b.time ? a.key.localeCompare(b.key) : a.time > b.time ? -1 : 1);
	for (const [i, { store, key, name, stamp }] of candidates.entries()) {
		if (i >= MAX_HEADERS || keys.length >= PROJECT_SOURCE_LIMIT || performance.now() > deadline) { partial = true; break; }
		try {
			const source = pinned(store, name, cwd, (sourceId, now) => now === stamp ? sourceId : undefined, deadline);
			if (!source) partial = true;
			if (source && source !== id) keys.push(key);
		} catch { partial = true; }
	}
	return { keys, partial };
}

export function projectSources(session: ReadonlySessionManager, broker: boolean, agent?: string): ProjectSources | undefined {
	try {
		const cwd = session.getCwd(), file = session.getSessionFile(), id = session.getSessionId();
		if (!file || !sessionId(id) || realpathSync(cwd) !== cwd || resolve(file) !== file) return;
		const roots = stores(cwd, broker, agent ?? getAgentDir());
		const own = roots.find(r => r.dir === dirname(file));
		if (!own) return;
		const self = own.scope + "/" + basename(file);
		if (!validProjectKey(self)) return;
		const bound = () => {
			const header = session.getHeader();
			return session.getSessionId() === id && session.getSessionFile() === file && session.getSessionDir() === own.dir
				&& session.getCwd() === cwd && header?.cwd === cwd && header.id === id && header.version === 3;
		};
		const ownerStamp = pinned(own, basename(file), cwd, (source, stamp) => source === id ? stamp : undefined);
		if (!ownerStamp || !bound()) return;
		// No content read is needed to reattest an already authorized file.
		const sameGeneration = (store: Store, name: string, stamp: string) =>
			inFolder(store.dir, base => inspect(join(base, name))?.stamp === stamp) === true;
		const current = () => bound() && sameGeneration(own, basename(file), ownerStamp);
		return {
			self,
			canPublish() {
				try {
					const leaf = session.getLeafId();
					if (!bound() || !leaf) return false;
					return pinned(own, basename(file), cwd, (source, _, body) => {
						if (source !== id) return false;
						const bytes = body();
						// A user can deliberately resume a saved branch before appending.
						const saved = bytes && snapshot(bytes, self, source, current, true);
						return !!saved?.getEntries?.().some(entry => entry.id === leaf) && bound() && session.getLeafId() === leaf;
					}) === true;
				} catch { return false; }
			},
			read(key) {
				if (!validProjectKey(key) || key === self) return;
				const store = roots.find(r => key.startsWith(r.scope + "/"));
				if (!store) return;
				try {
					if (!current()) return;
					const name = basename(key);
					return pinned(store, name, cwd, (source, stamp, body) => {
						if (source === id) return;
						const bytes = body();
						if (!bytes) return;
						const fresh = () => {
							try { return current() && sameGeneration(store, name, stamp); }
							catch { return false; }
						};
						return snapshot(bytes, key, source, fresh);
					});
				} catch { return; }
			},
			list() {
				try { if (current()) return listing(roots, cwd, self, id); } catch { /* No diagnostic may contain a transcript path. */ }
				return { keys: [], partial: true };
			},
		};
	} catch { return; }
}
