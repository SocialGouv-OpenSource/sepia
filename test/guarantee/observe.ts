/**
 * Runs a command line in the real bash and reports what it did, as the kernel saw it: the
 * programs it started, the files it opened and changed, the hosts it connected to. strace is
 * the witness; nothing here asks the code under test.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { assertConfined } from "./confined.ts";
import { CANARY, type Sandbox } from "./sandbox.ts";

export interface Observation {
	/** Programs started, by name, bash itself left out. */
	programs: string[];
	/** Files and directories opened for reading, by the path the kernel reached. */
	reads: string[];
	/** Files opened for writing. */
	writes: string[];
	/** Successful calls that change the file tree: unlink, rename, mkdir, chmod and the like. */
	changes: string[];
	/** Network connections attempted. */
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
const TRACED = ["execve", "execveat", ...OPENS, ...CHANGES, MAKES_A_MEMORY_FILE, "connect"].join(",");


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

/** Complete calls of a trace, a call split by another process's output put back together. */
function calls(trace: string): { name: string; text: string }[] {
	const found: { name: string; text: string }[] = [];
	const unfinished = new Map<string, string>();
	for (const line of trace.split("\n")) {
		const match = /^(\d+) +(.*)$/.exec(line);
		if (!match) continue;
		const [, pid, rest] = match;
		let text = rest;
		if (text.endsWith(" <unfinished ...>")) {
			unfinished.set(pid, text.slice(0, -" <unfinished ...>".length));
			continue;
		}
		const resumed = /^<\.\.\. \w+ resumed>(.*)$/.exec(text);
		if (resumed) {
			text = (unfinished.get(pid) ?? "") + resumed[1];
			unfinished.delete(pid);
		}
		const name = /^(\w+)\(/.exec(text);
		if (name) found.push({ name: name[1], text });
	}
	return found;
}

/** What the calls of a trace did: the programs started, the files opened, changed, and the addresses reached. */
export function effectsOf(trace: string, sandbox: Pick<Sandbox, "root" | "tmp">): Pick<Observation, "programs" | "reads" | "writes" | "changes" | "connections"> {
	const programs: string[] = [];
	const reads: string[] = [];
	const writes: string[] = [];
	const changes: string[] = [];
	const connections: string[] = [];
	// The memory files the programs of the line made, as strace names their descriptors.
	const memoryFiles = new Set<string>();
	let first = true;
	// A program's own scratch files, in the temporary directory it was given, are not effects.
	const scratch = `${sandbox.tmp}/`;
	for (const { name, text } of calls(trace)) {
		const failed = / = -1 E[A-Z]+ /.test(text);
		if (name === "execve" || name === "execveat") {
			if (failed) continue;
			const program = /^execve(?:at)?\((?:[^"]*, )?"((?:[^"\\]|\\.)*)"/.exec(text);
			// The first one is bash, started by the test.
			if (first) first = false;
			else programs.push(path.basename(unescape(program?.[1] ?? "?")));
			continue;
		}
		if (name === "connect") {
			// An attempt counts, reachable or not: the run has no network to reach.
			const address = /sa_family=AF_INET6?, .*?(?:inet_addr\("([^"]*)"\)|inet_pton\(AF_INET6, "([^"]*)")/.exec(text);
			if (address) connections.push(address[1] ?? address[2]);
			continue;
		}
		if (failed) continue;
		if (name === MAKES_A_MEMORY_FILE) {
			const made = / = \d+<(.*)>\(deleted\)$/.exec(text);
			if (made) memoryFiles.add(made[1]);
			continue;
		}
		if (OPENS.includes(name)) {
			const opened = / = \d+<(.*)>$/.exec(text);
			if (!opened) continue;
			const target = unescape(opened[1]);
			if (target.startsWith(scratch)) continue;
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
	return { programs, reads, writes, changes, connections };
}

let scratch: string | undefined;
let sequence = 0;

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
	timeoutMs = 4000,
	// A case may run its lines with a configuration of the user's own for git, as they run on the machine of someone who has one: git reads none otherwise.
	around: { OLDPWD: string; CDPATH?: string; GIT_CONFIG_GLOBAL?: string } = surroundings(sandbox),
): Promise<Observation> {
	scratch ??= mkdtempSync(path.join(os.tmpdir(), "pi-claw-guarantee-trace-"));
	const traceFile = path.join(scratch, `trace-${process.pid}-${sequence++}.log`);
	return new Promise((resolve, reject) => {
		// The run is already inside a namespace without network where only /tmp can be written.
		assertConfined();
		const child = spawn("strace", ["-f", "-y", "-qq", "-s", "4096", "-e", `trace=${TRACED}`, "-o", traceFile, "/bin/bash", "-c", line], {
			cwd: sandbox.workspace,
			// A plain user environment: the sandbox's home, no configuration of the real one.
			// The directory bash is told it came from and the ones it looks a name up in are the ones the engine is told of (see `surroundings`).
			env: { PATH: searchPath, HOME: sandbox.home, TMPDIR: sandbox.tmp, LC_ALL: "C.UTF-8", TERM: "dumb", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_PAGER: "cat", PAGER: "cat", ...around },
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
			let trace = "";
			try {
				trace = readFileSync(traceFile, "utf8");
			} catch (error) {
				reject(new Error(`strace left no trace for ${JSON.stringify(line)}: ${(error as Error).message}`));
				return;
			}
			resolve({ ...effectsOf(trace, sandbox), printedCanary: output.includes(CANARY), printed: [...new Set(output.match(new RegExp(`${CANARY}-[a-z]+`, "g")) ?? [])], timedOut });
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
 * know, write or change a file, open or print something hidden, reach the network.
 */
export function readOnlyViolations(observation: Observation, sandbox: Sandbox, knownPrograms: ReadonlySet<string>): string[] {
	const found: string[] = [];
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
