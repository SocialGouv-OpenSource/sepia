/**
 * The saved sessions of the GUI's threads, in a folder the server chooses:
 * `<agent directory>/sepia/gui-sessions/<digest of the project's real path>`. Every child is
 * handed it (`--session-dir`), which pi puts before its environment and the project's
 * `sessionDir` setting: no setting of the project moves a thread's transcript elsewhere, and the
 * server lists only the folder it chose. The server makes that folder, the user's alone.
 *
 * The server reads that folder alone, through the one lister of a folder and the one reader of a
 * file of this package: regular files only, no link followed, a bounded head and tail of each,
 * never waiting for another process's lease; pi's own library is not loaded into the server. A
 * page names a session by a handle the server makes of the file's name under a secret of its
 * own, never by a path or by an id the file holds: a handle the server did not give opens
 * nothing.
 */
import { createHash, createHmac, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync, type Stats } from "node:fs";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { folderEntries } from "../extensions/shared/folder-entries.ts";
import { readRegularBytes, withNoLeaseWait } from "../extensions/shared/regular-file.ts";
import { sameSecret } from "./security.ts";
import type { RecordData } from "./dialogs.ts";
import { withoutImageData } from "./images.ts";
import { GuiError, object } from "./protocol.ts";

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
/** The milliseconds a listing reads files for at most: past them, the others are counted. */
export const LISTING_MS = 2000;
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
/** A handle as the server makes it: a sha256 in base64url. */
const HANDLE = /^[A-Za-z0-9_-]{43}$/;

/** What a listing says of a session: its handle, its title, whether that is the name it was given, and when its file last changed. */
export type Listed = { handle: string; title: string; named: boolean; modified: number; created: string | null; thread?: { id: string; name: string } };
/**
 * A listing: the sessions, the files of the folder not read (older than those read, or past the
 * listing's time), the entries that are no session of this project, the entries of the folder
 * not looked at (past MAX_ENTRIES), and the sessions whose name may lie where it was not read.
 */
export type Listing = { sessions: Listed[]; unread: number; ignored: number; unlooked: number; unsure: number };
/** A file of the folder, as the folder lists it and as `lstat` describes it. */
type Candidate = { name: Buffer; file: string; modified: number; size: number };
/** A session a thread opens: its file, the id its header gives, and the file as `lstat` saw it (device and inode). */
export type Opened = { file: string; id: string; dev: number; ino: number };

/**
 * The agent directory a child of the server reads, as pi finds it in that environment
 * (`getAgentDir`, `normalizePath`): `PI_CODING_AGENT_DIR`, a tilde at its start being the home,
 * a `file://` URL the path it names, or `~/.pi/agent`. A relative one is read from the project,
 * where the child starts.
 */
export function agentDirectoryOf(env: NodeJS.ProcessEnv, project: string): string {
	const home = env.HOME || userInfo().homedir;
	const named = env.PI_CODING_AGENT_DIR;
	if (!named) return join(home, ".pi", "agent");
	const path = named === "~" ? home : named.startsWith("~/") ? join(home, named.slice(2)) : /^file:\/\//.test(named) ? fileURLToPath(named) : named;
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
	mkdirSync(agent, { recursive: true, mode: 0o700 });
	const user = process.getuid?.();
	let at = agent;
	for (const part of relative(agent, folder).split(sep)) {
		at = join(at, part);
		try { mkdirSync(at, { mode: 0o700 }); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
		const stats = lstatSync(at);
		if (!stats.isDirectory()) throw new Error(`${at} n’est pas un dossier (un lien ou un fichier s’y tient) : le dossier des sessions de l’interface n’est pas pris.`);
		if (user !== undefined && stats.uid !== user) throw new Error(`${at} appartient à un autre utilisateur : le dossier des sessions de l’interface n’est pas pris.`);
	}
}

/**
 * A session file held by a thread of this server, for the other servers of the user's: a socket
 * of Linux's abstract namespace named after the file, which no other process may name too and
 * which the kernel lets go when the server's process ends, whatever ends it. Node takes no lock
 * on a file (`flock`); a file of its own beside the session would outlive a server that was
 * killed. It takes no connection. Undefined when another process holds the name: a server of the
 * same network namespace (`unshare -n` gives a process another one).
 */
export async function holdSession(file: string): Promise<{ release(): void } | undefined> {
	const name = `\0sepia-gui-session-${createHash("sha256").update(file).digest("hex")}`;
	const socket = createServer((connection) => connection.destroy());
	socket.maxConnections = 0;
	return new Promise((resolve, reject) => {
		socket.once("error", (error: NodeJS.ErrnoException) => {
			if (error.code === "EADDRINUSE") resolve(undefined);
			else reject(new GuiError(500, `La session ne peut pas être réservée pour ce fil (${error.code ?? error.message}).`));
		});
		socket.listen({ path: name, exclusive: true }, () => {
			socket.unref();
			socket.on("error", (error) => console.error(`La réservation d’une session s’est interrompue : ${error.message}`));
			resolve({ release: () => { socket.close(); } });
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
function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	return Array.isArray(content) ? content.flatMap((block) => (object(block) && block.type === "text" && typeof block.text === "string" ? [block.text] : [])).join(" ") : "";
}

/** A title on one line: its blanks one space, cut to MAX_TITLE characters, a pair of surrogates never split. */
function titled(text: string): string {
	const line = text.replace(/[\t\n\r ]+/g, " ").replace(/^ | $/g, "");
	if (line.length <= MAX_TITLE) return line;
	const last = line.charCodeAt(MAX_TITLE - 1);
	return `${line.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_TITLE - 1 : MAX_TITLE)}…`;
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
	else if (entry.type === "custom_message" && entry.display === true && typeof entry.customType === "string") records.push({ type: "message_end", message: { role: "custom", customType: entry.customType, content: entry.content } });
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

/** The saved sessions of the project, in the folder the server chose for it. */
export class SessionFolder {
	readonly folder: string;
	readonly project: string;
	private readonly secret: Buffer;
	/** The names of the files the server gave a handle in a listing, by that handle: the one listed last at the end. */
	private readonly handles = new Map<string, Buffer>();

	constructor(folder: string, project: string, secret: Buffer) {
		this.folder = folder;
		this.project = project;
		this.secret = secret;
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
		return dirname(file) === this.folder && basename(file).endsWith(".jsonl");
	}

	/**
	 * Whether a session file of a thread is still this project's: its header, read again, names the
	 * project's folder (and, given, the id it gave), or the file is not there yet (pi writes a new
	 * session's file at its first message, with the folder the session runs in). Not when it cannot
	 * be read, a link and a file another process holds included.
	 */
	ofTheProject(file: string, id?: string): boolean {
		const head = withNoLeaseWait(() => readRegularBytes(file, HEAD_BYTES, { follow: false, cut: true }));
		if ("missing" in head) return id === undefined;
		if (!("bytes" in head)) return false;
		const header = headerOf(wholeLines(head.bytes, false, head.bytes.length >= HEAD_BYTES).map(parsed).find((entry) => entry !== undefined));
		return header !== undefined && header.cwd === this.project && (id === undefined || header.id === id);
	}

	/**
	 * Whether the file a thread opened is still the one the server looked at: a regular file of the
	 * same device and inode, whose header still gives the id and the project it gave. pi read it
	 * meanwhile, by its name, and runs the session in the folder its header names.
	 */
	stillOpened(opened: Opened): boolean {
		let stats: Stats | undefined;
		try { stats = lstatSync(opened.file, { throwIfNoEntry: false }); } catch { stats = undefined; }
		return stats !== undefined && stats.isFile() && stats.dev === opened.dev && stats.ino === opened.ino && this.ofTheProject(opened.file, opened.id);
	}

	/** The handle of a file of the folder: what the page names it by. */
	private handleOf(name: Buffer): string {
		return createHmac("sha256", this.secret).update(name).digest("base64url");
	}

	/** The folder, as a folder of the user's that is no link: what the server made of it at its start. */
	private folderStats(): Stats | undefined {
		let stats: Stats | undefined;
		try { stats = lstatSync(this.folder, { throwIfNoEntry: false }); } catch { throw new GuiError(500, "Le dossier des sessions ne peut pas être lu."); }
		if (stats !== undefined && !stats.isDirectory()) throw new GuiError(500, "Un lien ou un fichier se tient à la place du dossier des sessions : il n’est pas lu. Redémarrez l’interface, qui le refait.");
		return stats;
	}

	/**
	 * The files of the folder that may be sessions, the most recently changed first, and how many
	 * entries are not: a link, a folder, anything but a regular file, a name that is no text or
	 * does not end in `.jsonl`. The first MAX_ENTRIES the folder gives are looked at, the others
	 * counted as not looked at: the folder gives them in no order of time.
	 */
	private candidates(): { files: Candidate[]; ignored: number; unlooked: number } {
		if (this.folderStats() === undefined) return { files: [], ignored: 0, unlooked: 0 };
		let entries: ReturnType<typeof folderEntries>;
		try {
			entries = folderEntries(this.folder);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return { files: [], ignored: 0, unlooked: 0 };
			throw new GuiError(500, "Le dossier des sessions ne peut pas être lu.");
		}
		const files: Candidate[] = [];
		let ignored = 0;
		for (const entry of entries.slice(0, MAX_ENTRIES)) {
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
		return { files, ignored, unlooked: Math.max(0, entries.length - MAX_ENTRIES) };
	}

	/**
	 * What the start and the end of a file say of its session: undefined when it is none of this
	 * project's (no header, another project's folder, not read). Its title is the name it was
	 * last given, or its first message of the user's. A file longer than its head is read at its end
	 * for that name, `tail` bytes of it: `unsure` when what lies between was not read and the end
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
					if (header === undefined || header.cwd !== this.project) return undefined;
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
	 * The sessions of the project, the most recently changed first: MAX_LISTED at most, of
	 * MAX_LISTED files read, or, for a search, of MAX_SEARCHED files read, those whose title holds
	 * the search, whatever its case; reading stops after LISTING_MS. What was not read is counted,
	 * and so are the entries that are no session of this project. `holder` names the live thread
	 * that holds a file; the listing yields to the server between files, and gives up once `ending`.
	 */
	async list(query: string, holder: (file: string) => { id: string; name: string } | undefined, ending: () => boolean): Promise<Listing | undefined> {
		const began = performance.now();
		const wanted = query.toLowerCase();
		const { files, ignored: notFiles, unlooked } = this.candidates();
		const sessions: Listed[] = [];
		let ignored = notFiles;
		let unread = 0;
		let unsure = 0;
		let budget = NAME_BUDGET;
		const reads = query === "" ? MAX_LISTED : MAX_SEARCHED;
		for (let index = 0; index < files.length; index++) {
			if (index >= reads || sessions.length >= MAX_LISTED || performance.now() - began > LISTING_MS) { unread += files.length - index; break; }
			if (index > 0 && index % 16 === 0) {
				await new Promise((resolve) => setImmediate(resolve));
				if (ending()) return undefined;
			}
			const candidate = files[index];
			const tail = budget >= NAME_BYTES ? NAME_BYTES : TAIL_BYTES;
			if (candidate.size > HEAD_BYTES) budget -= tail;
			const summary = this.summaryOf(candidate, tail);
			if (summary === undefined) { ignored++; continue; }
			if (wanted !== "" && !summary.title.toLowerCase().includes(wanted)) continue;
			if (summary.unsure) unsure++;
			const handle = this.handleOf(candidate.name);
			this.handles.delete(handle);
			this.handles.set(handle, candidate.name);
			if (this.handles.size > MAX_HANDLES) this.handles.delete(this.handles.keys().next().value as string);
			const thread = holder(candidate.file);
			sessions.push({ handle, title: summary.title, named: summary.named, modified: candidate.modified, created: summary.created, ...(thread ? { thread } : {}) });
		}
		return { sessions, unread, ignored, unlooked, unsure };
	}

	/**
	 * The session a page asks to open by its handle, for a thread of its own: its file, the id its
	 * header gives, which pi must then say it holds, and the file as `lstat` saw it. Refused, saying
	 * why, when the server gave no listed file that handle or the file is gone, while a live thread
	 * holds the file, when the file is past MAX_SESSION_BYTES, while another program holds it under
	 * a lease, when its header is no session's, or names another folder than the project's: pi
	 * would run that session in that folder.
	 */
	toOpen(handle: unknown, holder: (file: string) => { id: string; name: string } | undefined): Opened {
		if (typeof handle !== "string" || !HANDLE.test(handle)) throw new GuiError(400, "Session invalide.");
		const name = [...this.handles].find(([given]) => sameSecret(handle, given))?.[1];
		this.folderStats();
		const file = name === undefined ? undefined : join(this.folder, name.toString("utf8"));
		let stats: Stats | undefined;
		try { stats = file === undefined ? undefined : lstatSync(file, { throwIfNoEntry: false }); } catch { stats = undefined; }
		if (file === undefined || stats === undefined || !stats.isFile()) throw new GuiError(404, "Session introuvable : elle a été déplacée ou retirée. Actualisez la liste.");
		const thread = holder(file);
		if (thread !== undefined) throw new GuiError(409, `Cette session est déjà ouverte dans « ${thread.name} » : une session ne s’ouvre que dans un fil à la fois.`);
		if (stats.size > MAX_SESSION_BYTES) throw new GuiError(413, `Cette session pèse plus de ${MAX_SESSION_BYTES / 1024 / 1024} Mio : elle n’est pas reprise ici.`);
		const head = withNoLeaseWait(() => readRegularBytes(file, HEAD_BYTES, { follow: false, cut: true }));
		if ("problem" in head && head.problem === "held") throw new GuiError(409, "Un autre programme tient ce fichier de session en ce moment : réessayez dans un instant.");
		const lines = "bytes" in head ? wholeLines(head.bytes, false, head.bytes.length >= HEAD_BYTES) : [];
		const first = lines.map(parsed).find((entry) => entry !== undefined);
		const header = headerOf(first);
		if (header === undefined) throw new GuiError(422, "Ce fichier n’est pas une session lisible : il n’est pas repris.");
		if (header.cwd !== this.project) throw new GuiError(409, "Cette session a été enregistrée pour un autre dossier de projet : elle n’est pas reprise ici.");
		return { file, id: header.id, dev: stats.dev, ino: stats.ino };
	}
}
