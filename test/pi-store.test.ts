/**
 * The launcher of a store (`bin/pi-store`): it hands pi's extension loader the transforms the
 * store carries, then runs `bin/pi`. Held on a package made for each case, whose pi is a loader
 * that takes jiti as pi's bundle does (`require("jiti").createJiti(import.meta.url, …)`) and imports
 * one extension with it, the real jiti linked in; the table is made from what that loader asks for
 * (`transformTable` of scripts/payload.mjs), as the build of a store makes it.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { CARRIED, TRANSFORMS, transformTable, writeTransforms } from "../scripts/payload.mjs";
import { REPO_ROOT } from "./pi-under-test.ts";

const JITI = path.dirname(path.dirname(realpathSync(createRequire(path.join(REPO_ROOT, "node_modules", "@earendil-works", "pi-coding-agent", "package.json")).resolve("jiti"))));

/** A loader as pi's bundle has it: jiti from pi's package, an extension imported by it, and what the factory returns. */
const LOADER = `import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
const require2 = createRequire(import.meta.url);
const args = process.argv.slice(2);
const options = { moduleCache: false, tryNative: false };
if (args[1] === "own-transform") options.transform = () => ({ code: 'module.exports = () => "own"' });
const jiti = require2("jiti").createJiti(import.meta.url, options);
if (args.includes("--mode")) {
	// A pi over RPC, as the build of a store starts it: the extensions of the package -e names, then get_commands.
	const pkg = args[args.indexOf("-e") + 1];
	const names = [];
	for (const entry of JSON.parse(readFileSync(path.join(pkg, "package.json"), "utf8")).pi.extensions) names.push((await jiti.import(path.resolve(pkg, entry), { default: true }))());
	for (const line of readFileSync(0, "utf8").split("\\n").filter(Boolean)) {
		const { id } = JSON.parse(line);
		process.stdout.write(JSON.stringify({ id, type: "response", command: "get_commands", success: true, data: { commands: names.map((name) => ({ name })) } }) + "\\n");
	}
	// How a case has this run end once it has answered, when not as pi does: in the run that
	// records, in the one on the table, or in both.
	const ending = path.join(pkg, "ending.json");
	if (existsSync(ending)) {
		const { run, end } = JSON.parse(readFileSync(ending, "utf8"));
		const recording = JSON.parse(readFileSync(path.join(pkg, "bin", "transforms.json"), "utf8")).recordTo !== undefined;
		if (run === "both" || (run === "record") === recording) {
			if (end === "status") process.exit(42);
			if (end === "signal") process.kill(process.pid, "SIGKILL");
			if (end === "error") {
				process.stderr.write("LOAD_FAILURE\\n");
				process.exit(1);
			}
			// A program of its own left holding the output after this one has ended.
			if (end === "held") spawn(process.execPath, ["-e", "setTimeout(() => {}, 6000)"], { stdio: ["ignore", "inherit", "ignore"] }).unref();
		}
	}
} else {
	const factory = await jiti.import(args[0], { default: true });
	process.stdout.write(JSON.stringify({ result: factory(), script: process.argv[1] }) + "\\n");
}
`;

interface Store {
	root: string;
	table: string;
	file: (name: string) => string;
}

/** A package laid out as a store's: the two launchers copied, the extensions, pi as the loader above, jiti linked. */
function store(root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-store-"))), registers = "permissions"): Store {
	mkdirSync(root, { recursive: true });
	const files: Record<string, string> = {
		"package.json": JSON.stringify({ name: "fixture", type: "module", pi: { extensions: ["./extensions/registers.ts"] } }),
		"extensions/registers.ts": `export default (): string => ${JSON.stringify(registers)};\n`,
		"node_modules/dep/x.ts": 'export default (): string => "dependency";\n',
		"extensions/a.ts": 'import { b } from "./b.ts";\nexport default function (): string {\n\treturn `a+${b}`;\n}\n',
		"extensions/b.ts": 'export const b: string = "b";\n',
		"extensions/meta.ts": "export default (): string => import.meta.url;\n",
		"node_modules/@earendil-works/pi-coding-agent/package.json": JSON.stringify({ name: "@earendil-works/pi-coding-agent", type: "module", bin: { pi: "loader.mjs" } }),
		"node_modules/@earendil-works/pi-coding-agent/loader.mjs": LOADER,
	};
	for (const [name, body] of Object.entries(files)) {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), body);
	}
	mkdirSync(path.join(root, "bin"));
	for (const name of ["pi", "pi-store"]) copyFileSync(path.join(REPO_ROOT, "bin", name), path.join(root, "bin", name));
	symlinkSync(JITI, path.join(root, "node_modules", "jiti"));
	mkdirSync(path.join(root, "tmp"));
	return { root, table: path.join(root, "bin", "transforms.json"), file: (name) => path.join(root, "extensions", name) };
}

type Run = { status: number | null; stdout: string; stderr: string; out: { result: string; script: string } | undefined };

/** Each store has a temporary directory of its own: where a plain jiti keeps its file cache. */
function run(at: Store, program: string, args: string[], env: NodeJS.ProcessEnv = {}): Run {
	const run = spawnSync(process.execPath, [program, ...args], { cwd: at.root, env: { ...process.env, TMPDIR: path.join(at.root, "tmp"), ...env }, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
	let out;
	try {
		out = JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "");
	} catch {
		out = undefined;
	}
	return { status: run.status, stdout: run.stdout, stderr: run.stderr, out };
}

function start(at: Store, ...args: string[]): Run {
	return run(at, path.join(at.root, "bin", "pi-store"), args);
}

/** The table of a store, made as the build makes it: a run that records, then `transformTable`. */
function tableOf(at: Store, ...names: string[]): Record<string, string> {
	const record = path.join(at.root, "record.jsonl");
	writeFileSync(at.table, JSON.stringify({ format: 1, recordTo: record }));
	for (const name of names) assert.equal(start(at, at.file(name)).status, 0);
	const recorded = readFileSync(record, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line));
	return transformTable(at.root, recorded);
}

function keyOfFile(at: Store, table: Record<string, string>, name: string): string {
	const digest = createHash("sha256").update(readFileSync(at.file(name), "utf8")).digest("hex");
	const key = Object.keys(table).find((key) => key.startsWith(`${digest} `));
	assert.ok(key !== undefined, `no key for ${name}`);
	return key;
}


describe("bin/pi-store, the launcher of a store,", () => {
	it("refuses to start without a table beside it: it runs in a store only", () => {
		const at = store();
		const run = start(at, at.file("a.ts"));
		assert.equal(run.status, 127);
		assert.match(run.stderr, /cannot be read \(ENOENT\): this launcher runs in a store of the standalone binary only/);
		assert.equal(run.out, undefined);
	});

	it("refuses a file that is no table", () => {
		const at = store();
		for (const body of [JSON.stringify({ format: 2, transforms: {} }), JSON.stringify({ format: 1 }), JSON.stringify({ format: 1, recordTo: "x", transforms: {} }), "[]"]) {
			writeFileSync(at.table, body);
			const run = start(at, at.file("a.ts"));
			assert.equal(run.status, 127, body);
			assert.match(run.stderr, /is no table of transforms/, body);
		}
	});

	it("answers jiti from the table: a source of the package is never compiled in its place", () => {
		const at = store();
		const table = tableOf(at, "a.ts");
		const key = keyOfFile(at, table, "a.ts");
		assert.ok(table[key].includes("a+"));
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: { ...table, [key]: table[key].replace("a+", "table+") } }));
		const run = start(at, at.file("a.ts"));
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.out?.result, "table+b");
	});

	it("keeps jiti's file cache off whatever the environment says: what a plain jiti left there is not read in the place of the table", () => {
		const at = store();
		const table = tableOf(at, "a.ts");
		const key = keyOfFile(at, table, "a.ts");
		// pi's loader on its own, its file cache on: the transform it made is kept for the next start.
		const loader = path.join(at.root, "node_modules", "@earendil-works", "pi-coding-agent", "loader.mjs");
		assert.equal(run(at, loader, [at.file("a.ts")], { JITI_FS_CACHE: "true" }).out?.result, "a+b");
		assert.ok(readdirSync(path.join(at.root, "tmp", "jiti")).length > 0, "the plain jiti kept nothing: the case is not built");
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: { ...table, [key]: table[key].replace("a+", "table+") } }));
		const through = run(at, path.join(at.root, "bin", "pi-store"), [at.file("a.ts")], { JITI_FS_CACHE: "true" });
		assert.equal(through.status, 0, through.stderr);
		assert.equal(through.out?.result, "table+b");
	});

	it("stops pi at a source of the package the table does not hold", () => {
		const at = store();
		const table = tableOf(at, "a.ts");
		const { [keyOfFile(at, table, "b.ts")]: _left, ...without } = table;
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: without }));
		const run = start(at, at.file("a.ts"));
		assert.notEqual(run.status, 0);
		assert.match(run.stderr, /the store holds no transform of .*b\.ts.* for these options: the table does not match the store it is in/);
		assert.equal(run.out, undefined);
	});

	it("holds a transform to the options it was made for: the same source asked for otherwise is not in the table", () => {
		const at = store();
		const table = tableOf(at, "a.ts");
		const asked = Object.fromEntries(Object.entries(table).map(([key, code]) => [key.replace('"async":true', '"async":false'), code]));
		assert.notDeepEqual(Object.keys(asked), Object.keys(table));
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: asked }));
		const run = start(at, at.file("a.ts"));
		assert.notEqual(run.status, 0);
		assert.match(run.stderr, /the store holds no transform of .*a\.ts/);
	});

	it("compiles a file of another package as jiti does", () => {
		const at = store();
		const table = tableOf(at, "a.ts");
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: table }));
		const other = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-other-")));
		writeFileSync(path.join(other, "foreign.ts"), 'export default (): string => "foreign";\n');
		const run = start(at, path.join(other, "foreign.ts"));
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.out?.result, "foreign");
	});

	it("compiles a file of its dependencies as jiti does: what node_modules holds is no source of the package", () => {
		const at = store();
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "a.ts") }));
		const run = start(at, path.join(at.root, "node_modules", "dep", "x.ts"));
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.out?.result, "dependency");
	});

	it("leaves the loader the transform it gives itself", () => {
		const at = store();
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: {} }));
		const run = start(at, at.file("a.ts"), "own-transform");
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.out?.result, "own");
	});

	it("records what the loader asks for, made without a file name, which holds wherever the store is", () => {
		const at = store();
		const record = path.join(at.root, "record.jsonl");
		writeFileSync(at.table, JSON.stringify({ format: 1, recordTo: record }));
		const recording = start(at, at.file("meta.ts"));
		assert.equal(recording.status, 0, recording.stderr);
		assert.equal(recording.out?.result, pathToFileURL(at.file("meta.ts")).href);
		const lines = readFileSync(record, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line));
		assert.deepEqual(lines.map((line) => line.file), [path.join("extensions", "meta.ts")]);
		assert.ok(!lines[0].code.includes(at.root), "the recorded transform names the place it was made at");
		// The same table, in a store at another place: the transform names the place it runs at.
		const table = transformTable(at.root, lines);
		const moved = store();
		writeFileSync(moved.table, JSON.stringify({ format: 1, transforms: table }));
		const run = start(moved, moved.file("meta.ts"));
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.out?.result, pathToFileURL(moved.file("meta.ts")).href);
	});

	it("stays the script of the process: a subagent started as node on that script comes through it again", () => {
		const at = store();
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "a.ts") }));
		const run = start(at, at.file("a.ts"));
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.out?.script, path.join(at.root, "bin", "pi-store"));
	});
});

describe("transformTable, the table a store carries,", () => {
	it("holds every source of the package jiti compiles, in every shape pi asked for, and refuses one that differs from what pi was given", () => {
		const at = store();
		const record = path.join(at.root, "record.jsonl");
		writeFileSync(at.table, JSON.stringify({ format: 1, recordTo: record }));
		assert.equal(start(at, at.file("a.ts")).status, 0);
		const recorded = readFileSync(record, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line));
		// meta.ts was not loaded by the run, and is in the table all the same.
		assert.deepEqual(recorded.map((line) => line.file).sort(), [path.join("extensions", "a.ts"), path.join("extensions", "b.ts")]);
		const table = transformTable(at.root, recorded);
		// a.ts, b.ts, meta.ts and registers.ts; not the source of a dependency.
		assert.equal(Object.keys(table).length, 4);
		keyOfFile(at, table, "meta.ts");
		const dependency = createHash("sha256").update(readFileSync(path.join(at.root, "node_modules", "dep", "x.ts"), "utf8")).digest("hex");
		assert.ok(!Object.keys(table).some((key) => key.startsWith(dependency)));
		assert.deepEqual(Object.keys(table), [...Object.keys(table)].sort());
		assert.throws(() => transformTable(at.root, [{ ...recorded[0], code: `${recorded[0].code}\n// another` }]), /is not the one made here/);
		assert.throws(() => transformTable(at.root, []), /asked for no transform/);
	});
});

describe("writeTransforms, the step of the build that makes the table", () => {
	/** A tree as the build has it: node, and the package under pkg. */
	function tree(registers = "permissions"): { tree: string; at: Store } {
		const made = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-tree-")));
		symlinkSync(process.execPath, path.join(made, "node"));
		return { tree: made, at: store(path.join(made, "pkg"), registers) };
	}

	it("writes the table from a run of pi that records, and checks it on a run on the table alone", () => {
		const { tree: made, at } = tree();
		const { recorded, transforms } = writeTransforms(made);
		assert.equal(recorded, 1);
		assert.equal(transforms, 4);
		const table = JSON.parse(readFileSync(at.table, "utf8"));
		assert.deepEqual(Object.keys(table), ["format", "transforms"]);
		assert.equal(Object.keys(table.transforms).length, 4);
		const run = start(at, at.file("a.ts"));
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.out?.result, "a+b");
	});

	it("refuses a tree whose pi does not come up with this package loaded, and leaves no table behind", () => {
		const { tree: made, at } = tree("another");
		assert.throws(() => writeTransforms(made), /did not come up with this package loaded/);
		assert.equal(existsSync(at.table), false);
	});

	it("refuses a run of pi that answered and then failed, in either run, before reading what it answered, and leaves no table behind", () => {
		const endings: [string, RegExp][] = [
			["status", /ended with status 42/],
			["signal", /was ended by SIGKILL/],
			["error", /ended with status 1: LOAD_FAILURE/],
		];
		for (const run of ["record", "table"]) {
			for (const [end, said] of endings) {
				const { tree: made, at } = tree();
				writeFileSync(path.join(made, "pkg", "ending.json"), JSON.stringify({ run, end }));
				assert.throws(() => writeTransforms(made), said, `${run} ${end}`);
				assert.equal(existsSync(at.table), false, `${run} ${end}`);
			}
		}
	});

	it("refuses a run of pi whose output is still held when its time is up, though pi itself ended with 0", () => {
		const { tree: made, at } = tree();
		writeFileSync(path.join(made, "pkg", "ending.json"), JSON.stringify({ run: "both", end: "held" }));
		assert.throws(() => writeTransforms(made, { timeout: 1500 }), /did not end within 1\.5 s/);
		assert.equal(existsSync(at.table), false);
	});
});

describe("the launcher the carrier starts", () => {
	it("is the one that reads the table, carried beside it: the carrier names it in carrier/environment.go", () => {
		const go = readFileSync(path.join(REPO_ROOT, "carrier", "environment.go"), "utf8");
		const declared = /func storeLauncher\(store string\) string\s*\{ return filepath\.Join\(store, ((?:"[^"]+"(?:, )?)+)\) \}/.exec(go);
		assert.ok(declared, "storeLauncher was not found in carrier/environment.go: the source is not read as it should be");
		const parts = [...declared[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
		const launcher = parts.join("/");
		assert.equal(parts[0], "pkg");
		assert.ok(CARRIED.includes(parts.slice(1).join("/")), `${launcher} is not carried`);
		assert.equal(path.posix.dirname(launcher), path.posix.dirname(TRANSFORMS));
		assert.ok(readFileSync(path.join(REPO_ROOT, ...parts.slice(1)), "utf8").includes(`"${path.posix.basename(TRANSFORMS)}"`), `${launcher} does not read ${TRANSFORMS}`);
	});
});
