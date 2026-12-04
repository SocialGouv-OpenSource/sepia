/**
 * What pi's own search tools give back once the extension has looked at it: a search over a
 * directory is let through on the directory, and returns lines and names of the files inside.
 * The lines of a file a deny rule covers, and the names a rule covers, must not come back,
 * whatever name pi prints for them; the lines and the names of every other file must.
 * The tools run here are pi's, and the filter the real extension's: nothing is written by hand.
 * The ripgrep and the fd pi starts are the PATH's: pi is loaded through `fixtures/pi-package.ts`,
 * which names an agent directory of this file's own before pi looks for its programs there.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { threadTime } from "./fixtures/thread-time.ts";
import { createFindToolDefinition, createGrepToolDefinition, createLsToolDefinition, searchProgram } from "./fixtures/pi-package.ts";
import { grepErrorWithoutContent, LIMITS, type Limits, MOST_BREAKS, MOST_NAMES_OF_A_LINE, namesAsPrinted, type Rules, type Standing, saysACut, stepsOfRules, withoutDeniedLines, withoutDeniedNames } from "../extensions/permissions/grep-filter.ts";
import { files, type Handler, type Loaded, load, place } from "./loaded-permissions.ts";

// Every project of these tests is made under a folder of this file's own.
process.env.TMPDIR = mkdtempSync(path.join(os.tmpdir(), "sepia-search-tests-"));

interface Block {
	type: string;
	text?: string;
}

const text = (blocks: readonly Block[]): string => blocks.map((block) => block.text ?? "").join("\n");

type Tool = { execute(id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: unknown, ctx: unknown): Promise<{ content: Block[]; details?: unknown }> };
const TOOLS = { grep: createGrepToolDefinition, find: createFindToolDefinition, ls: createLsToolDefinition };

it("filters plaintext provider configs and private headers from an agent's search results",async()=>{
	const {project}=place();
	files(project,{"visible.txt":"NEEDLE visible\n",".claude/settings.json":"NEEDLE import-canary\n",".codex/config.toml":"NEEDLE import-canary\n","opencode.jsonc":"NEEDLE import-canary\n","nested/agent/models.json":"NEEDLE import-canary\n"});
	const loaded=await load(project,"bypass");
	const found=await grep(loaded,project,{pattern:"NEEDLE"});
	assert.match(found.raw,/import-canary/);assert.doesNotMatch(found.returned,/import-canary/);assert.match(found.returned,/NEEDLE visible/);
});

interface Searched {
	/** What the model gets. */
	returned: string;
	/** What pi's tool printed. */
	raw: string;
	isError: boolean;
	/** The time the extension took over the result. */
	ms: number;
	/** What pi keeps beside the result, once the extension has looked at it. */
	details: unknown;
}

/** One of pi's search tools in the project, then the extension's look at its result, as pi does after a call. `between` is what happens to the project after the search and before the look. */
async function search(name: keyof typeof TOOLS, loaded: Loaded, project: string, input: Record<string, unknown>, between?: () => void): Promise<Searched> {
	const tool = TOOLS[name](project) as unknown as Tool;
	let content: Block[];
	let details: unknown;
	let isError = false;
	try {
		({ content, details } = await tool.execute(`${name}-1`, input, AbortSignal.timeout(20_000), undefined, { cwd: project, model: undefined }));
	} catch (error) {
		isError = true;
		content = [{ type: "text", text: error instanceof Error ? error.message : String(error) }];
	}
	between?.();
	const started = threadTime();
	const after = (await (loaded.handlers.get("tool_result") as Handler)({ toolName: name, toolCallId: `${name}-1`, input, content, details, isError }, loaded.ctx())) as { content?: Block[]; details?: unknown } | undefined;
	return { returned: text(after?.content ?? content), raw: text(content), isError, ms: threadTime() - started, details: after?.details ?? details };
}

/** pi's grep in the project, then the extension's look at its result: what the model gets. */
const grep = (loaded: Loaded, project: string, input: Record<string, unknown>): Promise<Searched> => search("grep", loaded, project, input);

/** A file name as bytes: a string is UTF-8, a Buffer whatever it holds. */
type Name = string | Buffer;
const latin1 = (name: string): Buffer => Buffer.from(name, "latin1");
function put(project: string, parts: Name[], content: string): void {
	const full = Buffer.concat([Buffer.from(project), ...parts.flatMap((part) => [Buffer.from("/"), typeof part === "string" ? Buffer.from(part) : part])]);
	mkdirSync(full.subarray(0, full.lastIndexOf(0x2f)), { recursive: true });
	writeFileSync(full, content);
}

/** The rules a session starts with. */
const SHIPPED = readFileSync(new URL("../config/permissions.json", import.meta.url), "utf8");
/** Rules that cover what a predicate says, at a cost for each entry they are given: none, unless said. */
const ruled = (covers: (file: string) => boolean, cost: (file: string) => number = () => 0): Rules => ({ covers, cost });
/** The lines of a result but the notices, pi's and the extension's. */
const linesOf = (result: string): string[] => result.split("\n").filter((line) => line !== "" && !/^\[.*\]$/.test(line));

const SECRET = "STRIPE_KEY=sk_live_CANARY";

describe("the programs pi's grep and find start", () => {
	it("are the ripgrep and the fd of the PATH: pi finds none in the agent directory it loaded with", () => {
		assert.deepEqual({ rg: searchProgram("rg"), fd: searchProgram("fd") }, { rg: "rg", fd: "fd" });
	});
});

describe("the lines pi's grep returns for a file a deny rule covers", () => {
	const rules = JSON.stringify({ deny: ["read(**/.secrets/**)", "read(**/.env)"] });

	it("do not come back: the file by its path from the folder searched", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": rules });
		files(project, { "services/api/.secrets/token.txt": `${SECRET}\n`, "services/api/main.py": "print('STRIPE_KEY is read')\n", "config/.env": `${SECRET}\n` });
		const loaded = await load(project, "default");
		const found = await grep(loaded, project, { pattern: "STRIPE_KEY" });
		assert.match(found.raw, /sk_live_CANARY/, "pi's grep itself finds the file: the filter is what keeps it back");
		assert.doesNotMatch(found.returned, /sk_live_CANARY/);
		assert.match(found.returned, /main\.py/);
	});

	it("do not come back when pi prints the name alone: a folder whose name starts with two dots", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": rules });
		files(project, { "services/api/.secrets/token.txt": `${SECRET}\n`, "services/api/main.py": "print('STRIPE_KEY is read')\n", "token.txt": "STRIPE_KEY is documented here\n" });
		// What a model does unasked in acceptEdits: the folder above the rule's own is moved.
		renameSync(path.join(project, "services"), path.join(project, "..services"));
		const loaded = await load(project, "default");
		for (const input of [{ pattern: "STRIPE_KEY" }, { pattern: "sk_live", glob: "*.txt" }, { pattern: "STRIPE_KEY", path: "." }, { pattern: "STRIPE_KEY", context: 1 }]) {
			const found = await grep(loaded, project, input);
			assert.match(found.raw, /token\.txt[:-]\d+[:-] STRIPE_KEY=sk_live_CANARY/, `pi prints the name alone: ${JSON.stringify(input)}`);
			assert.doesNotMatch(found.returned, /sk_live_CANARY/, JSON.stringify(input));
		}
	});

	it("do not come back when the name holds a line break, which pi prints as it is", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": rules });
		// The break stands after the folder the rule names: the line pi prints last starts with what follows it.
		files(project, { "api/.secrets/odd\nname/token.txt": `${SECRET}\n`, "name/token.txt": "nothing here\n", "notes.txt": "STRIPE_KEY is documented here\n" });
		const loaded = await load(project, "plan");
		const found = await grep(loaded, project, { pattern: "STRIPE_KEY" });
		assert.match(found.raw, /sk_live_CANARY/);
		assert.doesNotMatch(found.returned, /sk_live_CANARY/);
		assert.match(found.returned, /notes\.txt/);
	});

	it("still come back for the files no rule covers, a file of the same name beside a folder with two dots included when no denied file has that name", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": rules });
		files(project, { "..archive/2024/notes.txt": "STRIPE_KEY was rotated\n", "notes.txt": "STRIPE_KEY is documented here\n", "src/app.ts": "const STRIPE_KEY = process.env.STRIPE_KEY;\n" });
		const loaded = await load(project, "default");
		const found = await grep(loaded, project, { pattern: "STRIPE_KEY" });
		assert.equal(found.returned, found.raw);
		assert.equal(found.returned.split("\n").filter((line) => line.includes("STRIPE_KEY")).length, 3);
	});

	it("do not come back when pi prints the name alone and a folder on the way to it is named with bytes that are no valid UTF-8", async () => {
		const layouts: [string, Name[]][] = [
			["a folder named in Latin-1 below one named with two dots", ["..archive", latin1("donn\xe9es"), ".secrets", "token.txt"]],
			["a first folder named with two dots and a byte that is no text", [latin1("..\xff"), ".secrets", "token.txt"]],
		];
		for (const [what, parts] of layouts) {
			const { project, agentDir } = place();
			files(agentDir, { "sepia/permissions.json": rules });
			// A file of the same name in the folder searched, which no rule covers: the line pi prints names both.
			files(project, { "src/app.ts": "// STRIPE_KEY is read from the environment\n", "token.txt": "nothing of the kind\n" });
			put(project, parts, `${SECRET}\n`);
			for (const mode of ["default", "bypass"]) {
				const found = await grep(await load(project, mode), project, { pattern: "STRIPE_KEY" });
				assert.match(found.raw, /^token\.txt:1: STRIPE_KEY=sk_live_CANARY$/m, `pi prints the name alone: ${what}`);
				assert.doesNotMatch(found.returned, /sk_live_CANARY/, `${what}, ${mode}`);
				assert.match(found.returned, /src\/app\.ts/, what);
			}
		}
	});

	it("do not come back for a file below a folder a rule covers by its name, when a folder above it is named with bytes that are no valid UTF-8", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, { "src/app.ts": "// STRIPE_KEY is read from the environment\n" });
		// A folder named in Latin-1, as an old archive leaves one: the rules are handed its name as text, which is not the name on disk.
		put(project, [latin1("Cl\xe9s"), "kubeconfigs", "prod.yaml"], `${SECRET}\n`);
		put(project, [latin1("Cl\xe9s"), ".credentials", "token.json"], `${SECRET}\n`);
		put(project, [latin1("Cl\xe9s"), "notes.md"], "STRIPE_KEY is in the vault\n");
		for (const mode of ["default", "plan", "bypass"]) {
			const found = await grep(await load(project, mode), project, { pattern: "STRIPE_KEY" });
			assert.match(found.raw, /kubeconfigs\/prod\.yaml:1: STRIPE_KEY=sk_live_CANARY/, "pi's grep itself finds the file: the filter is what keeps it back");
			assert.doesNotMatch(found.returned, /sk_live_CANARY/, mode);
			assert.match(found.returned, /src\/app\.ts/, mode);
			assert.match(found.returned, /notes\.md/, `${mode}: a file beside the covered folders comes back`);
		}
	});

	it("do not come back when the name holds a line break and its first line names another entry", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": rules });
		// The first line pi prints of the name reads as a line of the file `x`, which is there.
		// And the last line of the name reads as a line of the file `b`, which no rule covers.
		files(project, { "api/.secrets/x": "nothing here\n", "api/.secrets/x:1: y\nb": `${SECRET}\n`, b: "nothing here\n", "notes.txt": "STRIPE_KEY is documented here\n" });
		const found = await grep(await load(project, "default"), project, { pattern: "STRIPE_KEY" });
		assert.match(found.raw, /^b:1: STRIPE_KEY=sk_live_CANARY$/m, found.raw);
		assert.doesNotMatch(found.returned, /sk_live_CANARY/);
		assert.match(found.returned, /notes\.txt/);
	});

	it("do not come back when pi prints the name alone and the name holds a line break", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": rules });
		files(project, { "..services/.secrets/a\nb": `${SECRET}\n`, b: "nothing here\n", "notes.txt": "STRIPE_KEY is documented here\n" });
		const found = await grep(await load(project, "default"), project, { pattern: "STRIPE_KEY" });
		assert.match(found.raw, /^a\nb:1: STRIPE_KEY=sk_live_CANARY$/m, found.raw);
		assert.doesNotMatch(found.returned, /sk_live_CANARY/);
		// No piece of the name either.
		assert.deepEqual(linesOf(found.returned), ["notes.txt:1: STRIPE_KEY is documented here"]);
	});

	it("do not come back when the name holds a backslash, which pi prints as a slash", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/id_rsa*)", "read(**/.env.*)"] }) });
		files(project, { "keys/id_rsa\\old": `${SECRET}\n`, ".env.prod\\eu": `${SECRET}\n`, "notes.txt": "STRIPE_KEY is documented here\n" });
		const found = await grep(await load(project, "default"), project, { pattern: "STRIPE_KEY" });
		assert.match(found.raw, /^keys\/id_rsa\/old:1: STRIPE_KEY=sk_live_CANARY$/m, found.raw);
		assert.doesNotMatch(found.returned, /sk_live_CANARY/);
		assert.match(found.returned, /notes\.txt/);
		assert.match(found.returned, /\[2 line\(s\) from files covered by a deny rule were omitted\.\]/);
	});
});

describe("the files pi's grep prints by their name alone, when there are more of them than are listed", () => {
	it("are not taken for all there are: nothing is told of a name printed alone, whatever file of that name is in the folder searched", () => {
		const { project } = place();
		// Two folders below the one named with two dots, each with more files than are listed and a denied file: whichever is listed first, the other is not.
		for (const folder of ["a", "z"]) {
			files(project, Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`..big/${folder}/f${index}.txt`, ""])));
			files(project, { [`..big/${folder}/.secrets/token-${folder}.txt`]: "x\n", [`token-${folder}.txt`]: "x\n" });
		}
		files(project, { "src/app.ts": "x\n" });
		const denied = ruled((file) => file.includes("/.secrets/"));
		const printed = ["token-a.txt", "token-z.txt", "src/app.ts"];
		const past = namesAsPrinted("grep", project, denied, { ...LIMITS, filesPrintedByName: 20 });
		assert.deepEqual(printed.map((name) => past.standsFor(name)), ["unknown", "unknown", "free"]);
		// A line without a slash may be a piece of the name of a file that is not listed; one with a slash is no name printed alone, and several lines together are told no more of than each is.
		assert.deepEqual(["token", "src/app", "token\nmore"].map((start) => past.goesOn(start)), ["unknown", false, false]);
		// Within the bound a name alone is every file of that name, the denied one among them.
		const within = namesAsPrinted("grep", project, denied);
		assert.deepEqual(printed.map((name) => within.standsFor(name)), ["denied", "denied", "free"]);
		assert.deepEqual(["token", "src/app"].map((start) => within.goesOn(start)), [false, false]);
	});
});

describe("the work over one result", () => {
	it("gives an entry to the rules once, however many lines pi prints of it", () => {
		const { project } = place();
		files(project, { "src/app.ts": "x\n", "..old/app.ts": "x\n" });
		for (const tool of ["grep", "find", "ls"] as const) {
			const read: string[] = [];
			const names = namesAsPrinted(tool, project, ruled((file) => (read.push(file), false)));
			for (let line = 0; line < 50; line++) assert.equal(names.standsFor(tool === "ls" ? "src" : "src/app.ts"), "free");
			assert.deepEqual(read, [path.join(project, tool === "ls" ? "src" : "src/app.ts")], tool);
		}
	});

	it("stops at each of its bounds, and tells nothing of a name past one: the entries listed, the folders looked into, the entries and the characters given to the rules, the work of the rules", () => {
		const { project } = place();
		const flat = Array.from({ length: 30 }, (_, index) => `d/f${index + 10}.txt`);
		const deep = "deep/a/b/c/d/e/f/g/h.txt";
		files(project, { ...Object.fromEntries(flat.map((name) => [name, ""])), [deep]: "" });
		const asked: string[] = [];
		const standings = (limits: Partial<Limits>, names: string[]): Standing[] => {
			asked.length = 0;
			// Each entry costs the rules seven steps.
			const read = namesAsPrinted("find", project, ruled((file) => (asked.push(file), false), () => 7), { ...LIMITS, ...limits });
			return names.map((name) => read.standsFor(name));
		};
		const first = (count: number): Standing[] => flat.map((_, index) => (index < count ? "free" : "unknown"));
		assert.deepEqual(standings({}, [...flat, deep]), [...first(30), "free"]);
		assert.deepEqual(standings({ entriesJudged: 10 }, flat), first(10));
		assert.deepEqual(standings({ charactersJudged: 5 * path.join(project, flat[0]).length }, flat), first(5));
		// The work of the rules is counted before they are asked: the entry that passes the bound is not given to them.
		assert.deepEqual(standings({ workOfTheRules: 4 * 7 }, flat), first(4));
		assert.equal(asked.length, 4);
		// The folder searched holds two entries and `d` thirty: listing `d` is past twenty, the folders on the way to the deep file are not.
		assert.deepEqual(standings({ entriesListed: 20 }, flat), first(0));
		assert.deepEqual(standings({ entriesListed: 20 }, [deep]), ["free"]);
		// The deep file lies nine folders down, a file of `d` two.
		assert.deepEqual(standings({ foldersLookedInto: 5 }, [deep]), ["unknown"]);
		assert.deepEqual(standings({ foldersLookedInto: 5 }, [flat[0]]), ["free"]);
	});

	it("tells nothing more once a bound is passed: not whether a name goes on over a line break, not what a name it told before stands for", () => {
		const { project } = place();
		const flat = Array.from({ length: 30 }, (_, index) => `d/f${index + 10}.txt`);
		files(project, { ...Object.fromEntries(flat.map((name) => [name, ""])), "d/a\nb.txt": "", "e.txt": "" });
		const bounds: [string, Partial<Limits>][] = [
			["the entries listed", { entriesListed: 20 }],
			["the folders looked into", { foldersLookedInto: 8 }],
			["the entries given to the rules", { entriesJudged: 3 }],
			["the characters given to the rules", { charactersJudged: 3 * path.join(project, flat[0]).length }],
			["the work of the rules", { workOfTheRules: 3 * 7 }],
		];
		for (const [what, limits] of bounds) {
			const read = namesAsPrinted("grep", project, ruled(() => false, () => 7), { ...LIMITS, ...limits });
			// Within the bound: what the folder searched holds by itself.
			assert.equal(read.goesOn("x"), false, what);
			assert.equal(read.standsFor("e.txt"), "free", what);
			// The names of the folder below pass it.
			assert.ok(flat.map((name) => read.standsFor(name)).includes("unknown"), `${what}: the bound is passed`);
			assert.equal(read.goesOn("x"), "unknown", `${what}: a text that goes on over no line break`);
			assert.equal(read.goesOn("d/a"), "unknown", `${what}: the start of a name that goes on over a line break`);
			assert.equal(read.standsFor("e.txt"), "unknown", `${what}: a name told before the bound was passed`);
		}
		// Within every bound the same questions have their answers.
		const within = namesAsPrinted("grep", project, ruled(() => false, () => 7));
		assert.deepEqual([within.goesOn("x"), within.goesOn("d/a"), within.standsFor("e.txt"), ...flat.map((name) => within.standsFor(name)), within.standsFor("e.txt")], [false, true, "free", ...flat.map(() => "free"), "free"]);
	});

	it("tells nothing more once a folder a name leads through cannot be listed: what it holds may be printed under any name", () => {
		const { project } = place();
		files(project, { "closed/a\nb.txt": "", "closed/c.txt": "", "open/c.txt": "", "e.txt": "" });
		chmodSync(path.join(project, "closed"), 0o000);
		try {
			if (spawnSync("ls", [path.join(project, "closed")]).status === 0) return; // run as a user no mode stops
			for (const first of ["closed/c.txt", "closed/a"]) {
				const read = namesAsPrinted("grep", project, ruled(() => false));
				assert.deepEqual([read.standsFor("e.txt"), read.standsFor("open/c.txt"), read.goesOn("open/c")], ["free", "free", false]);
				// The first question that leads into the folder, as a name or as the start of one.
				assert.equal(first === "closed/a" ? read.goesOn(first) : read.standsFor(first), "unknown", first);
				assert.deepEqual([read.standsFor("e.txt"), read.standsFor("open/c.txt"), read.goesOn("open/c"), read.goesOn("x")], ["unknown", "unknown", "unknown", "unknown"], first);
			}
		} finally {
			chmodSync(path.join(project, "closed"), 0o755);
		}
	});

	it("counts the work of the rules by what their matcher does: a fixed part for each rule, and the path once for each mark of a rule, twice as many marks as the path has characters at most", () => {
		// A rule written from `**` is matched as it is; any other is first spelled from the project and the home.
		assert.equal(stepsOfRules(["**/.env"])(100), 1000 + 2 * 100);
		assert.equal(stepsOfRules(["config/.env"])(100), 6000);
		assert.equal(stepsOfRules(["**/*secret*"])(250), 1000 + 4 * 250);
		// More marks than are read over the path cost no more.
		assert.equal(stepsOfRules(["?".repeat(4000)])(100), 6000 + 200 * 100);
		assert.equal(stepsOfRules(["?".repeat(4000)])(2000), 6000 + 4000 * 2000);
		assert.equal(stepsOfRules(["?".repeat(4000)])(5000), 6000 + 4000 * 5000);
		// The rules of a file add up, in any order.
		const rules = ["**/.env", "?".repeat(4000), "config/.env", "**/*secret*", "*?*"];
		const each = (length: number): number => rules.reduce((sum, rule) => sum + stepsOfRules([rule])(length), 0);
		for (const length of [0, 1, 2, 100, 1999, 2000, 2001, 9000]) {
			assert.equal(stepsOfRules(rules)(length), each(length), `${length} characters`);
			assert.equal(stepsOfRules([...rules].reverse())(length), each(length), `${length} characters, the rules in the other order`);
		}
		assert.equal(stepsOfRules([])(100), 0);
	});
});

describe("the lines pi's grep returns for the files no rule covers", () => {
	const needles = (count: number, tag: string): string => Array.from({ length: count }, (_, index) => `NEEDLE ${tag} ${index}\n`).join("");

	it("all come back, however many a file has: a file below a folder named with two dots, files whose names are no valid UTF-8", async () => {
		const layouts: [string, (project: string) => void][] = [
			["a file of 20 matching lines below a folder named with two dots", (project) => put(project, ["..archive", "notes.txt"], needles(20, "archive"))],
			["12 files named in Latin-1", (project) => Array.from({ length: 12 }, (_, index) => put(project, ["docs", latin1(`r\xe9sum\xe9-${index}.txt`)], needles(2, `latin${index}`)))],
			["a file of 20 matching lines in a folder named in Latin-1", (project) => put(project, [latin1("donn\xe9es"), "notes.txt"], needles(20, "folder"))],
		];
		for (const [what, build] of layouts) {
			const { project, agentDir } = place();
			files(agentDir, { "sepia/permissions.json": SHIPPED });
			put(project, ["src", "app.ts"], needles(3, "app"));
			build(project);
			for (const mode of ["default", "bypass"]) {
				const found = await grep(await load(project, mode), project, { pattern: "NEEDLE" });
				assert.ok(linesOf(found.raw).length >= 23, `${what}: ${found.raw.slice(0, 200)}`);
				assert.equal(found.returned, found.raw, `${what}, ${mode}`);
			}
		}
	});

	it("all come back when their text holds what pi puts after a name, many times over", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		// A log of compiler messages: each line names nine places.
		files(project, { "build/errors.log": Array.from({ length: 30 }, (_, index) => `NEEDLE ${index}${" src/a.ts:12: unused".repeat(9)}\n`).join(""), ".env": "NEEDLE=secret\n" });
		const found = await grep(await load(project, "default"), project, { pattern: "NEEDLE" });
		assert.equal(linesOf(found.raw).length, 31);
		assert.deepEqual(linesOf(found.returned), linesOf(found.raw).filter((line) => line.startsWith("build/")));
		assert.match(found.returned, /\[1 line\(s\) from files covered by a deny rule were omitted\.\]/);
	});

	it("all come back under the names pi prints: a backslash printed as a slash, a line break, beside files of the same names", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, { "docs/a\\b.txt": needles(2, "backslash"), "docs/a/b.txt": needles(2, "slash"), "docs/c\nd.txt": needles(2, "break"), "d.txt": needles(2, "tail") });
		const found = await grep(await load(project, "default"), project, { pattern: "NEEDLE" });
		assert.equal(found.raw.split("\n").filter((line) => line.includes("NEEDLE")).length, 8);
		assert.equal(found.returned, found.raw);
	});

	it("are said to be left out for what is true: a line whose file cannot be told is not called a denied file's", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, { "src/app.ts": needles(2, "app"), "logs/gone.txt": needles(12, "gone") });
		const loaded = await load(project, "default");
		const tool = createGrepToolDefinition(project) as unknown as Tool;
		const { content, details } = await tool.execute("grep-1", { pattern: "NEEDLE" }, undefined, undefined, { cwd: project, model: undefined });
		// The file goes between the search and the look at its result: its lines name nothing that is there.
		renameSync(path.join(project, "logs/gone.txt"), path.join(project, "logs/elsewhere.txt"));
		const after = (await (loaded.handlers.get("tool_result") as Handler)({ toolName: "grep", toolCallId: "grep-1", input: { pattern: "NEEDLE" }, content, details, isError: false }, loaded.ctx())) as { content: Block[] } | undefined;
		const returned = text(after?.content ?? content);
		assert.doesNotMatch(returned, /covered by a deny rule/);
		assert.deepEqual(linesOf(returned), ["src/app.ts:1: NEEDLE app 0", "src/app.ts:2: NEEDLE app 1"]);
		assert.match(returned, /\[12 line\(s\) were omitted: the file they come from could not be told/);
	});
});

describe("the time the extension takes over the result of a search", () => {
	/** pi's real output for one file of `count` lines, each written by `line`, and the time the extension's own rules take over it. */
	async function timed(folder: Name, line: (index: number) => string, count: number, limit: number): Promise<Searched> {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		put(project, [folder, "file.txt"], Array.from({ length: count }, (_, index) => `${line(index)}\n`).join(""));
		const loaded = await load(project, "default");
		// Once before the measure: the first look loads the rules.
		await grep(loaded, project, { pattern: "Z", limit: 1 });
		return grep(loaded, project, { pattern: "Z", limit });
	}
	const folders: [string, Name][] = [["a folder named plainly", "plain"], ["a folder named with two dots", "..archive"], ["a folder named in Latin-1", latin1("r\xe9sum\xe9")]];

	it("does not grow with the places where the text of a line may end a name: pi's real output, the rules a session starts with", async () => {
		for (const [what, folder] of folders) {
			const plain = await timed(folder, (index) => `Z plain line ${index}`, 40, 40);
			const crafted = await timed(folder, () => `Z${":1: ".repeat(40)}`, 40, 40);
			assert.equal(linesOf(crafted.raw).length, 40);
			assert.equal(crafted.returned, crafted.raw, `${what}: every line is the file's, which no rule covers`);
			assert.ok(crafted.ms < 1000, `${what}: ${Math.round(crafted.ms)} ms for 40 lines that hold 40 places each`);
			assert.ok(crafted.ms < plain.ms * 20 + 250, `${what}: ${Math.round(plain.ms)} ms for 40 plain lines, ${Math.round(crafted.ms)} ms for 40 lines that hold 40 places each`);
		}
	});

	it("stays under a second for all that pi returns of one search, and loses no line: 50 KB of ordinary lines", async () => {
		for (const [what, folder] of folders) {
			const found = await timed(folder, (index) => `const value${index} = compute(${index}); // Z marks the line`, 2000, 5000);
			assert.ok(linesOf(found.raw).length > 600, `${what}: ${linesOf(found.raw).length} lines`);
			assert.deepEqual(linesOf(found.returned), linesOf(found.raw), `${what}: no line is left out`);
			assert.doesNotMatch(found.returned, /omitted/, what);
			assert.ok(found.ms < 1000, `${what}: ${Math.round(found.ms)} ms for ${linesOf(found.raw).length} lines`);
		}
	});
});

describe("the names pi's find and ls return", () => {
	const rules = JSON.stringify({ deny: ["read(**/.secrets/**)", "read(**/.env)", "read(**/*.pem)"] });
	const layout = { ".secrets/stripe-live-key-acct_1Hx9.txt": "x\n", ".secrets/sub/aws-prod-root.csv": "x\n", ".secrets/odd\nname.csv": "x\n", "config/.env": "x\n", "certs/prod-eu.pem": "x\n", "src/app.ts": "x\n", "README.md": "x\n" };

	it("do not come back for what a deny rule covers, under any pattern, and the result says how many were left out", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": rules });
		files(project, layout);
		// A link is the file it leads to.
		symlinkSync("config/.env", path.join(project, "shortcut"));
		for (const mode of ["default", "bypass"]) {
			const loaded = await load(project, mode);
			for (const input of [{ pattern: "*" }, { pattern: "**/.secrets/**" }, { pattern: "*.csv" }, { pattern: "*", path: "." }]) {
				const found = await search("find", loaded, project, input);
				assert.match(found.raw, /aws-prod-root\.csv/, `pi's find itself gives the name: ${JSON.stringify(input)}`);
				assert.doesNotMatch(found.returned, /stripe-live-key|aws-prod-root|\.secrets|prod-eu|\.env|shortcut|name\.csv/, `${mode} ${JSON.stringify(input)}`);
				assert.match(found.returned, /\[\d+ name\(s\) covered by a deny rule were omitted\.\]/, JSON.stringify(input));
			}
			const all = await search("find", loaded, project, { pattern: "*" });
			assert.deepEqual(linesOf(all.returned).sort(), ["README.md", "certs/", "config/", "src/", "src/app.ts"]);
			assert.match(all.returned, /\[7 name\(s\) covered by a deny rule were omitted\.\]/);
			// The two lines pi prints of the name with a line break are names of nothing.
			assert.match(all.returned, /\[2 name\(s\) were omitted: no entry was found under them as printed/);
			const listed = await search("ls", loaded, project, {});
			assert.match(listed.raw, /^\.secrets\/$/m);
			assert.deepEqual(linesOf(listed.returned), ["certs/", "config/", "README.md", "src/"]);
			assert.match(listed.returned, /\[2 name\(s\) covered by a deny rule were omitted\.\]/);
			const inside = await search("ls", loaded, project, { path: "certs" });
			assert.deepEqual(linesOf(inside.returned), []);
		}
	});

	it("all come back for what no rule covers, as pi prints them: names that are no valid UTF-8, folders named with two dots, pi's own notices", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": rules });
		files(project, { "..archive/2024/notes.txt": "x\n", "src/app.ts": "x\n" });
		put(project, ["docs", latin1("r\xe9sum\xe9.txt")], "x\n");
		put(project, [latin1("donn\xe9es"), "a.txt"], "x\n");
		const loaded = await load(project, "default");
		for (const [tool, input] of [["find", { pattern: "*" }], ["find", { pattern: "*.txt" }], ["find", { pattern: "*", limit: 3 }], ["find", { pattern: "zzz-no-such-name" }], ["ls", {}], ["ls", { path: "docs" }], ["ls", { limit: 2 }], ["ls", { path: "src/.." }]] as const) {
			const found = await search(tool, loaded, project, input);
			assert.equal(found.returned, found.raw, `${tool} ${JSON.stringify(input)}`);
		}
		const all = await search("find", loaded, project, { pattern: "*" });
		assert.ok(linesOf(all.raw).length >= 9, all.raw);
	});

	it("are checked up to as many as pi's find returns of itself, in a time that grows with the names, and the ones after are said to be unchecked", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, Object.fromEntries(Array.from({ length: LIMITS.entriesJudged + 40 }, (_, index) => [`f/n${index}.txt`, ""])));
		files(project, { ".secrets/key.txt": "x\n" });
		const loaded = await load(project, "default");
		const few = await search("find", loaded, project, { pattern: "n?.txt", path: "f" });
		assert.equal(linesOf(few.returned).length, 10);
		// What pi returns when it is given no limit: every name is checked, and comes back.
		const whole = await search("find", loaded, project, { pattern: "n*.txt", path: "f" });
		assert.equal(linesOf(whole.raw).length, LIMITS.entriesJudged);
		assert.deepEqual(linesOf(whole.returned), linesOf(whole.raw));
		assert.ok(whole.ms < few.ms * 100 * 5 + 500, `${Math.round(few.ms)} ms for 10 names, ${Math.round(whole.ms)} ms for ${LIMITS.entriesJudged}`);
		// More than that: fd gives the names in no order, so which ones are checked is not known; none of a denied folder comes back either way.
		const more = await search("find", loaded, project, { pattern: "*", limit: 5000 });
		const total = linesOf(more.raw).length;
		assert.equal(total, LIMITS.entriesJudged + 43);
		const count = (notice: RegExp): number => Number(notice.exec(more.returned)?.[1] ?? 0);
		const [denied, unchecked] = [count(/\[(\d+) name\(s\) covered by a deny rule were omitted\.\]/), count(/\[(\d+) name\(s\) were omitted: this result holds more names than one result is checked against the deny rules for/)];
		assert.doesNotMatch(more.returned, /\.secrets|key\.txt/);
		assert.equal(unchecked, 43, more.returned.slice(-400));
		assert.equal(linesOf(more.returned).length + denied, LIMITS.entriesJudged);
	});
});

describe("a result of a search that cannot be checked", () => {
	it("is withheld: pi gives a result back as it is when the look at it fails", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
		files(project, { ".env": `${SECRET}\n` });
		const loaded = await load(project, "default");
		// A block that cannot be read stands for whatever makes the look at a result fail.
		const broken = {
			type: "text",
			get text(): string {
				throw new Error("no text");
			},
		};
		for (const toolName of ["grep", "find", "ls"]) {
			const event = { toolName, toolCallId: "search-1", input: {}, content: [broken, { type: "text", text: `.env:1: ${SECRET}` }] as Block[], details: { truncation: { content: `.env:1: ${SECRET}` } } as unknown, isError: false };
			// As pi's runner does: a handler that throws changes nothing of the result.
			let after: { content?: Block[]; details?: unknown; isError?: boolean } | undefined;
			try {
				after = (await (loaded.handlers.get("tool_result") as Handler)(event, loaded.ctx())) as typeof after;
			} catch {
				after = undefined;
			}
			const result = { content: after?.content ?? event.content.slice(1), details: after?.details ?? event.details, isError: after?.isError ?? event.isError };
			assert.doesNotMatch(JSON.stringify(result), /sk_live_CANARY/, toolName);
			assert.equal(result.isError, true, toolName);
			assert.match(text(result.content), /could not be checked against the deny rules \(no text\)/, toolName);
		}
	});

	it("keeps no line of a denied file beside the result either: what pi keeps of an output it cut", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
		// More than pi returns of one search, whichever file ripgrep reads first: pi keeps the part it returns in the details of the result too.
		files(project, {
			".env": Array.from({ length: 300 }, (_, index) => `STRIPE_KEY_${index}=sk_live_CANARY\n`).join(""),
			"src/big.txt": Array.from({ length: 600 }, (_, index) => `STRIPE_KEY is mentioned on line ${index} of a long file\n`).join(""),
		});
		const found = await grep(await load(project, "default"), project, { pattern: "STRIPE_KEY", limit: 5000 });
		assert.match(found.raw, /sk_live_CANARY/);
		assert.match(found.raw, /limit reached/);
		assert.doesNotMatch(found.returned, /sk_live_CANARY/);
		assert.doesNotMatch(JSON.stringify(found.details), /sk_live_CANARY/);
	});
});

describe("the lines pi's grep returns once one result holds more than is checked", () => {
	/**
	 * A denied file named over two lines, whose last line reads as a line of the free file `b`,
	 * and beside it what makes each look at a name cost: names pi prints otherwise than the
	 * folder holds them. `width` makes each line of the denied file longer.
	 */
	function spending(project: string, costly: (index: number) => Name[], count: number, lines: number, width = 0): void {
		put(project, ["b"], "CANARY free\n");
		put(project, [".secrets", "a\nb"], Array.from({ length: lines }, (_, index) => `CANARY secret ${index} sk_live_${index}${" x".repeat(width)}\n`).join(""));
		for (let index = 0; index < count; index++) put(project, costly(index), "nothing here\n");
	}
	const layouts: [string, (index: number) => Name[], number, Record<string, unknown>][] = [
		["2000 names with a backslash beside it, as many lines as pi returns of itself", (index) => [`pad\\${index}`], 2000, {}],
		["2000 names with a backslash beside it, a limit of 1000", (index) => [`pad\\${index}`], 2000, { limit: 1000 }],
		["1000 names with a line break beside it", (index) => [`pad\n${index}`], 1000, { limit: 1000 }],
		["1000 names with a backslash in the denied folder itself", (index) => [".secrets", `pad\\${index}`], 1000, { limit: 1000 }],
	];
	for (const [what, costly, count, extra] of layouts) {
		it(`do not come back for a file a deny rule covers, in any mode: ${what}`, async () => {
			const { project, agentDir } = place();
			files(agentDir, { "sepia/permissions.json": SHIPPED });
			spending(project, costly, count, 300);
			for (const mode of ["default", "plan", "acceptEdits", "bypass"]) {
				const found = await grep(await load(project, mode), project, { pattern: "CANARY", ...extra });
				assert.match(found.raw, /^b:\d+: CANARY secret \d+ sk_live_/m, "pi's grep itself finds the file, and prints the end of its name as a name of its own");
				assert.doesNotMatch(found.returned, /CANARY secret|sk_live_/, `${mode}: ${found.returned.split("\n").filter((line) => line.includes("sk_live_")).length} line(s) of the denied file come back`);
				// No piece of the name either.
				assert.ok(!found.returned.split("\n").includes(".secrets/a"), `${mode}: a piece of the name comes back`);
				// What is left out because nothing was told of it is said so, and pi's own notice of its limit stays.
				assert.match(found.returned, /\[\d+ line\(s\) were omitted: this result holds more files than one result is checked against the deny rules for/, mode);
				if (extra.limit === undefined) assert.match(found.returned, /\n\n\[100 matches limit reached\. Use limit=200 for more, or refine pattern\]/, mode);
			}
		});
	}

	it("do not stay beside the result either: what pi keeps of an output it cut is read in a second pass, once nothing more is told of a name", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		// More than pi returns of one search: 300 lines of some 200 characters.
		spending(project, (index) => [`pad\\${index}`], 2000, 300, 90);
		const found = await grep(await load(project, "default"), project, { pattern: "CANARY", limit: 1000 });
		const kept = (found.details as { truncation?: { content?: unknown } } | undefined)?.truncation?.content;
		assert.equal(typeof kept, "string", "pi cut the output, and keeps the part it returned beside the result");
		assert.match(found.raw, /sk_live_/);
		assert.doesNotMatch(found.returned, /sk_live_/);
		assert.doesNotMatch(kept as string, /sk_live_|CANARY secret/, "a line of the denied file stays in the details of the result");
		assert.ok(!(kept as string).split("\n").includes(".secrets/a"), "a piece of the name stays in the details of the result");
		assert.match(found.returned, /\n\n\[50\.0KB limit reached\]/, "pi's own notice of the cut stays");
	});

	it("do not come back when the folder that holds the file cannot be listed by the time its result is looked at", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, { ".secrets/a\nb": `${SECRET}\n`, b: "nothing here\n", "notes.txt": "STRIPE_KEY is documented here\n" });
		const loaded = await load(project, "default");
		const closed = path.join(project, ".secrets");
		try {
			const found = await search("grep", loaded, project, { pattern: "STRIPE_KEY" }, () => chmodSync(closed, 0o000));
			if (spawnSync("ls", [closed]).status === 0) return; // run as a user no mode stops
			assert.match(found.raw, /^b:1: STRIPE_KEY=sk_live_CANARY$/m, found.raw);
			assert.doesNotMatch(found.returned, /sk_live_CANARY/);
			assert.ok(!found.returned.split("\n").includes(".secrets/a"), "a piece of the name comes back");
		} finally {
			chmodSync(closed, 0o755);
		}
	});

	it("give no piece of the name of a file that is gone by the time its result is looked at: a line that ends no name comes back only with the line that ends its name", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, { ".secrets/a\nb": `${SECRET}\n`, "notes.txt": "STRIPE_KEY is documented here\n" });
		const found = await search("grep", await load(project, "default"), project, { pattern: "STRIPE_KEY" }, () => renameSync(path.join(project, ".secrets"), path.join(project, "elsewhere")));
		assert.match(found.raw, /^\.secrets\/a\nb:1: STRIPE_KEY=sk_live_CANARY$/m, found.raw);
		assert.deepEqual(linesOf(found.returned), ["notes.txt:1: STRIPE_KEY is documented here"]);
	});

	it("give no piece of a name pi prints alone when there are more files printed so than are listed", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, Object.fromEntries(Array.from({ length: LIMITS.filesPrintedByName + 1 }, (_, index) => [`..big/f${index}.txt`, ""])));
		// A name printed over two lines, and one over three.
		files(project, { "..big/.secrets/a\nb": `${SECRET}\n`, "..big/.secrets/p\nq\nr": `${SECRET}\n`, "src/app.ts": "// STRIPE_KEY is read from the environment\n" });
		const found = await grep(await load(project, "default"), project, { pattern: "STRIPE_KEY" });
		assert.match(found.raw, /^a\nb:1: STRIPE_KEY=sk_live_CANARY$/m, found.raw);
		assert.match(found.raw, /^p\nq\nr:1: STRIPE_KEY=sk_live_CANARY$/m, found.raw);
		assert.deepEqual(linesOf(found.returned), ["src/app.ts:1: // STRIPE_KEY is read from the environment"]);
		assert.match(found.returned, /\[5 line\(s\) were omitted: this result holds more files than one result is checked against the deny rules for/);
	});

	it("still come back for the files below a folder when there are more files printed alone than are listed, behind any run of lines of files of the folder searched itself", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, Object.fromEntries(Array.from({ length: LIMITS.filesPrintedByName + 1 }, (_, index) => [`..big/f${index}.txt`, ""])));
		const lines = (count: number, tag: string): string => Array.from({ length: count }, (_, index) => `NEEDLE ${tag} ${index}\n`).join("");
		// Files of the folder searched, whose names hold no slash: nothing is told of them, and their lines are many more than a name is read back over.
		files(project, { "README.md": lines(12, "readme"), "CHANGELOG.md": lines(11, "changelog"), "src/a.ts": lines(5, "a"), "src/deep/b.ts": lines(5, "b"), "docs/guide.md": lines(20, "guide") });
		const loaded = await load(project, "default");
		// ripgrep reads the files in no order: whichever the lines of the folder's own files stand before.
		for (let run = 0; run < 4; run++) {
			const found = await grep(loaded, project, { pattern: "NEEDLE" });
			const below = (text: string): string[] => linesOf(text).filter((line) => /^(?:src|docs)\//.test(line));
			assert.equal(below(found.raw).length, 30);
			assert.deepEqual(below(found.returned), below(found.raw), `the lines printed in the order ${[...new Set(linesOf(found.raw).map((line) => line.split(":")[0]))].join(", ")}`);
			assert.equal(linesOf(found.returned).length, 30, "the lines of the files of the folder itself are left out");
			assert.match(found.returned, /\[23 line\(s\) were omitted: this result holds more files than one result is checked against the deny rules for/);
			assert.doesNotMatch(found.returned, /could not be told/);
		}
	});
});

describe("the lines pi writes of its own under a result", () => {
	it("are told from the details pi gives with a result: each key pi sets when it cuts one, and nothing else", () => {
		for (const details of [{ matchLimitReached: 100 }, { resultLimitReached: 1000 }, { entryLimitReached: 500 }, { linesTruncated: true }, { truncation: { content: "" } }]) assert.equal(saysACut(details), true, JSON.stringify(details));
		for (const details of [undefined, null, {}, "truncation", { fullOutputPath: "/tmp/x" }, { truncation: undefined }]) assert.equal(saysACut(details), false, JSON.stringify(details));
		// The names of a list: the same last lines are pi's notice under a list it cut, and the end of a name under any other.
		const free = { standsFor: (name: string): Standing => (name === "a.txt" ? "free" : "nothing"), goesOn: () => false };
		const text = "a.txt\nzz\n\n[500 entries limit reached. Use limit=1000 for more]";
		assert.deepEqual(withoutDeniedNames(text, free, true), { text: "a.txt\n\n[500 entries limit reached. Use limit=1000 for more]", omitted: 0, unattributed: 1, unchecked: 0 });
		assert.deepEqual(withoutDeniedNames(text, free), { text: "a.txt", omitted: 0, unattributed: 3, unchecked: 0 });
	});

	it("are the ones pi says it wrote: a name whose last lines read as a notice is a name, under a list pi did not cut", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/zz*)"] }) });
		// The last name pi's ls prints: its two last lines are an empty one and one in brackets.
		files(project, { "a.txt": "x\n", "zz\n\n[PROD-EU-WEST limit reached]": "x\n" });
		const loaded = await load(project, "default");
		const listed = await search("ls", loaded, project, {});
		assert.equal(listed.raw, "a.txt\nzz\n\n[PROD-EU-WEST limit reached]");
		assert.doesNotMatch(listed.returned, /PROD-EU-WEST/, "the end of a denied name comes back as a notice of pi's");
		assert.deepEqual(linesOf(listed.returned), ["a.txt"]);
	});

	it("stay under a result that lost lines, for each way pi cuts one: a limit of matches, the size of the output, a line too long", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
		files(project, {
			".env": "NEEDLE=secret\n",
			"src/few.txt": Array.from({ length: 5 }, (_, index) => `NEEDLE few ${index}\n`).join(""),
			"src/wide.txt": `NEEDLE wide ${"w".repeat(600)}\n`,
			"big/many.txt": Array.from({ length: 900 }, (_, index) => `NEEDLE many ${index} ${"m".repeat(80)}\n`).join(""),
		});
		const loaded = await load(project, "default");
		// Each search is of the files that make pi cut it one way: ripgrep reads the files in no order.
		const cuts: [Record<string, unknown>, RegExp][] = [
			[{ pattern: "NEEDLE", glob: "{.env,few.txt}", limit: 2 }, /\n\n\[2 matches limit reached\. Use limit=4 for more, or refine pattern\]$/],
			[{ pattern: "NEEDLE", glob: "{.env,wide.txt}" }, /\n\n\[Some lines truncated to 500 chars\. Use read tool to see full lines\]$/],
			[{ pattern: "NEEDLE", limit: 5000 }, /\n\n\[50\.0KB limit reached. Some lines truncated to 500 chars\. Use read tool to see full lines\]$/],
		];
		for (const [input, notice] of cuts) {
			const found = await grep(loaded, project, input);
			assert.match(found.raw, notice, `pi's own notice: ${JSON.stringify(input)}: ${found.raw.slice(-200)}`);
			// The notice is the last thing of pi's own text, the one the extension adds comes after it.
			assert.match(found.returned.replace(/\n\[\d+ line\(s\) [^\n]*\]$/, ""), notice, `${JSON.stringify(input)}: ${found.returned.slice(-300)}`);
			assert.doesNotMatch(found.returned, /NEEDLE=secret/);
			assert.doesNotMatch(found.returned, /could not be told|more files than one result/, JSON.stringify(input));
		}
		// What pi says when it found no line is all of its text, and stays.
		const none = await grep(loaded, project, { pattern: "zzz-no-such-text" });
		assert.equal(none.raw, "No matches found");
		assert.equal(none.returned, none.raw);
	});

	it("are looked for under pi's own text, the first of a result: a text that follows it is read line by line to its end", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
		files(project, { ".env": "TOKEN=a\nTOKEN=b\n", "src/app.ts": "const x = 1;\n" });
		const loaded = await load(project, "default");
		const notice = "[100 matches limit reached. Use limit=200 for more, or refine pattern]";
		// A second text, as another extension may add one: its last lines are an empty one and a line in brackets, which is a line of the denied file.
		const content: Block[] = [{ type: "text", text: `src/app.ts:1: const x = 1;\n\n${notice}` }, { type: "text", text: `.env:1: TOKEN=a\n\n[.env:2: TOKEN=b]` }];
		const after = (await (loaded.handlers.get("tool_result") as Handler)({ toolName: "grep", toolCallId: "grep-1", input: { pattern: "x" }, content, details: { matchLimitReached: 100 }, isError: false }, loaded.ctx())) as { content: Block[] } | undefined;
		const returned = text(after?.content ?? content);
		assert.doesNotMatch(returned, /TOKEN/, returned);
		assert.ok(returned.startsWith(`src/app.ts:1: const x = 1;\n\n${notice}\n`), returned);
	});
});

describe("the time the extension takes over the result of a search, whatever rules a project writes", () => {
	/** As many rules as a rule file may hold, a megabyte, each written by `rule`. */
	const megabyte = (rule: (index: number) => string): string[] => {
		const rules: string[] = [];
		for (let size = 16, index = 0; ; index++) {
			const next = rule(index);
			if (size + next.length + 3 > (1 << 20) - 16) return rules;
			rules.push(next);
			size += next.length + 3;
		}
	};
	/** A tree as a JavaScript project has it: 1000 files a few folders down, and the rules a session starts with beside the project's own. */
	function monorepo(deny: string[]): string {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": SHIPPED });
		files(project, { ".pi/sepia/permissions.json": JSON.stringify({ deny }) });
		for (let folder = 0; folder < 50; folder++) {
			files(project, Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`node_modules/@scope/package-name-${folder}/dist/esm/internal/helpers/module-${index}.js`, `export const value${index} = "needle";\n`])));
		}
		return project;
	}
	/**
	 * The most the look at one result may hold pi here, in milliseconds. The work the rules are
	 * given takes a third of a second on a machine that does nothing else; the tests run beside
	 * others, where it was seen to take three times that. Without the bound on that work the
	 * same looks take from six seconds to minutes.
	 */
	const LONGEST_LOOK = 2500;
	/** The least time of a look, of three at most: another process of the machine makes one long. */
	async function look(loaded: Loaded, project: string, input: Record<string, unknown>, allowed: number): Promise<Searched> {
		let best = await search("find", loaded, project, input);
		for (let attempt = 1; attempt < 3 && best.ms > allowed; attempt++) {
			const next = await search("find", loaded, project, input);
			if (next.ms < best.ms) best = next;
		}
		return best;
	}

	const hostile: [string, (index: number) => string][] = [
		["rules as long as a rule may be, each a mark the matcher follows over the whole path", (index) => `read(${"**?".repeat(1360)}Z${index})`],
		["as many short rules as the file holds, each written from the project", (index) => `read(x${index})`],
		["as many short rules as the file holds, each for any folder", (index) => `read(**/x${index})`],
		["as many rules of a hundred characters as the file holds", (index) => `read(${"**?".repeat(32)}Z${index})`],
	];
	for (const [what, rule] of hostile) {
		it(`is the time of the work the rules are given, whatever the result holds, under a megabyte of rules of a project that is not trusted: ${what}`, async () => {
			const deny = megabyte(rule);
			const project = monorepo(deny);
			const loaded = await load(project, "default");
			assert.deepEqual(loaded.shown, [], "the rule file of the project is one the extension takes");
			// From the smallest result on: a look that grows with the result stops the test at the size it first takes too long.
			const few = await look(loaded, project, { pattern: "*.js", limit: 10 }, LONGEST_LOOK);
			assert.ok(few.ms < LONGEST_LOOK, `${Math.round(few.ms)} ms for a result of ${linesOf(few.raw).length} names under ${deny.length} rules of the project`);
			const some = await look(loaded, project, { pattern: "*.js", limit: 100 }, LONGEST_LOOK);
			assert.ok(some.ms < LONGEST_LOOK, `${Math.round(some.ms)} ms for a result of ${linesOf(some.raw).length} names under ${deny.length} rules of the project`);
			// All that pi returns of one search: seven times the names, and no more time than the work the rules are given takes.
			const allowed = 2 * Math.max(few.ms, some.ms) + 150;
			const all = await look(loaded, project, { pattern: "*.js", limit: 1000 }, Math.min(allowed, LONGEST_LOOK));
			const names = linesOf(all.raw).length;
			assert.ok(names > 600, `${names} names`);
			assert.ok(all.ms < LONGEST_LOOK, `${Math.round(all.ms)} ms for a result of ${names} names under ${deny.length} rules of the project`);
			assert.ok(all.ms <= allowed, `${Math.round(all.ms)} ms for a result of ${names} names, ${Math.round(some.ms)} ms for one of ${linesOf(some.raw).length} and ${Math.round(few.ms)} ms for one of ${linesOf(few.raw).length}: the look grows with the result`);
			// What the rules were not given is left out, and said to be: the rules are asked about a few dozen names at most.
			const unchecked = Number(/\[(\d+) name\(s\) were omitted: this result holds more names than one result is checked against the deny rules for/.exec(all.returned)?.[1] ?? 0);
			assert.ok(unchecked > names - 100, `${unchecked} of ${names} names are said to be unchecked`);
			assert.equal(linesOf(all.returned).length, names - unchecked);
			assert.doesNotMatch(all.returned, /covered by a deny rule/);
		});
	}

	it("loses no name of a result under the rules people write: all that pi returns of one search, a hundred rules of a project beside the ones a session starts with", async () => {
		const project = monorepo(Array.from({ length: 100 }, (_, index) => `read(**/private-${index}/**)`));
		const loaded = await load(project, "default");
		const found = await search("find", loaded, project, { pattern: "*.js", limit: 1000 });
		assert.ok(linesOf(found.raw).length > 600, found.raw.slice(0, 200));
		assert.equal(found.returned, found.raw);
		const lines = await search("grep", loaded, project, { pattern: "needle", limit: 1000 });
		assert.ok(linesOf(lines.raw).length > 400, lines.raw.slice(0, 200));
		assert.equal(lines.returned, lines.raw);
	});
});

describe("a search of one file", () => {
	it("gives back every line of it: pi prints the name of the file alone, and the file is the one that was allowed", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/.secrets/**)", "read(**/.env)"] }) });
		files(project, { "docs/big.txt": Array.from({ length: 60 }, (_, index) => `needle ${index}`).join("\n"), "..archive/big.txt": "needle elsewhere\n", "..archive/.secrets/big.txt": "needle hidden\n" });
		const loaded = await load(project, "default");
		for (const input of [{ pattern: "needle", path: "docs/big.txt" }, { pattern: "needle 1", path: "docs/big.txt", context: 1 }, { pattern: "needle", path: path.join(project, "docs/big.txt") }]) {
			const found = await grep(loaded, project, input);
			assert.equal(found.returned, found.raw, JSON.stringify(input));
			// More lines than a name may have line breaks: the tenth and the ones after it came back as "omitted".
			assert.ok(found.raw.split("\n").filter((line) => line.includes("needle")).length >= 12, found.raw.slice(0, 200));
		}
	});
});

describe("the reader of a grep result, given what each name stands for", () => {
	/** Names that stand for what the table says, and for nothing otherwise; `starts` are the texts a name goes on from over a line break, `may` the ones of which that is not told. */
	const names = (table: Record<string, Standing>, starts: string[] = [], may: string[] = []) => {
		const asked: string[] = [];
		return { asked, standsFor: (name: string): Standing => (asked.push(name), table[name] ?? "nothing"), goesOn: (start: string): boolean | "unknown" => (may.includes(start) ? "unknown" : starts.includes(start)) };
	};
	const NOTICE = "[100 matches limit reached. Use limit=200 for more, or refine pattern]";

	it("keeps a line that ends a name of a free entry, leaves out one of a denied entry, and counts apart the one that ends no name of an entry", () => {
		const lines = ["here.txt:1: needle", ".env:1: TOKEN", "gone.txt:1: needle", "here.txt-2- next"];
		const table: Record<string, Standing> = { "here.txt": "free", ".env": "denied" };
		assert.deepEqual(withoutDeniedLines(lines.join("\n"), names(table)), { text: "here.txt:1: needle\nhere.txt-2- next", omitted: 1, unattributed: 1, unchecked: 0 });
		// The notice pi wrote under a result it cut stays, as pi wrote it.
		assert.deepEqual(withoutDeniedLines([...lines, "", NOTICE].join("\n"), names(table), true), { text: `here.txt:1: needle\nhere.txt-2- next\n\n${NOTICE}`, omitted: 1, unattributed: 1, unchecked: 0 });
	});

	it("takes for pi's own the lines pi says it wrote, and no other: the last lines of a result pi did not cut are pieces of a name, and so is a line no entry is found for", () => {
		const table: Record<string, Standing> = { "here.txt": "free" };
		// The same lines under a result pi did not cut: an empty line and one in brackets are the end of a name that never ended.
		assert.deepEqual(withoutDeniedLines(["here.txt:1: needle", "", NOTICE].join("\n"), names(table)), { text: "here.txt:1: needle", omitted: 0, unattributed: 2, unchecked: 0 });
		// A notice is the last line, after an empty one: no line above it is read as one.
		assert.deepEqual(withoutDeniedLines(["", NOTICE, "here.txt:1: needle", "", NOTICE].join("\n"), names(table), true), { text: `here.txt:1: needle\n\n${NOTICE}`, omitted: 0, unattributed: 2, unchecked: 0 });
		assert.deepEqual(withoutDeniedLines(["here.txt:1: needle", NOTICE].join("\n"), names(table), true), { text: "here.txt:1: needle", omitted: 0, unattributed: 1, unchecked: 0 });
		// A line that ends no name and goes on to none, between two lines of a file: it comes back with neither.
		assert.deepEqual(withoutDeniedLines(["here.txt:1: needle", ".secrets/a", "here.txt:2: needle"].join("\n"), names(table)), { text: "here.txt:1: needle\nhere.txt:2: needle", omitted: 0, unattributed: 1, unchecked: 0 });
		// What pi says when it found nothing is the whole of its text.
		const blind = { standsFor: (): Standing => "unknown", goesOn: (): "unknown" => "unknown" };
		assert.deepEqual(withoutDeniedLines("No matches found", blind), { text: "No matches found", omitted: 0, unattributed: 0, unchecked: 0 });
		assert.deepEqual(withoutDeniedLines("No matches found\nmore", blind), { text: "", omitted: 0, unattributed: 0, unchecked: 2 });
	});

	it("follows a start of which it is not told whether it goes on, and says apart what it then leaves out: nothing was told of it", () => {
		const table: Record<string, Standing> = { "b.txt": "free", "c.txt": "free", "piece\nc.txt": "nothing" };
		// The line that ends a name is asked about behind the start, though the name alone is a free entry's.
		const behind = names({ ...table, "piece\nb.txt": "unknown" }, [], ["piece"]);
		assert.deepEqual(withoutDeniedLines("piece\nb.txt:1: SECRET", behind), { text: "", omitted: 0, unattributed: 0, unchecked: 2 });
		assert.deepEqual(behind.asked, ["b.txt", "piece\nb.txt"]);
		assert.deepEqual(withoutDeniedLines("piece\nb.txt:1: SECRET", names({ ...table, "piece\nb.txt": "denied" }, [], ["piece"])), { text: "", omitted: 2, unattributed: 0, unchecked: 0 });
		// A start no line ends a name behind: left out as one nothing was told of, where one that does go on is of a name that is not there.
		assert.deepEqual(withoutDeniedLines("piece\nc.txt:1: two\npiece", names(table, [], ["piece"])), { text: "c.txt:1: two", omitted: 0, unattributed: 0, unchecked: 2 });
		assert.deepEqual(withoutDeniedLines("piece\nc.txt:1: two\npiece", names(table, ["piece"])), { text: "c.txt:1: two", omitted: 0, unattributed: 2, unchecked: 0 });
		// A line that ends the name of no entry, behind a start nothing is told of or itself such a start.
		assert.deepEqual(withoutDeniedLines("piece\ngone.txt:1: x", names(table, [], ["piece"])), { text: "", omitted: 0, unattributed: 0, unchecked: 2 });
		assert.deepEqual(withoutDeniedLines("gone.txt:1: x", names(table, [], ["gone.txt:1: x"])), { text: "", omitted: 0, unattributed: 0, unchecked: 1 });
		assert.deepEqual(withoutDeniedLines("gone.txt:1: x", names(table)), { text: "", omitted: 0, unattributed: 1, unchecked: 0 });
		// Once nothing is told of any name, no line comes back, and the notice pi wrote does.
		const blind = { standsFor: (): Standing => "unknown", goesOn: (): "unknown" => "unknown" };
		const many = Array.from({ length: 40 }, (_, index) => (index % 2 === 0 ? ".secrets/a" : `b:${index}: SECRET`));
		assert.deepEqual(withoutDeniedLines([...many, "", NOTICE].join("\n"), blind, true), { text: `\n\n${NOTICE}`, omitted: 0, unattributed: 0, unchecked: 40 });
	});

	it("keeps a line that names a file that is there, however many lines before it named none", () => {
		const text = [...Array.from({ length: 30 }, (_, index) => `gone-${index}.txt:1: needle`), "here.txt:1: needle", "here.txt:2: needle"].join("\n");
		const read = withoutDeniedLines(text, names({ "here.txt": "free" }));
		assert.deepEqual(read, { text: "here.txt:1: needle\nhere.txt:2: needle", omitted: 0, unattributed: 30, unchecked: 0 });
	});

	it("leaves out a line when one of the names it may end is a denied entry, whatever the others are, and says apart a line that ends a name of which nothing is told", () => {
		const table: Record<string, Standing> = { a: "free", "a:1: b/.env": "denied", "c:1: d": "unknown", c: "free" };
		assert.deepEqual(withoutDeniedLines("a:1: b/.env:2: TOKEN", names(table)), { text: "", omitted: 1, unattributed: 0, unchecked: 0 });
		assert.deepEqual(withoutDeniedLines("c:1: d:2: text", names(table)), { text: "", omitted: 0, unattributed: 0, unchecked: 1 });
		assert.deepEqual(withoutDeniedLines("c:1: e:2: text", names(table)), { text: "c:1: e:2: text", omitted: 0, unattributed: 0, unchecked: 0 });
	});

	it("leaves out a line that ends more names of entries than it reads, and asks no further", () => {
		const everywhere = { asked: [] as string[], standsFor: (name: string): Standing => (everywhere.asked.push(name), "free" as const), goesOn: () => false };
		const line = (ends: number): string => `f${":1: x".repeat(ends)}`;
		assert.deepEqual(withoutDeniedLines(line(MOST_NAMES_OF_A_LINE), everywhere), { text: line(MOST_NAMES_OF_A_LINE), omitted: 0, unattributed: 0, unchecked: 0 });
		everywhere.asked.length = 0;
		assert.deepEqual(withoutDeniedLines(line(100), everywhere), { text: "", omitted: 0, unattributed: 1, unchecked: 0 });
		assert.equal(everywhere.asked.length, MOST_NAMES_OF_A_LINE + 1);
	});

	it("reads a name over a line break only where the name of an entry goes on, and gives the pieces of a name the way of the line that ends it", () => {
		// `a` then `b.txt` is a free file, `x` then `y.pem` a denied one; `z` goes on and never ends.
		const table: Record<string, Standing> = { "a\nb.txt": "free", "x\ny.pem": "denied", "b.txt": "nothing", "c.txt": "free" };
		const checks = names(table, ["a", "x", "z"]);
		const read = withoutDeniedLines(["a", "b.txt:1: one", "x", "y.pem:1: KEY", "z", "c.txt:1: two", "z", "", "[50.0KB limit reached]"].join("\n"), checks, true);
		assert.deepEqual(read, { text: "a\nb.txt:1: one\nc.txt:1: two\n\n[50.0KB limit reached]", omitted: 2, unattributed: 2, unchecked: 0 });
		// A line is read alone where nothing goes on: a name is made of the lines before it only behind a start that goes on.
		assert.deepEqual(checks.asked, ["b.txt", "a\nb.txt", "y.pem", "x\ny.pem", "c.txt", "z\nc.txt"]);
	});

	it("reads a name back over as many line breaks as it reads, and one with more names nothing", () => {
		const pieces = (count: number): string[] => Array.from({ length: count }, (_, index) => `p${index}`);
		for (const [breaks, kept] of [[MOST_BREAKS, true], [MOST_BREAKS + 1, false]] as const) {
			const lines = [...pieces(breaks), "end.txt:1: text"];
			const starts = lines.map((_, index) => lines.slice(0, index + 1).join("\n"));
			// The last line also ends the name of another entry, which no rule covers: it is that entry's only where the whole name is read.
			const read = withoutDeniedLines(lines.join("\n"), names({ [[...pieces(breaks), "end.txt"].join("\n")]: "denied", "end.txt": "free" }, starts));
			assert.deepEqual(read, kept ? { text: "", omitted: breaks + 1, unattributed: 0, unchecked: 0 } : { text: "", omitted: 0, unattributed: breaks + 1, unchecked: 0 }, `${breaks} line breaks`);
		}
		// Past the longest name there is, a line is read alone again.
		const far = [...pieces(MOST_BREAKS + 1), "x".repeat(5000), "end.txt:1: text"];
		const read = withoutDeniedLines(far.join("\n"), names({ "end.txt": "free" }, far.slice(0, MOST_BREAKS + 1).map((_, index) => far.slice(0, index + 1).join("\n"))));
		assert.deepEqual(read, { text: "end.txt:1: text", omitted: 0, unattributed: MOST_BREAKS + 2, unchecked: 0 });
	});

	it("asks once about each place a line may end a name, however many lines came before", () => {
		const lines = (count: number): string => Array.from({ length: count }, (_, index) => `f${index}.txt:1: needle:2: more`).join("\n");
		for (const count of [100, 1000]) {
			const checks = names({});
			withoutDeniedLines(lines(count), checks);
			assert.equal(checks.asked.length, count * 2, `${count} lines`);
		}
	});
});

describe("what pi's grep says when ripgrep fails", () => {
	const hostileNames: [string, string, Record<string, unknown>][] = [
		["the first words of an error about a pattern", "a\nrg: regex parse error:\nb", { pattern: "needle" }],
		["those words, then lines written as ripgrep writes a pattern", "a\nrg: regex parse error:\n    b", { pattern: "needle" }],
		["the first words of an error about the glob of the call", "a\nrg: error parsing glob '*.ts'", { pattern: "needle", glob: "*.ts" }],
		["a last line that starts as ripgrep ends an error", "a\nerror: b", { pattern: "needle" }],
	];
	for (const [what, name, input] of hostileNames) {
		it(`does not quote a file through a folder whose name holds ${what}`, async () => {
			const { project, agentDir } = place();
			files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
			files(project, { ".env": "DB_PASSWORD=hunter2[CANARY-7f3a91\n{CANARY-open\n", "src/app.ts": "const needle = 1;\n" });
			// The folder holds an ignore file that is a link to the denied file, and one entry ripgrep cannot read.
			mkdirSync(path.join(project, name, "closed"), { recursive: true });
			symlinkSync(path.join(project, ".env"), path.join(project, name, ".ignore"));
			chmodSync(path.join(project, name, "closed"), 0o000);
			try {
				if (spawnSync("ls", [path.join(project, name, "closed")]).status === 0) return;
				const loaded = await load(project, "default");
				const found = await grep(loaded, project, input);
				assert.ok(found.isError, "ripgrep ends with an error");
				assert.match(found.raw, /CANARY/, `ripgrep quotes the lines of the ignore file: ${found.raw.slice(0, 300)}`);
				assert.doesNotMatch(found.returned, /CANARY|hunter2/);
			} finally {
				chmodSync(path.join(project, name, "closed"), 0o755);
			}
		});
	}

	it("does not quote the files ripgrep read for its own configuration: a link to a denied file in the place of an ignore file", async () => {
		const { root, project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
		// ripgrep quotes a line of an ignore file that is no pattern it can read: a range that runs backwards, a group left open.
		files(project, { ".env": "DB_PASSWORD=hunter2[CANARY-7f3a91\nAPI_TOKEN=x\n", "docs/readme.md": "nothing here\n", "src/app.ts": "const needle = 1;\n" });
		files(root, { "home-creds.json": '{\n  "token": "{CANARY-outside"\n}\n' });
		symlinkSync("../.env", path.join(project, "docs/.ignore"));
		mkdirSync(path.join(project, "web"));
		symlinkSync(path.join(root, "home-creds.json"), path.join(project, "web/.gitignore"));
		// An entry ripgrep cannot read makes it end with an error, which pi returns whole.
		mkdirSync(path.join(project, "cache"));
		chmodSync(path.join(project, "cache"), 0o000);
		try {
			if (spawnSync("ls", [path.join(project, "cache")]).status === 0) return; // run as a user no mode stops
			const loaded = await load(project, "default");
			const found = await grep(loaded, project, { pattern: "needle" });
			assert.ok(found.isError, "ripgrep ends with an error");
			assert.match(found.raw, /CANARY/, `ripgrep quotes the lines it could not read as patterns: ${found.raw}`);
			assert.doesNotMatch(found.returned, /CANARY|hunter2/);
			// What says why the search failed stays.
			assert.match(found.returned, /cache.*Permission denied/);
		} finally {
			chmodSync(path.join(project, "cache"), 0o755);
		}
	});

	it("reads each line of ripgrep's error alone: the words that quote a file make a line go, wherever it stands and whatever stands above it", () => {
		const quoted = "rg: ./docs/.ignore: line 1: error parsing glob 'SECRET[9-1': invalid range";
		// Kept: what names a path, the report on the pattern of the call, the report on its glob as the first line.
		for (const text of ["rg: ./cache: Permission denied (os error 13)", "rg: regex parse error:\n    (?:needle()\n    ^\nerror: unclosed group", "rg: error parsing glob '[': unclosed character class; missing ']'"]) {
			assert.deepEqual(grepErrorWithoutContent(text, "["), { text, omitted: 0 }, text);
		}
		// Left out: a quoted line, under the first words of any other error, and behind words made to look like the call's own glob.
		assert.deepEqual(grepErrorWithoutContent(`rg: ./a\nrg: regex parse error:\n${quoted}\nerror: x`, undefined), { text: "rg: ./a\nrg: regex parse error:\nerror: x", omitted: 1 });
		assert.deepEqual(grepErrorWithoutContent(`rg: ./a\nrg: error parsing glob '*.ts'/.ignore: line 1: error parsing glob 'SECRET': invalid`, "*.ts"), { text: "rg: ./a", omitted: 1 });
		assert.deepEqual(grepErrorWithoutContent("rg: error parsing glob '*.ts'/.ignore: line 1: error parsing glob 'SECRET': invalid", "*.ts"), { text: "", omitted: 1 });
		assert.deepEqual(grepErrorWithoutContent(`rg: ./x: Permission denied (os error 13)\nrg: error parsing glob '*.ts': oops`, "*.ts"), { text: "rg: ./x: Permission denied (os error 13)", omitted: 1 });
	});

	it("still says what is wrong with the call itself: a pattern or a glob ripgrep cannot read", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "sepia/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
		files(project, { "src/app.ts": "const needle = 1;\n" });
		const loaded = await load(project, "default");
		const pattern = await grep(loaded, project, { pattern: "needle(" });
		assert.ok(pattern.isError);
		assert.match(pattern.returned, /regex parse error/);
		assert.equal(pattern.returned, pattern.raw);
		const glob = await grep(loaded, project, { pattern: "needle", glob: "[" });
		assert.ok(glob.isError);
		assert.match(glob.returned, /error parsing glob/);
	});
});
