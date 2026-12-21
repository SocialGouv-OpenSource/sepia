import type { SessionPaths } from "./session-paths.ts";
import { presentationOf } from "../extensions/shared/presentation.ts";
/**
 * The saved sessions of the GUI's threads, in folders the server chooses: for each folder the
 * user added, `<agent directory>/sepia/gui-sessions/<digest of the folder's real path>`, and for
 * « Sans dossier » `<agent directory>/sepia/gui-sessions/private`. Every child is handed the one
 * of its thread's folder (`--session-dir`), which pi puts before its environment and the
 * project's `sessionDir` setting: no setting of the project moves a thread's transcript
 * elsewhere, and the server lists only the folders it chose. The server makes them, the user's alone.
 *
 * The server reads those folders alone, through the one lister of a folder and the one reader of
 * a file of this package: regular files only, no link followed, a bounded head and tail of each,
 * never waiting for another process's lease; pi's own library is not loaded into the server. A
 * page names a session by a handle the server makes of the folder of sessions and the file's name
 * under a secret of its own, never by a path or by an id the file holds: a handle the server did
 * not give opens nothing. A folder of sessions takes a session only when its header names the
 * folder it serves (`accepts`): an added folder's real path, or a private folder by its shape.
 */
import { tr } from "../extensions/shared/words.ts";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { type BigIntStats, closeSync, fstatSync, lstatSync, mkdirSync, realpathSync, type Stats, unlinkSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { folderEntries } from "../extensions/shared/folder-entries.ts";
import { homeOf, isLocalPath, isPlainEntry } from "../extensions/shared/data-root.ts";
import { desktopStore, holdFolder, readPrivateBytes as readRegularBytes, withNoLeaseWait } from "../extensions/shared/regular-file.ts";
import { validSessionMail } from "../extensions/shared/session-messages.ts";
import { sameSecret } from "./security.ts";
import type { RecordData } from "./dialogs.ts";
import { withoutImageData } from "./images.ts";
import { GuiError, object } from "./protocol.ts";
import { detailOf, type Said, said } from "./said.ts";

/** The sessions a listing gives at most, the most recently changed first. */
export const MAX_LISTED = 200;
/** The files a search reads at most, the most recently changed first: past them, the others are counted. */
export const MAX_SEARCHED = 500;
/** The entries of the folder a listing looks at at most, in the order the folder gives them: past them, the others are counted as not looked at. */
export const MAX_ENTRIES = 10_000;
/** The characters of a search at most. */
export const MAX_QUERY = 200;
/** The characters of a session's title at most. */
export const MAX_TITLE = 200;
/** What a listing reads of the start of each file (the header, the first message, a name). */
export const HEAD_BYTES = 32 * 1024;
/**
 * What a listing reads of the end of a longer file, for the name it was given last: NAME_BYTES
 * while the listing has read less than NAME_BUDGET of the ends of its files, TAIL_BYTES past it.
 * A name given between the head and what was read of the end is not seen: such a file is
 * counted (`unsure`).
 */
export const NAME_BYTES = 1024 * 1024;
export const NAME_BUDGET = 64 * 1024 * 1024;
export const TAIL_BYTES = 8 * 1024;
/** The milliseconds a listing reads files for at most, every folder together: past them, the others are counted, and the folders not begun are skipped. */
export const LISTING_MS = 2000;
/** The sessions of a folder an overview of every folder reads at most, its pinned sessions besides. */
export const PER_FOLDER = 5;
/** The heads of files a listing of every folder reads at most, every folder together. */
export const MAX_TOTAL_READ = 400;
/** The entries of the folders of sessions a listing of every folder looks at at most, every folder together. */
export const MAX_TOTAL_ENTRIES = 50_000;
/** The files a search of every folder reads the titles of at most, every folder together. */
export const MAX_TOTAL_SEARCHED = 2000;
/** The entries of a folder of sessions looked at between two yields to the server. */
const ENTRIES_PER_YIELD = 64;
/** The bytes of a session a thread opens at most: pi reads a session file whole. */
export const MAX_SESSION_BYTES = 256 * 1024 * 1024;
/** What a resumed thread shows of its history: the end of its file, and of it the last messages. */
export const HISTORY_BYTES = 8 * 1024 * 1024;
export const MAX_HISTORY = 200;
/** The characters of a summary the history shows, past which it is cut and said so. */
export const MAX_SUMMARY = 16_384;
/** The levels an entry of a history nests at most: one nested deeper is no record the server writes (JSON.stringify would throw). */
export const MAX_NESTING = 256;
/** The handles of the sessions listed that the server keeps, to open one: past them, the ones listed longest ago go. */
export const MAX_HANDLES = 10_000;
/** The characters of the id a session's header gives at most. */
const MAX_ID = 256;
/** Why a session a handle names is not opened: the server gave no such handle, or its file is gone. */
export const NOT_FOUND = "session.notFound";
/** A handle as the server makes it: a sha256 in base64url. */
const HANDLE = /^[A-Za-z0-9_-]{43}$/;

/** What a listing says of a session: its handle, its title, whether that is the name it was given, when its file last changed, its group and whether it is pinned. */
export type Listed = { handle: string; title: string; named: boolean; modified: number; created: string | null; folder: string; pinned: boolean; thread?: { id: string; name: Said } };
/**
 * A listing of one group: the sessions, the files of the folder not read (older than those read,
 * or past the listing's bounds), the entries that are no session of this group, the entries of
 * the folder not looked at (past MAX_ENTRIES), and the sessions whose name may lie where it was
 * not read. `more` counts the files not read, which « Afficher plus » reads.
 */
export type Listing = { sessions: Listed[]; more: number; unread: number; ignored: number; unlooked: number; unsure: number };
/** A file of the folder, as the folder lists it and as `lstat` describes it. */
type Candidate = { name: Buffer; file: string; modified: number; size: number };
/** A session a thread opens: its file, the id its header gives, the folder it names, and the file as `lstat` saw it (device and inode). */
export type Opened = { file: string; id: string; cwd: string; dev: number | bigint; ino: number | bigint };
// An NTFS file ID can exceed Number.MAX_SAFE_INTEGER. Keep all bits across
// the child's handshake. This identity never crosses the HTTP boundary.
function identity(file: string): BigIntStats | Stats | undefined {
	try {
		return desktopStore ? lstatSync(file, { bigint: true, throwIfNoEntry: false }) : lstatSync(file, { throwIfNoEntry: false });
	} catch { return; }
}
/** Who holds a session file: the live thread, by its id and its name. */
export type Holder = (file: string) => { id: string; name: Said } | undefined;
/**
 * What a listing of several folders shares: what is left of the heads it reads, of the entries it
 * looks at, of the titles it searches and of the ends of files it reads for a name, and when it began.
 */
export type Budget = { reads: number; entries: number; searched: number; names: number; began: number };
/** A budget for a listing of every folder. */
export const budget = (): Budget => ({ reads: MAX_TOTAL_READ, entries: MAX_TOTAL_ENTRIES, searched: MAX_TOTAL_SEARCHED, names: NAME_BUDGET, began: performance.now() });

/**
 * The handles the server gave, one map for every folder of sessions: a handle is the HMAC, under a
 * secret of the server's run, of the folder of sessions and the file's name, and names that folder
 * and that name, with the title the listing gave it. MAX_HANDLES at most: past them, the ones
 * given longest ago go.
 */
export class Handles {
	private readonly secret: Buffer;
	private readonly given = new Map<string, { dir: string; name: Buffer; title?: string }>();

	constructor(secret: Buffer) {
		this.secret = secret;
	}

	/** The handle of a file of a folder of sessions, kept to open it by. */
	give(dir: string, name: Buffer, title?: string): string {
		const handle = createHmac("sha256", this.secret).update(dir).update("\0").update(name).digest("base64url");
		const before = this.given.get(handle);
		this.given.delete(handle);
		this.given.set(handle, { dir, name, title: title ?? before?.title });
		if (this.given.size > MAX_HANDLES) this.given.delete(this.given.keys().next().value as string);
		return handle;
	}

	/** What a handle of the page names: undefined for one the server did not give, or no longer keeps. 400 for one that is no handle. */
	find(handle: unknown): { dir: string; name: Buffer; title?: string } | undefined {
		if (typeof handle !== "string" || !HANDLE.test(handle)) throw new GuiError(400, "session.invalid");
		const found = [...this.given].find(([given]) => sameSecret(handle, given));
		return found === undefined ? undefined : found[1];
	}

	/** Forgets every handle of a folder of sessions (a folder taken out of the list): none of them opens anything. */
	forget(dir: string): void {
		for (const [handle, entry] of this.given) if (entry.dir === dir) this.given.delete(handle);
	}

	/** Forgets the handle of one file (a session deleted). */
	forgetFile(dir: string, name: Buffer): void {
		for (const [handle, entry] of this.given) if (entry.dir === dir && entry.name.equals(name)) this.given.delete(handle);
	}
}

/**
 * The agent directory a child of the server reads, as pi finds it in that environment
 * (`getAgentDir`, `normalizePath`): `PI_CODING_AGENT_DIR`, a tilde at its start being the home,
 * a `file://` URL the path it names, or `~/.pi/agent`. A relative one is read from the project,
 * where the child starts.
 */
export function agentDirectoryOf(env: NodeJS.ProcessEnv, project: string): string {
	const home = homeOf(env);
	const named = env.PI_CODING_AGENT_DIR;
	if (!named) return join(home, ".pi", "agent");
	const tilde = named.startsWith("~/") || (process.platform === "win32" && named.startsWith("~\\"));
	const path = named === "~" ? home : tilde ? join(home, named.slice(2)) : /^file:\/\//.test(named) ? fileURLToPath(named) : named;
	if (process.platform === "win32" && !isLocalPath(path)) throw new GuiError(500, "sessions.notAFolder");
	return resolve(project, path);
}

/** The project's real path, which pi writes in a session's header, the agent directory, and the folder of its GUI sessions under it. */
export function sessionFolderOf(cwd: string, env: NodeJS.ProcessEnv): { folder: string; project: string; agent: string } {
	const project = realpathSync.native(cwd);
	const digest = createHash("sha256").update(project).digest("hex").slice(0, 32);
	const agent = agentDirectoryOf(env, project);
	return { folder: join(agent, "sepia", "gui-sessions", digest), project, agent };
}

/**
 * Makes the folder of the project's GUI sessions under the agent directory: each folder of the
 * way that is not there, with mode 0700, so that the transcripts pi writes there (pasted images
 * included) are the user's alone. A folder of the way that is a link, no folder, or another
 * user's is refused: the server would list, and pi write, in another folder than the one it
 * chose.
 */
export function makeSessionFolder(agent: string, folder: string): void {
	if (desktopStore) {
		const child = relative(agent, folder);
		if (!isLocalPath(agent) || !isLocalPath(folder) || isAbsolute(child) || child === ".." || child.startsWith(".." + sep)) {
			throw new GuiError(500, "sessions.wayNotAFolder", { at: folder });
		}
		desktopStore.ensurePrivateFolder(folder, agent);
		return;
	}
	mkdirSync(agent, { recursive: true, mode: 0o700 });
	const user = process.getuid?.();
	let at = agent;
	for (const part of relative(agent, folder).split(sep)) {
		at = join(at, part);
		try { mkdirSync(at, { mode: 0o700 }); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
		const stats = lstatSync(at);
		if (!stats.isDirectory()) throw new GuiError(500, "sessions.wayNotAFolder", { at });
		if (user !== undefined && stats.uid !== user) throw new GuiError(500, "sessions.wayNotYours", { at });
	}
}

/** What a hold gives back: `release` lets the name go, for this server and the others of the user's. */
export type Hold = { release(): void };

/** The folder of the holds under an agent directory, the user's alone. */
export const HOLDS = join("sepia", "holds");

/**
 * A session file held by a thread of this server, for the other servers of the user's: a unix
 * socket named after the file's path under the agent directory (`holdIn`). Undefined when a live
 * process holds it already: another server of the user's, or this one.
 */
export async function holdSession(agent: string, file: string, paths?: SessionPaths): Promise<Hold | undefined> {
 if (paths) {
  if (!paths.holds(file)) throw new GuiError(500, "hold.notUnder");
  return holdIn(agent, `session-${createHash("sha256").update("native:"+file).digest("hex")}`, said("hold.whatSession"));
 }
	const under = relative(agent, file);
	if (under === "" || under.startsWith("..") || resolve(agent, under) !== resolve(file)) throw new GuiError(500, "hold.notUnder");
	if (desktopStore && (isAbsolute(under) || !isLocalPath(file) || !isPlainEntry(basename(file)))) throw new GuiError(500, "hold.notUnder");
	// On case- or normalization-insensitive volumes aliases must contend on
	// the same lock. Conservatively serialize aliases on other volumes too.
	const lockName = desktopStore ? under.normalize("NFD").toUpperCase() : under;
	return holdIn(agent, `session-${createHash("sha256").update(lockName).digest("hex")}`, said("hold.whatSession"));
}

/**
 * The one server of an agent directory, held as a session is, under the name `server` of the
 * agent directory's folder of holds, which every path to the directory reaches. Undefined when a
 * live server of the user's holds it.
 */
export async function holdServer(agent: string): Promise<Hold | undefined> {
	return holdIn(agent, "server", said("hold.whatServer"));
}

/** How long a `name.clean` that takes no connection stands before it is taken for one a killed process left (a live one stands for one connect). */
export const STALE_CLEANING_MS = 2000;
/** How long a hold goes on asking for a name that changes hands before it says so. */
const HOLD_MS = 10_000;

/**
 * Holds `name` in `<agent>/sepia/holds`: a unix socket bound there, which no other process can
 * bind while it stands, and which this process removes when it lets the name go. The folder is
 * made 0700 by `makeSessionFolder`, opened without following a link and checked on its
 * descriptor (the user's, open to nobody else), and every bind, connect and removal goes through
 * that descriptor (`/proc/self/fd/N/name`), which also keeps the address under the 108 bytes a
 * unix address holds. The descriptor stays open as long as the hold: Node removes the socket by
 * the path it was bound at when it closes it.
 *
 * A name that stands is asked only under a second socket, `name.clean`, which one process binds
 * at a time: a connection taken says a live process holds the name; one refused (ECONNREFUSED),
 * a socket a killed process left, which is removed and bound again before `name.clean` is let go.
 * No process replaces the name between that connection and the removal, since replacing it takes
 * `name.clean`: no inode is compared, a file system may give the next socket the inode of the one
 * just removed, its times to the same tick. A `name.clean` that takes no connection is removed
 * once it has stood STALE_CLEANING_MS unchanged; the one a live process binds takes connections,
 * and stands for one.
 */
async function holdIn(agent: string, name: string, what: Said): Promise<Hold | undefined> {
	const folder = join(agent, HOLDS);
	try { makeSessionFolder(agent, folder); } catch (error) { throw new GuiError(500, "hold.made", { what, detail: detailOf(error) }); }
	if (desktopStore) {
		try { return await desktopStore.holdPrivateFile(join(folder, name), agent); }
		catch (error) { throw new GuiError(500, "hold.notOpened", { what, folder, detail: detailOf(error) }); }
	}
	let descriptor: number;
	try { descriptor = holdFolder(folder); } catch (error) { throw new GuiError(500, "hold.notOpened", { what, folder, detail: (error as NodeJS.ErrnoException).code ?? String(error) }); }
	try {
		const stats = fstatSync(descriptor);
		if (stats.uid !== process.getuid?.() || (stats.mode & 0o077) !== 0) throw new GuiError(500, "hold.notYours", { what, folder, mode: (stats.mode & 0o777).toString(8) });
		const at = (entry: string) => `/proc/self/fd/${descriptor}/${entry}`;
		const cleaning = at(`${name}.clean`);
		const kept = (socket: Server): Hold => {
			const held = descriptor;
			descriptor = -1;
			let released = false;
			return { release: () => { if (released) return; released = true; socket.close(); closeSync(held); } };
		};
		for (const deadline = Date.now() + HOLD_MS; Date.now() < deadline;) {
			const held = bound(at(name));
			if (!(held instanceof Promise)) return kept(held);
			taken(await held, what);
			const cleaner = bound(cleaning);
			if (cleaner instanceof Promise) {
				taken(await cleaner, what);
				const stood = changedAt(cleaning);
				if (stood !== undefined && Date.now() - stood > STALE_CLEANING_MS && (await knocked(cleaning)) === "refused" && changedAt(cleaning) === stood) removed(cleaning);
				else await new Promise((done) => setTimeout(done, 10));
				continue;
			}
			let replaced: ReturnType<typeof bound> | undefined;
			try {
				// A file in the place of the name is said, never removed (`changedAt`).
				const answer = changedAt(at(name)) === undefined ? "gone" : await knocked(at(name));
				if (answer === "live") return undefined;
				if (answer === "refused") removed(at(name));
				replaced = bound(at(name));
			} finally { cleaner.close(); }
			if (!(replaced instanceof Promise)) return kept(replaced);
			taken(await replaced, what);
		}
		throw new GuiError(500, "hold.churn", { what, name, folder });
	} finally { if (descriptor !== -1) closeSync(descriptor); }
}

/**
 * A socket bound and listening at `path` now, in this turn; when it could not be, the error said
 * on the next turn. It takes no connection and keeps no process alive.
 */
function bound(path: string): Server | Promise<NodeJS.ErrnoException> {
	const socket = createServer((connection) => connection.destroy());
	socket.maxConnections = 0;
	const failed = new Promise<NodeJS.ErrnoException>((done) => socket.once("error", done));
	// Node binds a unix address within `listen`, and says only on the next turn why it could not.
	socket.listen({ path, exclusive: true });
	if (!socket.listening) return failed;
	socket.unref();
	socket.on("error", (error) => console.error(tr("console.reservation", { detail: error.message })));
	return socket;
}

/** Goes on when the address was taken; any other reason a bind failed is said. */
function taken(error: NodeJS.ErrnoException, what: Said): void {
	if (error.code !== "EADDRINUSE") throw new GuiError(500, "hold.bind", { what, detail: error.code ?? error.message });
}

/** Removes the socket at `path`; one its holder let go meanwhile is gone already. */
function removed(path: string): void {
	try { unlinkSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

/** When the socket at `path` was last changed, in milliseconds, or undefined when nothing stands there. */
function changedAt(path: string): number | undefined {
	const stats = lstatSync(path, { throwIfNoEntry: false });
	if (stats === undefined) return undefined;
	if (!stats.isSocket()) throw new GuiError(500, "hold.notSocket", { path });
	return stats.mtimeMs;
}

/** Whether a live process listens at `path` (`live`), nobody does on a socket left there (`refused`), or nothing stands there any more (`gone`). */
function knocked(path: string): Promise<"live" | "refused" | "gone"> {
	return new Promise((done, failed) => {
		const connection = connect(path);
		connection.once("connect", () => { connection.destroy(); done("live"); });
		connection.once("error", (error: NodeJS.ErrnoException) => {
			connection.destroy();
			if (error.code === "ECONNREFUSED") done("refused");
			else if (error.code === "ENOENT") done("gone");
			// A listener whose queue is full is a live one.
			else if (error.code === "EAGAIN") done("live");
			else failed(new GuiError(500, "hold.noAnswer", { detail: error.code ?? error.message }));
		});
	});
}

/** A line of a session file as pi reads it: JSON, or nothing (a blank or malformed line, which pi passes over). */
function parsed(line: string): unknown {
	if (!line.trim()) return undefined;
	try { return JSON.parse(line); } catch { return undefined; }
}

/** The header of a session as pi takes it, the first entry of the file: of type `session`, with an id and the folder it was made in. */
function headerOf(entry: unknown): { id: string; cwd: string; created: string | null } | undefined {
	if (!object(entry) || entry.type !== "session" || typeof entry.id !== "string" || entry.id.length === 0 || entry.id.length > MAX_ID || typeof entry.cwd !== "string") return undefined;
	return { id: entry.id, cwd: entry.cwd, created: typeof entry.timestamp === "string" && entry.timestamp.length <= 64 ? entry.timestamp : null };
}

/** The text of a user message, as pi's listing reads it: the text itself, or its text blocks joined. */
export function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	return Array.isArray(content) ? content.flatMap((block) => (object(block) && block.type === "text" && typeof block.text === "string" ? [block.text] : [])).join(" ") : "";
}

/** A title on one line: its blanks one space, cut to MAX_TITLE characters, a pair of surrogates never split. */
export function titled(text: string): string {
	const line = text.replace(/[\t\n\r ]+/g, " ").replace(/^ | $/g, "");
	if (line.length <= MAX_TITLE) return line;
	const last = line.charCodeAt(MAX_TITLE - 1);
	return `${line.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_TITLE - 1 : MAX_TITLE)}…`;
}

/**
 * The folder the header of a session file names, read as `located` reads it: `null` when the file
 * is gone or holds no header pi would take (no session runs from it), `undefined` when it cannot be
 * told (held by another program, unreadable, no regular file, a first entry cut by HEAD_BYTES).
 */
export function headerFolderOf(file: string): string | null | undefined {
	const head = withNoLeaseWait(() => readRegularBytes(file, HEAD_BYTES, { follow: false, cut: true }));
	if ("missing" in head) return null;
	if (!("bytes" in head)) return undefined;
	const cut = head.bytes.length >= HEAD_BYTES;
	const first = wholeLines(head.bytes, false, cut).map(parsed).find((entry) => entry !== undefined);
	if (first === undefined) return cut ? undefined : null;
	return headerOf(first)?.cwd ?? null;
}

/** The lines of a piece of a file that are whole: a line a piece cuts at its start (`cutBefore`) or at its end (`cutAfter`) is no entry. */
function wholeLines(bytes: Buffer, cutBefore: boolean, cutAfter: boolean): string[] {
	const lines = bytes.toString("utf8").split("\n");
	if (cutBefore) lines.shift();
	if (cutAfter) lines.pop();
	return lines;
}

/** The name a `session_info` entry gives, as pi reads it: its text without blanks around it, a blank one clearing it. */
const nameOf = (entry: Record<string, unknown>): string | undefined => (typeof entry.name === "string" ? entry.name.trim() || undefined : undefined);

/** The roles of the messages of a session's history the page is shown: a conversation's, never the system prompt pi keeps with them. */
const HISTORY_ROLES: ReadonlySet<unknown> = new Set(["user", "assistant", "toolResult"]);

/** Whether a value nests deeper than `most` levels of objects and lists, walked with a list of its own rather than by recursion. */
function nestedPast(value: unknown, most: number): boolean {
	const pending: [unknown, number][] = [[value, 0]];
	while (pending.length > 0) {
		const [at, depth] = pending.pop()!;
		if (at === null || typeof at !== "object") continue;
		if (depth >= most) return true;
		for (const inner of Object.values(at)) if (inner !== null && typeof inner === "object") pending.push([inner, depth + 1]);
	}
	return false;
}

/** A summary pi keeps in a session (a compaction's, an abandoned branch's), cut to MAX_SUMMARY characters, a pair of surrogates never split. */
function summaryRecord(kind: "compaction" | "branch", summary: unknown): RecordData {
	const text = typeof summary === "string" ? summary : "";
	if (text.length <= MAX_SUMMARY) return { type: "history_summary", kind, summary: text, cut: 0 };
	const last = text.charCodeAt(MAX_SUMMARY - 1);
	const kept = text.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_SUMMARY - 1 : MAX_SUMMARY);
	return { type: "history_summary", kind, summary: kept, cut: text.length - kept.length };
}

/**
 * A message of a session's history as the page draws pi's own: a message of the conversation as
 * its `message_end`, a custom message pi displays as the message of its kind, the summary of an
 * abandoned branch, which the model reads, as the server's own record; nothing for the other
 * entries (the system prompt, a model change, a name, a label, a custom message pi does not
 * display). An entry nested past MAX_NESTING is said, not shown.
 */
function recordOf(entry: Record<string, unknown>): RecordData[] {
	const records: RecordData[] = [];
	if (entry.type === "message" && object(entry.message) && HISTORY_ROLES.has(entry.message.role)) records.push({ type: "message_end", message: entry.message });
	else if (entry.type === "custom_message" && entry.display === true && typeof entry.customType === "string") {
		const details: Record<string, unknown> = {};
		if (entry.customType === "sepia-session-message" && validSessionMail(entry.details)) {
			details.from = entry.details.from;
			details.message = entry.details.message;
		} else if (["sepia-agent-result", "sepia-team-message", "sepia-agent-grant-revoked"].includes(entry.customType) && object(entry.details)) {
			for (const key of ["name", "status", "from"]) if (typeof entry.details[key] === "string") details[key] = entry.details[key];
			for (const key of ["presentation"]) { const value = presentationOf(entry.details[key]); if (value !== undefined) details[key] = value; }
		}
		records.push({ type: "message_end", message: { role: "custom", customType: entry.customType, content: entry.content, ...(Object.keys(details).length ? { details } : {}) } });
	}
	else if (entry.type === "branch_summary" && typeof entry.summary === "string" && entry.summary) records.push(summaryRecord("branch", entry.summary));
	return records.map((record) => (nestedPast(record, MAX_NESTING) ? { type: "history_nested" } : record));
}

/**
 * What a page is shown of a session's history when a thread opens it: the messages of the
 * branch pi resumes, read from the file's last HISTORY_BYTES (never pi's `get_messages`, which
 * answers in one record and is the model's context after a compaction), the last MAX_HISTORY of
 * them, as pi's own `message_end` records, their images said by their size; how many of those
 * read are not shown, and whether the branch goes on before what was read.
 *
 * The branch is pi's (`_buildIndex`, `buildSessionPath`): every entry parsed but the header, each
 * by its id whatever its type, the last one the leaf, or the last entry when the leaf names none;
 * from it, each entry by its parent while the parent is given. The last compaction of the branch
 * is shown where pi draws its line: in front of the first entry it keeps, the model seeing of what
 * stands above only its summary (`buildContextEntries`); in front of what was read when that entry
 * is not among it and the branch goes on before it.
 */
export function historyOf(file: string): { records: RecordData[]; hidden: number; earlier: boolean } {
	const read = withNoLeaseWait(() => readRegularBytes(file, HISTORY_BYTES, { follow: false, tail: true }));
	if (!("bytes" in read)) return { records: [], hidden: 0, earlier: !("missing" in read) };
	const cutBefore = (read.from ?? 0) > 0;
	const entries: Record<string, unknown>[] = [];
	const byId = new Map<unknown, Record<string, unknown>>();
	let leafId: unknown = null;
	for (const line of wholeLines(read.bytes, cutBefore, false)) {
		// pi keeps every line JSON makes something of, but a falsy one, whatever its shape.
		const value = parsed(line);
		if (!value) continue;
		const entry = value as Record<string, unknown>;
		if (entry.type === "session") continue;
		entries.push(entry);
		byId.set(entry.id, entry);
		leafId = entry.id;
	}
	const branch: Record<string, unknown>[] = [];
	const seen = new Set<Record<string, unknown>>();
	let rooted = false;
	let looped = false;
	// pi's leaf is the last entry, whose id names it (byId holds it last), or which stands for a leaf whose id names none; pi walks nothing from a leaf whose id is null.
	for (let at = leafId === null ? undefined : entries.at(-1); at !== undefined;) {
		// A file that loops is no branch pi wrote (pi would walk it for good): what was walked is shown, and the rest said.
		if (seen.has(at)) { looped = true; break; }
		seen.add(at);
		branch.push(at);
		if (!at.parentId) { rooted = true; break; }
		at = byId.get(at.parentId);
	}
	branch.reverse();
	// What was read holds the whole branch when the walk reached its root, or when the whole file was read and pi stops where it stopped.
	const earlier = looped || (!rooted && cutBefore);
	const compaction = branch.findLast((entry) => entry.type === "compaction");
	const at = compaction === undefined ? -1 : branch.indexOf(compaction);
	const kept = compaction === undefined ? -1 : branch.findIndex((entry, index) => index < at && entry.id === compaction.firstKeptEntryId);
	// A compaction that keeps nothing names itself; one whose first kept entry was not read may keep what stands above what was read.
	const line = compaction === undefined ? -1 : kept >= 0 ? kept : earlier && compaction.firstKeptEntryId !== compaction.id ? 0 : at;
	const items: RecordData[] = [];
	branch.forEach((entry, index) => {
		if (index === line) items.push(summaryRecord("compaction", compaction!.summary));
		items.push(...recordOf(entry));
	});
	const shown = items.slice(-MAX_HISTORY);
	// The line of the last compaction says what the model sees: it stays at the top when older messages are left out.
	const summary = line >= 0 ? items.find((item) => item.type === "history_summary" && item.kind === "compaction") : undefined;
	if (summary !== undefined && !shown.includes(summary)) shown.unshift(summary);
	return { records: shown.map((record) => withoutImageData(record)), hidden: items.length - shown.length, earlier };
}

/** What a listing of one group is asked: a search, how many files it reads, whether it reads heads at all, and which files are pinned. */
export type ListOptions = { query: string; reads: number; heads?: boolean; pinned?: ReadonlySet<string>; label?: boolean };

/** The saved sessions of a group (an added folder, or « Sans dossier »), in the folder the server chose for it. */
export class SessionFolder {
	readonly folder: string;
	/** The group's id in every answer: an added folder's, or `private`. */
	group: string;
	/** Whether a header's folder is one of the group's: an added folder's real path, or a private folder by its shape. */
	readonly accepts: (cwd: string) => boolean;
	private readonly handles: Handles;
	private readonly paths?: SessionPaths;

	constructor(folder: string, group: string, accepts: (cwd: string) => boolean, handles: Handles, paths?: SessionPaths) {
		this.paths = paths;
		if (paths && paths.sessions !== folder) throw new GuiError(500, "sessions.notAFolder");
		this.folder = folder;
		this.group = group;
		this.accepts = paths ? (cwd) => { try { return accepts(paths.hostCwd(cwd)); } catch { return false; } } : accepts;
		this.handles = handles;
	}

	/**
	 * The arguments a child gets: the server's folder, where pi writes a fork, and the file of its
	 * session, the one it resumes or a new one.
	 */
	argsFor(file: string): string[] {
		return ["--session-dir", this.folder, "--session", file];
	}

	/**
	 * The file of a new thread's session, in pi's own shape (the time, then a name nothing else
	 * has): pi starts a session there, and creates the file, refusing one that stands there, once
	 * the thread holds a message. So the server knows from the start which file a thread holds.
	 */
	newFile(): string {
		return join(this.folder, `${new Date().toISOString().replace(/[:.]/g, "-")}_${randomUUID()}.jsonl`);
	}

	/** Whether pi's session file is one of the folder: pi writes a new one there, by the name it makes. */
	holds(file: string): boolean {
		return this.paths ? this.paths.holds(file) : dirname(file) === this.folder && isPlainEntry(basename(file)) && basename(file).endsWith(".jsonl");
	}

	/** The handle of a file of the folder: what the page names it by. */
	handleOf(file: string): string {
		return this.handles.give(this.folder, Buffer.from(basename(file)));
	}

	/** The name of the file a handle the server gave this folder names: 400 for no handle, 404 for one it did not give this folder, or no longer keeps. */
	named(handle: unknown): Buffer {
		const found = this.handles.find(handle);
		if (found === undefined || found.dir !== this.folder) throw new GuiError(404, NOT_FOUND);
		return found.name;
	}

	/**
	 * Whether a session file of a thread is still of the folder the thread works in: its header,
	 * read again, names that very folder (and, given, the id it gave), or the file is not there yet
	 * (pi writes a new session's file at its first message, with the folder the session runs in).
	 * Not when it cannot be read, a link and a file another process holds included.
	 */
	ofTheFolder(file: string, folderPath: string, id?: string): boolean {
		if (this.paths && !this.paths.holds(file)) return false;
		const head = withNoLeaseWait(() => readRegularBytes(file, HEAD_BYTES, { follow: false, cut: true }));
		if ("missing" in head) return id === undefined;
		if (!("bytes" in head)) return false;
		const header = headerOf(wholeLines(head.bytes, false, head.bytes.length >= HEAD_BYTES).map(parsed).find((entry) => entry !== undefined));
		return header !== undefined && (this.paths ? header.cwd === "/project" && this.paths.project === folderPath : header.cwd === folderPath) && (id === undefined || header.id === id);
	}

	/**
	 * Whether the file a thread opened is still the one the server looked at: a regular file of the
	 * same device and inode, whose header still gives the id and names the thread's folder. pi read
	 * it meanwhile, by its name, and runs the session in the folder its header names.
	 */
	stillOpened(opened: Opened, folderPath: string): boolean {
		const stats = identity(opened.file);
		return stats !== undefined && stats.isFile() && stats.dev === opened.dev && stats.ino === opened.ino && this.ofTheFolder(opened.file, folderPath, opened.id);
	}

	/** The folder, as a folder of the user's that is no link: what the server made of it. */
	private folderStats(): Stats | undefined {
		let stats: Stats | undefined;
		try { stats = lstatSync(this.folder, { throwIfNoEntry: false }); } catch { throw new GuiError(500, "sessions.unreadable"); }
		if (stats !== undefined && !stats.isDirectory()) throw new GuiError(500, "sessions.notAFolder");
		if (stats && desktopStore) desktopStore.ensurePrivateFolder(this.folder);
		return stats;
	}

	/**
	 * The files of the folder that may be sessions, the most recently changed first, and how many
	 * entries are not: a link, a folder, anything but a regular file, a name that is no text or
	 * does not end in `.jsonl`. The first MAX_ENTRIES the folder gives are looked at, fewer when
	 * the listing's budget of entries is spent, the others counted as not looked at: the folder
	 * gives them in no order of time. The server is let run between every ENTRIES_PER_YIELD
	 * entries; undefined once it stops.
	 */
	private async candidates(budget: Budget | undefined, ending: () => boolean): Promise<{ files: Candidate[]; ignored: number; unlooked: number } | undefined> {
		if (this.folderStats() === undefined) return { files: [], ignored: 0, unlooked: 0 };
		let entries: ReturnType<typeof folderEntries>;
		try {
			entries = folderEntries(this.folder);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return { files: [], ignored: 0, unlooked: 0 };
			throw new GuiError(500, "sessions.unreadable");
		}
		const looked = Math.min(entries.length, MAX_ENTRIES, budget === undefined ? Infinity : Math.max(0, budget.entries));
		if (budget !== undefined) budget.entries -= looked;
		const files: Candidate[] = [];
		let ignored = 0;
		for (let index = 0; index < looked; index++) {
			if (index > 0 && index % ENTRIES_PER_YIELD === 0) {
				await new Promise((resolve) => setImmediate(resolve));
				if (ending()) return undefined;
			}
			const entry = entries[index];
			if (!isPlainEntry(entry.text)) { ignored++; continue; }
			const file = join(this.folder, entry.text);
			let stats: Stats | undefined;
			// lstat says what stands there, a link not followed; a name that is no text names another entry, or none.
			try {
				stats = entry.spelled && entry.text.endsWith(".jsonl") ? lstatSync(file, { throwIfNoEntry: false }) : undefined;
			} catch { stats = undefined; }
			if (stats === undefined || !stats.isFile()) { ignored++; continue; }
			files.push({ name: entry.bytes, file, modified: stats.mtimeMs, size: stats.size });
		}
		// Two files changed in the same millisecond stand in the order of their names, whatever order the folder gives.
		files.sort((a, b) => b.modified - a.modified || Buffer.compare(b.name, a.name));
		return { files, ignored, unlooked: entries.length - looked };
	}

	/**
	 * What the start and the end of a file say of its session: undefined when it is none of this
	 * group's (no header, a header that names another folder, not read). Its title is the name it
	 * was last given, or its first message of the user's. A file longer than its head is read at its
	 * end for that name, `tail` bytes of it: `unsure` when what lies between was not read and the end
	 * holds no name, which a name given there would be.
	 */
	private summaryOf(candidate: Candidate, tail: number): { title: string; named: boolean; created: string | null; unsure: boolean } | undefined {
		return withNoLeaseWait(() => {
			const head = readRegularBytes(candidate.file, HEAD_BYTES, { follow: false, cut: true });
			if (!("bytes" in head)) return undefined;
			const cut = head.bytes.length >= HEAD_BYTES;
			// Where the line the head cuts starts: the end of the file read from there on misses no entry.
			const whole = cut ? head.bytes.lastIndexOf(0x0a) + 1 : head.bytes.length;
			let header: ReturnType<typeof headerOf>;
			let first: string | undefined;
			let name: string | undefined;
			for (const line of wholeLines(head.bytes, false, cut)) {
				const entry = parsed(line);
				if (entry === undefined) continue;
				if (header === undefined) {
					header = headerOf(entry);
					if (header === undefined || !this.accepts(header.cwd)) return undefined;
				} else if (object(entry) && entry.type === "session_info") name = nameOf(entry);
				else if (first === undefined && object(entry) && entry.type === "message" && object(entry.message) && entry.message.role === "user") first = textOf(entry.message.content) || undefined;
			}
			if (header === undefined) return undefined;
			let unsure = false;
			// A name given later than the head reaches is at the end of the file: the last one there is the name.
			if (cut) {
				const end = readRegularBytes(candidate.file, tail, { follow: false, tail: true });
				if ("bytes" in end) {
					const from = end.from ?? 0;
					const lines = wholeLines(end.bytes, from > 0, false);
					let found = false;
					for (let index = lines.length - 1; index >= 0 && !found; index--) {
						if (!lines[index].includes("session_info")) continue;
						const entry = parsed(lines[index]);
						if (object(entry) && entry.type === "session_info") { name = nameOf(entry); found = true; }
					}
					unsure = !found && from >= whole;
				} else unsure = true;
			}
			return { title: titled(name ?? first ?? ""), named: name !== undefined, created: header.created, unsure };
		});
	}

	/**
	 * The sessions of the group, the most recently changed first: `reads` files read at most, and
	 * MAX_LISTED sessions; for a search, those whose title holds the search, whatever its case (a
	 * group whose label holds it, `label`, lists its first files whatever their titles). The pinned
	 * files are read whatever their age, and the only ones when `heads` is false (a folded group).
	 * Reading stops past LISTING_MS and past the budget a listing of several folders shares. What
	 * was not read is counted, and so are the entries that are no session of this group. `holder`
	 * names the live thread that holds a file; the listing yields to the server between files and
	 * between entries, and gives up once `ending`.
	 */
	async list({ query, reads, heads = true, pinned = new Set(), label = false }: ListOptions, holder: Holder, ending: () => boolean, budget?: Budget): Promise<Listing | undefined> {
		const began = budget?.began ?? performance.now();
		const wanted = label ? "" : query.toLowerCase();
		const found = await this.candidates(budget, ending);
		if (found === undefined) return undefined;
		const { files, ignored: notFiles, unlooked } = found;
		const sessions: Listed[] = [];
		let ignored = notFiles;
		let unread = 0;
		let unsure = 0;
		let read = 0;
		let names = budget?.names ?? NAME_BUDGET;
		const searching = wanted !== "";
		for (let index = 0; index < files.length; index++) {
			const candidate = files[index];
			const isPinned = pinned.has(candidate.name.toString("utf8"));
			const spent = budget !== undefined && (searching ? budget.searched <= 0 : budget.reads <= 0);
			const own = !heads || read >= reads || sessions.length >= MAX_LISTED;
			if (performance.now() - began > LISTING_MS || ((own || spent) && !isPinned)) { unread++; continue; }
			if (index > 0 && index % 16 === 0) {
				await new Promise((resolve) => setImmediate(resolve));
				if (ending()) return undefined;
			}
			if (!isPinned) read++;
			if (budget !== undefined) { if (searching) budget.searched--; else budget.reads--; }
			const tail = names >= NAME_BYTES ? NAME_BYTES : TAIL_BYTES;
			if (candidate.size > HEAD_BYTES) names -= tail;
			const summary = this.summaryOf(candidate, tail);
			if (summary === undefined) { ignored++; continue; }
			if (searching && !isPinned && !summary.title.toLowerCase().includes(wanted)) continue;
			if (summary.unsure) unsure++;
			const handle = this.handles.give(this.folder, candidate.name, summary.title);
			const thread = holder(candidate.file);
			sessions.push({ handle, title: summary.title, named: summary.named, modified: candidate.modified, created: summary.created, folder: this.group, pinned: isPinned, ...(thread ? { thread } : {}) });
		}
		if (budget !== undefined) budget.names = names;
		return { sessions, more: unread, unread, ignored, unlooked, unsure };
	}

	/**
	 * Where a handle the server gave this folder leads, and what its header says, for a session to
	 * open or to delete: its file, the id and the folder its header gives, and the file as `lstat`
	 * saw it. Refused, saying why, when the file is gone, while another program holds it under a
	 * lease, when its header is no session's, or names a folder that is not the group's: pi would
	 * run that session in that folder.
	 */
	located(name: Buffer): { opened: Opened; size: number } {
		this.folderStats();
		if (!isPlainEntry(name.toString("utf8"))) throw new GuiError(404, NOT_FOUND);
		const file = join(this.folder, name.toString("utf8"));
		if (this.paths && !this.paths.holds(file)) throw new GuiError(404, NOT_FOUND);
		const stats = identity(file);
		if (stats === undefined || !stats.isFile()) throw new GuiError(404, NOT_FOUND);
		const head = withNoLeaseWait(() => readRegularBytes(file, HEAD_BYTES, { follow: false, cut: true }));
		if ("problem" in head && head.problem === "held") throw new GuiError(409, "session.held");
		const lines = "bytes" in head ? wholeLines(head.bytes, false, head.bytes.length >= HEAD_BYTES) : [];
		const first = lines.map(parsed).find((entry) => entry !== undefined);
		const header = headerOf(first);
		if (header === undefined) throw new GuiError(422, "session.unreadable");
		if (!this.accepts(header.cwd)) throw new GuiError(409, "session.otherFolder");
		return { opened: { file, id: header.id, cwd: this.paths ? this.paths.hostCwd(header.cwd) : header.cwd, dev: stats.dev, ino: stats.ino }, size: Number(stats.size) };
	}

	/**
	 * The session a page asks to open by a handle the server gave this folder, for a thread of its
	 * own: as `located` says it, refused besides while a live thread holds the file, and when the
	 * file is past MAX_SESSION_BYTES.
	 */
	toOpen(name: Buffer, holder: Holder): Opened {
		const file = join(this.folder, name.toString("utf8"));
		const thread = holder(file);
		if (thread !== undefined) throw new GuiError(409, "session.alreadyOpen");
		const { opened, size } = this.located(name);
		if (size > MAX_SESSION_BYTES) throw new GuiError(413, "session.tooLarge", { mib: MAX_SESSION_BYTES / 1024 / 1024 });
		return opened;
	}
}

/** A group a listing of several folders reads: its sessions, how it is read, and whether its label holds the search. */
export type ListedGroup = { sessions: SessionFolder; heads: boolean; pinned: ReadonlySet<string>; label: boolean };
/** A listing of several groups (`SESSIONS` of the contract). */
export type Across = { groups: (Listing & { folder: string })[]; skipped: string[]; searched: { query: string; titles: number; notSearched: number; folderNames: boolean } | null };

/**
 * The sessions of several groups, in the order given, under one budget: an overview reads
 * PER_FOLDER sessions of each group and its pinned ones (a folded group its pinned ones alone), a
 * search the titles of MAX_SEARCHED files of each group and MAX_TOTAL_SEARCHED in all, a group
 * whose label holds the search its first PER_FOLDER sessions. The groups not begun once the budget
 * is spent, or past LISTING_MS, are `skipped`. Undefined once the server stops.
 */
export async function listAcross(groups: readonly ListedGroup[], query: string, holder: Holder, ending: () => boolean): Promise<Across | undefined> {
	const shared = budget();
	const listed: Across["groups"] = [];
	const skipped: string[] = [];
	let titles = 0;
	let notSearched = 0;
	for (const group of groups) {
		const searching = query !== "" && !group.label;
		if (performance.now() - shared.began > LISTING_MS || shared.entries <= 0 || (searching ? shared.searched <= 0 : shared.reads <= 0)) { skipped.push(group.sessions.group); continue; }
		const before = shared.searched;
		const listing = await group.sessions.list({ query, reads: searching ? MAX_SEARCHED : PER_FOLDER, heads: group.heads, pinned: group.pinned, label: group.label }, holder, ending, shared);
		if (listing === undefined) return undefined;
		if (searching) { titles += before - shared.searched; notSearched += listing.unread; }
		listed.push({ folder: group.sessions.group, ...listing });
	}
	return { groups: listed, skipped, searched: query === "" ? null : { query, titles, notSearched, folderNames: true } };
}
