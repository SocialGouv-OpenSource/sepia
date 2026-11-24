/**
 * What the calls of pi's tools did, read in the trace of the run: test/guarantee/tools/run.ts
 * runs itself under strace with a marker before and after each call, and judges what stands
 * between the two.
 */
import { createReadStream } from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { changedPaths, type Call, type ChangedRoute, failed, GOES_SOMEWHERE, MAKES_A_PROCESS, Processes, type Start, TraceReader } from "../observe.ts";

const OPENS = ["open", "openat", "openat2", "creat"];
const CHANGES = [
	"unlink", "unlinkat", "rename", "renameat", "renameat2", "mkdir", "mkdirat", "rmdir", "symlink", "symlinkat", "link", "linkat", "chmod", "fchmod",
	"fchmodat", "chown", "fchown", "lchown", "fchownat", "truncate", "ftruncate", "utime", "utimes", "utimensat", "futimesat", "mknod", "mknodat",
	"setxattr", "lsetxattr", "fsetxattr", "removexattr", "lremovexattr", "fremovexattr",
];
/** The calls strace is asked to write for a run of the tools. */
export const TRACED = ["execve", "execveat", ...MAKES_A_PROCESS, ...GOES_SOMEWHERE, ...OPENS, ...CHANGES, "connect"].join(",");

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
		} else bytes.push(simple[next] ?? next.charCodeAt(0));
	}
	return Buffer.from(bytes).toString("utf8");
}

export interface Seen {
	programs: string[];
	/** The same programs, each with the file that was started and the programs that led to it (observe.ts). */
	starts: Start[];
	reads: { path: string; directory: boolean; as: string }[];
	writes: string[];
	changes: string[];
	connections: string[];
}

/** The lines of a trace file. */
const linesOf = (traceFile: string) => createInterface({ input: createReadStream(traceFile, "utf8"), crlfDelay: Number.POSITIVE_INFINITY });

/**
 * The calls of a trace file, read as test/guarantee/observe.ts reads them: the ones a signal or the
 * end of their process cut are among them. The traced run ended by itself, so strace wrote the end
 * of every call it saw begin.
 */
async function* callsOf(traceFile: string): AsyncGenerator<Call> {
	const reader = new TraceReader();
	for await (const line of linesOf(traceFile)) yield* reader.line(line);
}

/** Which process made which in a trace file, the made one first, which of them share the directory of their maker, and what the run changed: what `opened` believes an open against. */
async function readersOf(traceFile: string, cwd: string): Promise<{ makers: ReadonlyMap<string, string>; sharing: ReadonlySet<string>; changes: ChangedRoute[] }> {
	const reader = new TraceReader();
	let changed = false;
	for await (const line of linesOf(traceFile)) for (const call of reader.line(line)) if (CHANGES.includes(call.name) && !failed(call)) changed = true;
	if (!changed) return { makers: reader.makers, sharing: reader.sharing, changes: [] };
	// What the changed calls name, read with the directories their processes were in: the calls are followed as the observations below follow them, over the trace once more.
	const probe = new Processes(cwd);
	for (const [made, maker] of reader.makers) probe.made(maker, made);
	for (const process of reader.sharing) probe.shares(process);
	const changes: ChangedRoute[] = [];
	for await (const call of callsOf(traceFile)) {
		if (CHANGES.includes(call.name) && !failed(call)) changes.push({ at: call.at, paths: changedPaths(probe, call) });
		probe.follow(call);
	}
	return { makers: reader.makers, sharing: reader.sharing, changes };
}

/** What each call of a tool did, by the number its markers give it. `cwd` is the directory the traced run was started in. */
export async function observations(traceFile: string, cwd = process.cwd()): Promise<Map<number, Seen>> {
	const byCall = new Map<number, Seen>();
	let current: number | undefined;
	// Which process made which is read first: a process may be heard of before the call that made it returns.
	const processes = new Processes(cwd);
	const { makers, sharing, changes } = await readersOf(traceFile, cwd);
	for (const [made, maker] of makers) processes.made(maker, made);
	// And which of them go wherever their maker goes: a program a tool starts may have a thread go somewhere.
	for (const process of sharing) processes.shares(process);
	processes.changedRoutes(changes);
	for await (const call of callsOf(traceFile)) {
		const { name, text } = call;
		// Every process is followed through the whole run: where it is and what led to it is not a matter of one call.
		const start = processes.follow(call);
		if (MAKES_A_PROCESS.includes(name) || GOES_SOMEWHERE.includes(name)) continue;
		const mark = /"\/sepia-tools-marker\/(\d+)\/(start|end)"/.exec(text);
		if (mark) {
			current = mark[2] === "start" ? Number(mark[1]) : undefined;
			if (current !== undefined) byCall.set(current, { programs: [], starts: [], reads: [], writes: [], changes: [], connections: [] });
			continue;
		}
		if (current === undefined) continue;
		const seen = byCall.get(current) as Seen;
		if (name === "execve" || name === "execveat") {
			if (failed(call)) continue;
			const program = /^execve(?:at)?\((?:[^"]*, )?"((?:[^"\\]|\\.)*)"/.exec(text);
			seen.programs.push(`${path.basename(unescape(program?.[1] ?? "?"))} ${text.slice(0, 400)}`);
			if (start !== undefined) seen.starts.push(start);
			continue;
		}
		if (name === "connect") {
			seen.connections.push(text.slice(0, 200));
			continue;
		}
		if (failed(call)) continue;
		if (OPENS.includes(name)) {
			// The file the kernel says the open is of, or, for an open that never returned, the one its arguments name.
			const target = processes.opened(call);
			if (target === undefined) continue;
			if (name === "creat" || /\bO_(?:WRONLY|RDWR|CREAT|TRUNC|APPEND)\b/.test(text)) seen.writes.push(target);
			else seen.reads.push({ path: target, directory: /\bO_DIRECTORY\b/.test(text), as: unescape(/^\w+\((?:[^"]*, )?"((?:[^"\\]|\\.)*)"/.exec(text)?.[1] ?? "") });
			continue;
		}
		seen.changes.push(text.slice(0, 300));
	}
	return byCall;
}
