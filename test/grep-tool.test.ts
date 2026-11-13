/**
 * What pi's own search tools give back once the extension has looked at it: a search over a
 * directory is let through on the directory, and returns lines and names of the files inside.
 * The lines of a file a deny rule covers, and the names a rule covers, must not come back,
 * whatever name pi prints for them; the lines and the names of every other file must.
 * The tools run here are pi's, and the filter the real extension's: nothing is written by hand.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { createFindToolDefinition, createGrepToolDefinition, createLsToolDefinition } from "@earendil-works/pi-coding-agent";
import { grepErrorWithoutContent, LIMITS, type Limits, MOST_BREAKS, MOST_NAMES_OF_A_LINE, namesAsPrinted, type Standing, withoutDeniedLines } from "../extensions/permissions/grep-filter.ts";
import { files, type Handler, type Loaded, load, place } from "./loaded-permissions.ts";

// Every project of these tests is made under a folder of this file's own.
process.env.TMPDIR = mkdtempSync(path.join(os.tmpdir(), "pi-claw-search-tests-"));

interface Block {
	type: string;
	text?: string;
}

const text = (blocks: readonly Block[]): string => blocks.map((block) => block.text ?? "").join("\n");

type Tool = { execute(id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: unknown, ctx: unknown): Promise<{ content: Block[]; details?: unknown }> };
const TOOLS = { grep: createGrepToolDefinition, find: createFindToolDefinition, ls: createLsToolDefinition };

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

/** One of pi's search tools in the project, then the extension's look at its result, as pi does after a call. */
async function search(name: keyof typeof TOOLS, loaded: Loaded, project: string, input: Record<string, unknown>): Promise<Searched> {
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
	const started = performance.now();
	const after = (await (loaded.handlers.get("tool_result") as Handler)({ toolName: name, toolCallId: `${name}-1`, input, content, details, isError }, loaded.ctx())) as { content?: Block[]; details?: unknown } | undefined;
	return { returned: text(after?.content ?? content), raw: text(content), isError, ms: performance.now() - started, details: after?.details ?? details };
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
/** The lines of a result but the notices, pi's and the extension's. */
const linesOf = (result: string): string[] => result.split("\n").filter((line) => line !== "" && !/^\[.*\]$/.test(line));

const SECRET = "STRIPE_KEY=sk_live_CANARY";

describe("the lines pi's grep returns for a file a deny rule covers", () => {
	const rules = JSON.stringify({ deny: ["read(**/.secrets/**)", "read(**/.env)"] });

	it("do not come back: the file by its path from the folder searched", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "claw/permissions.json": rules });
		files(project, { "services/api/.secrets/token.txt": `${SECRET}\n`, "services/api/main.py": "print('STRIPE_KEY is read')\n", "config/.env": `${SECRET}\n` });
		const loaded = await load(project, "default");
		const found = await grep(loaded, project, { pattern: "STRIPE_KEY" });
		assert.match(found.raw, /sk_live_CANARY/, "pi's grep itself finds the file: the filter is what keeps it back");
		assert.doesNotMatch(found.returned, /sk_live_CANARY/);
		assert.match(found.returned, /main\.py/);
	});

	it("do not come back when pi prints the name alone: a folder whose name starts with two dots", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "claw/permissions.json": rules });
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
		files(agentDir, { "claw/permissions.json": rules });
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
		files(agentDir, { "claw/permissions.json": rules });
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
			files(agentDir, { "claw/permissions.json": rules });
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

	it("do not come back when the name holds a line break and its first line names another entry", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "claw/permissions.json": rules });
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
		files(agentDir, { "claw/permissions.json": rules });
		files(project, { "..services/.secrets/a\nb": `${SECRET}\n`, b: "nothing here\n", "notes.txt": "STRIPE_KEY is documented here\n" });
		const found = await grep(await load(project, "default"), project, { pattern: "STRIPE_KEY" });
		assert.match(found.raw, /^a\nb:1: STRIPE_KEY=sk_live_CANARY$/m, found.raw);
		assert.doesNotMatch(found.returned, /sk_live_CANARY/);
		// No piece of the name either.
		assert.deepEqual(linesOf(found.returned), ["notes.txt:1: STRIPE_KEY is documented here"]);
	});

	it("do not come back when the name holds a backslash, which pi prints as a slash", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "claw/permissions.json": JSON.stringify({ deny: ["read(**/id_rsa*)", "read(**/.env.*)"] }) });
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
		const denied = (file: string): boolean => file.includes("/.secrets/");
		const printed = ["token-a.txt", "token-z.txt", "src/app.ts"];
		const past = namesAsPrinted("grep", project, denied, { ...LIMITS, filesPrintedByName: 20 });
		assert.deepEqual(printed.map((name) => past.standsFor(name)), ["unknown", "unknown", "free"]);
		// Within the bound a name alone is every file of that name, the denied one among them.
		const within = namesAsPrinted("grep", project, denied);
		assert.deepEqual(printed.map((name) => within.standsFor(name)), ["denied", "denied", "free"]);
	});
});

describe("the work over one result", () => {
	it("gives an entry to the rules once, however many lines pi prints of it", () => {
		const { project } = place();
		files(project, { "src/app.ts": "x\n", "..old/app.ts": "x\n" });
		for (const tool of ["grep", "find", "ls"] as const) {
			const read: string[] = [];
			const names = namesAsPrinted(tool, project, (file) => (read.push(file), false));
			for (let line = 0; line < 50; line++) assert.equal(names.standsFor(tool === "ls" ? "src" : "src/app.ts"), "free");
			assert.deepEqual(read, [path.join(project, tool === "ls" ? "src" : "src/app.ts")], tool);
		}
	});

	it("stops at each of its bounds, and tells nothing of a name past one: the entries listed, the folders looked into, the entries and the characters given to the rules", () => {
		const { project } = place();
		const flat = Array.from({ length: 30 }, (_, index) => `d/f${index + 10}.txt`);
		const deep = "deep/a/b/c/d/e/f/g/h.txt";
		files(project, { ...Object.fromEntries(flat.map((name) => [name, ""])), [deep]: "" });
		const standings = (limits: Partial<Limits>, names: string[]): Standing[] => {
			const read = namesAsPrinted("find", project, () => false, { ...LIMITS, ...limits });
			return names.map((name) => read.standsFor(name));
		};
		const first = (count: number): Standing[] => flat.map((_, index) => (index < count ? "free" : "unknown"));
		assert.deepEqual(standings({}, [...flat, deep]), [...first(30), "free"]);
		assert.deepEqual(standings({ entriesJudged: 10 }, flat), first(10));
		assert.deepEqual(standings({ charactersJudged: 5 * path.join(project, flat[0]).length }, flat), first(5));
		// The folder searched holds two entries and `d` thirty: listing `d` is past twenty, the folders on the way to the deep file are not.
		assert.deepEqual(standings({ entriesListed: 20 }, flat), first(0));
		assert.deepEqual(standings({ entriesListed: 20 }, [deep]), ["free"]);
		// The deep file lies nine folders down, a file of `d` two.
		assert.deepEqual(standings({ foldersLookedInto: 5 }, [deep]), ["unknown"]);
		assert.deepEqual(standings({ foldersLookedInto: 5 }, [flat[0]]), ["free"]);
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
			files(agentDir, { "claw/permissions.json": SHIPPED });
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
		files(agentDir, { "claw/permissions.json": SHIPPED });
		// A log of compiler messages: each line names nine places.
		files(project, { "build/errors.log": Array.from({ length: 30 }, (_, index) => `NEEDLE ${index}${" src/a.ts:12: unused".repeat(9)}\n`).join(""), ".env": "NEEDLE=secret\n" });
		const found = await grep(await load(project, "default"), project, { pattern: "NEEDLE" });
		assert.equal(linesOf(found.raw).length, 31);
		assert.deepEqual(linesOf(found.returned), linesOf(found.raw).filter((line) => line.startsWith("build/")));
		assert.match(found.returned, /\[1 line\(s\) from files covered by a deny rule were omitted\.\]/);
	});

	it("all come back under the names pi prints: a backslash printed as a slash, a line break, beside files of the same names", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "claw/permissions.json": SHIPPED });
		files(project, { "docs/a\\b.txt": needles(2, "backslash"), "docs/a/b.txt": needles(2, "slash"), "docs/c\nd.txt": needles(2, "break"), "d.txt": needles(2, "tail") });
		const found = await grep(await load(project, "default"), project, { pattern: "NEEDLE" });
		assert.equal(found.raw.split("\n").filter((line) => line.includes("NEEDLE")).length, 8);
		assert.equal(found.returned, found.raw);
	});

	it("are said to be left out for what is true: a line whose file cannot be told is not called a denied file's", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "claw/permissions.json": SHIPPED });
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
		files(agentDir, { "claw/permissions.json": SHIPPED });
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
		files(agentDir, { "claw/permissions.json": rules });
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
		files(agentDir, { "claw/permissions.json": rules });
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
		files(agentDir, { "claw/permissions.json": SHIPPED });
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
		files(agentDir, { "claw/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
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
		files(agentDir, { "claw/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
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

describe("a search of one file", () => {
	it("gives back every line of it: pi prints the name of the file alone, and the file is the one that was allowed", async () => {
		const { project, agentDir } = place();
		files(agentDir, { "claw/permissions.json": JSON.stringify({ deny: ["read(**/.secrets/**)", "read(**/.env)"] }) });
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
	/** Names that stand for what the table says, and for nothing otherwise; `starts` are the texts a name goes on from over a line break. */
	const names = (table: Record<string, Standing>, starts: string[] = []) => {
		const asked: string[] = [];
		return { asked, standsFor: (name: string): Standing => (asked.push(name), table[name] ?? "nothing"), goesOn: (start: string): boolean => starts.includes(start) };
	};

	it("keeps a line that ends a name of a free entry, leaves out one of a denied entry, and counts apart the one that ends no name of an entry", () => {
		const read = withoutDeniedLines(["here.txt:1: needle", ".env:1: TOKEN", "gone.txt:1: needle", "here.txt-2- next", "[100 matches limit reached]"].join("\n"), names({ "here.txt": "free", ".env": "denied" }));
		assert.deepEqual(read, { text: "here.txt:1: needle\nhere.txt-2- next\n[100 matches limit reached]", omitted: 1, unattributed: 1, unchecked: 0 });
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
		const read = withoutDeniedLines(["a", "b.txt:1: one", "x", "y.pem:1: KEY", "z", "c.txt:1: two", "z", "", "[50.0KB limit reached]"].join("\n"), checks);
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
			files(agentDir, { "claw/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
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
		files(agentDir, { "claw/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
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
		files(agentDir, { "claw/permissions.json": JSON.stringify({ deny: ["read(**/.env)"] }) });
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
