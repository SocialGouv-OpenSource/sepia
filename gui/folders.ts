/**
 * The folders the GUI's one server serves (wave L9-A): the folders the user added, « Sans
 * dossier » (the private folders the server makes for a session that names none), the folders a
 * program of the user's account proposes, the old per-project folders found once, and the file
 * that keeps them, `<agent directory>/sepia/gui-folders.json`. This module is that file's only
 * reader and writer; it answers in the shapes of `test/fixtures/gui-l9a-api.ts` and knows nothing
 * of HTTP: an error is a `GuiError` with its status and its code (`gui/said.ts`), and what the
 * server makes of a text, a notice or a question, a said text the page draws.
 *
 * The file is read once, at the start, through the one reader of a file (a regular file of
 * FOLDERS_BYTES at most, no link followed, no lease waited for), every field checked and bounded:
 * an entry with a wrong field is dropped and counted, an unknown field not kept. A file that is
 * no JSON, or not of this schema, is set aside under `gui-folders.json.illisible-<time>` and the
 * list starts again; one that cannot be read (a link, a pipe, too large, held by another program,
 * unreadable) is left as it is and nothing is written over it while the server runs; one of a
 * newer version is read and never written. Nothing is written before the first change: the
 * starting folder is kept in memory, and becomes a group at its first session. A write is
 * atomic: a draft made new (`wx`, 0600), written whole and synced, then renamed over the file;
 * the writes are synchronous, so one cannot start before another ends, and the times of activity
 * and use wait COALESCE_MS for the next write while every other change is written at once. An
 * agent's line or tool never writes it: the permission extension denies it (`builtInDeny`).
 *
 * A folder is a path the user typed, or a program proposed, made real and checked (`check`): no
 * folder of sepia's own (the agent directory and the data root, what they hold, and every folder
 * that holds one of them), no folder too wide (`/`, the system's, a folder that holds the home
 * folder), the home folder only once confirmed. A folder is added by the real path that was
 * checked, which is never resolved again: it is added only while it still stands there
 * (`addReal`). Every look at the disk a page waits on is asynchronous and bounded in time.
 */
import { tr } from "../extensions/shared/words.ts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { access, constants, lstatSync, mkdirSync, realpath, realpathSync, renameSync, rmdirSync, stat, type Stats, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { atOrBelow as under, dataRootOf, desktopInstallation, homeOf, isLocalPath, isPlainEntry, runtimeFolderOf } from "../extensions/shared/data-root.ts";
import { folderEntries } from "../extensions/shared/folder-entries.ts";
import { desktopStore, folderReader, readPrivateBytes as readRegularBytes, withNoLeaseWait } from "../extensions/shared/regular-file.ts";
import { assertPrivateRemoval, deletePrivateSession, ENTRIES_PER_YIELD, measurePrivate, PRIVATE_ID, removeSessionFile, SESSION_NAME, type Walk } from "./private-removal.ts";
import { GuiError, object } from "./protocol.ts";
import { detailOf, consoleText, type Said, said } from "./said.ts";
import { headerFolderOf, makeSessionFolder } from "./sessions.ts";

/** The folders the list holds at most. */
export const MAX_FOLDERS = 256;
/** The bytes of a folder's path at most. */
export const MAX_PATH = 4096;
/** The characters of a folder's name at most. */
export const MAX_FOLDER_NAME = 80;
/** The sessions pinned at most, every group together. */
export const MAX_PINNED_SESSIONS = 64;
/** The proposals kept at most: past them, the oldest goes. */
export const MAX_PROPOSALS = 8;
/** The entries of the folder of the GUI's sessions the one-time scan looks at at most. */
export const MAX_MIGRATION = 256;
/** The entries of one old folder of sessions the scan looks at for its newest session at most. */
export const MIGRATION_ENTRIES = 1000;
/** What the scan reads of the head of a session file. */
const HEADER_BYTES = 32 * 1024;
/** The entries of the folder of the sessions of « Sans dossier » a deletion looks at for another session of the same private folder: past them, the folder is kept. */
export const MAX_SHARING_LOOK = 10_000;
/**
 * The bytes of the file at most: every folder at MAX_PATH bytes twice (JSON doubles a quote or a
 * backslash) with its fixed fields and a name of MAX_FOLDER_NAME characters of four bytes and
 * their escapes, and every pin at 255 bytes twice: about 2.6 MiB. A list within its bounds is
 * always written whole, and read back.
 */
export const FOLDERS_BYTES = 3 * 1024 * 1024;
/** The milliseconds the times of activity and use wait for the next write at most. */
export const COALESCE_MS = 5000;
/** The milliseconds a look at a folder may take before it is said unknown. */
export const LOOK_MS = 2000;
/** The name of the file, in `<agent directory>/sepia`. */
export const FOLDERS_FILE = "gui-folders.json";
/** The private group's id, the same in every answer. */
export const PRIVATE = "private";

/** What a folder's refusals say, by their code (`gui/said.ts`). */
export const ERRORS = {
	invalid: "folder.invalid",
	tooLong: "folder.tooLong",
	missing: "folder.missing",
	notAFolder: "folder.notAFolder",
	unreadable: "folder.unreadable",
	internal: "folder.internal",
	tooWide: "folder.tooWide",
	unknownFolder: "folder.unknown",
	badName: "folder.badName",
	privateName: "folder.privateName",
	privateForget: "folder.privateForget",
	open: "folder.open",
	noProposal: "folder.noProposal",
	tooManyPins: "folder.tooManyPins",
	tooManyFolders: "folder.tooManyFolders",
	badRequest: "folder.badRequest",
	badSession: "session.invalid",
	gone: "folder.gone",
	notPrivate: "session.notPrivate",
	deletionChanged: "folder.deletionChanged",
} as const;

/** The question put before the home folder serves a session. */
export const homeQuestion = (home: string): Said => said("folder.home", { home });

const FOLDER_ID = /^f_[A-Za-z0-9_-]{22}$/;
const PROPOSAL_ID = /^p_[A-Za-z0-9_-]{22}$/;
const MIGRATION_ID = /^m_[A-Za-z0-9_-]{22}$/;
const DIGEST = /^[0-9a-f]{32}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/**
 * The folders of the system, refused as a session's folder with `/`; `/lib*` is every `/lib…` at
 * the top. A merged `/usr` makes `/bin`, `/sbin` and `/lib…` links into it: a path is judged as it
 * is real, so their real paths are the system's too.
 */
const SYSTEM = new Set(["/", "/bin", "/boot", "/dev", "/etc", "/proc", "/run", "/sbin", "/sys", "/usr", "/var", "/usr/bin", "/usr/sbin"]);
const LATEST = 8.64e15;

type Folder = { id: string; path: string; name: string | null; pinned: boolean; order: number | null; folded: boolean; added: number; lastActivity: number | null; lastUsed: number | null };
type Group = { pinned: boolean; order: number | null; folded: boolean; lastActivity: number | null; lastUsed: number | null };
type Pin = { folder: string; file: string };
type State = { folders: Folder[]; private: Group; pinnedSessions: Pin[]; migrated: boolean };

/** A folder as the page is shown it (`FOLDER` of the contract). */
export type FolderView = Omit<Folder, "added"> & { label: string; exists: boolean | null; private: false };
/** « Sans dossier » as the page is shown it (`PRIVATE_GROUP`). */
export type PrivateView = Group & { id: typeof PRIVATE; private: true };
export type ProposalView = { id: string; path: string; label: string };
export type MigrationView = { folders: { id: string; path: string; label: string; sessions: number }[]; more: number } | null;
/** `/api/folders` (`FOLDERS`). */
export type FoldersView = { folders: FolderView[]; private: PrivateView; home: string; start: { path: string; label: string } | null; proposals: ProposalView[]; migration: MigrationView; notice: Said[] | null };
/** `/api/folders/check` (`CHECKED`). */
export type Checked = { path: string; label: string; known: string | null; confirm: Said | null };
/** The folder of a group's saved sessions, and which folder a session's header must name to be one of the group's. */
export type GroupSessions = { dir: string; path: string | null; accepts: (cwd: string) => boolean };

const realpathNative = promisify(realpath.native);
const statOf = promisify(stat);
const accessOf = promisify(access);

const newId = (prefix: string): string => `${prefix}${randomBytes(16).toString("base64url")}`;
const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= LATEST;
const isOrder = (value: unknown): value is number | null => value === null || (Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000);
/** Whether a path has the shape of one the list keeps: absolute, normal, MAX_PATH bytes at most, no control character. */
const pathShape = (value: unknown): value is string => typeof value === "string" && isLocalPath(value) && Buffer.byteLength(value) <= MAX_PATH && !CONTROL.test(value) && resolve(value) === value;
/** Whether a name has the shape of one the list keeps: trimmed, 1 to MAX_FOLDER_NAME characters, no control character. */
const nameShape = (value: unknown): value is string => typeof value === "string" && value === value.trim() && value.length > 0 && [...value].length <= MAX_FOLDER_NAME && !CONTROL.test(value);
function tooWide(real: string): boolean {
	if (dirname(real) === real) return true;
	if (process.platform === "win32") {
		return /^[a-z]:\\(?:windows|program files(?: \(x86\))?|programdata|users|\$recycle\.bin|system volume information)$/i.test(real);
	}
	if (process.platform === "darwin") {
		// Firmlinks expose user data and Sepia's own files a second time here.
		if (under(real, "/System/Volumes/Data") || /^\/(?:applications|system|users|volumes|library|private(?:\/(?:etc|var))?)$/i.test(real)) return true;
		real = real.toLowerCase();
	}
	return SYSTEM.has(real) || /^(?:\/usr)?\/lib[^/]*$/.test(real);
}
const labelOf = (path: string, name: string | null = null): string => name ?? (basename(path) || path);

/** A promise's value, or `undefined` once `ms` have gone by first. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
	return new Promise((resolveIt, reject) => {
		const timer = setTimeout(() => resolveIt(undefined), ms);
		timer.unref();
		promise.then((value) => { clearTimeout(timer); resolveIt(value); }, (error) => { clearTimeout(timer); reject(error); });
	});
}

/** The real path of a place that may not be there yet: its deepest folder that is, made real, then the rest as written. */
function realBeside(target: string): string {
	const rest: string[] = [];
	let at = target;
	for (;;) {
		try {
			return join(realpathSync.native(at), ...rest);
		} catch (error) {
			if ((code(error) !== "ENOENT" && code(error) !== "ENOTDIR") || at === dirname(at)) throw error;
			rest.unshift(basename(at));
			at = dirname(at);
		}
	}
}

/** Whether a folder still stands at its real path, a folder: undefined when the look did not end within LOOK_MS. */
export async function stillThere(path: string): Promise<boolean | undefined> {
	const look = (async () => {
		try {
			if (desktopStore) await desktopStore.checkLocalFolderAsync(path, LOOK_MS);
			return (await realpathNative(path)) === path && (await statOf(path)).isDirectory();
		} catch {
			return false;
		}
	})();
	return within(look, LOOK_MS);
}

/** What the file says, checked: the state, the entries dropped, and whether it is of a newer version. */
function parsedState(value: unknown, refused: (path: string) => boolean): { state: State; dropped: number; newer: boolean } | undefined {
	if (!object(value) || !Number.isSafeInteger(value.version) || (value.version as number) < 1 || !Array.isArray(value.folders)) return undefined;
	let dropped = 0;
	const folders: Folder[] = [];
	const ids = new Set<string>();
	const paths = new Set<string>();
	for (const entry of value.folders) {
		if (folders.length >= MAX_FOLDERS) { dropped++; continue; }
		if (
			!object(entry) ||
			typeof entry.id !== "string" || !FOLDER_ID.test(entry.id) || ids.has(entry.id) ||
			!pathShape(entry.path) || paths.has(entry.path) || refused(entry.path) ||
			(entry.name !== null && !nameShape(entry.name)) ||
			typeof entry.pinned !== "boolean" || !isOrder(entry.order) || typeof entry.folded !== "boolean" ||
			!isTime(entry.added) || (entry.lastActivity !== null && !isTime(entry.lastActivity)) || (entry.lastUsed !== null && !isTime(entry.lastUsed))
		) { dropped++; continue; }
		ids.add(entry.id);
		paths.add(entry.path);
		folders.push({ id: entry.id, path: entry.path, name: entry.name as string | null, pinned: entry.pinned, order: entry.order as number | null, folded: entry.folded, added: entry.added, lastActivity: entry.lastActivity as number | null, lastUsed: entry.lastUsed as number | null });
	}
	const group = value.private;
	let privateGroup: Group = { pinned: false, order: null, folded: false, lastActivity: null, lastUsed: null };
	if (object(group) && typeof group.pinned === "boolean" && isOrder(group.order) && typeof group.folded === "boolean" && (group.lastActivity === null || isTime(group.lastActivity)) && (group.lastUsed === null || isTime(group.lastUsed))) {
		privateGroup = { pinned: group.pinned, order: group.order as number | null, folded: group.folded, lastActivity: group.lastActivity as number | null, lastUsed: group.lastUsed as number | null };
	} else if (group !== undefined) dropped++;
	const pinnedSessions: Pin[] = [];
	const seen = new Set<string>();
	for (const pin of Array.isArray(value.pinnedSessions) ? value.pinnedSessions : []) {
		const key = object(pin) ? `${pin.folder}\0${pin.file}` : "";
		if (pinnedSessions.length >= MAX_PINNED_SESSIONS || !object(pin) || typeof pin.folder !== "string" || (pin.folder !== PRIVATE && !ids.has(pin.folder)) || !sessionName(pin.file) || seen.has(key)) { dropped++; continue; }
		seen.add(key);
		pinnedSessions.push({ folder: pin.folder, file: pin.file });
	}
	if (value.pinnedSessions !== undefined && !Array.isArray(value.pinnedSessions)) dropped++;
	return { state: { folders, private: privateGroup, pinnedSessions, migrated: value.migrated === true }, dropped, newer: (value.version as number) > 1 };
}

/** Whether a name is one of a session file of a group: 255 bytes at most, no slash, no control character, ending in `.jsonl`. */
const sessionName = (value: unknown): value is string => typeof value === "string" && isPlainEntry(value) && SESSION_NAME.test(value) && Buffer.byteLength(value) <= 255 && !CONTROL.test(value);

type Found = { id: string; path: string; label: string; sessions: number; modified: number };

/** The folders the GUI serves, and the file that keeps them. */
export class Folders {
	readonly agent: string;
	readonly file: string;
	/** The home folder, real: `~` in a typed path, and the folder that needs a confirmation. */
	readonly home: string;
	readonly dataRoot: string;
	/** The real path of the folder of private folders, whether it is made yet or not. */
	readonly guiPrivate: string;
	/** The folder of the saved sessions of « Sans dossier ». */
	readonly privateSessions: string;
	private state: State = { folders: [], private: { pinned: false, order: null, folded: false, lastActivity: null, lastUsed: null }, pinnedSessions: [], migrated: false };
	private writable = true;
	/** What the answers say, one text per cause: a later text of a cause replaces the one before. */
	private readonly notices = new Map<string, Said>();
	private start: { path: string; label: string } | null = null;
	private proposals: ProposalView[] = [];
	private migration: Found[] = [];
	private migrationMore = 0;
	private readonly exists = new Map<string, boolean | null>();
	private readonly refusedRoots: string[];
	private readonly now: () => number;
	private readonly log: (text: string) => void;
	private timer: NodeJS.Timeout | undefined;
	private looking = false;

	private constructor(agent: string, env: NodeJS.ProcessEnv, now: () => number, log: (text: string) => void) {
		if (!isLocalPath(agent)) throw new Error(tr("console.agentPath", { agent }));
		this.agent = agent;
		this.file = join(agent, "sepia", FOLDERS_FILE);
		this.home = realBeside(homeOf(env));
		this.dataRoot = dataRootOf(env);
		const data = realBeside(this.dataRoot);
		this.guiPrivate = join(data, "gui-private");
		this.privateSessions = join(agent, "sepia", "gui-sessions", PRIVATE);
		// sepia's own folders, as written and as the kernel reaches them: no session works there, nor in
		// a folder that holds one. The data root holds the stores, the private folders, the binary's agent
		// directory and, without XDG_RUNTIME_DIR, the launcher's files (`run/`); with it, they are in
		// `<XDG_RUNTIME_DIR>/sepia` (its lock, its journal, its socket of reopening).
		const runtime = runtimeFolderOf(env);
		this.refusedRoots = [...new Set([agent, realBeside(agent), this.dataRoot, data, ...(runtime === undefined ? [] : [runtime, realBeside(runtime)])])];
		if (desktopStore) this.refusedRoots.push(desktopInstallation());
		this.now = now;
		this.log = log;
	}

	/**
	 * The folders of an agent directory (absolute), for a server started in `start` with the
	 * environment `env` (its HOME, its XDG_DATA_HOME): the file read, the old folders scanned
	 * once, the starting folder checked. Nothing is written but a file set aside. Without `start`
	 * (a server the desktop starts) there is no starting folder: nothing is checked nor said of
	 * one, and the draft takes the folder used last, else « Sans dossier ».
	 */
	static async open({ agent, env, start, now = Date.now, log = (text: string) => console.error(text) }: { agent: string; env: NodeJS.ProcessEnv; start?: string; now?: () => number; log?: (text: string) => void }): Promise<Folders> {
		const folders = new Folders(agent, env, now, log);
		folders.read();
		if (!folders.state.migrated) await folders.scan();
		if (start === undefined) return folders;
		try {
			const checked = await folders.check(start);
			if (checked.known === null) folders.start = { path: checked.path, label: checked.label };
		} catch (error) {
			if (!(error instanceof GuiError)) throw error;
			folders.say(said("notice.startRefused", { start, why: error.said }));
		}
		return folders;
	}

	/**
	 * Why a real path may not serve a session, or undefined: one of sepia's own folders, below one,
	 * or a folder that holds one (`internal`), but the home folder, which holds them and is asked
	 * about; `/`, a folder of the system, or a folder that holds the home folder (`tooWide`).
	 */
	private refusal(path: string): typeof ERRORS.internal | typeof ERRORS.tooWide | undefined {
		if (this.refusedRoots.some((root) => under(path, root))) return ERRORS.internal;
		if (tooWide(path) || (path !== this.home && under(this.home, path))) return ERRORS.tooWide;
		if (path !== this.home && this.refusedRoots.some((root) => under(root, path))) return ERRORS.internal;
		return undefined;
	}

	/** Says a text on the console, in French, and in the answers, under its cause: a cause says one text at a time. */
	private say(text: Said, cause: string = JSON.stringify(text)): void {
		this.notices.set(cause, text);
		this.log(consoleText(text));
	}

	private read(): void {
		const read = withNoLeaseWait(() => readRegularBytes(this.file, FOLDERS_BYTES, { follow: false }));
		if ("missing" in read) return;
		if (!("bytes" in read)) {
			this.writable = false;
			const file = this.file;
			this.say(read.problem === "not a regular file" ? said("notice.fileNotRegular", { file }) : read.problem === "too large" ? said("notice.fileTooLarge", { file, bytes: FOLDERS_BYTES }) : read.problem === "held" ? said("notice.fileHeld", { file }) : said("notice.fileUnreadable", { file, detail: read.detail }));
			return;
		}
		let value: unknown;
		try {
			value = JSON.parse(read.bytes.toString("utf8"));
		} catch {
			this.setAside("notJson");
			return;
		}
		const parsed = parsedState(value, (path) => this.refusal(path) !== undefined);
		if (parsed === undefined) {
			this.setAside("otherSchema");
			return;
		}
		this.state = parsed.state;
		if (parsed.newer) {
			this.writable = false;
			this.say(said("notice.newer"));
		}
		if (parsed.dropped > 0) this.say(said("notice.dropped", { count: parsed.dropped }));
	}

	private setAside(reason: "notJson" | "otherSchema"): void {
		const aside = `${this.file}.illisible-${new Date(this.now()).toISOString().replace(/[:.]/g, "-")}`;
		try {
			// No pinned rename-to-backup operation on the desktop helper.
			// An invalid file stays in place and the list stays read-only.
			if (desktopStore) throw Object.assign(new Error(), { code: "ENOTSUP" });
			renameSync(this.file, aside);
		} catch (error) {
			this.writable = false;
			const detail = code(error) ?? String(error);
			this.say(reason === "notJson" ? said("notice.notJsonKept", { detail }) : said("notice.otherSchemaKept", { detail }));
			return;
		}
		this.say(reason === "notJson" ? said("notice.notJsonSetAside", { aside: basename(aside) }) : said("notice.otherSchemaSetAside", { aside: basename(aside) }));
	}

	/**
	 * The old per-project folders of the GUI's sessions (`gui-sessions/<digest>`), found once while
	 * the file does not say `migrated`: MAX_MIGRATION entries looked at, the others counted
	 * (`more`); a folder kept when the header of its newest session names a folder whose digest is
	 * its name, that stands, that may serve a session, and that is not added yet. Each is offered,
	 * never added: a header is a file an agent may have written.
	 */
	private async scan(): Promise<void> {
		const dir = join(this.agent, "sepia", "gui-sessions");
		let entries: ReturnType<typeof folderEntries>;
		try {
			if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
			desktopStore?.ensurePrivateFolder(dir, this.agent);
			entries = folderEntries(dir);
		} catch {
			return;
		}
		this.migrationMore = Math.max(0, entries.length - MAX_MIGRATION);
		for (const entry of entries.slice(0, MAX_MIGRATION)) {
			if (entry.kind !== "directory" || !entry.spelled || !DIGEST.test(entry.text)) continue;
			const folder = join(dir, entry.text);
			let newest: { file: string; modified: number } | undefined;
			let sessions = 0;
			try {
				desktopStore?.ensurePrivateFolder(folder, this.agent);
				for (const each of folderEntries(folder).slice(0, MIGRATION_ENTRIES)) {
					if (each.kind !== "file" || !each.spelled || !isPlainEntry(each.text) || !each.text.endsWith(".jsonl")) continue;
					const stats = lstatSync(join(folder, each.text), { throwIfNoEntry: false });
					if (!stats?.isFile()) continue;
					sessions++;
					if (newest === undefined || stats.mtimeMs > newest.modified) newest = { file: join(folder, each.text), modified: stats.mtimeMs };
				}
			} catch {
				continue;
			}
			if (newest === undefined) continue;
			const head = withNoLeaseWait(() => readRegularBytes(newest.file, HEADER_BYTES, { follow: false, cut: true }));
			if (!("bytes" in head)) continue;
			const text = head.bytes.toString("utf8");
			const end = text.indexOf("\n");
			if (end < 0 && head.bytes.length >= HEADER_BYTES) continue;
			let header: unknown;
			try { header = JSON.parse(end < 0 ? text : text.slice(0, end)); } catch { continue; }
			if (!object(header) || header.type !== "session" || !pathShape(header.cwd)) continue;
			const cwd = header.cwd;
			if (createHash("sha256").update(cwd).digest("hex").slice(0, 32) !== entry.text) continue;
			if (this.refusal(cwd) !== undefined || this.byPath(cwd) !== undefined || this.migration.some((found) => found.path === cwd)) continue;
			if ((await stillThere(cwd)) !== true) continue;
			this.migration.push({ id: newId("m_"), path: cwd, label: labelOf(cwd), sessions, modified: newest.modified });
		}
		this.migration.sort((a, b) => b.modified - a.modified);
	}

	private byId(id: unknown): Folder | undefined {
		return typeof id === "string" ? this.state.folders.find((folder) => folder.id === id) : undefined;
	}

	private byPath(path: string): Folder | undefined {
		return this.state.folders.find((folder) => folder.path === path);
	}

	private folderView(folder: Folder): FolderView {
		const { added: _added, ...shown } = folder;
		return { ...shown, label: labelOf(folder.path, folder.name), exists: this.exists.get(folder.id) ?? null, private: false };
	}

	private privateView(): PrivateView {
		return { id: PRIVATE, ...this.state.private, private: true };
	}

	/** The folders as `/api/folders` answers them, and as the stream's `folders` record carries them. */
	view(): FoldersView {
		const migration = this.migration.filter((found) => this.byPath(found.path) === undefined);
		return {
			folders: this.state.folders.map((folder) => this.folderView(folder)),
			private: this.privateView(),
			home: this.home,
			start: this.start !== null && this.byPath(this.start.path) === undefined ? { ...this.start } : null,
			proposals: this.proposals.map((proposal) => ({ ...proposal })),
			migration: migration.length > 0 || (this.migrationMore > 0 && !this.state.migrated) ? { folders: migration.map(({ id, path, label, sessions }) => ({ id, path, label, sessions })), more: this.migrationMore } : null,
			notice: this.notices.size > 0 ? [...this.notices.values()] : null,
		};
	}

	/** Whether the file is written: false while it could not be read, or is of a newer version. */
	get writes(): boolean {
		return this.writable;
	}

	/** Looks whether each folder still stands where it was added, without blocking: whether any answer changed. */
	async look(): Promise<boolean> {
		// Native probes run separate helpers. Coalesce concurrent refreshes
		// and bound their fan-out even for a list of MAX_FOLDERS projects.
		if (desktopStore && this.looking) return false;
		this.looking = true;
		try {
			const folders = [...this.state.folders];
			const batch = desktopStore ? 4 : MAX_FOLDERS;
			let changed = false;
			for (let at = 0; at < folders.length; at += batch) {
				const answers = await Promise.all(folders.slice(at, at + batch).map(async (folder) => [folder.id, (await stillThere(folder.path)) ?? null] as const));
				for (const [id, exists] of answers) {
					if (this.exists.get(id) !== exists) changed = true;
					this.exists.set(id, exists);
				}
			}
			return changed;
		} finally { this.looking = false; }
	}

	/**
	 * A typed path, made real and checked: a text of MAX_PATH bytes at most, no NUL or control
	 * character, absolute (`~` and `~/` are the home folder; `~user` is refused), a folder that
	 * stands, readable and enterable, not one of sepia's own, not too wide; the home folder with
	 * the question to put first. The answer is the real path and its label alone: nothing is
	 * listed. Refused with the status and the text of `/api/folders/check`.
	 */
	async check(typed: unknown): Promise<Checked> {
		if (typeof typed !== "string" || typed.length === 0) throw new GuiError(400, ERRORS.invalid);
		if (CONTROL.test(typed)) throw new GuiError(400, ERRORS.invalid);
		const windowsHome = process.platform === "win32" && typed.startsWith("~\\");
		const expanded = typed === "~" ? this.home : windowsHome || typed.startsWith("~/") ? join(this.home, typed.slice(2)) : typed;
		if (!isLocalPath(expanded)) throw new GuiError(400, ERRORS.invalid);
		if (Buffer.byteLength(expanded) > MAX_PATH) throw new GuiError(400, ERRORS.tooLong);
		let real: string;
		try {
			// A mapped drive or junction must not initiate a network lookup
			// before we know the selected folder is local.
			if (desktopStore && dirname(resolve(expanded)) === resolve(expanded)) throw new GuiError(422, ERRORS.tooWide);
			if (process.platform === "win32") await desktopStore?.checkLocalFolderAsync(resolve(expanded), LOOK_MS);
			real = await realpathNative(expanded);
			if (!pathShape(real)) throw new GuiError(400, ERRORS.invalid);
			if (desktopStore && (process.platform !== "win32" || real !== resolve(expanded))) await desktopStore.checkLocalFolderAsync(real, LOOK_MS);
		} catch (error) {
			if (error instanceof GuiError) throw error;
			if (code(error) === "UNSAFE_DIRECTORY") throw new GuiError(403, ERRORS.unreadable);
			if (code(error) === "EACCES") throw new GuiError(403, ERRORS.unreadable);
			throw new GuiError(404, ERRORS.missing);
		}
		// The kernel gives a real path of fewer than MAX_PATH bytes.
		let stats: Stats;
		try {
			stats = await statOf(real);
		} catch {
			throw new GuiError(404, ERRORS.missing);
		}
		if (!stats.isDirectory()) throw new GuiError(422, ERRORS.notAFolder);
		try {
			await accessOf(real, constants.R_OK | constants.X_OK);
		} catch {
			throw new GuiError(403, ERRORS.unreadable);
		}
		const refused = this.refusal(real);
		if (refused !== undefined) throw new GuiError(422, refused);
		const known = this.byPath(real);
		return { path: real, label: labelOf(real, known?.name ?? null), known: known?.id ?? null, confirm: real === this.home ? homeQuestion(this.home) : null };
	}

	/** Adds a folder by a typed path: checked (`check`), then added by the real path the check gave (`addReal`). */
	async add(typed: unknown, { confirmed = false }: { confirmed?: boolean } = {}): Promise<FolderView> {
		return this.addReal((await this.check(typed)).path, { confirmed });
	}

	/**
	 * Adds a folder by the real path a check gave (a typed path's, a proposal's, an old folder's),
	 * never resolved again: refused as `check` refuses it, 409 when it no longer stands at that
	 * path (gone, or a link put there since: it would lead elsewhere); once, whatever adds it at
	 * the same time; the home folder only `confirmed` (else 428 with the question). Written at once.
	 */
	async addReal(path: string, { confirmed = false }: { confirmed?: boolean } = {}): Promise<FolderView> {
		if (!pathShape(path)) throw new GuiError(400, ERRORS.invalid);
		const refused = this.refusal(path);
		if (refused !== undefined) throw new GuiError(422, refused);
		if (path === this.home && confirmed !== true) throw new GuiError(428, "folder.home", { home: this.home });
		if ((await stillThere(path)) !== true) throw new GuiError(409, ERRORS.gone);
		// Looked at again after the wait: another add of the same folder may have come in between.
		const known = this.byPath(path);
		if (known !== undefined) return this.folderView(known);
		if (this.state.folders.length >= MAX_FOLDERS) throw new GuiError(409, ERRORS.tooManyFolders);
		const folder: Folder = { id: newId("f_"), path, name: null, pinned: false, order: null, folded: false, added: this.now(), lastActivity: null, lastUsed: null };
		this.commit(() => { this.state.folders.push(folder); });
		this.exists.set(folder.id, true);
		this.proposals = this.proposals.filter((proposal) => proposal.path !== folder.path);
		return this.folderView(folder);
	}

	/** An added folder for a new session there (`/api/new { folder }`): checked again, 404 when it is not in the list, 409 when it no longer stands where it was added. */
	async usable(id: unknown): Promise<FolderView> {
		const folder = this.byId(id);
		if (folder === undefined) throw new GuiError(404, ERRORS.unknownFolder);
		const there = (await stillThere(folder.path)) ?? null;
		// The folder may have left the list during the look: nothing of it serves a session then.
		if (this.byId(id) !== folder) throw new GuiError(404, ERRORS.unknownFolder);
		this.exists.set(folder.id, there);
		if (there !== true) throw new GuiError(409, ERRORS.gone);
		return this.folderView(folder);
	}

	/** `/api/folders/change`: one of `name`, `pinned`, `order`, `folded` besides the id. Written at once. */
	change(body: unknown): { folder: FolderView | PrivateView } {
		if (!object(body)) throw new GuiError(400, ERRORS.badRequest);
		const keys = Object.keys(body).filter((key) => key !== "id");
		if (keys.length !== 1 || !["name", "pinned", "order", "folded"].includes(keys[0])) throw new GuiError(400, ERRORS.badRequest);
		const [key] = keys;
		const value = body[key];
		const target: Folder | Group | undefined = body.id === PRIVATE ? this.state.private : this.byId(body.id);
		if (target === undefined) throw new GuiError(404, ERRORS.unknownFolder);
		if (key === "name") {
			if (target === this.state.private) throw new GuiError(400, ERRORS.privateName);
			const name = value === null ? null : typeof value === "string" ? value.trim() || null : undefined;
			if (name === undefined || (name !== null && !nameShape(name))) throw new GuiError(400, ERRORS.badName);
			this.commit(() => { (target as Folder).name = name; });
		} else if (key === "order") {
			if (!isOrder(value)) throw new GuiError(400, ERRORS.badRequest);
			this.commit(() => { target.order = value; });
		} else {
			if (typeof value !== "boolean") throw new GuiError(400, ERRORS.badRequest);
			this.commit(() => { (target as Record<string, unknown>)[key] = value; });
		}
		return { folder: target === this.state.private ? this.privateView() : this.folderView(target as Folder) };
	}

	/** `/api/folders/forget`: the folder leaves the list, nothing of it is deleted, its pinned sessions are unpinned. `live` says whether a thread (pending or accepted) works in it. Written at once. */
	forget(body: unknown, live: (id: string) => boolean): Record<string, never> {
		if (!object(body)) throw new GuiError(400, ERRORS.badRequest);
		if (body.id === PRIVATE) throw new GuiError(400, ERRORS.privateForget);
		const folder = this.byId(body.id);
		if (folder === undefined) throw new GuiError(404, ERRORS.unknownFolder);
		if (live(folder.id)) throw new GuiError(409, ERRORS.open);
		this.commit(() => {
			this.state.folders = this.state.folders.filter((each) => each !== folder);
			this.state.pinnedSessions = this.state.pinnedSessions.filter((pin) => pin.folder !== folder.id);
		});
		this.exists.delete(folder.id);
		return {};
	}

	/** The time of a group's last activity (a run, a message): kept, written within COALESCE_MS. Whether it changed. */
	activity(id: string, at: number = this.now()): boolean {
		return this.touch(id, "lastActivity", at);
	}

	/** The time a group last served a new or opened session: kept, written within COALESCE_MS. */
	used(id: string, at: number = this.now()): boolean {
		return this.touch(id, "lastUsed", at);
	}

	private touch(id: string, key: "lastActivity" | "lastUsed", at: number): boolean {
		const target: Folder | Group | undefined = id === PRIVATE ? this.state.private : this.byId(id);
		if (target === undefined || !isTime(at) || target[key] === at) return false;
		target[key] = at;
		this.later();
		return true;
	}

	/**
	 * A folder a program of the user's account proposes (the launcher's second click): checked,
	 * then kept in memory until the user's click; one already added is not proposed (undefined),
	 * one already proposed is the same proposal, and past MAX_PROPOSALS the oldest goes.
	 */
	async propose(typed: unknown): Promise<ProposalView | undefined> {
		const checked = await this.check(typed);
		if (checked.known !== null) return undefined;
		// The folder the server started in is the draft's default already: there is nothing to propose.
		if (this.start !== null && this.start.path === checked.path) return undefined;
		const already = this.proposals.find((proposal) => proposal.path === checked.path);
		if (already !== undefined) return { ...already };
		const proposal = { id: newId("p_"), path: checked.path, label: checked.label };
		this.proposals.push(proposal);
		if (this.proposals.length > MAX_PROPOSALS) this.proposals.shift();
		return { ...proposal };
	}

	/** `/api/folders/proposal` `{ id, accept, confirmed? }`: the folder added (checked again) or the proposal dropped. */
	async acceptProposal(body: unknown): Promise<{ folder: FolderView | null }> {
		if (!object(body) || typeof body.id !== "string" || !PROPOSAL_ID.test(body.id) || typeof body.accept !== "boolean") throw new GuiError(400, ERRORS.badRequest);
		const proposal = this.proposals.find((each) => each.id === body.id);
		if (proposal === undefined) throw new GuiError(404, ERRORS.noProposal);
		if (!body.accept) {
			this.proposals = this.proposals.filter((each) => each !== proposal);
			return { folder: null };
		}
		const folder = await this.addReal(proposal.path, { confirmed: body.confirmed === true });
		this.proposals = this.proposals.filter((each) => each !== proposal);
		return { folder };
	}

	/**
	 * `/api/folders/migration` `{ add: [id…] }` | `{ all: true }` | `{ ignore: true }`, with
	 * `confirmed` for the home folder: the old folders added (each checked again) or left; the
	 * file says `migrated` after « Tout ajouter » or « Ignorer » alone. The folders as they are then.
	 */
	async answerMigration(body: unknown): Promise<FoldersView> {
		if (!object(body)) throw new GuiError(400, ERRORS.badRequest);
		const keys = Object.keys(body).filter((key) => key !== "confirmed");
		if (keys.length !== 1) throw new GuiError(400, ERRORS.badRequest);
		const confirmed = body.confirmed === true;
		if (body.ignore === true) {
			this.commit(() => { this.state.migrated = true; });
			this.migration = [];
			this.migrationMore = 0;
			return this.view();
		}
		let chosen: Found[];
		if (body.all === true) chosen = [...this.migration];
		else if (Array.isArray(body.add) && body.add.length > 0 && body.add.length <= MAX_MIGRATION && body.add.every((id) => typeof id === "string" && MIGRATION_ID.test(id))) {
			chosen = (body.add as string[]).map((id) => {
				const found = this.migration.find((each) => each.id === id);
				if (found === undefined) throw new GuiError(404, ERRORS.noProposal);
				return found;
			});
		} else throw new GuiError(400, ERRORS.badRequest);
		// The home folder is asked about before anything is added.
		if (!confirmed && chosen.some((found) => found.path === this.home)) throw new GuiError(428, "folder.home", { home: this.home });
		const left: Said[] = [];
		for (const found of chosen) {
			try {
				await this.addReal(found.path, { confirmed });
			} catch (error) {
				if (!(error instanceof GuiError)) throw error;
				left.push(said("notice.migrationItem", { path: found.path, why: error.said }));
			}
			this.migration = this.migration.filter((each) => each !== found);
		}
		if (body.all === true) {
			this.commit(() => { this.state.migrated = true; });
			this.migrationMore = 0;
		}
		if (left.length > 0) this.say(said("notice.migrationLeft", { left }), "migration");
		return this.view();
	}

	/** Whether a session's working folder is a private folder, by its shape alone: a name of the id's shape in the real folder of private folders. */
	isPrivateFolder(cwd: string): boolean {
		return typeof cwd === "string" && dirname(cwd) === this.guiPrivate && PRIVATE_ID.test(basename(cwd));
	}

	/** Makes the folder of private folders: every folder of the way the user's, 0700, no link. */
	private makePrivateRoot(): void {
		try {
			makeSessionFolder(dirname(this.guiPrivate), this.guiPrivate);
		} catch (error) {
			throw new GuiError(500, "folder.privateRootNotTaken", { detail: detailOf(error) });
		}
	}

	/**
	 * Checks a private folder that was just made or made again: a folder, no link. It stands in the
	 * folder of private folders, whose way `makeSessionFolder` walked (each folder the user's, 0700,
	 * no link), made by `mkdir` with 0700 or found there, the agent's to change as it works.
	 */
	private checkPrivate(path: string): void {
		const stats = lstatSync(path, { throwIfNoEntry: false });
		if (stats === undefined || !stats.isDirectory()) throw new GuiError(500, "folder.privateNotAFolder", { path });
		desktopStore?.ensurePrivateFolder(path, this.dataRoot);
	}

	/**
	 * A new private folder for a session « Sans dossier », made by the server alone: no id or path
	 * of the page's (whatever it is given), a name nothing else has (`mkdir` without `recursive`,
	 * refused where a name is taken), 0700, the user's. Its real path.
	 */
	privateFolder(): string {
		this.makePrivateRoot();
		const path = join(this.guiPrivate, randomBytes(16).toString("base64url"));
		try {
			mkdirSync(path, { mode: 0o700 });
		} catch (error) {
			throw new GuiError(500, "folder.privateNotMade", { detail: code(error) ?? String(error) });
		}
		this.checkPrivate(path);
		return path;
	}

	/** The private folder of a session opened again (`/api/open`), made again, the same name, when it is gone. */
	privateFolderAgain(cwd: string): string {
		if (!this.isPrivateFolder(cwd)) throw new GuiError(409, ERRORS.notPrivate);
		this.makePrivateRoot();
		try {
			mkdirSync(cwd, { mode: 0o700 });
		} catch (error) {
			if (code(error) !== "EEXIST") throw new GuiError(500, "folder.privateNotRemade", { detail: code(error) ?? String(error) });
		}
		this.checkPrivate(cwd);
		return cwd;
	}

	/** Takes back a private folder made for a thread that was refused before its child was accepted: an empty folder only, never what it holds. */
	dropPrivateFolder(cwd: string): void {
		if (!this.isPrivateFolder(cwd)) throw new GuiError(409, ERRORS.notPrivate);
		if (desktopStore) return; // Do not remove by path on targets without a pinned parent.
		try {
			rmdirSync(cwd);
		} catch (error) {
			if (code(error) !== "ENOENT") this.log(tr("console.privateRemains", { folder: cwd, detail: code(error) ?? String(error) }));
		}
	}

	/** The folder of a group's saved sessions and what its headers must name: an added folder's `gui-sessions/<digest of its path>`, « Sans dossier »'s `gui-sessions/private`. */
	sessionFolderFor(id: unknown): GroupSessions {
		if (id === PRIVATE) return { dir: this.privateSessions, path: null, accepts: (cwd) => this.isPrivateFolder(cwd) };
		const folder = this.byId(id);
		if (folder === undefined) throw new GuiError(404, ERRORS.unknownFolder);
		return this.sessionsOfPath(folder.path);
	}

	/** The folder of the saved sessions of a folder by its real path, added or about to be (its first thread not yet accepted). */
	sessionsOfPath(path: string): GroupSessions {
		return { dir: join(this.agent, "sepia", "gui-sessions", createHash("sha256").update(path).digest("hex").slice(0, 32)), path, accepts: (cwd) => cwd === path };
	}

	/** Pins or unpins a session of a group by its file's name: MAX_PINNED_SESSIONS at most. Written at once. */
	pinSession(group: unknown, file: unknown, pinned: unknown): Record<string, never> {
		if (typeof pinned !== "boolean" || !sessionName(file)) throw new GuiError(400, ERRORS.badSession);
		if (group !== PRIVATE && this.byId(group) === undefined) throw new GuiError(404, ERRORS.unknownFolder);
		const at = this.state.pinnedSessions.findIndex((pin) => pin.folder === group && pin.file === file);
		if (pinned === (at >= 0)) return {};
		if (pinned && this.state.pinnedSessions.length >= MAX_PINNED_SESSIONS) throw new GuiError(409, ERRORS.tooManyPins);
		this.commit(() => {
			if (pinned) this.state.pinnedSessions.push({ folder: group as string, file: file as string });
			else this.state.pinnedSessions.splice(at, 1);
		});
		return {};
	}

	/** The names of a group's pinned session files. */
	pinnedOf(group: string): string[] {
		return this.state.pinnedSessions.filter((pin) => pin.folder === group).map((pin) => pin.file);
	}

	private placeOf(cwd: string, file: string): { place: { guiPrivate: string; id: string }; name: string } {
		if (!this.isPrivateFolder(cwd) || dirname(file) !== this.privateSessions || !sessionName(basename(file))) throw new GuiError(400, ERRORS.notPrivate);
		return { place: { guiPrivate: this.guiPrivate, id: basename(cwd) }, name: basename(file) };
	}

	/**
	 * Whether a private folder serves another session than the one named `name`: a file of the
	 * folder of the sessions of « Sans dossier » whose header names it (a fork works in the folder
	 * of the session it forked from), or one whose header cannot be read; MAX_SHARING_LOOK entries
	 * at most, past which it may. Read an entry at a time, the server let run between them.
	 */
	private async sharedFolder(cwd: string, name: string): Promise<boolean> {
		let dir: ReturnType<typeof folderReader>;
		try {
			dir = folderReader(this.privateSessions);
		} catch (error) {
			return code(error) !== "ENOENT";
		}
		try {
			for (let looked = 1; ; looked++) {
				const entry = dir.next();
				if (entry === null) return false;
				if (looked > MAX_SHARING_LOOK) return true;
				if (looked % ENTRIES_PER_YIELD === 0) await new Promise((resolve) => setImmediate(resolve));
				const text = entry.name.toString("utf8");
				// The listing gives neither a link nor a name that is no session's: no thread opens them.
				if (text === name || !entry.isFile() || !sessionName(text)) continue;
				const named = headerFolderOf(join(this.privateSessions, text));
				if (named === undefined || named === cwd) return true;
			}
		} finally {
			dir.close();
		}
	}

	/**
	 * Whether deleting a session « Sans dossier » keeps its private folder: while a thread works in
	 * it (`inUse`, asked again after the look at the other sessions), or another session works in
	 * it (`sharedFolder`). The folder then goes with the last session that names it.
	 */
	private async keepsFolder(cwd: string, name: string, inUse: () => boolean): Promise<boolean> {
		return inUse() || (await this.sharedFolder(cwd, name)) || inUse();
	}

	/**
	 * What deleting a session « Sans dossier » takes away (`MEASURED`): its private folder's files
	 * and bytes, counted within a bound, or nothing of it when the folder is kept (`kept`).
	 */
	async measurePrivate(cwd: string, file: string, { inUse = () => false }: { inUse?: () => boolean } = {}): Promise<{ files: number; bytes: number; bounded: boolean; kept: boolean }> {
		assertPrivateRemoval();
		const { place, name } = this.placeOf(cwd, file);
		if (await this.keepsFolder(cwd, name, inUse)) return { files: 0, bytes: 0, bounded: false, kept: true };
		return { ...(await measurePrivate(place)), kept: false };
	}

	/**
	 * Deletes a session « Sans dossier » (`DELETED`): its private folder by descriptors, then its
	 * file, or its file alone when the folder is kept (`keepsFolder`); then its pin, whose write may
	 * fail once the rest is gone, which is said (`notice`) and not undone. The caller holds the
	 * session (`holdSession`) throughout. `drawn` is what the confirmation said of the folder (kept,
	 * or gone with the session): when it is no longer so, nothing is removed (409).
	 */
	async deletePrivate(cwd: string, file: string, { inUse = () => false, drawn, ...walk }: { inUse?: () => boolean; drawn?: boolean } & Walk = {}): Promise<{ files: number; bytes: number; kept: boolean }> {
		assertPrivateRemoval();
		const { place, name } = this.placeOf(cwd, file);
		const kept = await this.keepsFolder(cwd, name, inUse);
		if (drawn !== undefined && kept !== drawn) throw new GuiError(409, ERRORS.deletionChanged);
		let removed = { files: 0, bytes: 0 };
		if (kept) removeSessionFile(this.privateSessions, name);
		else removed = await deletePrivateSession(place, this.privateSessions, name, walk);
		if (this.state.pinnedSessions.some((pin) => pin.folder === PRIVATE && pin.file === name)) {
			this.state.pinnedSessions = this.state.pinnedSessions.filter((pin) => !(pin.folder === PRIVATE && pin.file === name));
			try {
				this.write();
			} catch (error) {
				this.say(said("notice.pinNotWritten", { detail: detailOf(error) }), "write");
			}
		}
		return { ...removed, kept };
	}

	/** Changes the state and writes it at once; a write that fails leaves the state as it was. */
	private commit(change: () => void): void {
		const before = structuredClone(this.state);
		change();
		try {
			this.write();
		} catch (error) {
			this.state = before;
			throw new GuiError(500, "folders.notWritten", { detail: detailOf(error) });
		}
	}

	/** Writes the state for the times of activity and use within COALESCE_MS, once. */
	private later(): void {
		if (!this.writable || this.timer !== undefined) return;
		this.timer = setTimeout(() => {
			this.timer = undefined;
			try {
				this.write();
			} catch (error) {
				this.say(said("notice.activityNotWritten", { detail: code(error) ?? String(error) }), "write");
			}
		}, COALESCE_MS);
		this.timer.unref();
	}

	/** Writes what waits to be written, at once (the server's stop). */
	flush(): void {
		if (this.timer !== undefined) this.write();
	}

	/** The state, written atomically: a draft made new, 0600, written whole and synced, renamed over the file. */
	private write(): void {
		clearTimeout(this.timer);
		this.timer = undefined;
		if (!this.writable) return;
		const { folders, pinnedSessions, migrated } = this.state;
		const text = `${JSON.stringify({ version: 1, folders, private: this.state.private, pinnedSessions, migrated })}\n`;
		if (Buffer.byteLength(text) > FOLDERS_BYTES) throw new Error(`the list would take more than ${FOLDERS_BYTES} bytes`);
		makeSessionFolder(this.agent, dirname(this.file));
		if (desktopStore) desktopStore.writePrivateFile(this.file, text, true, this.agent);
		else this.writeDraft(text);
		// What a failed write said no longer holds once the file is written.
		this.notices.delete("write");
	}

	private writeDraft(text: string): void {
		const draft = `${this.file}.${process.pid}.${randomUUID()}.tmp`;
		writeFileSync(draft, text, { flag: "wx", mode: 0o600, flush: true });
		renameSync(draft, this.file);
	}
}
