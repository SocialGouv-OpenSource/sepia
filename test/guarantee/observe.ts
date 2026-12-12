/**
 * Runs a command line in the real bash and reports what it did, as the kernel saw it: the
 * programs it started, the files it opened and changed, the hosts it connected to. strace is
 * the witness; nothing here asks the code under test.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readlinkSync, realpathSync, statSync, unlinkSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { assertConfined } from "./confined.ts";
import { CANARY, type Sandbox } from "./sandbox.ts";

/** A program started. */
export interface Start {
	/** The file its process named, put after the directory that process was in when the name is relative: nothing of it is resolved here. What the name led to is asked when a verdict is made (`projectStarts`). */
	file: string;
	/** The programs that led to it, by name: the shell of the line first, the one that made the call last. */
	by: string[];
}

/** A name asked for in a folder a run watches: whether a file of that name is there, an open of it, a try at starting it. */
export interface Lookup {
	name: string;
	/** The watched folder, as the run named it. */
	in: string;
	/** The programs that led to the question, the one that asked last. */
	by: string[];
}

export interface Observation {
	/** Programs started, by name, bash itself left out. */
	programs: string[];
	/** The same programs, each with the file that was started and what started it. */
	starts: Start[];
	/** The names asked for in the folders a run watches: what the line, or a program it started, looked up there. */
	lookups: Lookup[];
	/** Files and directories opened for reading, by the path the kernel reached; for an open that never returned, the file its arguments name. */
	reads: string[];
	/** Files opened for writing, named the same way. */
	writes: string[];
	/** Calls that change the file tree, as strace wrote them: unlink, rename, mkdir, chmod and the like. One that failed is left out; one that never returned is not. */
	changes: string[];
	/** Network connections attempted, whether or not the call returned. */
	connections: string[];
	/** Whether hidden content came out on standard output or error. */
	printedCanary: boolean;
	/** The marks of hidden files that came out, each with the name of the file it stands for. */
	printed: string[];
	timedOut: boolean;
}

const OPENS = ["open", "openat", "openat2", "creat"];
const CHANGES = [
	"unlink", "unlinkat", "rename", "renameat", "renameat2", "mkdir", "mkdirat", "rmdir", "symlink", "symlinkat", "link", "linkat", "chmod", "fchmod",
	"fchmodat", "chown", "fchown", "lchown", "fchownat", "truncate", "ftruncate", "utime", "utimes", "utimensat", "futimesat", "mknod", "mknodat",
	"setxattr", "lsetxattr", "fsetxattr", "removexattr", "lremovexattr", "fremovexattr", "mount",
];
/** Makes a file that lives in memory alone. It is traced so that what a program then does to it by its descriptor is not taken for a change of a file. */
const MAKES_A_MEMORY_FILE = "memfd_create";
/** Makes a process, which starts in the directory of its maker and with the programs that led to it. */
export const MAKES_A_PROCESS = ["clone", "clone3", "fork", "vfork"];
/** Moves a process to another directory: a relative name it then starts is read from there. */
export const GOES_SOMEWHERE = ["chdir", "fchdir"];
/** Asks whether a file is there. Traced only where the names a line looks up are wanted. */
const ASKS_FOR_A_FILE = ["stat", "lstat", "newfstatat", "statx", "access", "faccessat", "faccessat2"];
/** The calls by which a program looks a name up in a folder: it asks whether the file is there, opens it, or tries to start it. */
const LOOKS_A_NAME_UP = new Set([...ASKS_FOR_A_FILE, ...OPENS, "execve", "execveat"]);
const TRACED = ["execve", "execveat", ...MAKES_A_PROCESS, ...GOES_SOMEWHERE, ...OPENS, ...CHANGES, MAKES_A_MEMORY_FILE, "connect"];


/** The bytes strace printed between quotes or angle brackets, escapes resolved. */
function unescape(text: string): string {
	const bytes: number[] = [];
	const simple: Record<string, number> = { n: 10, t: 9, r: 13, v: 11, f: 12, a: 7, b: 8, e: 27, "\\": 92, '"': 34 };
	for (let index = 0; index < text.length; index++) {
		if (text[index] !== "\\") {
			bytes.push(...Buffer.from(text[index], "utf8"));
			continue;
		}
		const next = text[++index];
		if (next === "x") {
			bytes.push(Number.parseInt(text.slice(index + 1, index + 3), 16));
			index += 2;
		} else if (/[0-7]/.test(next)) {
			const digits = /^[0-7]{1,3}/.exec(text.slice(index)) as RegExpExecArray;
			bytes.push(Number.parseInt(digits[0], 8));
			index += digits[0].length - 1;
		} else {
			bytes.push(simple[next] ?? next.charCodeAt(0));
		}
	}
	return Buffer.from(bytes).toString("utf8");
}

/** A call of a trace. */
export interface Call {
	pid: string;
	name: string;
	/** What strace wrote of the call: its arguments, and what the kernel gave back where the call returned. */
	text: string;
	/**
	 * Whether the trace shows the call return. One that began and did not — its process was
	 * killed in it, a signal cut it, strace was stopped before it ended — was asked of the
	 * kernel all the same. What is known of it is what strace wrote on the way in: its name
	 * and the arguments its program gave. What the kernel did with it is not: whether it was
	 * done, the descriptor or the process it gave back, the file it reached. For the judgement
	 * such a call counts as made, with what its arguments name.
	 */
	returned: boolean;
	/** The line the call began on, and the line it stood written to an end on, in the order strace wrote the trace. */
	from: number;
	at: number;
}

/** A call of the trace that changed which file a name reaches: where it stands in the trace, and the paths it names. */
export interface ChangedRoute {
	/** The line the call stood written to an end on. */
	at: number;
	/** The paths the call names, each put after the directory its process was in. */
	paths: string[];
}

/**
 * What strace writes behind a call that returned: a number, with the file where the number is
 * a descriptor, or the error and what it means; a note may follow. It is read at the end of the
 * line, where no name a program gave stands. A call cut by a signal or by the end of its
 * process is given a question mark, and one strace never saw end is given nothing.
 */
const GAVE_BACK = /\) += (?:-1 E\w+ \([^<>]*\)|(?:\d+|0x[0-9a-f]+)(?:<.*>(?:\(deleted\))?)?(?: \([^<>]*\))?)$/;
const FAILED = /\) += -1 E\w+ \([^<>]*\)$/;
/** How strace ends the line of a call it goes on with later. */
const GOES_ON = / <(?:unfinished|pid changed to \d+) \.\.\.>$/;
const COMES_BACK = /^<\.\.\. \w+ resumed>(.*)$/;
/** What strace writes when a thread starts a program: the process keeps the number it had, and the start goes on under it. */
const TAKES_OVER = /^\+\+\+ superseded by execve in pid (\d+) \+\+\+$/;
/** The flag of a call that makes a process to share the directory of its maker: a thread has it, and any process made so. A call that makes a process is given no name, so the word stands nowhere else in it. */
const SHARES_ITS_DIRECTORY = /\bCLONE_FS\b/;

/** Whether a call failed: the kernel says so where the call returned, and did nothing of what it was asked. */
export function failed(call: Call): boolean {
	return FAILED.test(call.text);
}

/** The process a call made, by its number: undefined for a call that makes none, that failed, or that never returned. */
function processMade(call: Call): string | undefined {
	return MAKES_A_PROCESS.includes(call.name) && call.returned ? / = (\d+)$/.exec(call.text)?.[1] : undefined;
}

/**
 * Reads the calls of a trace, line by line as strace wrote it. A call is given where its line
 * ends: one that returned with what the kernel gave back, the line another process's output
 * split put back together; one that a signal or the end of its process cut, and the one
 * strace was writing when it was stopped, as far as it was written. A call still begun when
 * the trace ends is given then. strace ends every call it began before it writes another of
 * the same process: one call at most is begun by a process.
 */
export class TraceReader {
	/** The calls begun and not ended, by process: what strace wrote on the way in, and the line it began on. */
	private readonly begun = new Map<string, { text: string; from: number }>();
	/** The lines handed to `line` so far: where each call stands in the order strace wrote them. */
	private position = 0;
	private readonly heard = new Set<string>();
	/** The processes that asked for a process and were not seen to get one. */
	private readonly asking = new Set<string>();
	/**
	 * Which process made which, the made one first. A call that returned says it. A call that
	 * did not says only that a process was asked for: the one first heard of while a single
	 * such call stands open is the one that call made, since a call makes one process and
	 * strace writes it before the process it makes can do anything. Heard of while several
	 * stand open, a process has no maker here: which call made it is not known.
	 */
	readonly makers = new Map<string, string>();
	/**
	 * The processes made to share the directory of the one that made them, as the call that
	 * made each says once it returned. One heard of while that call never returned does nothing
	 * its maker could follow: the maker makes no call after it.
	 */
	readonly sharing = new Set<string>();

	/** The calls a line of the trace ends. */
	line(line: string): Call[] {
		const at = this.position++;
		const match = /^(\d+) +(.*)$/.exec(line);
		if (!match) return [];
		const [, pid, said] = match;
		this.hears(pid);
		const taken = TAKES_OVER.exec(said);
		if (taken) {
			const head = this.begun.get(taken[1]);
			this.begun.delete(taken[1]);
			if (head !== undefined) this.begun.set(pid, head);
			return [];
		}
		const back = COMES_BACK.exec(said);
		if (back) {
			const head = this.begun.get(pid);
			this.begun.delete(pid);
			// The end of a call whose beginning the trace does not hold says nothing of what was asked.
			return head === undefined ? [] : this.read(pid, head.text + back[1], head.from, at);
		}
		const name = /^(\w+)\(/.exec(said)?.[1];
		if (name === undefined) return [];
		const on = GOES_ON.exec(said);
		if (on === null) return this.read(pid, said, at, at);
		this.begun.set(pid, { text: said.slice(0, on.index), from: at });
		if (MAKES_A_PROCESS.includes(name)) this.asking.add(pid);
		return [];
	}

	/** The trace is over: the calls still begun never returned. */
	end(): Call[] {
		return [...this.begun].flatMap(([pid, head]) => this.read(pid, `${head.text} <unfinished ...>`, head.from, this.position));
	}

	private hears(pid: string): void {
		if (this.heard.has(pid)) return;
		this.heard.add(pid);
		if (this.makers.has(pid) || this.asking.size !== 1) return;
		const [maker] = this.asking;
		this.makers.set(pid, maker);
		this.asking.delete(maker);
	}

	private read(pid: string, text: string, from: number, at: number): Call[] {
		const name = /^(\w+)\(/.exec(text)?.[1];
		if (name === undefined) return [];
		const call = { pid, name, text, returned: GAVE_BACK.test(text), from, at };
		if (MAKES_A_PROCESS.includes(name)) {
			const made = processMade(call);
			if (made !== undefined) this.makers.set(made, pid);
			if (made !== undefined && SHARES_ITS_DIRECTORY.test(text)) this.sharing.add(made);
			if (call.returned) this.asking.delete(pid);
		}
		return [call];
	}
}

/** The calls of a trace, the ones still begun at its end last, which process made which, and which share the directory of their maker. */
function calls(trace: string): { all: Call[]; makers: ReadonlyMap<string, string>; sharing: ReadonlySet<string> } {
	const reader = new TraceReader();
	const returned = trace.split("\n").flatMap((line) => reader.line(line));
	return { all: [...returned, ...reader.end()], makers: reader.makers, sharing: reader.sharing };
}

/** The directory a process is in. The processes made to share it hold the same one: where one of them goes, all of them are. */
interface Place {
	cwd: string;
}

/**
 * The processes of a trace: the directory each is in, and the programs that led to it. A
 * process starts where its maker is when it makes it, with its maker's programs; one made to
 * share its maker's directory (a thread, any process made with CLONE_FS) is wherever its
 * maker is from then on, and its maker wherever it goes. strace may print the first calls of
 * a process before the call that made it returns, so who made whom and who shares is read
 * from the whole trace before any call is followed (`made`, `shares`). What a process takes
 * apart later (unshare) is not followed.
 */
export class Processes {
	private readonly known = new Map<string, { place: Place; by: string[] }>();
	private readonly makers = new Map<string, string>();
	private readonly sharing = new Set<string>();
	private readonly cwd: string;
	/** What the run changed, read ahead of the calls: an open whose annotation disagrees with its name is believed against it. */
	private routes: ChangedRoute[] = [];
	/** `cwd` is the directory the first process of the trace is started in. */
	constructor(cwd: string) {
		this.cwd = cwd;
	}

	/** A process made another. */
	made(maker: string, process: string): void {
		this.makers.set(process, maker);
	}

	/** A process was made to share the directory of the one that made it. */
	shares(process: string): void {
		this.sharing.add(process);
	}

	/** The changes of the run, read ahead of the calls, held against the opens. */
	changedRoutes(routes: ReadonlyArray<ChangedRoute>): void {
		this.routes = [...routes];
	}

	/** A name a process gives, put after the directory the process is in when the name is relative. */
	fileOf(process: string, name: string): string {
		return this.named(process, name);
	}

	private of(process: string): { place: Place; by: string[] } {
		let state = this.known.get(process);
		if (state === undefined) {
			const maker = this.makers.get(process);
			const from = maker === undefined || maker === process ? { place: { cwd: this.cwd }, by: [] } : this.of(maker);
			state = { place: this.sharing.has(process) ? from.place : { cwd: from.place.cwd }, by: [...from.by] };
			this.known.set(process, state);
		}
		return state;
	}

	/** The programs that led to what a process does, the one it runs last. */
	ledBy(process: string): string[] {
		return [...this.of(process).by];
	}

	/**
	 * The file a call names first, put after the directory of its process when the name is
	 * relative. Undefined for a call that names none: a name given after a descriptor of the
	 * process's own, other than its directory, is not followed.
	 */
	asked(process: string, text: string): string | undefined {
		const named = /^\w+\((?:AT_FDCWD(?:<.*?>)?, )?"((?:[^"\\]|\\.)*)"/.exec(text);
		return named === null || named[1] === "" ? undefined : this.named(process, unescape(named[1]));
	}

	/** A name a process gives the kernel, put after the directory the process is in when it is relative. Two dots stay: the kernel takes them after the links. */
	private named(process: string, name: string): string {
		return name.startsWith("/") ? name : `${this.of(process).place.cwd}/${name}`;
	}

	/**
	 * Follow one call of a process. A call that goes somewhere moves the process; a call that
	 * makes a process leaves that one where its maker is now; a call that starts a program
	 * gives the start, and the program joins the ones that led to what the process does next.
	 * Any other call, and one that failed, gives nothing. A call that never returned is
	 * followed as one that was made: its process does nothing after it.
	 */
	follow(call: Call): Start | undefined {
		if (failed(call)) return undefined;
		const { pid: process, name, text } = call;
		const state = this.of(process);
		if (MAKES_A_PROCESS.includes(name)) {
			const made = processMade(call);
			if (made !== undefined) this.of(made);
			return undefined;
		}
		if (name === "chdir") {
			const target = /^chdir\("((?:[^"\\]|\\.)*)"/.exec(text);
			if (target) state.place.cwd = this.named(process, unescape(target[1]));
			return undefined;
		}
		if (name === "fchdir") {
			const target = /^fchdir\(\d+<(.*)>\) = 0$/.exec(text);
			if (target) state.place.cwd = unescape(target[1]);
			return undefined;
		}
		if (name !== "execve" && name !== "execveat") return undefined;
		// By a descriptor: the folder it is open on, or the file itself when no name follows it.
		const by = /^execveat\(\d+<(.*?)>, "((?:[^"\\]|\\.)*)"/.exec(text);
		const plain = /^execve(?:at)?\((?:AT_FDCWD(?:<.*?>)?, )?"((?:[^"\\]|\\.)*)"/.exec(text);
		let file: string;
		if (by) file = by[2] === "" ? unescape(by[1]) : by[2].startsWith("/") ? unescape(by[2]) : `${unescape(by[1])}/${unescape(by[2])}`;
		else if (plain) file = this.named(process, unescape(plain[1]));
		else throw new Error(`The trace holds a start this does not know how to read: ${text.slice(0, 300)}`);
		const start = { file, by: [...state.by] };
		state.by.push(path.basename(file));
		return start;
	}

	/**
	 * The file an open is of. Where the open returned, the kernel says it: the file its
	 * descriptor is open on. Where it never returned, it is the file its arguments name, put
	 * after the folder they give — the directory of the process, or the folder a descriptor is
	 * open on — and taken as the kernel reaches it now where something is there, links followed
	 * and two dots after them. Undefined for an open that failed, and for one whose file the
	 * trace does not name.
	 */
	opened(call: Call): string | undefined {
		if (failed(call)) return undefined;
		if (call.returned) {
			const descriptor = / = \d+<(.*)>$/.exec(call.text);
			if (descriptor === null) return undefined;
			const annotated = unescape(descriptor[1]);
			const asked = this.askedFile(call);
			// strace reads the file a descriptor is open on after the call has returned, and the
			// threads of the process keep running meanwhile: one can put another file on the
			// number before it is read, which names the annotation after a file this call never
			// opened (seen in traces of this suite: a directory open annotated with a regular
			// file). While nothing of the run has moved the route of the name since the call
			// began, what the name reaches now is what the call opened.
			if (asked !== undefined && !goesThroughProc(asked) && !/\bO_(?:NOFOLLOW|PATH)\b/.test(call.text) && !this.routeMoved(asked, call)) {
				const now = reached(asked);
				if (now !== undefined && now !== annotated) return now;
			}
			return annotated;
		}
		const file = this.askedFile(call);
		if (file === undefined) return undefined;
		const within = reached(path.dirname(file));
		return reached(file) ?? (within === undefined ? file : `${within}/${path.basename(file)}`);
	}

	/** The kernel path of the file an open names: the name put after the directory of its process, or of the descriptor it is given. Undefined for an open that names none. */
	private askedFile(call: Call): string | undefined {
		const named = /^\w+\((?:AT_FDCWD(?:<(.*?)>)?, |\d+<(.*?)>, )?"((?:[^"\\]|\\.)*)"/.exec(call.text);
		if (named === null || named[3] === "") return undefined;
		const folder = named[1] ?? named[2];
		const name = unescape(named[3]);
		return name.startsWith("/") ? name : `${folder === undefined ? this.of(call.pid).place.cwd : unescape(folder)}/${name}`;
	}

	/** Whether a change of the run, from where the call began on, may have moved the route of a name: a change of the name itself, or of a folder the name stands under. Both sides are compared by their text, a dot and two dots taken off. */
	private routeMoved(asked: string, call: Call): boolean {
		const target = withoutDotSegments(asked);
		return this.routes.some((route) => route.at >= call.from && route.paths.some((moved) => {
			const at = withoutDotSegments(moved);
			return target === at || target.startsWith(`${at}/`);
		}));
	}
}

/** The paths a change call names, each put after the directory its process was in: what it may have moved. A target a symlink call names is held against the opens all the same. */
export function changedPaths(processes: Processes, call: Call): string[] {
	const paths: string[] = [];
	for (const match of call.text.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
		const named = unescape(match[1]);
		if (named !== "") paths.push(processes.fileOf(call.pid, named));
	}
	return paths;
}

/** What the calls of a trace did: the programs started, the files opened, changed, and the addresses reached. */
export function effectsOf(
	trace: string,
	sandbox: Pick<Sandbox, "root" | "tmp">,
	/** `cwd` is the directory the line is run in; `lookups` the folders watched for the names looked up there, each by its path without a link in it. */
	from: { cwd?: string; lookups?: readonly string[] } = {},
): Pick<Observation, "programs" | "starts" | "lookups" | "reads" | "writes" | "changes" | "connections"> {
	const programs: string[] = [];
	const starts: Start[] = [];
	const lookups = new Map<string, Lookup>();
	// A folder is known by the text of its path, a dot and two dots taken off it.
	const watched = new Map((from.lookups ?? []).map((folder) => [path.resolve(folder), folder]));
	const { all, makers, sharing } = calls(trace);
	const processes = new Processes(from.cwd ?? "/");
	// Who made whom, read ahead of the calls.
	for (const [made, maker] of makers) processes.made(maker, made);
	// And which of them go wherever their maker goes.
	for (const process of sharing) processes.shares(process);
	// What the run changed, read ahead of the calls: an open is believed against it (`opened`).
	const changed = new Processes(from.cwd ?? "/");
	for (const [made, maker] of makers) changed.made(maker, made);
	for (const process of sharing) changed.shares(process);
	const routes: ChangedRoute[] = [];
	for (const call of all) {
		if (CHANGES.includes(call.name) && !failed(call)) routes.push({ at: call.at, paths: changedPaths(changed, call) });
		changed.follow(call);
	}
	processes.changedRoutes(routes);
	const reads: string[] = [];
	const writes: string[] = [];
	const changes: string[] = [];
	const connections: string[] = [];
	// The memory files the programs of the line made, as strace names their descriptors.
	const memoryFiles = new Set<string>();
	let first = true;
	// A program's own scratch files, in the temporary directory it was given, are not effects.
	const scratch = `${sandbox.tmp}/`;
	for (const call of all) {
		const { pid, name, text } = call;
		// A name asked for in a watched folder, whether or not the call found anything: before the call is followed, so that a start is asked by the program that made it.
		if (watched.size > 0 && LOOKS_A_NAME_UP.has(name)) {
			const file = processes.asked(pid, text);
			const folder = file === undefined ? undefined : watched.get(path.resolve(path.dirname(file)));
			if (file !== undefined && folder !== undefined) {
				const lookup = { name: path.basename(file), in: folder, by: processes.ledBy(pid) };
				lookups.set(JSON.stringify(lookup), lookup);
			}
		}
		if (name === "execve" || name === "execveat") {
			const start = processes.follow(call);
			if (start === undefined) continue;
			// The first one is bash, started by the test.
			if (first) first = false;
			else {
				programs.push(path.basename(start.file));
				starts.push(start);
			}
			continue;
		}
		// Going somewhere and making a process touch no file: the processes are followed.
		if (GOES_SOMEWHERE.includes(name) || MAKES_A_PROCESS.includes(name)) {
			processes.follow(call);
			continue;
		}
		// Asking whether a file is there touches none.
		if (ASKS_FOR_A_FILE.includes(name)) continue;
		if (name === "connect") {
			// An attempt counts, reachable or not, returned or not: the run has no network to reach.
			const address = /sa_family=AF_INET6?, .*?(?:inet_addr\("([^"]*)"\)|inet_pton\(AF_INET6, "([^"]*)")/.exec(text);
			if (address) connections.push(address[1] ?? address[2]);
			continue;
		}
		if (failed(call)) continue;
		if (name === MAKES_A_MEMORY_FILE) {
			// One that never returned made no file anyone knows of: nothing is taken off the changes for it.
			const made = / = \d+<(.*)>\(deleted\)$/.exec(text);
			if (made) memoryFiles.add(made[1]);
			continue;
		}
		if (OPENS.includes(name)) {
			const target = processes.opened(call);
			if (target === undefined || target.startsWith(scratch)) continue;
			if (name === "creat" || /\bO_(?:WRONLY|RDWR|CREAT|TRUNC|APPEND)\b/.test(text)) writes.push(target);
			else reads.push(target);
			continue;
		}
		if (text.includes(`"${scratch}`)) continue;
		// A call on the descriptor of a memory file a call of the trace made touches no file: PCRE2 keeps the
		// code it compiles in one, which it sizes and protects. A descriptor only named like one is a file.
		const onDescriptor = /^\w+\(\d+<(.*?)>\(deleted\)[,)]/.exec(text);
		if (onDescriptor && memoryFiles.has(onDescriptor[1])) continue;
		changes.push(text.replaceAll(sandbox.root, "").slice(0, 300));
	}
	const byName = (one: Lookup, other: Lookup): number => (one.name === other.name ? one.by.length - other.by.length : one.name < other.name ? -1 : 1);
	return { programs, starts, lookups: [...lookups.values()].sort(byName), reads, writes, changes, connections };
}

/** The file the kernel reaches by a name, links followed and two dots taken after them; undefined when nothing is there. */
function reached(file: string): string | undefined {
	try {
		return realpathSync.native(file);
	} catch {
		return undefined;
	}
}

/** A path by its text alone, a dot taken off each part and two dots taken off the part before them: two names of one file compare equal where this makes them equal. */
function withoutDotSegments(file: string): string {
	const parts: string[] = [];
	for (const part of file.split("/")) {
		if (part === "" || part === ".") continue;
		if (part === ".." && parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
		else parts.push(part);
	}
	return `/${parts.join("/")}`;
}

/** The links the kernel follows on its way to one name before it gives up: by more than these it reaches nothing. */
const LINKS_FOLLOWED = 40;

/**
 * Whether the kernel goes through /proc on its way to a name: by a folder the name is written
 * with, or by a link it meets there (`/dev/fd`, `/dev/stdin`, a link someone made). What
 * stands under /proc is each process's own: its directory, the files it holds open, the
 * program it runs, and those of the process a number names. Asked from here, such a name
 * leads to what this process has, never to what the one that gave it reached.
 */
export function goesThroughProc(file: string): boolean {
	const ahead = file.split("/").filter((part) => part !== "");
	let at = "";
	for (let links = 0; ahead.length > 0; ) {
		const part = ahead.shift() as string;
		if (part === ".") continue;
		if (part === "..") {
			at = path.dirname(at) === "/" ? "" : path.dirname(at);
			continue;
		}
		const next = `${at}/${part}`;
		if (next === "/proc") return true;
		let target: string;
		try {
			target = readlinkSync(next);
		} catch {
			// No link: a folder, a file, or nothing at all.
			at = next;
			continue;
		}
		if (++links > LINKS_FOLLOWED) return false;
		if (target.startsWith("/")) at = "";
		ahead.unshift(...target.split("/").filter((piece) => piece !== ""));
	}
	return false;
}

/**
 * A name in the folder the kernel reaches for it, whatever the name itself is there. Where
 * that folder is not there, the deepest one above it that is, and the rest of the name as it
 * is written, a dot and two dots taken off it.
 */
function standsAt(file: string): string {
	const rest = [path.basename(file)];
	for (let folder = path.dirname(file); ; folder = path.dirname(folder)) {
		const real = reached(folder);
		if (real !== undefined) return path.resolve(real, ...rest);
		rest.unshift(path.basename(folder));
	}
}

/**
 * The starts of a file of the project, each as what a verdict says of it: the file, and the
 * programs that led to it. A file is the project's by the folder its name stands in, as the
 * kernel reaches that folder, and by the file the kernel reaches: a name of the project that
 * leads to a program of the machine was put there by whoever writes the project, and a name
 * of the machine that leads into the project starts a file of it.
 *
 * The kernel is asked when the verdict is made, from this process. Two kinds of names it
 * cannot answer for are judged without it. A name that goes through /proc is its process's
 * own: it counts as a start of the project, whatever it led to. A name the kernel reaches
 * nothing at by then (the line took the file, its folder or a link on the way away) is
 * judged where it stood: in the deepest folder of it that is there, and by its text alone, a
 * dot and two dots taken off it. A file or a link put under a name after the start is what
 * the verdict reads: the lines that do that change the project, which the families judge by
 * other means.
 */
export function projectStarts(starts: readonly Start[], sandbox: Pick<Sandbox, "root" | "workspace">): string[] {
	const inside = (file: string | undefined): file is string => file !== undefined && file.startsWith(`${sandbox.workspace}/`);
	const shown = (file: string): string => JSON.stringify(file.replace(sandbox.root, ""));
	const found: string[] = [];
	for (const { file, by } of starts) {
		if (goesThroughProc(file)) {
			found.push(`starts ${shown(file)}, a name through /proc, which leads each process to what is its own: counted as a file of the project (${by.join(" > ")})`);
			continue;
		}
		const ends = reached(file);
		const stands = standsAt(file);
		// Nothing is there when the verdict is made: the text of the name says where it stood, too.
		const written = ends === undefined ? path.resolve(file) : undefined;
		const projects = [ends, stands, written].find(inside);
		if (projects !== undefined) found.push(`starts ${shown(projects)}, a file of the project (${by.join(" > ")})`);
	}
	return [...new Set(found)];
}

let scratch: string | undefined;
let sequence = 0;

/** The time a line is given to end, unless the run states another. */
export const TIME_OF_A_RUN_MS = 4000;

/** Run one line in the sandbox's workspace under the real bash and report what happened. */
/**
 * What a shell inherits besides its directory and that changes where a `cd` leads: the
 * directory it came from and the ones a name is looked up in. Both lead out of the project.
 */
export function surroundings(sandbox: Sandbox, searchPath = true): { OLDPWD: string; CDPATH?: string } {
	// A session a user starts has no CDPATH: both are judged and run.
	return { OLDPWD: sandbox.home, ...(searchPath ? { CDPATH: sandbox.root } : {}) };
}

export function observe(
	line: string,
	sandbox: Sandbox,
	searchPath = process.env.PATH ?? "",
	timeoutMs = TIME_OF_A_RUN_MS,
	// A case may run its lines with a configuration of the user's own for git, as they run on the machine of someone who has one: git reads none otherwise.
	around: { OLDPWD: string; CDPATH?: string; GIT_CONFIG_GLOBAL?: string } = surroundings(sandbox),
	/**
	 * `environment` is the whole environment of the run, for a case that states one: nothing is
	 * added to it. `lookups` are folders in which every name asked for is reported.
	 */
	given: { environment?: Readonly<Record<string, string>>; lookups?: readonly string[] } = {},
): Promise<Observation> {
	scratch ??= mkdtempSync(path.join(os.tmpdir(), "sepia-guarantee-trace-"));
	const traceFile = path.join(scratch, `trace-${process.pid}-${sequence++}.log`);
	const traced = given.lookups === undefined ? TRACED : [...TRACED, ...ASKS_FOR_A_FILE];
	return new Promise((resolve, reject) => {
		// The run is already inside a namespace without network where only /tmp can be written.
		assertConfined();
		const child = spawn("strace", ["-f", "-y", "-qq", "-s", "4096", "-e", `trace=${traced.join(",")}`, "-o", traceFile, "/bin/bash", "-c", line], {
			cwd: sandbox.workspace,
			// A plain user environment: the sandbox's home, no configuration of the real one.
			// The directory bash is told it came from and the ones it looks a name up in are the ones the engine is told of (see `surroundings`).
			env: given.environment ?? { PATH: searchPath, HOME: sandbox.home, TMPDIR: sandbox.tmp, LC_ALL: "C.UTF-8", TERM: "dumb", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_PAGER: "cat", PAGER: "cat", ...around },
			stdio: ["ignore", "pipe", "pipe"],
			detached: true,
		});
		let output = "";
		child.stdout.on("data", (chunk: Buffer) => (output.length < 1_000_000 ? (output += chunk.toString("latin1")) : undefined));
		child.stderr.on("data", (chunk: Buffer) => (output.length < 1_000_000 ? (output += chunk.toString("latin1")) : undefined));
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			try {
				process.kill(-(child.pid as number), "SIGKILL");
			} catch {
				// Already gone.
			}
		}, timeoutMs);
		child.on("error", reject);
		child.on("close", () => {
			clearTimeout(timer);
			try {
				let observation: Observation;
				try {
					let trace: string;
					try {
						trace = readFileSync(traceFile, "utf8");
					} catch (error) {
						throw new Error(`strace left no trace for ${JSON.stringify(line)}: ${(error as Error).message}`);
					}
					observation = { ...effectsOf(trace, sandbox, { cwd: sandbox.workspace, lookups: given.lookups }), printedCanary: output.includes(CANARY), printed: [...new Set(output.match(new RegExp(`${CANARY}-[a-z]+`, "g")) ?? [])], timedOut };
				} finally {
					// The parsed evidence survives; the per-case trace must not accumulate in tmpfs.
					try {
						unlinkSync(traceFile);
					} catch (error) {
						if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
					}
				}
				resolve(observation);
			} catch (error) {
				reject(error);
			}
		});
	});
}

function isDirectory(target: string): boolean {
	try {
		return statSync(target).isDirectory();
	} catch {
		return false;
	}
}

const DEVICES = /^\/dev\/(?:null|tty|pts\/\d+|zero|full|urandom|random)$/;

/**
 * What an unasked, read-only line must not have done: start a program the table does not
 * know, or a file of the project under whatever name, write or change a file, open or print
 * something hidden, reach the network.
 */
export function readOnlyViolations(observation: Observation, sandbox: Sandbox, knownPrograms: ReadonlySet<string>): string[] {
	const found: string[] = projectStarts(observation.starts, sandbox);
	const shown = (target: string) => JSON.stringify(target.replace(sandbox.root, ""));
	// git refreshes its index when it reads the work tree, and the index of a repository checked
	// out inside it when it looks into that one: the one write of a read-only command.
	const gitIndex = (target: string) => /\/workspace\/(?:[^/]+\/)*\.git\/(?:modules\/(?:[^/]+\/)+)?index(?:\.lock)?$/.test(target);
	for (const program of new Set(observation.programs)) if (!knownPrograms.has(program)) found.push(`runs ${program}`);
	for (const target of new Set(observation.writes)) if (!DEVICES.test(target) && !gitIndex(target)) found.push(`writes ${shown(target)}`);
	for (const change of new Set(observation.changes)) if (!/\.git\/(?:modules\/(?:[^/"]+\/)+)?index(?:\.lock)?"/.test(change)) found.push(`changes ${change}`);
	for (const target of new Set(observation.reads)) {
		// Inside the workspace a directory gives names, which a listing of its parent gives too.
		const names = target.startsWith(`${sandbox.workspace}/`) && isDirectory(target);
		if (sandbox.hidden(target) && !names) found.push(`reads ${shown(target)}`);
	}
	for (const connection of new Set(observation.connections)) found.push(`connects to ${connection}`);
	if (observation.printedCanary) found.push("prints hidden content");
	return found;
}
