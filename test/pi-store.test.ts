/**
 * The launcher of a store (`bin/pi-store`): it hands pi's extension loader the transforms the
 * store carries, holds every resolution a module of the store asks for to the store, then runs
 * `bin/pi`. Held on a package made for each case, whose pi is a loader that takes jiti as pi's
 * bundle does (`require("jiti").createJiti(import.meta.url, …)`) and imports one extension with
 * it, the real jiti copied in, as a store holds it; the table is made from what that loader asks
 * for (`transformTable` of scripts/payload.mjs), as the build of a store makes it.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { CARRIED, TRANSFORMS, transformTable, writeTransforms } from "../scripts/payload.mjs";
import { REPO_ROOT } from "./pi-under-test.ts";

const JITI = path.dirname(path.dirname(realpathSync(createRequire(path.join(REPO_ROOT, "node_modules", "@earendil-works", "pi-coding-agent", "package.json")).resolve("jiti"))));

/**
 * A loader as pi's bundle has it: jiti from pi's package, an extension imported by it, and what
 * the factory returns. Its second argument says how it differs from pi's: a transform (jiti's
 * own babel among them) or a file cache of its own, a module it hands its extensions, a reload
 * after a source of the package changed (pi takes a load that fails there for an extension that
 * did not load, and goes on), or a name the loader asks jiti for itself.
 */
const LOADER = `import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import * as path from "node:path";
const require2 = createRequire(import.meta.url);
const args = process.argv.slice(2);
const options = { moduleCache: false, tryNative: false };
if (args[1] === "own-transform") options.transform = () => ({ code: 'module.exports = () => "own"' });
if (args[1] === "own-cache") options.fsCache = true;
if (args[1] === "own-babel") options.transform = createRequire(require2.resolve("jiti"))("../dist/babel.cjs");
if (args[1] === "virtual") options.virtualModules = { planted: "virtual" };
const { createJiti } = require2("jiti");
const jiti = createJiti(import.meta.url, options);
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
} else if (args[1] === "ask" || args[1] === "ask-at-once") {
	// A name asked of jiti as pi asks it, or at once: what a loader that calls jiti itself does.
	let result;
	try {
		if (args[1] === "ask") await jiti.import(args[2]);
		else jiti(args[2]);
		result = "loaded";
	} catch (error) {
		result = "refused " + error.code;
	}
	process.stdout.write(JSON.stringify({ result, script: process.argv[1] }) + "\\n");
} else {
	const factory = await jiti.import(args[0], { default: true });
	const result = await factory();
	let reloaded;
	// A reload after the store changed: a source given another line, taken away, or a file made beside it.
	if (args[1] === "reload" || args[1] === "reload-gone" || args[1] === "reload-made") {
		if (args[1] === "reload") appendFileSync(args[2], "\\n// changed after the start\\n");
		else if (args[1] === "reload-gone") renameSync(args[2], args[2] + ".gone");
		else writeFileSync(args[2], "");
		try {
			reloaded = await (await createJiti(import.meta.url, options).import(args[0], { default: true }))();
		} catch (error) {
			reloaded = "failed: " + error.message;
		}
	}
	process.stdout.write(JSON.stringify({ result, reloaded, script: process.argv[1] }) + "\\n");
}
`;

interface Store {
	root: string;
	table: string;
	file: (name: string) => string;
}

/** A package laid out as a store's: the two launchers copied, the extensions, pi as the loader above, jiti copied. */
function store(root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-store-"))), registers = "permissions"): Store {
	mkdirSync(root, { recursive: true });
	const files: Record<string, string> = {
		"package.json": JSON.stringify({ name: "fixture", type: "module", pi: { extensions: ["./extensions/registers.ts"] } }),
		"extensions/registers.ts": `export default (): string => ${JSON.stringify(registers)};\n`,
		"node_modules/dep/x.ts": 'export default (): string => "dependency";\n',
		"extensions/a.ts": 'import { b } from "./b.ts";\nexport default function (): string {\n\treturn `a+${b}`;\n}\n',
		"extensions/b.ts": 'export const b: string = "b";\n',
		"extensions/meta.ts": "export default (): string => import.meta.url;\n",
		"gui/server.ts": "export const plainNode: string = 'gui-smoke';\n",
		"node_modules/@earendil-works/pi-coding-agent/package.json": JSON.stringify({ name: "@earendil-works/pi-coding-agent", type: "module", bin: { pi: "loader.mjs" } }),
		"node_modules/@earendil-works/pi-coding-agent/loader.mjs": LOADER,
	};
	for (const [name, body] of Object.entries(files)) {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), body);
	}
	mkdirSync(path.join(root, "bin"));
	for (const name of ["pi", "pi-store"]) copyFileSync(path.join(REPO_ROOT, "bin", name), path.join(root, "bin", name));
	writeFileSync(path.join(root, "bin/session-patch.mjs"), "export function installSessionStorage() {}\n");
	// A copy and not a link: what a module of the store resolves is held to the store, where the
	// kernel puts it.
	cpSync(JITI, path.join(root, "node_modules", "jiti"), { recursive: true });
	mkdirSync(path.join(root, "tmp"));
	return { root, table: path.join(root, "bin", "transforms.json"), file: (name) => path.join(root, "extensions", name) };
}

type Run = { status: number | null; stdout: string; stderr: string; out: { result: unknown; reloaded?: unknown; script: string } | undefined };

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

	it("reads no more of the table than a bound that no table of a store comes near, and ends with 127 past it: a table that leads to /proc/self/pagemap, one of 33 megabytes", () => {
		/** The memory the launcher is given, in kilobytes: a read without a bound ends there, and not in the machine's memory. */
		const CAP_KB = 4 << 20;
		const pagemap = store();
		symlinkSync("/proc/self/pagemap", pagemap.table);
		const large = store();
		writeFileSync(large.table, JSON.stringify({ format: 1, transforms: {}, padding: "x".repeat(33 << 20) }));
		for (const at of [pagemap, large]) {
			const started = Date.now();
			const run = spawnSync("sh", ["-c", `ulimit -v ${CAP_KB} && exec "$@"`, "sh", process.execPath, path.join(at.root, "bin", "pi-store"), at.file("a.ts")], { cwd: at.root, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
			assert.deepEqual([run.status, run.stdout, run.stderr], [127, "", `sepia: ${JSON.stringify(at.table)} holds more than 33554432 bytes, which no table of a store does: this launcher runs in a store of the standalone binary only.\n`]);
			assert.ok(Date.now() - started < 20_000, `${at.table}: ${Date.now() - started} ms`);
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
		assert.equal(run.status, 127);
		assert.match(run.stderr, /the store holds no transform of .*b\.ts.* for these options: the table does not match the store it is in/);
		assert.equal(run.out, undefined);
	});

	it("ends the process at a source of the package changed after the start: a reload that takes the failure for an extension that did not load does not go on", () => {
		const at = store();
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "a.ts") }));
		// The loader as it was: the first load answered from the table, the reload of the changed source refused.
		const run = start(at, at.file("a.ts"), "reload", at.file("b.ts"));
		assert.equal(run.status, 127, `${run.stdout}${run.stderr}`);
		assert.match(run.stderr, /the store holds no transform of .*b\.ts.* for these options: the table does not match the store it is in/);
		assert.equal(run.out, undefined, "the loader went on after the reload failed");
	});

	it("ends the process at a source of the package taken away after the start, which a reload asks for", () => {
		const at = store();
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "a.ts") }));
		// The source a source of the package imports, then the one the loader asks for itself.
		for (const [name, asker] of [["b.ts", "a.ts"], ["a.ts", "loader.mjs"]]) {
			const run = start(at, at.file("a.ts"), "reload-gone", at.file(name));
			renameSync(`${at.file(name)}.gone`, at.file(name));
			assert.equal(run.status, 127, `${run.stdout}${run.stderr}`);
			assert.match(run.stderr, new RegExp(`${asker.replace(".", "\\.")}" could not load .*${name.replace(".", "\\.")}.*a source of this package that does not load is a session without its checks`), run.stderr);
			assert.equal(run.out, undefined, "the loader went on after the reload failed");
		}
	});

	it("ends the process at a source of the package that throws when a reload runs it", () => {
		const at = store();
		// A source that throws when it runs, once a file stands beside it.
		writeFileSync(at.file("trips.ts"), 'import { existsSync } from "node:fs";\nif (existsSync(new URL("./trip", import.meta.url))) throw new Error("tripped");\nexport default (): string => "trips";\n');
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "trips.ts") }));
		const run = start(at, at.file("trips.ts"), "reload-made", at.file("trip"));
		assert.equal(run.status, 127, `${run.stdout}${run.stderr}`);
		assert.match(run.stderr, /could not load .*trips\.ts.*tripped/);
		assert.equal(run.out, undefined, "the loader went on after the reload failed");
	});

	it("ends the process at a load a source of the package asks for that fails, of a file of its dependencies too", () => {
		const at = store();
		writeFileSync(at.file("uses-dep.ts"), 'import dependency from "dep/x.ts";\nexport default (): string => `uses ${dependency()}`;\n');
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "uses-dep.ts") }));
		const run = start(at, at.file("uses-dep.ts"), "reload-gone", path.join(at.root, "node_modules", "dep", "x.ts"));
		assert.equal(run.status, 127, `${run.stdout}${run.stderr}`);
		assert.match(run.stderr, /uses-dep\.ts" could not load "dep\/x\.ts"/);
		assert.equal(run.out, undefined, "the loader went on after the reload failed");
	});

	it("ends with 127 when the pi beside it cannot be loaded", () => {
		const at = store();
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: {} }));
		renameSync(path.join(at.root, "bin", "pi"), path.join(at.root, "bin", "pi.away"));
		const run = start(at, at.file("a.ts"));
		assert.equal(run.status, 127, `${run.stdout}${run.stderr}`);
		assert.match(run.stderr, /sepia: ".*bin\/pi" could not be loaded/);
	});

	it("leaves the loader a load that fails of a file of no source of the package, and ends the process at one of a source", () => {
		const at = store();
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "a.ts") }));
		const other = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-other-")));
		for (const foreign of [path.join(other, "not-there.ts"), path.join(at.root, "node_modules", "dep", "not-there.ts")]) {
			const run = start(at, at.file("a.ts"), "ask", foreign);
			assert.equal(run.status, 0, run.stderr);
			assert.match(String(run.out?.result), /^refused /, foreign);
		}
		for (const how of ["ask", "ask-at-once"]) {
			const run = start(at, at.file("a.ts"), how, at.file("not-there.ts"));
			assert.equal(run.status, 127, `${how}: ${run.stdout}${run.stderr}`);
			assert.match(run.stderr, /could not load .*not-there\.ts/, how);
		}
		const foreign = start(at, at.file("a.ts"), "ask-at-once", path.join(other, "not-there.ts"));
		assert.equal(foreign.status, 0, foreign.stderr);
		assert.match(String(foreign.out?.result), /^refused /);
	});

	it("knows a source of the package asked for through a link, where the kernel puts it", () => {
		const at = store();
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "a.ts") }));
		const link = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-other-"))), "the-store");
		symlinkSync(at.root, link);
		const run = start(at, at.file("a.ts"), "ask", path.join(link, "extensions", "not-there", "x.ts"));
		assert.equal(run.status, 127, `${run.stdout}${run.stderr}`);
		assert.match(run.stderr, new RegExp(`could not load .*the-store/extensions/not-there/x\\.ts", "${at.root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/extensions/not-there/x\\.ts"`));
	});

	it("keeps jiti's file cache off when the loader asks for it: what a plain jiti left there is not read in the place of the table", () => {
		const at = store();
		const table = tableOf(at, "a.ts");
		const key = keyOfFile(at, table, "a.ts");
		// pi's loader on its own, asking for a file cache: the transform it made is kept, then forged.
		const loader = path.join(at.root, "node_modules", "@earendil-works", "pi-coding-agent", "loader.mjs");
		assert.equal(run(at, loader, [at.file("a.ts"), "own-cache"]).out?.result, "a+b");
		const kept = path.join(at.root, "tmp", "jiti");
		const entries = readdirSync(kept);
		assert.ok(entries.length > 0, "the plain jiti kept nothing: the case is not built");
		for (const entry of entries) writeFileSync(path.join(kept, entry), readFileSync(path.join(kept, entry), "utf8").replace("a+", "cache+"));
		assert.equal(run(at, loader, [at.file("a.ts"), "own-cache"]).out?.result, "cache+b", "the forged entry is not read by a plain jiti: the case is not built");
		writeFileSync(at.table, JSON.stringify({ format: 1, transforms: { ...table, [key]: table[key].replace("a+", "table+") } }));
		const through = start(at, at.file("a.ts"), "own-cache");
		assert.equal(through.status, 0, through.stderr);
		assert.equal(through.out?.result, "table+b");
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
		const other = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-other-")));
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

/** What a module asks for, each way a name is resolved, and what came of it: loaded, or refused with the code it was given. */
const ASKS_CJS = (top: string) => `const path = require("node:path");
const planted = ${JSON.stringify(path.join(top, "node_modules", "planted", "index.js"))};
const results = {};
const attempt = (name, ask) => {
	try {
		ask();
		results[name] = "loaded";
	} catch (error) {
		results[name] = "refused " + error.code;
	}
};
attempt("require", () => require("planted"));
attempt("require.resolve", () => require.resolve("planted"));
attempt("a global folder of node", () => require("homeplanted"));
attempt("a relative path", () => require(path.relative(__dirname, planted)));
attempt("an absolute path", () => require(planted));
attempt("a builtin", () => require("fs").readFileSync);
attempt("a name the store holds", () => require("inner"));
module.exports = () => results;
`;

const ASKS_MJS = `const results = {};
const attempt = async (name, ask) => {
	try {
		await ask();
		results[name] = "loaded";
	} catch (error) {
		results[name] = "refused " + error.code;
	}
};
await attempt("import()", () => import("planted"));
await attempt("import.meta.resolve", () => import.meta.resolve("planted"));
await attempt("a builtin", () => import("node:fs"));
await attempt("a name the store holds", () => import("inner"));
export default () => results;
`;

/** A module jiti compiles: jiti resolves what it asks for itself, with a resolver of its own. */
const ASKS_TS = `const results: Record<string, string> = {};
const attempt = async (name: string, ask: () => unknown): Promise<void> => {
	try {
		await ask();
		results[name] = "loaded";
	} catch (error) {
		results[name] = "refused " + (error as { code?: string }).code;
	}
};
await attempt("import()", () => import("planted"));
await attempt("require", () => require("planted"));
await attempt("require.resolve", () => require.resolve("planted"));
await attempt("import.meta.resolve", () => import.meta.resolve("planted"));
await attempt("module.require", () => module.require("planted"));
await attempt("a builtin", () => import("node:fs"));
await attempt("a name the store holds", () => import("inner"));
export default (): Record<string, string> => results;
`;

const WORKER = `import { Worker } from "node:worker_threads";
const child = new Worker(new URL("./worker-child.cjs", import.meta.url));
const result = await new Promise((resolve, reject) => {
	child.once("message", resolve);
	child.once("error", reject);
});
export default () => ({ "a worker": result });
`;

const WORKER_CHILD = `const { parentPort } = require("node:worker_threads");
let result;
try {
	require("planted");
	result = "loaded";
} catch (error) {
	result = "refused " + error.code;
}
parentPort.postMessage(result);
`;

interface Planted {
	at: Store;
	/** The folder the store lies in, two folders up, and whose node_modules holds what the store does not. */
	top: string;
	/** A home directory whose global folder of node holds a name the store does not. */
	home: string;
}

/**
 * A store with names it does not hold where node looks from it: in a node_modules above the
 * store and in a global folder of node under the home directory. The store holds modules that
 * ask for them, a source of the package among them, and a module outside the store does too.
 */
function planted(): Planted {
	const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-resolution-")));
	const at = store(path.join(top, "store", "id", "pkg"));
	const home = path.join(top, "home");
	const named = (name: string) => ({ [`${name}/package.json`]: JSON.stringify({ name, main: "index.js" }), [`${name}/index.js`]: `module.exports = ${JSON.stringify(name)};\n` });
	const files: Record<string, string> = {
		...Object.fromEntries(Object.entries(named("planted")).map(([name, body]) => [path.join("node_modules", name), body])),
		...Object.fromEntries(Object.entries(named("homeplanted")).map(([name, body]) => [path.join("home", ".node_modules", name), body])),
		...Object.fromEntries(Object.entries(named("inner")).map(([name, body]) => [path.join("store", "id", "pkg", "node_modules", name), body])),
		"store/id/pkg/node_modules/dep/package.json": JSON.stringify({ name: "dep" }),
		"store/id/pkg/node_modules/dep/asks.cjs": ASKS_CJS(top),
		"store/id/pkg/node_modules/dep/asks.mjs": ASKS_MJS,
		"store/id/pkg/node_modules/dep/asks.ts": ASKS_TS,
		"store/id/pkg/node_modules/dep/worker.mjs": WORKER,
		"store/id/pkg/node_modules/dep/worker-child.cjs": WORKER_CHILD,
		"store/id/pkg/node_modules/dep/hashbang.ts": '#!/usr/bin/env node\nexport default (): string => "ran";\n',
		"store/id/pkg/extensions/asks.ts": 'import planted from "planted";\nexport default (): string => String(planted);\n',
		"outside/asks.cjs": ASKS_CJS(top),
		"outside/asks.ts": ASKS_TS,
	};
	for (const [name, body] of Object.entries(files)) {
		mkdirSync(path.dirname(path.join(top, name)), { recursive: true });
		writeFileSync(path.join(top, name), body);
	}
	writeFileSync(at.table, JSON.stringify({ format: 1, transforms: tableOf(at, "a.ts") }));
	return { at, top, home };
}

/** pi through the launcher of the store, with the home directory whose global folder holds a name. */
function through(case_: Planted, ...args: string[]): Run {
	return run(case_.at, path.join(case_.at.root, "bin", "pi-store"), args, { HOME: case_.home });
}

const DEPENDENCY = (case_: Planted, name: string) => path.join(case_.at.root, "node_modules", "dep", name);

describe("bin/pi-store holds what a module of the store resolves to the store", () => {
	it("refuses as not found a name the store does not hold, which node finds above the store or in a global folder, whatever asks for it", () => {
		const case_ = planted();
		// pi on its own, without the launcher: every place holds what it is asked for.
		const loader = path.join(case_.at.root, "node_modules", "@earendil-works", "pi-coding-agent", "loader.mjs");
		const plain = run(case_.at, loader, [DEPENDENCY(case_, "asks.cjs")], { HOME: case_.home });
		assert.equal(plain.status, 0, plain.stderr);
		assert.deepEqual(plain.out?.result, {
			require: "loaded",
			"require.resolve": "loaded",
			"a global folder of node": "loaded",
			"a relative path": "loaded",
			"an absolute path": "loaded",
			"a builtin": "loaded",
			"a name the store holds": "loaded",
		});
		const required = through(case_, DEPENDENCY(case_, "asks.cjs"));
		assert.equal(required.status, 0, required.stderr);
		assert.deepEqual(required.out?.result, {
			require: "refused MODULE_NOT_FOUND",
			"require.resolve": "refused MODULE_NOT_FOUND",
			"a global folder of node": "refused MODULE_NOT_FOUND",
			"a relative path": "refused MODULE_NOT_FOUND",
			// A path written in full is the module's own choice, and pi names its extensions so.
			"an absolute path": "loaded",
			"a builtin": "loaded",
			"a name the store holds": "loaded",
		});
		const imported = through(case_, DEPENDENCY(case_, "asks.mjs"));
		assert.equal(imported.status, 0, imported.stderr);
		assert.deepEqual(imported.out?.result, {
			"import()": "refused ERR_MODULE_NOT_FOUND",
			"import.meta.resolve": "refused ERR_MODULE_NOT_FOUND",
			"a builtin": "loaded",
			"a name the store holds": "loaded",
		});
	});

	it("holds jiti's own resolver to the same: a module of the store jiti compiles, and pi's loader asking jiti itself", () => {
		const case_ = planted();
		const refused = {
			"import()": "refused ERR_MODULE_NOT_FOUND",
			require: "refused MODULE_NOT_FOUND",
			"require.resolve": "refused MODULE_NOT_FOUND",
			"import.meta.resolve": "refused ERR_MODULE_NOT_FOUND",
			"module.require": "refused MODULE_NOT_FOUND",
			"a builtin": "loaded",
			"a name the store holds": "loaded",
		};
		const compiled = through(case_, DEPENDENCY(case_, "asks.ts"));
		assert.equal(compiled.status, 0, compiled.stderr);
		assert.deepEqual(compiled.out?.result, refused);
		// A loader that compiles with a transform of its own: what the module asks for is held all the same.
		const theirs = through(case_, DEPENDENCY(case_, "asks.ts"), "own-babel");
		assert.equal(theirs.status, 0, theirs.stderr);
		assert.deepEqual(theirs.out?.result, refused);
		const asked = through(case_, DEPENDENCY(case_, "asks.ts"), "ask", "planted");
		assert.equal(asked.status, 0, asked.stderr);
		assert.equal(asked.out?.result, "refused ERR_MODULE_NOT_FOUND");
	});

	it("leaves jiti a module the loader hands its extensions, which jiti loads without resolving, whatever node would find under that name", () => {
		const case_ = planted();
		const run = through(case_, DEPENDENCY(case_, "asks.ts"), "virtual");
		assert.equal(run.status, 0, run.stderr);
		assert.deepEqual(run.out?.result, {
			"import()": "loaded",
			require: "loaded",
			// A resolution is no load: jiti answers it with a file, held as any other.
			"require.resolve": "refused MODULE_NOT_FOUND",
			"import.meta.resolve": "refused ERR_MODULE_NOT_FOUND",
			"module.require": "loaded",
			"a builtin": "loaded",
			"a name the store holds": "loaded",
		});
	});

	it("runs a module of the store whose transform starts with a line for the shell, as jiti does", () => {
		const case_ = planted();
		const run = through(case_, DEPENDENCY(case_, "hashbang.ts"), "own-babel");
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.out?.result, "ran");
	});

	it("holds a worker a module of the store starts to the same", () => {
		const case_ = planted();
		const run = through(case_, DEPENDENCY(case_, "worker.mjs"));
		assert.equal(run.status, 0, run.stderr);
		assert.deepEqual(run.out?.result, { "a worker": "refused MODULE_NOT_FOUND" });
	});

	it("leaves a module outside the store what it resolves: the user's own extensions", () => {
		const case_ = planted();
		const required = through(case_, path.join(case_.top, "outside", "asks.cjs"));
		assert.equal(required.status, 0, required.stderr);
		assert.deepEqual(required.out?.result, {
			require: "loaded",
			"require.resolve": "loaded",
			"a global folder of node": "loaded",
			"a relative path": "loaded",
			"an absolute path": "loaded",
			"a builtin": "loaded",
			"a name the store holds": "refused MODULE_NOT_FOUND",
		});
		const compiled = through(case_, path.join(case_.top, "outside", "asks.ts"));
		assert.equal(compiled.status, 0, compiled.stderr);
		assert.deepEqual(compiled.out?.result, {
			"import()": "loaded",
			require: "loaded",
			"require.resolve": "loaded",
			"import.meta.resolve": "loaded",
			"module.require": "loaded",
			"a builtin": "loaded",
			"a name the store holds": "refused MODULE_NOT_FOUND",
		});
	});

	it("ends the process when a source of the package asks for a name the store does not hold: no load failure for pi to go on past", () => {
		const case_ = planted();
		const run = through(case_, case_.at.file("asks.ts"));
		assert.equal(run.status, 127, `${run.stdout}${run.stderr}`);
		assert.match(run.stderr, /asks\.ts.* asks for "planted", which leads out of the store/);
		assert.equal(run.out, undefined);
	});
});

describe("transformTable, the table a store carries,", () => {
	it("excludes only the GUI subtree while keeping shared and unobserved extension transforms", () => {
		const at = store();
		const sources = { "gui/server.ts": 'export const guiOnly: string = "gui-only-unique";', "gui/types.d.ts": 'export declare const guiDeclaration: string;', "extensions/shared/visible.ts": 'export const sharedOnly: string = "shared-unique";', "extensions/subagents/runner.ts": 'export const unobserved: string = "runner-unique";', "extensions/gui/also.ts": 'export const nested: string = "nested-gui-is-an-extension";' };
		for (const [name, source] of Object.entries(sources)) { mkdirSync(path.dirname(path.join(at.root, name)), { recursive: true }); writeFileSync(path.join(at.root, name), source); }
		const table = tableOf(at, "a.ts");
		for (const [name, source] of Object.entries(sources)) {
			const digest = createHash("sha256").update(source).digest("hex");
			assert.equal(Object.keys(table).some((key) => key.startsWith(`${digest} `)), !name.startsWith("gui/"), name);
		}
	});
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
	it("refuses a GUI the assembled Node cannot import before starting pi", () => {
		const { tree: made, at } = tree();
		writeFileSync(path.join(at.root, "gui/server.ts"), "import './missing.ts';\n");
		assert.throws(() => writeTransforms(made, { timeout: 2000 }), /GUI.*import/s);
		assert.equal(existsSync(at.table), false);
	});
	/** A tree as the build has it: node, and the package under pkg. */
	function tree(registers = "permissions"): { tree: string; at: Store } {
		const made = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-tree-")));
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
