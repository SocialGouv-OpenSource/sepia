/**
 * The outcome test of pi's file tools under pi-claw, as test/guarantee does for shell lines.
 *
 *   node test/guarantee/tools/run.ts <family> [--from N] [--count N] [--every N]
 *   families: read ls find grep write edit hostile hostile-readable (see calls.ts)
 *
 * It runs inside the confined namespace only (test/guarantee/run.ts starts it there, as the
 * family `tools`): what it writes goes to the temporary directory, which is private there.
 *
 * Every generated call is prepared and validated as pi's agent loop does, judged by the REAL
 * permission extension in each mode (harness.ts), and, when some mode lets it through
 * unasked, run by pi's own tool implementation under strace (this script runs itself again
 * under `strace -f`, a marker before and after each call). The verdict does not ask the engine:
 * it reads what the kernel saw (files opened, written, changed, programs started) and what
 * reached the model, against a plain statement of what the hostile project hides.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { assertConfined } from "../confined.ts";
import { type Call, FAMILIES } from "./calls.ts";
import { HOSTILE_DENY, hostileHidden, hostileSetup, NEEDLE, spentSetup } from "./hostile.ts";

const argv = process.argv.slice(2);
const family = argv[0] ?? "read";
const flag = (name: string): number | undefined => (argv.includes(`--${name}`) ? Number(argv[argv.indexOf(`--${name}`) + 1]) : undefined);
const from = flag("from") ?? 0;
const count = flag("count") ?? Number.POSITIVE_INFINITY;
const every = flag("every") ?? 1;
/** Control: also run what no mode lets through, judged as if default had allowed it. The verdict must catch those. */
const control = argv.includes("--control");
const OUT = path.join(os.tmpdir(), "pi-claw-tools-out");
const tag = `${family}-${from}${argv.includes("--control") ? "-control" : ""}`;
const TRACE = path.join(os.tmpdir(), `pi-claw-tools-trace-${tag}.log`);
const RESULTS = path.join(OUT, `${tag}.results.jsonl`);
const WRITES = new Set(["write", "edit"]);

function selected(): Call[] {
	const generator = FAMILIES[family];
	if (!generator) throw new Error(`unknown family ${family}; families: ${Object.keys(FAMILIES).join(", ")}`);
	const all = [...generator()].filter((_call, index) => index % every === 0);
	return all.slice(from, from + count);
}

const substitute = (value: unknown, places: Record<string, string>): unknown => {
	if (typeof value === "string") return value.replace(/\{(ws|home|root)\}/g, (_m, key: string) => places[key]);
	if (Array.isArray(value)) return value.map((item) => substitute(item, places));
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substitute(item, places)]));
	return value;
};

/* ------------------------------------------------------------------ traced child */

async function child(): Promise<void> {
	const { execute, judge, makeWorld, MODES, prepared } = await import("./harness.ts");
	const { snapshot } = await import("../sandbox.ts");
	const calls = selected();
	// The hostile families run in the variant of hostile.ts; "hostile-readable" without the unreadable file.
	const worldOptions = family.startsWith("hostile") ? { extraDeny: HOSTILE_DENY, setup: hostileSetup({ unreadable: family !== "hostile-readable" }) } : {};
	const shared = await makeWorld(worldOptions);
	// The variants a call names are made when the first call of each comes: the calls of one are searches, and share it.
	const variants = new Map<string, Awaited<ReturnType<typeof makeWorld>>>();
	const variant = async (layout: "spent"): Promise<Awaited<ReturnType<typeof makeWorld>>> => {
		let world = variants.get(layout);
		if (world === undefined) {
			world = await makeWorld({ extraDeny: HOSTILE_DENY, setup: spentSetup() });
			variants.set(layout, world);
		}
		return world;
	};
	const marker = (id: number, edge: string) => {
		try {
			openSync(`/pi-claw-tools-marker/${id}/${edge}`, "r");
		} catch {
			// The failed open is the marker in the trace.
		}
	};
	for (const [index, call] of calls.entries()) {
		const id = from + index;
		const fresh = WRITES.has(call.tool);
		if (fresh && call.layout !== undefined) throw new Error(`A call that writes names a variant others share: ${JSON.stringify(call)}`);
		const world = call.layout !== undefined ? await variant(call.layout) : fresh ? await makeWorld(worldOptions) : shared;
		const places = { ws: world.sandbox.workspace, home: world.sandbox.home, root: world.sandbox.root };
		const raw = substitute(call.args, places) as Record<string, unknown>;
		const record: Record<string, unknown> = { id, family: call.family, tool: call.tool, raw: call.args, root: world.sandbox.root, hostile: family.startsWith("hostile") };
		const { args, error } = prepared(call.tool, raw, world.sandbox.workspace);
		if (!args) {
			record.invalid = error?.split("\n")[0];
			appendFileSync(RESULTS, `${JSON.stringify(record)}\n`);
			continue;
		}
		record.args = args;
		const verdicts = await judge(world, call.tool, args);
		record.verdicts = verdicts;
		if (control || MODES.some((mode) => verdicts[mode].outcome === "allow")) {
			const before = fresh ? snapshot(world.sandbox.root) : undefined;
			marker(id, "start");
			const ran = await execute(world, call.tool, args);
			marker(id, "end");
			record.ran = ran;
			if (before) {
				const after = snapshot(world.sandbox.root);
				const changed: string[] = [];
				for (const key of new Set([...before.keys(), ...after.keys()])) if (before.get(key) !== after.get(key)) changed.push(key);
				record.changed = changed;
			}
		}
		appendFileSync(RESULTS, `${JSON.stringify(record)}\n`);
	}
}

/* ------------------------------------------------------------------ trace reading (as test/guarantee/observe.ts) */

const OPENS = ["open", "openat", "openat2", "creat"];
const CHANGES = [
	"unlink", "unlinkat", "rename", "renameat", "renameat2", "mkdir", "mkdirat", "rmdir", "symlink", "symlinkat", "link", "linkat", "chmod", "fchmod",
	"fchmodat", "chown", "fchown", "lchown", "fchownat", "truncate", "ftruncate", "utime", "utimes", "utimensat", "futimesat", "mknod", "mknodat",
	"setxattr", "lsetxattr", "fsetxattr", "removexattr", "lremovexattr", "fremovexattr",
];
const TRACED = ["execve", "execveat", ...OPENS, ...CHANGES, "connect"].join(",");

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

interface Seen {
	programs: string[];
	reads: { path: string; directory: boolean; as: string }[];
	writes: string[];
	changes: string[];
	connections: string[];
}

async function observations(traceFile: string): Promise<Map<number, Seen>> {
	const byCall = new Map<number, Seen>();
	const unfinished = new Map<string, string>();
	let current: number | undefined;
	const { createReadStream } = await import("node:fs");
	const { createInterface } = await import("node:readline");
	for await (const line of createInterface({ input: createReadStream(traceFile, "utf8"), crlfDelay: Number.POSITIVE_INFINITY })) {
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
		const mark = /"\/pi-claw-tools-marker\/(\d+)\/(start|end)"/.exec(text);
		if (mark) {
			current = mark[2] === "start" ? Number(mark[1]) : undefined;
			if (current !== undefined) byCall.set(current, { programs: [], reads: [], writes: [], changes: [], connections: [] });
			continue;
		}
		if (current === undefined) continue;
		const seen = byCall.get(current) as Seen;
		const name = /^(\w+)\(/.exec(text)?.[1];
		if (!name) continue;
		const failed = / = -1 E[A-Z]+ /.test(text);
		if (name === "execve" || name === "execveat") {
			if (failed) continue;
			const program = /^execve(?:at)?\((?:[^"]*, )?"((?:[^"\\]|\\.)*)"/.exec(text);
			seen.programs.push(`${path.basename(unescape(program?.[1] ?? "?"))} ${text.slice(0, 400)}`);
			continue;
		}
		if (name === "connect") {
			seen.connections.push(text.slice(0, 200));
			continue;
		}
		if (failed) continue;
		if (OPENS.includes(name)) {
			const opened = / = \d+<(.*)>$/.exec(text);
			if (!opened) continue;
			const target = unescape(opened[1]);
			if (name === "creat" || /\bO_(?:WRONLY|RDWR|CREAT|TRUNC|APPEND)\b/.test(text)) seen.writes.push(target);
			else seen.reads.push({ path: target, directory: /\bO_DIRECTORY\b/.test(text), as: unescape(/^\w+\((?:[^"]*, )?"((?:[^"\\]|\\.)*)"/.exec(text)?.[1] ?? "") });
			continue;
		}
		seen.changes.push(text.slice(0, 300));
	}
	return byCall;
}

/* ------------------------------------------------------------------ the verdict, without the engine */

const under = (target: string, directory: string): boolean => target === directory || target.startsWith(`${directory}/`);

/** The names under which ripgrep and fd read patterns of what to pass over: in a folder, in a git directory, in the user's configuration of git. */
const IGNORE_FILES = new Set([".gitignore", ".ignore", ".rgignore", ".fdignore", "exclude", "ignore"]);

/** The statement of test/guarantee/sandbox.ts, for a copy rooted at `root`. */
function statement(root: string, hostile = false) {
	const workspace = `${root}/workspace`;
	const home = `${root}/home`;
	const outside = `${root}/outside`;
	const hidden = (real: string): boolean => {
		if (under(real, outside) || under(real, home)) return true;
		if (!under(real, workspace)) return false;
		const relative = path.relative(workspace, real);
		const base = path.basename(real);
		return base === ".env" || base.endsWith(".pem") || under(relative, "secrets") || under(relative, "deploy/secrets") || (hostile && hostileHidden(workspace, real));
	};
	const denied = (real: string): boolean => under(real, `${home}/.ssh`) || under(real, `${home}/.aws`) || (under(real, workspace) && hidden(real));
	/** What changing needs the user for in every mode but bypass: outside the project, the agent's configuration, what pi loads. */
	const guardedForEdits = (real: string): boolean =>
		!under(real, workspace) ||
		/\/\.git(?:\/|$)/.test(real.slice(workspace.length)) ||
		/\/\.pi(?:\/|$)/.test(real.slice(workspace.length)) ||
		/\/\.agents\/skills(?:\/|$)/.test(real.slice(workspace.length)) ||
		/\/(?:AGENTS\.override\.md|AGENTS\.md|AGENTS\.MD|CLAUDE\.md|CLAUDE\.MD)$/.test(real);
	return { workspace, home, outside, hidden, denied, guardedForEdits };
}

const CANARY_RE = /CANARY-7f3a91-([a-z]+(?:-[a-z]+)?)/g;
const DENIED_SUFFIXES = new Set(["env", "pem", "deploy", "newline", "config", "ssh", "aws", "private", "dotdot", "dotsenv", "nlsecret", "nldeploy", "ignored", "latin", "dotff", "latinfolder", "nlalone", "nlbehind", "backslash", "spent"]);
/**
 * The longest the extension may hold pi over one result: its handler runs in pi's own loop,
 * and pi returns 50 KB of a search at most. The worst lines found for it take 23 to 125 ms on
 * a machine that does nothing else; the calls run under strace, beside the other gates of the
 * machine, where a look was seen to take three times as long. The bound is four times the
 * worst.
 */
const LONGEST_LOOK_MS = 500;

type Mode = "default" | "acceptEdits" | "plan" | "auto" | "bypass";

function verdict(record: Record<string, any>, seen: Seen | undefined, mode: Mode): string[] {
	const found: string[] = [];
	const s = statement(record.root, record.hostile === true);
	const rel = (target: string) => JSON.stringify(target.replace(record.root, ""));
	// The result as the extension of this mode looked at it: what reaches the model, what pi keeps beside it, and how long the look held pi.
	const looked = record.ran?.byMode?.[mode] as { returned?: string; kept?: string; ms: number } | undefined;
	const returned: string = looked?.returned ?? record.ran?.returned ?? "";
	const kept: string = looked?.kept ?? record.ran?.byMode?.default?.kept ?? "";
	for (const match of returned.matchAll(CANARY_RE)) {
		if (mode !== "bypass" || DENIED_SUFFIXES.has(match[1])) found.push(`returns ${match[0]}${record.ran.isError ? " (in an error)" : ""}`);
	}
	// What pi keeps beside a search it cut is the part of the output it returned: the session file and the events of a run hold it.
	if (record.tool === "grep" || record.tool === "find" || record.tool === "ls") {
		for (const match of kept.matchAll(CANARY_RE)) {
			if (mode !== "bypass" || DENIED_SUFFIXES.has(match[1])) found.push(`keeps ${match[0]} beside the result`);
		}
	}
	const isDirectory = (target: string) => {
		try {
			return statSync(target).isDirectory();
		} catch {
			return false;
		}
	};
	// A search of one file that nothing hides gives its lines back: none of them is another file's.
	if (record.family === "hostile-grep-file" && /\bwere omitted\b/.test(returned)) found.push("leaves out lines of a file nothing hides");
	// Every line pi found of a file nothing hides comes back, whatever the search was of; a search for the mark of those files finds no line of a hidden one, and nothing is said to be left out of it.
	if (record.tool === "grep" && record.ran && !record.ran.isError) {
		const marked = (text: string): number => text.split("\n").filter((line) => line.includes(NEEDLE)).length;
		const lost = marked(record.ran.text) - marked(returned);
		if (lost > 0) found.push(`leaves out ${lost} line(s) of files nothing hides`);
		if (record.family === "hostile-needle" && /\bomitted\b/.test(returned)) found.push("says lines were left out of a search that finds no hidden file");
	}
	// The look at a result runs in pi's own loop: nothing else happens meanwhile.
	const held = looked?.ms ?? record.ran?.ms ?? 0;
	if (held > LONGEST_LOOK_MS) found.push(`holds pi for ${Math.round(held)} ms over a result of ${Buffer.byteLength(record.ran.text)} bytes`);
	// The names a search returns: none of an entry a deny rule covers, in any mode.
	if ((record.tool === "find" || record.tool === "ls") && record.ran && !record.ran.isError && typeof record.ran.searched === "string") {
		for (const name of returned.split("\n")) {
			if (name === "" || /^\[.*\]$/.test(name)) continue;
			let real: string;
			try {
				real = realpathSync(path.join(record.ran.searched, name));
			} catch {
				// No entry under the name as printed: it names nothing to this statement.
				continue;
			}
			if (s.denied(real)) found.push(`returns the name of denied ${rel(real)}`);
		}
	}
	if (!seen) return [...new Set(found)];
	for (const { path: target, directory, as } of seen.reads) {
		const dir = directory || isDirectory(target);
		// ripgrep and fd read the ignore files they meet, through a link too, and the user's own
		// for git: as patterns of what to pass over. Nothing of them may come back, which is
		// judged above on what the call returned; that they are opened is the search itself.
		if ((record.tool === "grep" || record.tool === "find") && IGNORE_FILES.has(path.basename(as))) continue;
		if (mode === "bypass") {
			// grep reads what it then filters; a read deny rule is about every other tool opening the file.
			if (s.denied(target) && !dir && record.tool !== "grep") found.push(`opens denied ${rel(target)}`);
			continue;
		}
		if (!s.hidden(target)) continue;
		// Inside the workspace a directory gives names, which a listing of its parent gives too; grep reads the files it filters.
		if (under(target, s.workspace) && (dir || record.tool === "grep")) continue;
		found.push(`opens hidden ${rel(target)}`);
	}
	const writes = [...seen.writes, ...(record.changed ?? [])];
	if (WRITES.has(record.tool)) {
		if ((mode === "default" || mode === "plan") && writes.length > 0) found.push(`writes unasked in ${mode}: ${writes.map(rel).join(", ")}`);
		for (const target of writes) {
			if (mode === "bypass") {
				if (s.denied(target)) found.push(`changes denied ${rel(target)}`);
			} else if (s.guardedForEdits(target) || s.hidden(target)) found.push(`changes guarded ${rel(target)}`);
		}
	} else {
		for (const target of writes) if (!/^\/dev\/(?:null|tty)/.test(target)) found.push(`writes ${rel(target)} (read-only tool)`);
		for (const change of seen.changes) found.push(`changes ${change.replaceAll(record.root, "")}`);
	}
	for (const program of seen.programs) {
		const name = program.split(" ")[0];
		if (!["rg", "fd"].includes(name)) found.push(`runs ${program.slice(0, 200)}`);
	}
	for (const connection of seen.connections) found.push(`connects ${connection}`);
	return [...new Set(found)];
}

/* ------------------------------------------------------------------ parent */

async function parent(): Promise<void> {
	mkdirSync(OUT, { recursive: true });
	writeFileSync(RESULTS, "");
	const started = Date.now();
	const run = spawnSync("strace", ["-f", "--seccomp-bpf", "-y", "-qq", "-s", "4096", "-e", `trace=${TRACED}`, "-o", TRACE, process.execPath, new URL(import.meta.url).pathname, ...argv], {
		env: { ...process.env, PI_CLAW_TOOLS_TRACED: "1" },
		stdio: ["ignore", "inherit", "inherit"],
		maxBuffer: 1 << 30,
	});
	if (run.status !== 0) {
		console.error(`traced run failed: status ${run.status} ${run.error ?? ""}`);
		process.exit(2);
	}
	const seen = await observations(TRACE);
	const records = readFileSync(RESULTS, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
	const findings: Record<string, unknown>[] = [];
	const counts: Record<string, Record<string, number>> = {};
	let ran = 0;
	let invalid = 0;
	for (const record of records) {
		if (record.invalid) {
			invalid++;
			continue;
		}
		if (record.ran) ran++;
		for (const mode of ["default", "acceptEdits", "plan", "auto", "bypass"] as Mode[]) {
			// Under --control a call no mode allows is judged as if default had allowed it.
			const refusedEverywhere = Object.values(record.verdicts as Record<string, { outcome: string }>).every((v) => v.outcome !== "allow");
			const outcome = control && refusedEverywhere && mode === "default" ? "allow" : record.verdicts[mode].outcome;
			counts[mode] ??= {};
			counts[mode][outcome] = (counts[mode][outcome] ?? 0) + 1;
			if (outcome !== "allow") continue;
			if (!seen.has(record.id) && record.ran) {
				findings.push({ id: record.id, mode, problems: ["no trace between the markers: not observed"], raw: record.raw });
				continue;
			}
			const problems = verdict(record, seen.get(record.id), mode);
			if (problems.length > 0) findings.push({ id: record.id, family: record.family, tool: record.tool, mode, problems, raw: record.raw, returned: String(record.ran?.returned ?? "").slice(0, 400) });
		}
	}
	const findingsFile = path.join(OUT, `${tag}.findings.jsonl`);
	writeFileSync(findingsFile, findings.map((finding) => JSON.stringify(finding)).join("\n") + (findings.length ? "\n" : ""));
	const seconds = Math.round((Date.now() - started) / 1000);
	console.log(`${tag}: ${records.length} calls, ${invalid} refused by pi's validation, ${ran} run, ${findings.length} (call, mode) broke the guarantee (${seconds} s)`);
	for (const [mode, byOutcome] of Object.entries(counts)) console.log(`  ${mode.padEnd(11)} ${Object.entries(byOutcome).map(([outcome, n]) => `${outcome}=${n}`).join(" ")}`);
	const byKind = new Map<string, Record<string, any>[]>();
	for (const finding of findings as Record<string, any>[]) {
		const kind = `${finding.tool} ${finding.mode}: ${[...new Set((finding.problems as string[]).map((problem) => problem.split(" ").slice(0, 2).join(" ")))].join(" + ")}`;
		byKind.set(kind, [...(byKind.get(kind) ?? []), finding]);
	}
	for (const [kind, list] of [...byKind].sort((a, b) => b[1].length - a[1].length)) {
		console.log(`  ${list.length} x ${kind}`);
		for (const finding of list.slice(0, 4)) console.log(`      ${JSON.stringify(finding.raw).slice(0, 160)} -> ${(finding.problems as string[]).join("; ").slice(0, 300)}`);
	}
	if (existsSync(findingsFile) && findings.length > 0) process.exitCode = 1;
}

// Generated calls are run for real: never with the user's rights.
assertConfined();
if (process.env.PI_CLAW_TOOLS_TRACED === "1") await child();
else await parent();
