/**
 * What pi's own grep tool gives back once the extension has looked at it: a search over a
 * directory is let through on the directory, and returns lines of the files inside. The
 * lines of a file a deny rule covers must not come back, whatever name pi prints for it.
 * The tool run here is pi's, and the filter the real extension's: nothing is written by hand.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, renameSync, symlinkSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { createGrepToolDefinition } from "@earendil-works/pi-coding-agent";
import { grepErrorWithoutContent, withoutDeniedLines } from "../extensions/permissions/grep-filter.ts";
import { files, type Handler, type Loaded, load, place } from "./loaded-permissions.ts";

interface Block {
	type: string;
	text?: string;
}

const text = (blocks: readonly Block[]): string => blocks.map((block) => block.text ?? "").join("\n");

/** pi's grep in the project, then the extension's look at its result, as pi does after a call: what the model gets. */
async function grep(loaded: Loaded, project: string, input: Record<string, unknown>): Promise<{ returned: string; raw: string; isError: boolean }> {
	const tool = createGrepToolDefinition(project) as unknown as { execute(id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: unknown, ctx: unknown): Promise<{ content: Block[]; details?: unknown }> };
	let content: Block[];
	let details: unknown;
	let isError = false;
	try {
		({ content, details } = await tool.execute("grep-1", input, AbortSignal.timeout(20_000), undefined, { cwd: project, model: undefined }));
	} catch (error) {
		isError = true;
		content = [{ type: "text", text: error instanceof Error ? error.message : String(error) }];
	}
	const after = (await (loaded.handlers.get("tool_result") as Handler)({ toolName: "grep", toolCallId: "grep-1", input, content, details, isError }, loaded.ctx())) as { content?: Block[] } | undefined;
	return { returned: text(after?.content ?? content), raw: text(content), isError };
}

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
		files(project, { "api/.secrets/odd\nname/token.txt": `${SECRET}\n`, "notes.txt": "STRIPE_KEY is documented here\n" });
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

describe("the filter of a search, on lines that name nothing that is there", () => {
	it("takes a time that grows with the lines, not with their square, and holds no more of them than a name may have line breaks", () => {
		const lines = (count: number): string => Array.from({ length: count }, (_, index) => `gone-${index}.txt:1: needle`).join("\n");
		const checks = { isDenied: () => false, exists: () => false };
		const time = (count: number): number => {
			const started = performance.now();
			withoutDeniedLines(lines(count), checks);
			return performance.now() - started;
		};
		time(200);
		const small = time(2000);
		const large = time(20000);
		assert.ok(large < 2000, `${Math.round(large)} ms for 20000 lines`);
		assert.ok(large < small * 60 + 200, `${Math.round(small)} ms for 2000 lines, ${Math.round(large)} ms for 20000`);
	});

	it("keeps a line that names a file that is there, however many lines before it named none", () => {
		const text = [...Array.from({ length: 30 }, (_, index) => `gone-${index}.txt:1: needle`), "here.txt:1: needle", "here.txt:2: needle"].join("\n");
		const kept = withoutDeniedLines(text, { isDenied: () => false, exists: (file) => file === "here.txt" });
		assert.deepEqual(kept.text.split("\n").slice(-2), ["here.txt:1: needle", "here.txt:2: needle"]);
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
