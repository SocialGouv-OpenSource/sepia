/**
 * A package that runs from a store is held, for as long as a process runs pi on it, to what the
 * start of that process verified (`extensions/shared/verified-store.ts`): before pi reads the
 * package again — a reload, /new, /resume, /fork, a session that is not the first of the process
 * — a store that changed ends the process with 127, and a session pi started without the
 * permission checks of the package ends with it. Held on copies of this package laid out as the
 * carrier extracts a store (`test/store-layout.ts`), each extension loaded with a pi that records
 * in a process of its own (`test/fixtures/hold-a-store.ts`), and on a copy that runs from no
 * store, as a checkout does.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { firstChange, holdToTheVerifiedStore, packageEntries } from "../extensions/shared/verified-store.ts";
import { PACKAGE_ROOT } from "./pi-under-test.ts";
import { type StoreLayout, storeLayout } from "./store-layout.ts";

const STORE_ID = createHash("sha256").update("a store held to what its start verified").digest("hex");
const FIXTURE = new URL("./fixtures/hold-a-store.ts", import.meta.url).pathname;
const PERMISSIONS = "extensions/permissions/index.ts";
/** Every extension the package's manifest lists. */
const ENTRIES = (JSON.parse(readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8")) as { pi: { extensions: string[] } }).pi.extensions.map((entry) => path.normalize(entry));

/** A store of this package under a home directory of its own, and a project beside it. */
function aStore(): StoreLayout & { project: string } {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-held-")));
	const layout = storeLayout(path.join(root, "home"), STORE_ID);
	const project = path.join(root, "project");
	mkdirSync(project);
	return { ...layout, project };
}

type Step = [string, ...unknown[]];

/** One extension of the store loaded in a process of its own, handed the steps: how the process ended and how many steps it got past. */
function held(store: StoreLayout & { project: string }, entry: string, steps: Step[]): { status: number | null; stderr: string; past: number; looks: { change: string | null }[] } {
	const run = spawnSync(process.execPath, [FIXTURE, store.pkg, entry, store.project, JSON.stringify(steps)], {
		cwd: store.project,
		env: { ...process.env, PI_CODING_AGENT_DIR: store.agentDir },
		encoding: "utf8",
		timeout: 60_000,
		killSignal: "SIGKILL",
	});
	const lines = run.stdout.split("\n").filter((line) => line !== "");
	return {
		status: run.status,
		stderr: run.stderr,
		past: lines.filter((line) => line.startsWith("past ")).length,
		looks: lines.filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as { change: string | null }),
	};
}

const START: Step = ["start", "startup"];
const RELOAD: Step = ["shutdown", "reload"];
const ENDS_AT_THE_RELOAD = /pi-claw: the store this process runs from is no longer what it verified when it started: .*The reload would read it again, so the process ends here rather than run a session without the checks it was started with/;

describe("a store held to what the start of its process verified", () => {
	it("is what was kept, entry by entry, until something of it changes: a file, a folder, a link", () => {
		const store = aStore();
		const kept = packageEntries(store.pkg);
		assert.equal(kept.get("extensions"), "folder");
		assert.match(kept.get(PERMISSIONS) ?? "", /^file \d+ [0-9a-f]{64}$/);
		assert.equal(kept.get("package.json")?.split(" ")[2], createHash("sha256").update(readFileSync(path.join(store.pkg, "package.json"))).digest("hex"));
		assert.equal(firstChange(kept, store.pkg), undefined);
		// The dependencies are no part of it: what is done to them is not seen here.
		assert.ok(![...kept.keys()].some((key) => key === "node_modules" || key.startsWith("node_modules/")), [...kept.keys()].join(" "));
		unlinkSync(path.join(store.pkg, "node_modules"));
		mkdirSync(path.join(store.pkg, "node_modules"));
		assert.equal(firstChange(kept, store.pkg), undefined);
	});

	for (const [name, change, said] of [
		["a source taken away", (pkg: string) => renameSync(path.join(pkg, "extensions/permissions/engine.ts"), path.join(pkg, "extensions/permissions/engine.ts.away")), /extensions\/permissions\/engine\.ts" is missing$/],
		["a source given the text of another source", (pkg: string) => copyFileSync(path.join(pkg, "extensions/offline.ts"), path.join(pkg, PERMISSIONS)), /extensions\/permissions\/index\.ts" has changed$/],
		[
			"a source given another text of the same size",
			(pkg: string) => {
				const file = path.join(pkg, PERMISSIONS);
				const text = readFileSync(file, "utf8");
				writeFileSync(file, `${text.slice(0, -2)}x\n`);
			},
			/extensions\/permissions\/index\.ts" has changed$/,
		],
		[
			"the manifest edited",
			(pkg: string) => {
				const file = path.join(pkg, "package.json");
				const manifest = JSON.parse(readFileSync(file, "utf8")) as { pi: { extensions: string[] } };
				manifest.pi.extensions = manifest.pi.extensions.filter((entry) => !entry.includes("permissions"));
				writeFileSync(file, JSON.stringify(manifest, null, 2));
			},
			/package\.json" has changed$/,
		],
		["a source added", (pkg: string) => writeFileSync(path.join(pkg, "extensions", "planted.ts"), "export default () => {};\n"), /extensions\/planted\.ts" was added$/],
		[
			"a source replaced by a link to the same text",
			(pkg: string) => {
				const file = path.join(pkg, PERMISSIONS);
				const elsewhere = path.join(path.dirname(path.dirname(pkg)), "index.ts");
				copyFileSync(file, elsewhere);
				unlinkSync(file);
				symlinkSync(elsewhere, file);
			},
			/extensions\/permissions\/index\.ts" was a file and is now a symbolic link$/,
		],
		[
			"a folder replaced by a link to a copy of it",
			(pkg: string) => {
				const folder = path.join(pkg, "config");
				const copy = path.join(path.dirname(path.dirname(pkg)), "config");
				cpSync(folder, copy, { recursive: true });
				renameSync(folder, `${folder}.away`);
				symlinkSync(copy, folder);
			},
			/config" was a folder and is now a symbolic link$/,
		],
		["the store moved away, as a gc removes it", (pkg: string) => renameSync(path.dirname(pkg), `${path.dirname(pkg)}.gone`), /pkg" cannot be listed \(ENOENT\)$/],
		["the data root moved away", (pkg: string) => renameSync(path.dirname(path.dirname(path.dirname(pkg))), `${path.dirname(path.dirname(path.dirname(pkg)))}.moved`), /pkg" cannot be listed \(ENOENT\)$/],
	] as const) {
		it(`says the first entry that is not what was kept: ${name}`, () => {
			const store = aStore();
			const kept = packageEntries(store.pkg);
			change(store.pkg);
			const told = firstChange(kept, store.pkg) ?? "nothing changed";
			assert.match(told, said);
			assert.ok(told.includes(JSON.stringify(store.pkg).slice(1, -1)), told);
		});
	}

	it("says a source that can no longer be read", { skip: process.getuid?.() === 0 ? "a process of uid 0 reads a file whatever its mode" : false }, () => {
		const store = aStore();
		const kept = packageEntries(store.pkg);
		chmodSync(path.join(store.pkg, "config", "permissions.json"), 0o000);
		assert.match(firstChange(kept, store.pkg) ?? "", /config\/permissions\.json" cannot be read \(EACCES\)$/);
	});

	it("says a link of the package that leads elsewhere than it did, by the text it holds", () => {
		const store = aStore();
		const link = path.join(store.pkg, "extensions", "linked.ts");
		symlinkSync("offline.ts", link);
		const kept = packageEntries(store.pkg);
		assert.equal(kept.get("extensions/linked.ts"), "link offline.ts");
		unlinkSync(link);
		symlinkSync("todo.ts", link);
		assert.match(firstChange(kept, store.pkg) ?? "", /extensions\/linked\.ts" has changed$/);
	});

	it("names the first entry, in the order of their paths, whatever order the changes came in", () => {
		const store = aStore();
		const kept = packageEntries(store.pkg);
		writeFileSync(path.join(store.pkg, "skills", "zz.md"), "late\n");
		renameSync(path.join(store.pkg, "agents"), path.join(store.pkg, "agents.away"));
		assert.match(firstChange(kept, store.pkg) ?? "", /pkg\/agents" is missing$/);
	});

	it("does not wait on a pipe in the place of a file", () => {
		const store = aStore();
		const kept = packageEntries(store.pkg);
		const file = path.join(store.pkg, "config", "AGENTS.md");
		unlinkSync(file);
		const made = spawnSync("mkfifo", [file]);
		assert.equal(made.status, 0, String(made.stderr));
		assert.match(firstChange(kept, store.pkg) ?? "", /config\/AGENTS\.md" was a file and is now something else$/);
	});

	it("is none for a package that runs from no store, as a checkout", () => {
		assert.equal(holdToTheVerifiedStore(PACKAGE_ROOT), undefined);
		const copy = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-held-"))), "pkg");
		mkdirSync(copy);
		assert.equal(holdToTheVerifiedStore(copy), undefined);
	});
});

describe("a process that runs a session from a store", () => {
	for (const reason of ["reload", "new", "resume", "fork"]) {
		it(`ends with 127 when the store changed before a session is shut down for ${reason === "reload" ? "a reload" : `/${reason}`}, before pi reads the package again`, () => {
			const store = aStore();
			const run = held(store, PERMISSIONS, [START, ["rename", "extensions/permissions/engine.ts", "extensions/permissions/engine.ts.away"], ["shutdown", reason]]);
			assert.equal(run.status, 127, run.stderr);
			assert.equal(run.past, 2, "a step after the change ran");
			assert.match(run.stderr, /engine\.ts" is missing/);
			assert.match(run.stderr, /`pi-claw self verify` says what changed in the store/);
		});
	}

	it("goes on when the store holds what was verified, and when the process quits", () => {
		const store = aStore();
		assert.deepEqual(held(store, PERMISSIONS, [START, RELOAD, ["start", "reload"], ["shutdown", "new"], ["start", "new"]]), { status: 0, stderr: "", past: 5, looks: [] });
		const quitting = held(store, PERMISSIONS, [START, ["rename", "extensions/permissions/engine.ts", "extensions/permissions/engine.ts.away"], ["shutdown", "quit"]]);
		assert.equal(quitting.status, 0, quitting.stderr);
		assert.equal(quitting.past, 3);
	});

	it("ends with 127 at a session's start that is not the first of the process, when the store changed after the last look", () => {
		const store = aStore();
		const run = held(store, PERMISSIONS, [START, RELOAD, ["write", "config/permissions.json", "{}"], ["start", "reload"], ["shutdown", "quit"]]);
		assert.equal(run.status, 127, run.stderr);
		assert.equal(run.past, 3);
		assert.match(run.stderr, /config\/permissions\.json" has changed\. This session's start would read it again/);
	});

	it("ends at the reload after each way a store was seen to change under a session", () => {
		for (const [name, change, said] of [
			["a source moved", ["rename", PERMISSIONS, "extensions/permissions/index.ts.old"], /index\.ts" is missing/],
			["the data root renamed", ["rename", "../../../../pi-claw", "../../../../pi-claw.moved"], /pkg" cannot be listed \(ENOENT\)/],
			["a source given the text of another", ["copy", "extensions/offline.ts", PERMISSIONS], /index\.ts" has changed/],
			["the manifest edited", ["write", "package.json", JSON.stringify({ name: "pi-claw", pi: { extensions: ["./extensions/todo.ts"] } })], /package\.json" has changed/],
			["the store taken away, as a gc does once its lock is renamed", ["rename", `../../${STORE_ID}`, `../../${STORE_ID}.removed`], /pkg" cannot be listed \(ENOENT\)/],
		] as const) {
			const store = aStore();
			const run = held(store, PERMISSIONS, [START, change as unknown as Step, RELOAD, ["start", "reload"]]);
			assert.equal(run.status, 127, `${name}: ${run.stderr}`);
			assert.equal(run.past, 2, name);
			assert.match(run.stderr, ENDS_AT_THE_RELOAD, name);
			assert.match(run.stderr, said, name);
		}
	});

	it("ends with 127 at a session's start that pi made without the permission checks of the package, from whichever of its extensions pi loaded", () => {
		for (const entry of ENTRIES) {
			const store = aStore();
			const run = held(store, entry, [["listed", false], START]);
			assert.equal(run.status, 127, `${entry}: ${run.stderr}`);
			assert.equal(run.past, 1, entry);
			assert.match(run.stderr, /the permission checks of ".*pkg" are not in this session: pi did not load them/, entry);
		}
	});

	it("ends with 127 at a session's start where the permission checks pi lists are another package's", () => {
		const store = aStore();
		const run = held(store, "extensions/todo.ts", [["listed", "elsewhere"], START]);
		assert.equal(run.status, 127, run.stderr);
		assert.match(run.stderr, /the permission checks of ".*pkg" are not in this session/);
		assert.equal(held(store, "extensions/todo.ts", [["listed", true], START]).status, 0);
	});

	it("is held by every extension the package lists: a reload after the store changed ends the process from any of them", () => {
		for (const entry of ENTRIES.filter((name) => name !== PERMISSIONS)) {
			const store = aStore();
			const run = held(store, entry, [START, ["write", "config/AGENTS.md", "other instructions\n"], RELOAD]);
			assert.equal(run.status, 127, `${entry}: ${run.stderr}`);
			assert.equal(run.past, 2, entry);
			assert.match(run.stderr, /config\/AGENTS\.md" has changed/, entry);
		}
	});

	it("tells the look a subagent's start takes what changed, and nothing of a store intact", () => {
		const store = aStore();
		const run = held(store, "extensions/subagents/index.ts", [START, ["look"], ["write", "agents/general.md", "changed\n"], ["look"]]);
		assert.equal(run.status, 0, run.stderr);
		assert.deepEqual(
			run.looks.map((look) => look.change?.replace(store.pkg, "<pkg>") ?? null),
			[null, '"<pkg>/agents/general.md" has changed'],
		);
	});
});

describe("a session of a package that runs from no store", () => {
	it("reloads a source changed under it, as a checkout is worked on", () => {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pi-claw-held-")));
		// The package as a checkout lays it out, under no name of a store.
		const layout = storeLayout(path.join(root, "home"), "not-a-store");
		const project = path.join(root, "project");
		mkdirSync(project);
		const run = held({ ...layout, project }, PERMISSIONS, [START, ["write", "config/permissions.json", "{}"], ["copy", "extensions/offline.ts", PERMISSIONS], RELOAD, ["start", "reload"], ["listed", false], ["start", "new"]]);
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.past, 7);
	});
});
