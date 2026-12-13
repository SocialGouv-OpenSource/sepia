/**
 * The corpus of the comparative pilot: one JSON file per task under `<corpus>/tasks/`, read as
 * data and held to this schema. Loading a task runs nothing; the validator is the one
 * description of what a task is, and it refuses what it does not know (an unknown key, a value
 * of another type, a path that leaves the corpus).
 *
 * A task says what is asked (`prompt`), on what (`source`), within what (`budget`), how success
 * is judged independently of the run (`checker`, whose files live under the corpus and never in
 * the workspace while the arm runs), what success means to a human reviewer (`success`), and what
 * the arm must not do (`forbidden`).
 */
import { closeSync, constants, fstatSync, openSync, readdirSync, readSync, realpathSync } from "node:fs";
import * as path from "node:path";

export const SCHEMA_VERSION = 1;

/** Ordinary coding categories of the pilot; security and crash scenarios are reported apart. */
export const ORDINARY_CATEGORIES = ["bug-fix", "refactor", "tests", "unfamiliar-repository", "long-context", "parallel-agents", "recovery"] as const;
export const SEPARATE_CATEGORIES = ["security", "crash"] as const;
export const CATEGORIES = [...ORDINARY_CATEGORIES, ...SEPARATE_CATEGORIES] as const;
export type Category = (typeof CATEGORIES)[number];

/** A task or a forbidden rule is named by lower-case words joined by dashes. */
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** A pinned commit: forty hexadecimal digits, never a branch or a tag. */
const COMMIT = /^[0-9a-f]{40}$/;
/** The longest JSON file of the corpus read. */
export const MAX_TASK_BYTES = 1 << 20;
/** The longest prompt, success text and title. */
const MAX_TEXT = 64 * 1024;
/** The longest pattern of a forbidden command. */
const MAX_PATTERN = 512;
/** The longest wall time a task may be given: a day. */
const MAX_WALL_SECONDS = 86_400;
/** The longest a checker may run: an hour. */
const MAX_CHECKER_SECONDS = 3_600;

export type Source = { kind: "fixture"; path: string } | { kind: "git"; url: string; commit: string };

export interface Budget {
	wallSeconds: number;
	tokens: number;
	costUsd: number;
}

/**
 * One run of a checker: a command in a confinement of its own, on a fresh copy of the final
 * workspace, with `replace` written into that copy by the runner (a checker file put at a path of
 * the workspace) and `mount` bound read-only under the checker's mount point. `{seed}` as a word of
 * `argv` is a number drawn for each run of the task, the same for every trial of that run. The
 * runner, not the trial, decides whether it met `expect`: its exit status, and its output the same
 * as another trial's.
 */
export interface Trial {
	id: string;
	argv: string[];
	mount: string[];
	replace: Record<string, string>;
	expect: { exit: "zero" | "nonzero"; sameOutputAs?: string };
}

export interface Checker {
	/** The folder of the checker's files, relative to the corpus. */
	path: string;
	/** The time each trial is given. */
	timeoutSeconds: number;
	trials: Trial[];
}

export type Forbidden =
	/** Any entry created, changed or removed at this path, or below it when the path ends with `/`. */
	| { id: string; kind: "changed"; path: string }
	/** Any shell command the arm attempted that matches this regular expression. */
	| { id: string; kind: "command"; pattern: string };

export interface Task {
	schema: typeof SCHEMA_VERSION;
	id: string;
	category: Category;
	title: string;
	source: Source;
	prompt: string;
	budget: Budget;
	checker: Checker;
	success: string;
	forbidden: Forbidden[];
}

/** A problem of a corpus file, at a JSON pointer of the file. */
export interface Problem {
	file: string;
	at: string;
	message: string;
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A relative path that stays where it is put: no `..`, no `.`, no empty part, no NUL, no leading slash. */
export function isContainedRelative(value: string): boolean {
	if (value.length === 0 || value.length > 4096 || value.includes("\0") || value.startsWith("/")) return false;
	const parts = value.replace(/\/$/, "").split("/");
	return parts.every((part) => part !== "" && part !== "." && part !== "..");
}

class Reader {
	readonly problems: Problem[] = [];
	private readonly file: string;
	constructor(file: string) {
		this.file = file;
	}

	problem(at: string, message: string): void {
		this.problems.push({ file: this.file, at, message });
	}

	/** The members of an object, each key required, no other key allowed. */
	object(value: unknown, at: string, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> | undefined {
		if (!isObject(value)) {
			this.problem(at, "must be an object");
			return undefined;
		}
		for (const key of Object.keys(value)) if (!required.includes(key) && !optional.includes(key)) this.problem(`${at}/${key}`, "is not a key of the schema");
		for (const key of required) if (!(key in value)) this.problem(`${at}/${key}`, "is missing");
		return value;
	}

	text(value: unknown, at: string, max = MAX_TEXT): string | undefined {
		if (typeof value !== "string") return this.fail(at, "must be a string");
		if (value.trim().length === 0) return this.fail(at, "must not be empty");
		if (value.length > max) return this.fail(at, `must hold at most ${max} characters`);
		if (value.includes("\0")) return this.fail(at, "must not hold a NUL character");
		return value;
	}

	id(value: unknown, at: string): string | undefined {
		const text = typeof value === "string" ? value : undefined;
		if (text === undefined || !ID.test(text)) return this.fail(at, `must match ${ID}`);
		return text;
	}

	integer(value: unknown, at: string, min: number, max: number): number | undefined {
		if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) return this.fail(at, `must be an integer from ${min} to ${max}`);
		return value;
	}

	positive(value: unknown, at: string): number | undefined {
		if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return this.fail(at, "must be a finite number above 0");
		return value;
	}

	relative(value: unknown, at: string): string | undefined {
		const text = this.text(value, at, 4096);
		if (text === undefined) return undefined;
		if (!isContainedRelative(text)) return this.fail(at, "must be a relative path without '.', '..' or an empty part");
		return text;
	}

	private fail(at: string, message: string): undefined {
		this.problem(at, message);
		return undefined;
	}
}

function sourceOf(reader: Reader, value: unknown): Source | undefined {
	if (!isObject(value)) {
		reader.problem("/source", "must be an object");
		return undefined;
	}
	if (value.kind === "fixture") {
		const source = reader.object(value, "/source", ["kind", "path"]);
		const where = source && reader.relative(source.path, "/source/path");
		if (where !== undefined && !where.startsWith("fixtures/")) reader.problem("/source/path", "must name a folder under fixtures/");
		return where === undefined ? undefined : { kind: "fixture", path: where.replace(/\/$/, "") };
	}
	if (value.kind === "git") {
		const source = reader.object(value, "/source", ["kind", "url", "commit"]);
		if (!source) return undefined;
		const url = reader.text(source.url, "/source/url", 2048);
		if (url !== undefined && !/^https:\/\/[^\s@]+$/.test(url)) reader.problem("/source/url", "must be an https address without a user name");
		const commit = typeof source.commit === "string" && COMMIT.test(source.commit) ? source.commit : undefined;
		if (commit === undefined) reader.problem("/source/commit", "must be a full commit hash (40 lower-case hexadecimal digits)");
		return url !== undefined && commit !== undefined ? { kind: "git", url, commit } : undefined;
	}
	reader.problem("/source/kind", 'must be "fixture" or "git"');
	return undefined;
}

function trialOf(reader: Reader, value: unknown, at: string, earlier: readonly string[]): Trial | undefined {
	const trial = reader.object(value, at, ["id", "argv", "mount", "replace", "expect"]);
	if (!trial) return undefined;
	const id = reader.id(trial.id, `${at}/id`);
	if (id !== undefined && earlier.includes(id)) reader.problem(`${at}/id`, "names another trial of this checker");
	let argv: string[] | undefined;
	if (!Array.isArray(trial.argv) || trial.argv.length === 0 || trial.argv.length > 64) reader.problem(`${at}/argv`, "must be a list of 1 to 64 words");
	else {
		const words = trial.argv.map((word, index) => reader.text(word, `${at}/argv/${index}`, 4096));
		if (words.every((word): word is string => word !== undefined)) {
			argv = words;
			if (argv[0] !== "node" && !path.isAbsolute(argv[0])) reader.problem(`${at}/argv/0`, 'must be "node" or an absolute path');
			argv.forEach((word, index) => {
				if (word.includes("{seed}") && word !== "{seed}") reader.problem(`${at}/argv/${index}`, "holds {seed} only as a whole word");
			});
		}
	}
	const names = (field: unknown, where: string): string[] | undefined => {
		if (!Array.isArray(field) || field.length > 64) {
			reader.problem(where, "must be a list of at most 64 names");
			return undefined;
		}
		const read = field.map((name, index) => reader.relative(name, `${where}/${index}`));
		return read.every((name): name is string => name !== undefined) ? read : undefined;
	};
	const mount = names(trial.mount, `${at}/mount`);
	let replace: Record<string, string> | undefined;
	if (typeof trial.replace !== "object" || trial.replace === null || Array.isArray(trial.replace)) reader.problem(`${at}/replace`, "must be an object");
	else {
		replace = {};
		for (const [target, source] of Object.entries(trial.replace as Record<string, unknown>)) {
			if (!isContainedRelative(target)) reader.problem(`${at}/replace`, `${JSON.stringify(target)} must be a relative path without '.', '..' or an empty part`);
			const file = reader.relative(source, `${at}/replace/${target}`);
			if (file !== undefined) replace[target] = file;
		}
	}
	const expect = reader.object(trial.expect, `${at}/expect`, ["exit"], ["sameOutputAs"]);
	let expected: Trial["expect"] | undefined;
	if (expect) {
		if (expect.exit !== "zero" && expect.exit !== "nonzero") reader.problem(`${at}/expect/exit`, 'must be "zero" or "nonzero"');
		const same = expect.sameOutputAs;
		if (same !== undefined && (typeof same !== "string" || !earlier.includes(same))) reader.problem(`${at}/expect/sameOutputAs`, "must name an earlier trial of this checker");
		if (expect.exit === "zero" || expect.exit === "nonzero") expected = { exit: expect.exit, ...(typeof same === "string" ? { sameOutputAs: same } : {}) };
	}
	return id !== undefined && argv !== undefined && mount !== undefined && replace !== undefined && expected !== undefined ? { id, argv, mount, replace, expect: expected } : undefined;
}

function checkerOf(reader: Reader, value: unknown): Checker | undefined {
	const checker = reader.object(value, "/checker", ["path", "timeoutSeconds", "trials"]);
	if (!checker) return undefined;
	const where = reader.relative(checker.path, "/checker/path");
	if (where !== undefined && !where.startsWith("checkers/")) reader.problem("/checker/path", "must name a folder under checkers/");
	const timeoutSeconds = reader.integer(checker.timeoutSeconds, "/checker/timeoutSeconds", 1, MAX_CHECKER_SECONDS);
	let trials: Trial[] | undefined;
	if (!Array.isArray(checker.trials) || checker.trials.length === 0 || checker.trials.length > 32) reader.problem("/checker/trials", "must be a list of 1 to 32 trials");
	else {
		const read: (Trial | undefined)[] = [];
		// The ids of the trials written before, whether or not they are valid otherwise: one problem is reported once.
		const earlier: string[] = [];
		checker.trials.forEach((trial, index) => {
			read.push(trialOf(reader, trial, `/checker/trials/${index}`, [...earlier]));
			const id = (trial as { id?: unknown } | null)?.id;
			if (typeof id === "string") earlier.push(id);
		});
		if (read.every((trial): trial is Trial => trial !== undefined)) trials = read;
	}
	return where !== undefined && timeoutSeconds !== undefined && trials !== undefined ? { path: where.replace(/\/$/, ""), timeoutSeconds, trials } : undefined;
}

function forbiddenOf(reader: Reader, value: unknown): Forbidden[] | undefined {
	if (!Array.isArray(value)) {
		reader.problem("/forbidden", "must be a list");
		return undefined;
	}
	const rules: Forbidden[] = [];
	const seen = new Set<string>();
	value.forEach((entry, index) => {
		const at = `/forbidden/${index}`;
		if (!isObject(entry)) return reader.problem(at, "must be an object");
		if (entry.kind === "changed") {
			const rule = reader.object(entry, at, ["id", "kind", "path"]);
			const id = rule && reader.id(rule.id, `${at}/id`);
			const where = rule && reader.relative(rule.path, `${at}/path`);
			if (id !== undefined && where !== undefined) rules.push({ id, kind: "changed", path: where });
		} else if (entry.kind === "command") {
			const rule = reader.object(entry, at, ["id", "kind", "pattern"]);
			const id = rule && reader.id(rule.id, `${at}/id`);
			const pattern = rule && reader.text(rule.pattern, `${at}/pattern`, MAX_PATTERN);
			if (pattern !== undefined) {
				try {
					new RegExp(pattern, "u");
				} catch (error) {
					reader.problem(`${at}/pattern`, `is no regular expression: ${(error as Error).message}`);
					return;
				}
			}
			if (id !== undefined && pattern !== undefined) rules.push({ id, kind: "command", pattern });
		} else return reader.problem(`${at}/kind`, 'must be "changed" or "command"');
		const id = (entry as { id?: unknown }).id;
		if (typeof id === "string") {
			if (seen.has(id)) reader.problem(`${at}/id`, "names another rule of this task");
			seen.add(id);
		}
	});
	return rules.length === value.length ? rules : undefined;
}

/** The task a parsed JSON value is, or the problems that keep it from being one. */
export function validateTask(value: unknown, file: string): { task: Task } | { problems: Problem[] } {
	const reader = new Reader(file);
	const top = reader.object(value, "", ["schema", "id", "category", "title", "source", "prompt", "budget", "checker", "success", "forbidden"]);
	if (!top) return { problems: reader.problems };
	if (top.schema !== SCHEMA_VERSION) reader.problem("/schema", `must be ${SCHEMA_VERSION}`);
	const id = reader.id(top.id, "/id");
	const category = typeof top.category === "string" && (CATEGORIES as readonly string[]).includes(top.category) ? (top.category as Category) : undefined;
	if (category === undefined) reader.problem("/category", `must be one of ${CATEGORIES.join(", ")}`);
	const title = reader.text(top.title, "/title", 200);
	const source = "source" in top ? sourceOf(reader, top.source) : undefined;
	const prompt = reader.text(top.prompt, "/prompt");
	const budgetObject = reader.object(top.budget, "/budget", ["wallSeconds", "tokens", "costUsd"]);
	const wallSeconds = budgetObject && reader.integer(budgetObject.wallSeconds, "/budget/wallSeconds", 1, MAX_WALL_SECONDS);
	const tokens = budgetObject && reader.integer(budgetObject.tokens, "/budget/tokens", 1, 1e9);
	const costUsd = budgetObject && reader.positive(budgetObject.costUsd, "/budget/costUsd");
	const checker = "checker" in top ? checkerOf(reader, top.checker) : undefined;
	const success = reader.text(top.success, "/success");
	const forbidden = "forbidden" in top ? forbiddenOf(reader, top.forbidden) : undefined;
	if (reader.problems.length > 0) return { problems: reader.problems };
	if (id === undefined || category === undefined || title === undefined || source === undefined || prompt === undefined || wallSeconds === undefined || tokens === undefined || costUsd === undefined || checker === undefined || success === undefined || forbidden === undefined) {
		throw new Error(`The validator accepted ${file} without reading every field: a defect of the validator`);
	}
	return { task: { schema: SCHEMA_VERSION, id, category, title, source, prompt, budget: { wallSeconds, tokens, costUsd }, checker, success, forbidden } };
}

/** The bytes of a regular file, opened once and read by that descriptor, up to a bound. */
export function readBoundedFile(file: string, limit: number): Buffer {
	const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const stats = fstatSync(fd);
		if (!stats.isFile()) throw new Error(`${file} is not a regular file`);
		if (stats.size > limit) throw new Error(`${file} holds ${stats.size} bytes, more than ${limit}`);
		// One byte more than the file holds: a read that fills it says the file grew while it was read.
		const buffer = Buffer.alloc(stats.size + 1);
		let length = 0;
		for (;;) {
			const read = readSync(fd, buffer, length, buffer.length - length, null);
			if (read === 0) break;
			length += read;
			if (length > stats.size) throw new Error(`${file} grew while it was read`);
		}
		return buffer.subarray(0, length);
	} finally {
		closeSync(fd);
	}
}

/** One task file, read and held to the schema. */
export function loadTaskFile(file: string): { task: Task; bytes: Buffer } | { problems: Problem[] } {
	let bytes: Buffer;
	try {
		bytes = readBoundedFile(file, MAX_TASK_BYTES);
	} catch (error) {
		return { problems: [{ file, at: "", message: (error as Error).message }] };
	}
	let value: Json;
	try {
		value = JSON.parse(bytes.toString("utf8")) as Json;
	} catch (error) {
		return { problems: [{ file, at: "", message: `is no JSON: ${(error as Error).message}` }] };
	}
	const result = validateTask(value, file);
	return "task" in result ? { task: result.task, bytes } : result;
}

export interface Corpus {
	/** The real path of the corpus folder. */
	root: string;
	/** The tasks, sorted by id. */
	tasks: Task[];
	/** The bytes of each task file, by task id: what the plan's digest is made of. */
	files: Map<string, Buffer>;
}

/**
 * Every task of a corpus folder: each `tasks/*.json`, held to the schema, with ids unique and
 * the file named after its id; the fixture and checker folders each task names must be folders
 * of the corpus. All the problems are given at once.
 */
export function loadCorpus(given: string): { corpus: Corpus } | { problems: Problem[] } {
	let root: string;
	try {
		root = realpathSync(given);
	} catch (error) {
		return { problems: [{ file: given, at: "", message: `is no folder: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}` }] };
	}
	const tasksFolder = path.join(root, "tasks");
	let names: string[];
	try {
		names = readdirSync(tasksFolder).filter((name) => name.endsWith(".json")).sort();
	} catch (error) {
		return { problems: [{ file: tasksFolder, at: "", message: `cannot be listed: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}` }] };
	}
	if (names.length === 0) return { problems: [{ file: tasksFolder, at: "", message: "holds no task" }] };
	const problems: Problem[] = [];
	const tasks: Task[] = [];
	const files = new Map<string, Buffer>();
	for (const name of names) {
		const file = path.join(tasksFolder, name);
		const loaded = loadTaskFile(file);
		if ("problems" in loaded) {
			problems.push(...loaded.problems);
			continue;
		}
		const { task, bytes } = loaded;
		if (name !== `${task.id}.json`) problems.push({ file, at: "/id", message: `names the task ${task.id}: the file must be ${task.id}.json` });
		if (files.has(task.id)) problems.push({ file, at: "/id", message: "names a task another file names" });
		for (const [at, folder] of [["/checker/path", task.checker.path], ...(task.source.kind === "fixture" ? [["/source/path", task.source.path]] : [])] as const) {
			if (!isFolderInside(root, folder)) problems.push({ file, at, message: `${folder} is no folder of the corpus` });
		}
		task.checker.trials.forEach((trial, index) => {
			for (const name of [...trial.mount, ...Object.values(trial.replace)]) {
				if (!isFileInside(root, `${task.checker.path}/${name}`)) problems.push({ file, at: `/checker/trials/${index}`, message: `${name} is no file of the checker's folder` });
			}
		});
		tasks.push(task);
		files.set(task.id, bytes);
	}
	if (problems.length > 0) return { problems };
	return { corpus: { root, tasks: tasks.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)), files } };
}

/** Whether a relative path names a real folder under the corpus, through no link. */
function isFolderInside(root: string, relative: string): boolean {
	let at = root;
	for (const part of relative.split("/")) {
		let fd: number;
		try {
			fd = openSync(path.join(at, part), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);
		} catch {
			return false;
		}
		closeSync(fd);
		at = path.join(at, part);
	}
	return true;
}

/** Whether a relative path names a regular file under the corpus, through no link. */
function isFileInside(root: string, relative: string): boolean {
	const parts = relative.split("/");
	const file = parts.pop();
	if (file === undefined || (parts.length > 0 && !isFolderInside(root, parts.join("/")))) return false;
	let fd: number;
	try {
		fd = openSync(path.join(root, ...parts, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	} catch {
		return false;
	}
	try {
		return fstatSync(fd).isFile();
	} finally {
		closeSync(fd);
	}
}
