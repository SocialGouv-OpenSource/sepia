/**
 * The folders the GUI's one server serves (wave L9-A, lot S1): the file that keeps them and what
 * it reads of it, a typed path made real and checked, the private folders of « Sans dossier »,
 * the proposals, the old folders found once, and the deletion of a session « Sans dossier » by
 * descriptors. Every answer is held to its shape in `test/fixtures/gui-l9a-api.ts`. Each test
 * works in a home, an agent directory and a data root of its own under the run's temporary folder.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { COALESCE_MS, ERRORS, FOLDERS_BYTES, type FolderView, Folders, homeQuestion, MAX_FOLDERS, MAX_MIGRATION, MAX_PATH, MAX_PINNED_SESSIONS, MAX_PROPOSALS, MAX_SHARING_LOOK } from "../gui/folders.ts";
import { ENTRIES_PER_YIELD, MAX_MEASURED, measurePrivate, removePrivate } from "../gui/private-removal.ts";
import { draftOf } from "../gui/page/listing.js";
import { GuiError } from "../gui/protocol.ts";
import { type Said, said } from "../gui/said.ts";
import { makeSessionFolder } from "../gui/sessions.ts";
import { CHANGED, CHECKED, check, DELETED, FOLDERS, MEASURED, MIGRATED, NOTHING, PROPOSAL, PROPOSAL_ANSWERED, type Shape } from "./fixtures/gui-l9a-api.ts";
import { LEASES, leased } from "./fixtures/lease-holder.ts";

const shaped = (shape: Shape, value: unknown, what = ""): void => assert.deepEqual(check(shape, value), [], `${what} ${JSON.stringify(value)?.slice(0, 400)}`);

/** A home, an agent directory, a data root and a starting folder of their own; `open` reads the folders as a server started there would. */
function world() {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-gui-folders-")));
	const home = path.join(root, "home");
	const agent = path.join(home, ".pi", "agent");
	const xdg = path.join(root, "data");
	const data = path.join(xdg, "sepia");
	const start = path.join(home, "start");
	mkdirSync(start, { recursive: true });
	const env: NodeJS.ProcessEnv = { HOME: home, XDG_DATA_HOME: xdg };
	const logged: string[] = [];
	const file = path.join(agent, "sepia", "gui-folders.json");
	const folder = (name: string): string => {
		const at = path.join(home, name);
		mkdirSync(at, { recursive: true });
		return at;
	};
	return { root, home, agent, data, start, env, said: logged, file, folder, open: (now?: () => number) => Folders.open({ agent, env, start, log: (text) => logged.push(text), ...(now ? { now } : {}) }) };
}

/** The status and the code a promise or a call is refused with, and the said text whole. */
async function refused(run: () => unknown): Promise<{ status: number; code: string; said?: Said }> {
	try {
		await run();
	} catch (error) {
		assert.ok(error instanceof GuiError, `not a GuiError: ${String(error)}`);
		const caught = { status: error.status, code: error.said.code };
		Object.defineProperty(caught, "said", { value: error.said, enumerable: false });
		return caught;
	}
	assert.fail("not refused");
}

/** The codes of what the folders' notice says, in order. */
/** The code of why a deletion stopped. */
const reasonOf = (stopped: { code: string; said?: Said }): string => {
	assert.equal(stopped.code, "removal.stopped");
	return (stopped.said!.params.reason as Said).code;
};
const noticed = (folders: { view(): { notice: Said[] | null } }): string[] => (folders.view().notice ?? []).map((text) => text.code);

const writeFile = (w: ReturnType<typeof world>, value: unknown): void => {
	mkdirSync(path.dirname(w.file), { recursive: true });
	writeFileSync(w.file, typeof value === "string" ? value : JSON.stringify(value));
};
const entry = (id: string, at: string, extra: Record<string, unknown> = {}) => ({ id, path: at, name: null, pinned: false, order: null, folded: false, added: 1, lastActivity: null, lastUsed: null, ...extra });
const ID = (letter: string) => `f_${letter.repeat(22)}`;
const digest = (cwd: string) => createHash("sha256").update(cwd).digest("hex").slice(0, 32);
const header = (cwd: string) => `${JSON.stringify({ type: "session", version: 3, id: "s1", timestamp: "2026-11-25T10:00:00.000Z", cwd })}\n`;

describe("the file of the GUI's folders", () => {
	it("is written at the first change alone: the starting folder is kept in memory until then", async () => {
		const w = world();
		const folders = await w.open();
		const view = folders.view();
		shaped(FOLDERS, view);
		assert.deepEqual(view.start, { path: w.start, label: "start" });
		assert.deepEqual(view.folders, []);
		assert.equal(existsSync(w.file), false);
		assert.equal(existsSync(path.join(w.agent, "sepia")), false);
		await folders.look();
		assert.equal(existsSync(w.file), false);
		const added = await folders.add(w.start);
		assert.equal(added.path, w.start);
		assert.equal(statSync(w.file).mode & 0o777, 0o600);
		assert.equal(statSync(path.join(w.agent, "sepia")).mode & 0o777, 0o700);
		assert.equal(folders.view().start, null);
		const again = await w.open();
		assert.deepEqual(again.view().folders.map((each) => each.id), [added.id]);
		// Only the file stands: no draft is left beside it.
		assert.deepEqual(readdirSync(path.join(w.agent, "sepia")), ["gui-folders.json"]);
	});

	it("writes a change of name, pin, fold or order at once, and the times of activity and use within COALESCE_MS", async () => {
		const w = world();
		let now = 1000;
		const folders = await w.open(() => now);
		const added = await folders.add(w.folder("a"));
		const saved = () => JSON.parse(readFileSync(w.file, "utf8"));
		// A write replaces the file by a new one, never writes into it: a mode another hand gave it does not stay.
		chmodSync(w.file, 0o644);
		const before = statSync(w.file).ino;
		shaped(CHANGED, folders.change({ id: added.id, name: "  Projet A  " }));
		assert.equal(saved().folders[0].name, "Projet A");
		assert.notEqual(statSync(w.file).ino, before);
		assert.equal(statSync(w.file).mode & 0o777, 0o600);
		folders.change({ id: added.id, pinned: true });
		folders.change({ id: added.id, folded: true });
		folders.change({ id: "private", order: 3 });
		assert.deepEqual([saved().folders[0].pinned, saved().folders[0].folded, saved().private.order], [true, true, 3]);
		now = 5000;
		assert.equal(folders.activity(added.id), true);
		assert.equal(folders.used("private"), true);
		assert.equal(saved().folders[0].lastActivity, null, "an activity waits for the next write");
		assert.ok(COALESCE_MS <= 5000);
		folders.flush();
		assert.equal(saved().folders[0].lastActivity, 5000);
		assert.equal(saved().private.lastUsed, 5000);
	});

	it("reads every field checked and bounded: an entry with a wrong field is dropped and counted, an unknown field is not kept, and the file is not written over until a change", async () => {
		const w = world();
		const good = w.folder("good");
		const other = w.folder("other");
		const text = JSON.stringify({
			version: 1,
			folders: [
				entry(ID("A"), good, { evil: "<script>", name: "Bon" }),
				entry("f_forged", other),
				entry(ID("B"), "relative/path"),
				entry(ID("C"), `${other}/../other`),
				entry(ID("D"), `${other}\u0007x`),
				entry(ID("E"), path.join(w.agent, "sepia")),
				entry(ID("F"), "/etc"),
				entry(ID("G"), "/"),
				entry(ID("A"), other),
				entry(ID("H"), good),
				entry(ID("I"), other, { name: "x".repeat(81) }),
				entry(ID("J"), other, { name: "a\u0007" }),
				entry(ID("K"), other, { order: -1 }),
				entry(ID("L"), other, { added: "now" }),
				entry(ID("M"), path.join(w.data, "gui-private", "x")),
				entry(ID("N"), path.join(w.data, "store", "x")),
				entry(ID("O"), other),
			],
			private: { pinned: "yes" },
			pinnedSessions: [{ folder: ID("A"), file: "a.jsonl" }, { folder: ID("Z"), file: "b.jsonl" }, { folder: ID("A"), file: "../c.jsonl" }, { folder: "private", file: "d.jsonl" }, { folder: ID("A"), file: "a.jsonl" }],
			migrated: true,
			unknown: 1,
		});
		writeFile(w, text);
		const folders = await w.open();
		const view = folders.view();
		shaped(FOLDERS, view);
		assert.deepEqual(view.folders.map((each) => [each.id, each.path, each.name]), [[ID("A"), good, "Bon"], [ID("O"), other, null]]);
		assert.deepEqual(view.notice, [said("notice.dropped", { count: 19 })]);
		assert.deepEqual(folders.pinnedOf(ID("A")), ["a.jsonl"]);
		assert.deepEqual(folders.pinnedOf("private"), ["d.jsonl"]);
		assert.equal(view.private.pinned, false);
		assert.equal(readFileSync(w.file, "utf8"), text);
		folders.change({ id: ID("A"), pinned: true });
		const saved = JSON.parse(readFileSync(w.file, "utf8"));
		assert.deepEqual(Object.keys(saved), ["version", "folders", "private", "pinnedSessions", "migrated"]);
		assert.deepEqual(Object.keys(saved.folders[0]), ["id", "path", "name", "pinned", "order", "folded", "added", "lastActivity", "lastUsed"]);
	});

	it("holds a list at its bounds within FOLDERS_BYTES, written whole and read back: MAX_FOLDERS paths of MAX_PATH bytes, names of 80 characters, MAX_PINNED_SESSIONS pins; one folder more is dropped", async () => {
		const w = world();
		const paths = Array.from({ length: MAX_FOLDERS + 1 }, (_, index) => {
			const head = `/${index}`;
			return head + '"'.repeat(MAX_PATH - Buffer.byteLength(head));
		});
		assert.equal(Buffer.byteLength(paths[0]), MAX_PATH);
		const pinFile = (index: number) => `${String(index).padStart(3, "0")}${'"'.repeat(255 - 3 - 6)}.jsonl`;
		writeFile(w, {
			version: 1,
			folders: paths.map((at, index) => entry(`f_${String(index).padStart(22, "x")}`, at, { name: "𝄞".repeat(80), order: index, lastActivity: 8.64e15, lastUsed: 8.64e15 })),
			private: { pinned: true, order: 1, folded: true, lastActivity: 1, lastUsed: 1 },
			pinnedSessions: Array.from({ length: MAX_PINNED_SESSIONS }, (_, index) => ({ folder: `f_${String(index).padStart(22, "x")}`, file: pinFile(index) })),
			migrated: true,
		});
		const folders = await w.open();
		assert.equal(folders.view().folders.length, MAX_FOLDERS);
		assert.deepEqual(folders.view().notice, [said("notice.dropped", { count: 1 })]);
		folders.change({ id: "private", folded: false });
		const size = statSync(w.file).size;
		assert.ok(size <= FOLDERS_BYTES && size > 2 * 1024 * 1024, `${size}`);
		const again = await w.open();
		assert.equal(again.view().notice, null);
		assert.deepEqual(again.view(), { ...folders.view(), notice: null });
		assert.equal(again.pinnedOf(`f_${"0".padStart(22, "x")}`).length, 1);
		await assert.rejects(() => again.add(w.folder("one-more")), (error: GuiError) => error.status === 409 && error.said.code === ERRORS.tooManyFolders);
	});

	for (const [what, text] of [
		["no JSON", "{ not json"],
		["of another schema: an array", "[]"],
		["of another schema: a version that is text", '{"version":"1","folders":[]}'],
		["of another schema: folders that are no list", '{"version":1,"folders":{}}'],
	] as const) {
		it(`is set aside when it is ${what}, and the list starts again`, async () => {
			const w = world();
			writeFile(w, text);
			const folders = await w.open(() => Date.UTC(2026, 10, 25, 14, 0, 0));
			const view = folders.view();
			shaped(FOLDERS, view);
			assert.deepEqual(view.folders, []);
			assert.equal(existsSync(w.file), false);
			const aside = path.join(path.dirname(w.file), "gui-folders.json.illisible-2026-11-25T14-00-00-000Z");
			assert.equal(readFileSync(aside, "utf8"), text);
			assert.deepEqual(view.notice, [said(what === "no JSON" ? "notice.notJsonSetAside" : "notice.otherSchemaSetAside", { aside: "gui-folders.json.illisible-2026-11-25T14-00-00-000Z" })]);
			await folders.add(w.folder("a"));
			assert.equal(JSON.parse(readFileSync(w.file, "utf8")).folders.length, 1);
		});
	}

	it("is read and never written when it is of a newer version", async () => {
		const w = world();
		const text = JSON.stringify({ version: 2, folders: [entry(ID("A"), w.folder("a"))], migrated: true, more: "of a later sepia" });
		writeFile(w, text);
		const folders = await w.open();
		assert.equal(folders.view().folders.length, 1);
		assert.equal(folders.writes, false);
		assert.deepEqual(noticed(folders), ["notice.newer"]);
		folders.change({ id: ID("A"), name: "Nouveau" });
		await folders.add(w.folder("b"));
		assert.equal(folders.view().folders.length, 2);
		assert.equal(readFileSync(w.file, "utf8"), text);
	});

	it("is not read, nor written over, when it is a link, a pipe or too large, and that is said", async () => {
		for (const kind of ["link", "pipe", "large"] as const) {
			const w = world();
			mkdirSync(path.dirname(w.file), { recursive: true });
			const target = path.join(w.root, "target.json");
			writeFileSync(target, JSON.stringify({ version: 1, folders: [entry(ID("A"), w.folder("a"))] }));
			if (kind === "link") symlinkSync(target, w.file);
			else if (kind === "pipe") assert.equal(spawnSync("mkfifo", [w.file]).status, 0);
			else {
				writeFileSync(w.file, "");
				truncateSync(w.file, 2 * 1024 * 1024 * 1024);
			}
			const began = Date.now();
			const folders = await w.open();
			assert.ok(Date.now() - began < 5000, kind);
			assert.deepEqual(folders.view().folders, [], kind);
			assert.deepEqual(folders.view().notice, [kind === "large" ? said("notice.fileTooLarge", { file: w.file, bytes: FOLDERS_BYTES }) : said("notice.fileNotRegular", { file: w.file })], kind);
			assert.equal(FOLDERS_BYTES, 3145728);
			await folders.add(w.folder("b"));
			const stats = lstatSync(w.file);
			if (kind === "link") assert.ok(stats.isSymbolicLink());
			else if (kind === "pipe") assert.ok(stats.isFIFO());
			else assert.equal(stats.size, 2 * 1024 * 1024 * 1024);
			assert.equal(JSON.parse(readFileSync(target, "utf8")).folders.length, 1, kind);
		}
	});

	it("is not read, nor written, while another program holds a lease on it, and that is said", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const w = world();
		const text = JSON.stringify({ version: 1, folders: [entry(ID("A"), w.folder("a"))] });
		writeFile(w, text);
		const holder = await leased(w.file, 120);
		try {
			const began = Date.now();
			const folders = await w.open();
			assert.ok(Date.now() - began < 5000);
			assert.deepEqual(folders.view().notice, [said("notice.fileHeld", { file: w.file })]);
			assert.equal(folders.writes, false);
		} finally {
			holder.end();
		}
		assert.equal(readFileSync(w.file, "utf8"), text);
	});
});

describe("a typed path", () => {
	it("is refused, with its status and its text, when it is no absolute path, too long, holds a NUL or a control character, or names another user's home", async () => {
		const w = world();
		const folders = await w.open();
		for (const typed of ["relative/x", "", "~root", "~root/x", "./x", 42, null, "/a\0b", "/a\u0007b", "/a\nb"]) assert.deepEqual(await refused(() => folders.check(typed)), { status: 400, code: ERRORS.invalid }, JSON.stringify(typed));
		assert.deepEqual(await refused(() => folders.check(`/${"a".repeat(MAX_PATH)}`)), { status: 400, code: ERRORS.tooLong });
		assert.deepEqual(await refused(() => folders.check(`~/${"a".repeat(MAX_PATH - 2)}`)), { status: 400, code: ERRORS.tooLong });
	});

	it("is refused when it is not there, no folder, a pipe, or a folder the user cannot read or enter", async () => {
		const w = world();
		const folders = await w.open();
		assert.deepEqual(await refused(() => folders.check(path.join(w.home, "none"))), { status: 404, code: ERRORS.missing });
		writeFileSync(path.join(w.home, "file"), "x");
		symlinkSync(path.join(w.home, "file"), path.join(w.home, "to-file"));
		assert.equal(spawnSync("mkfifo", [path.join(w.home, "fifo")]).status, 0);
		for (const name of ["file", "to-file", "fifo"]) assert.deepEqual(await refused(() => folders.check(path.join(w.home, name))), { status: 422, code: ERRORS.notAFolder }, name);
		const closed = w.folder("closed");
		mkdirSync(path.join(closed, "inner"));
		chmodSync(closed, 0o000);
		assert.deepEqual(await refused(() => folders.check(closed)), { status: 403, code: ERRORS.unreadable });
		assert.deepEqual(await refused(() => folders.check(path.join(closed, "inner"))), { status: 403, code: ERRORS.unreadable });
		const readOnly = w.folder("not-enterable");
		chmodSync(readOnly, 0o600);
		assert.deepEqual(await refused(() => folders.check(readOnly)), { status: 403, code: ERRORS.unreadable });
		chmodSync(closed, 0o700);
		chmodSync(readOnly, 0o700);
	});

	it("is refused when it is one of sepia's own folders: the agent directory and below, the data root and below, and every folder that holds one of them but the home folder", async () => {
		const w = world();
		const folders = await w.open();
		for (const at of [w.agent, path.join(w.agent, "sepia", "gui-sessions"), path.join(w.data, "store", "x"), path.join(w.data, "gui-private"), path.join(w.data, "gui-private", "A".repeat(22)), w.data, path.join(w.data, "run"), path.dirname(w.data), path.join(w.home, ".pi"), path.dirname(w.agent)]) {
			mkdirSync(at, { recursive: true });
			assert.deepEqual(await refused(() => folders.check(at)), { status: 422, code: ERRORS.internal }, at);
		}
		// Reached through a link, the folder is the one the link leads to.
		symlinkSync(w.agent, path.join(w.home, "agent-link"));
		assert.deepEqual(await refused(() => folders.check(path.join(w.home, "agent-link"))), { status: 422, code: ERRORS.internal });
		assert.deepEqual(await refused(() => folders.check("~/.pi/agent")), { status: 422, code: ERRORS.internal });
		assert.deepEqual(await refused(() => folders.check("~/.pi")), { status: 422, code: ERRORS.internal });
		// The default data root, under the home folder, and the folders above it.
		const local = world();
		const byDefault = await Folders.open({ agent: local.agent, env: { HOME: local.home }, start: local.start, log: () => {} });
		for (const at of [path.join(local.home, ".local", "share", "sepia"), path.join(local.home, ".local", "share"), path.join(local.home, ".local")]) {
			mkdirSync(at, { recursive: true });
			assert.deepEqual(await refused(() => byDefault.check(at)), { status: 422, code: ERRORS.internal }, at);
			assert.deepEqual(await refused(() => byDefault.add(at)), { status: 422, code: ERRORS.internal }, at);
		}
		mkdirSync(path.join(local.home, ".local", "state"), { recursive: true });
		assert.equal((await byDefault.check(path.join(local.home, ".local", "state"))).confirm, null, "a folder beside them is no folder of sepia's");
		// The home folder holds them, and is asked about.
		assert.deepEqual((await folders.check("~")).confirm, homeQuestion(w.home));
		// The launcher's files under XDG_RUNTIME_DIR, and the folders that hold them.
		const run = world();
		const runtime = path.join(run.root, "run-user");
		const withRuntime = await Folders.open({ agent: run.agent, env: { ...run.env, XDG_RUNTIME_DIR: runtime }, start: run.start, log: () => {} });
		for (const at of [path.join(runtime, "sepia", "gui-0000"), path.join(runtime, "sepia"), runtime]) {
			mkdirSync(at, { recursive: true });
			assert.deepEqual(await refused(() => withRuntime.check(at)), { status: 422, code: ERRORS.internal }, at);
		}
		mkdirSync(path.join(runtime, "other"), { recursive: true });
		assert.equal((await withRuntime.check(path.join(runtime, "other"))).confirm, null, "a folder beside it is no folder of sepia's");
	});

	it("is refused when it is too wide for a session: / and the system's folders, and a folder that holds the home folder", async () => {
		const w = world();
		const folders = await w.open();
		for (const at of [w.root, path.join(w.home, "..")]) assert.deepEqual(await refused(() => folders.check(at)), { status: 422, code: ERRORS.tooWide }, at);
		for (const at of ["/", "/etc", "/usr", "/var", "/proc", "/dev", "/bin", "/sbin", "/lib", "/usr/bin", "/usr/lib"]) {
			if (!existsSync(at)) continue;
			assert.deepEqual(await refused(() => folders.check(at)), { status: 422, code: ERRORS.tooWide }, at);
		}
		assert.deepEqual(await refused(() => folders.check("/etc/..")), { status: 422, code: ERRORS.tooWide });
	});

	it("is answered by its real path and its label alone, the home folder with the question to put first", async () => {
		const w = world();
		const folders = await w.open();
		const real = w.folder("projects/real");
		symlinkSync(real, path.join(w.home, "through"));
		const checked = await folders.check(path.join(w.home, "through"));
		shaped(CHECKED, checked);
		assert.deepEqual(checked, { path: real, label: "real", known: null, confirm: null });
		assert.deepEqual(await folders.check("~/projects/real"), checked);
		const home = await folders.check("~");
		shaped(CHECKED, home);
		assert.deepEqual(home, { path: w.home, label: "home", known: null, confirm: homeQuestion(w.home) });
		assert.deepEqual(homeQuestion("/home/jo"), { code: "folder.home", params: { home: "/home/jo" } });
		const added = await folders.add(path.join(w.home, "through"));
		assert.equal(added.path, real, "the real path is kept, never the typed one");
		assert.equal(JSON.parse(readFileSync(w.file, "utf8")).folders[0].path, real);
		folders.change({ id: added.id, name: "Réel" });
		assert.deepEqual(await folders.check(real), { path: real, label: "Réel", known: added.id, confirm: null });
	});
});

describe("the folders added", () => {
	it("add a folder once by its real path, whatever adds it at the same time and by whatever path", async () => {
		const w = world();
		const folders = await w.open();
		const real = w.folder("same");
		symlinkSync(real, path.join(w.home, "alias"));
		const added = await Promise.all([folders.add(real), folders.add(path.join(w.home, "alias")), folders.add("~/same")]);
		assert.equal(new Set(added.map((each) => each.id)).size, 1);
		assert.equal(folders.view().folders.length, 1);
	});

	it("add a folder by the real path that was checked, never resolved again: a link put in its place since is refused, and so is a folder of sepia's", async () => {
		const w = world();
		const folders = await w.open();
		const checked = await folders.check(w.folder("x"));
		const elsewhere = w.folder("y");
		renameSync(checked.path, path.join(w.home, "x.moved"));
		symlinkSync(elsewhere, checked.path);
		assert.deepEqual(await refused(() => folders.addReal(checked.path)), { status: 409, code: ERRORS.gone });
		assert.deepEqual(folders.view().folders, []);
		rmdirSync(path.join(w.home, "x.moved"));
		assert.deepEqual(await refused(() => folders.addReal(w.agent)), { status: 422, code: ERRORS.internal });
		assert.deepEqual(await refused(() => folders.addReal("relative")), { status: 400, code: ERRORS.invalid });
		assert.deepEqual(await refused(() => folders.addReal(w.home)), { status: 428, code: "folder.home" });
		assert.equal((await folders.addReal(elsewhere)).path, elsewhere);
	});

	it("add the home folder only once confirmed", async () => {
		const w = world();
		const folders = await w.open();
		assert.deepEqual(await refused(() => folders.add("~")), { status: 428, code: "folder.home" });
		assert.equal(folders.view().folders.length, 0);
		assert.equal((await folders.add("~", { confirmed: true })).path, w.home);
	});

	it("say a failed write once, whatever the failures that follow, and no longer once a write succeeds", async (t) => {
		const w = world();
		const folders = await w.open();
		const added = await folders.add(w.folder("a"));
		t.mock.timers.enable({ apis: ["setTimeout"] });
		chmodSync(path.dirname(w.file), 0o500);
		try {
			for (let index = 1; index <= 3; index++) {
				assert.equal(folders.activity(added.id, index * 1000), true);
				t.mock.timers.tick(COALESCE_MS);
			}
		} finally { chmodSync(path.dirname(w.file), 0o700); }
		assert.deepEqual(folders.view().notice, [said("notice.activityNotWritten", { detail: "EACCES" })]);
		folders.change({ id: added.id, folded: true });
		assert.equal(folders.view().notice, null);
	});

	it("are changed one field at a time, a name checked, « Sans dossier » never renamed", async () => {
		const w = world();
		const folders = await w.open();
		const added = await folders.add(w.folder("a"));
		for (const name of ["x".repeat(81), "a\u0007b", 3]) assert.deepEqual(await refused(() => folders.change({ id: added.id, name })), { status: 400, code: ERRORS.badName }, String(name));
		assert.equal((folders.change({ id: added.id, name: "𝄞".repeat(80) }).folder as FolderView).label, "𝄞".repeat(80));
		const restored = folders.change({ id: added.id, name: null });
		shaped(CHANGED, restored);
		assert.equal((restored.folder as FolderView).label, "a");
		assert.equal((folders.change({ id: added.id, name: "   " }).folder as FolderView).label, "a");
		assert.deepEqual(await refused(() => folders.change({ id: "private", name: "Privé" })), { status: 400, code: ERRORS.privateName });
		assert.deepEqual(await refused(() => folders.change({ id: ID("Q"), pinned: true })), { status: 404, code: ERRORS.unknownFolder });
		for (const body of [{ id: added.id, pinned: true, folded: true }, { id: added.id }, { id: added.id, path: "/x" }, { id: added.id, pinned: "yes" }, { id: added.id, order: 1.5 }, "x"]) assert.equal((await refused(() => folders.change(body))).status, 400, JSON.stringify(body));
		const changed = folders.change({ id: "private", pinned: true });
		shaped(CHANGED, changed);
		assert.equal(changed.folder.id, "private");
	});

	it("are forgotten without a thing deleted, their pins with them, never while a thread works there, and « Sans dossier » never", async () => {
		const w = world();
		const folders = await w.open();
		const at = w.folder("a");
		writeFileSync(path.join(at, "keep.txt"), "x");
		const added = await folders.add(at);
		folders.pinSession(added.id, "s.jsonl", true);
		assert.deepEqual(await refused(() => folders.forget({ id: "private" }, () => false)), { status: 400, code: ERRORS.privateForget });
		assert.deepEqual(await refused(() => folders.forget({ id: added.id }, (id) => id === added.id)), { status: 409, code: ERRORS.open });
		assert.deepEqual(await refused(() => folders.forget({ id: ID("Q") }, () => false)), { status: 404, code: ERRORS.unknownFolder });
		shaped(NOTHING, folders.forget({ id: added.id }, () => false));
		assert.deepEqual(folders.view().folders, []);
		assert.deepEqual(JSON.parse(readFileSync(w.file, "utf8")).pinnedSessions, []);
		assert.equal(readFileSync(path.join(at, "keep.txt"), "utf8"), "x");
	});

	it("pin MAX_PINNED_SESSIONS sessions at most, each by a file name of its group", async () => {
		const w = world();
		const folders = await w.open();
		const added = await folders.add(w.folder("a"));
		for (let index = 0; index < MAX_PINNED_SESSIONS; index++) shaped(NOTHING, folders.pinSession(index % 2 ? "private" : added.id, `${index}.jsonl`, true));
		assert.deepEqual(await refused(() => folders.pinSession(added.id, "one-more.jsonl", true)), { status: 409, code: ERRORS.tooManyPins });
		for (const name of ["../x.jsonl", "x.txt", "a/b.jsonl", ".jsonl", `${"x".repeat(250)}.jsonl`]) assert.equal((await refused(() => folders.pinSession(added.id, name, false))).status, 400, name);
		assert.deepEqual(await refused(() => folders.pinSession(ID("Q"), "x.jsonl", true)), { status: 404, code: ERRORS.unknownFolder });
		folders.pinSession(added.id, "0.jsonl", false);
		folders.pinSession(added.id, "one-more.jsonl", true);
		assert.equal(JSON.parse(readFileSync(w.file, "utf8")).pinnedSessions.length, MAX_PINNED_SESSIONS);
	});

	it("are looked at without blocking, and a folder that went, or whose path now leads elsewhere, serves no new session", async () => {
		const w = world();
		const folders = await w.open();
		const at = w.folder("a");
		const added = await folders.add(at);
		const reopened = await w.open();
		assert.equal(reopened.view().folders[0].exists, null);
		assert.equal(await reopened.look(), true);
		assert.equal(reopened.view().folders[0].exists, true);
		shaped(FOLDERS, reopened.view());
		renameSync(at, path.join(w.home, "moved"));
		symlinkSync(path.join(w.home, "moved"), at);
		assert.deepEqual(await refused(() => reopened.usable(added.id)), { status: 409, code: ERRORS.gone });
		assert.equal(reopened.view().folders[0].exists, false);
		assert.deepEqual(await refused(() => reopened.usable(ID("Q"))), { status: 404, code: ERRORS.unknownFolder });
		// A folder taken out of the list during the look serves no session.
		const b = await reopened.add(w.folder("b"));
		const looking = reopened.usable(b.id);
		reopened.forget({ id: b.id }, () => false);
		assert.deepEqual(await refused(() => looking), { status: 404, code: ERRORS.unknownFolder });
	});

	it("keep their sessions where L4 kept them, by the digest of the real path, a header accepted by its folder alone", async () => {
		const w = world();
		const folders = await w.open();
		const added = await folders.add(w.folder("a"));
		const group = folders.sessionFolderFor(added.id);
		assert.equal(group.dir, path.join(w.agent, "sepia", "gui-sessions", digest(added.path)));
		assert.equal(group.accepts(added.path), true);
		assert.equal(group.accepts(path.join(w.home, "b")), false);
		const privateGroup = folders.sessionFolderFor("private");
		assert.equal(privateGroup.dir, path.join(w.agent, "sepia", "gui-sessions", "private"));
		assert.equal(privateGroup.accepts(added.path), false);
		assert.throws(() => folders.sessionFolderFor(ID("Q")), (error: GuiError) => error.status === 404);
	});
});

describe("the folders proposed", () => {
	it("are offered once each until the user's click, the oldest dropped past MAX_PROPOSALS, an added one never", async () => {
		const w = world();
		const folders = await w.open();
		const first = await folders.propose(w.folder("p0"));
		shaped(PROPOSAL, first);
		assert.deepEqual(await folders.propose(path.join(w.home, "p0")), first);
		for (let index = 1; index <= MAX_PROPOSALS; index++) await folders.propose(w.folder(`p${index}`));
		const view = folders.view();
		assert.equal(view.proposals.length, MAX_PROPOSALS);
		assert.ok(!view.proposals.some((proposal) => proposal.id === first!.id));
		assert.equal(existsSync(w.file), false, "a proposal writes nothing");
		const added = await folders.add(w.folder("taken"));
		assert.equal(await folders.propose(added.path), undefined);
		assert.equal((await refused(() => folders.propose("/etc"))).status, 422);
	});

	it("have no starting folder for a server the desktop starts: nothing checked nor said, and the draft takes the folder used last, else « Sans dossier »", async () => {
		const w = world();
		const folders = await Folders.open({ agent: w.agent, env: w.env, log: (text) => w.said.push(text) });
		const view = folders.view();
		shaped(FOLDERS, view);
		assert.equal(view.start, null);
		assert.equal(view.notice, null);
		assert.deepEqual(w.said, []);
		assert.deepEqual(draftOf(view, null).choice, { private: true });
		// The folder the server would have started in is a proposal like any other.
		assert.equal((await folders.propose(w.start))?.path, w.start);
		const older = await folders.add(w.folder("older"));
		const last = await folders.add(w.folder("last"));
		folders.used(older.id, 1000);
		folders.used(last.id, 2000);
		assert.deepEqual(draftOf(folders.view(), null).choice, { folder: last.id });
		// A start that cannot serve is said where one is given; none is said where none is.
		const refused = world();
		await Folders.open({ agent: refused.agent, env: refused.env, start: refused.data, log: (text) => refused.said.push(text) });
		assert.equal(refused.said.length, 1, refused.said.join(" "));
	});

	it("never offer the folder the server started in, which is the draft's default already", async () => {
		const w = world();
		const folders = await w.open();
		assert.notEqual(folders.view().start, null);
		assert.equal(await folders.propose(w.start), undefined);
		assert.deepEqual(folders.view().proposals, []);
	});

	it("are added on acceptance, checked again, or dropped", async () => {
		const w = world();
		const folders = await w.open();
		const one = (await folders.propose(w.folder("one")))!;
		const two = (await folders.propose(w.folder("two")))!;
		const answered = await folders.acceptProposal({ id: one.id, accept: true });
		shaped(PROPOSAL_ANSWERED, answered);
		assert.equal(answered.folder?.path, one.path);
		const dropped = await folders.acceptProposal({ id: two.id, accept: false });
		shaped(PROPOSAL_ANSWERED, dropped);
		assert.deepEqual(dropped, { folder: null });
		assert.deepEqual(folders.view().proposals, []);
		assert.deepEqual(await refused(() => folders.acceptProposal({ id: one.id, accept: true })), { status: 404, code: ERRORS.noProposal });
		const gone = (await folders.propose(w.folder("gone")))!;
		rmdirSync(gone.path);
		assert.deepEqual(await refused(() => folders.acceptProposal({ id: gone.id, accept: true })), { status: 409, code: ERRORS.gone });
		// The folder shown is the one added, or none: a link put in its place leads elsewhere.
		const swapped = (await folders.propose(w.folder("shown")))!;
		const elsewhere = w.folder("elsewhere");
		renameSync(swapped.path, path.join(w.home, "shown.moved"));
		symlinkSync(elsewhere, swapped.path);
		assert.deepEqual(await refused(() => folders.acceptProposal({ id: swapped.id, accept: true })), { status: 409, code: ERRORS.gone });
		assert.ok(!folders.view().folders.some((folder) => folder.path === elsewhere));
		const home = (await folders.propose("~"))!;
		assert.equal((await refused(() => folders.acceptProposal({ id: home.id, accept: true }))).status, 428);
		assert.equal((await folders.acceptProposal({ id: home.id, accept: true, confirmed: true })).folder?.path, w.home);
	});
});

describe("the old folders of the GUI's sessions", () => {
	/** `count` old folders whose newest session names them, and decoys that name nothing the scan may offer. */
	function oldFolders(w: ReturnType<typeof world>, count: number): string[] {
		const sessions = path.join(w.agent, "sepia", "gui-sessions");
		const made: string[] = [];
		const keep = (cwd: string, name = digest(cwd), body = header(cwd)) => {
			mkdirSync(path.join(sessions, name), { recursive: true });
			writeFileSync(path.join(sessions, name, "2026-11-20_a.jsonl"), body);
			writeFileSync(path.join(sessions, name, "2026-11-21_b.jsonl"), body);
		};
		for (let index = 0; index < count; index++) {
			const cwd = w.folder(`old${index}`);
			keep(cwd);
			made.push(cwd);
		}
		keep(w.folder("mismatched"), digest("/elsewhere"));
		keep(path.join(w.home, "missing"));
		keep(path.join(w.agent, "sepia"));
		keep("/etc");
		keep(w.folder("not-a-session"), undefined, "{\"type\":\"message\"}\n");
		mkdirSync(path.join(sessions, "not-a-digest"));
		mkdirSync(path.join(sessions, "private"));
		const linked = w.folder("linked");
		mkdirSync(path.join(w.root, "elsewhere"));
		writeFileSync(path.join(w.root, "elsewhere", "x.jsonl"), header(linked));
		symlinkSync(path.join(w.root, "elsewhere"), path.join(sessions, digest(linked)));
		return made;
	}

	it("are found once, 20 of them, each offered with its sessions and never added before the user's click; « Ajouter » adds one, « Tout ajouter » the rest and writes `migrated`", async () => {
		const w = world();
		const made = oldFolders(w, 20);
		const folders = await w.open();
		const view = folders.view();
		shaped(FOLDERS, view);
		assert.deepEqual(view.migration?.folders.map((found) => found.path).sort(), [...made].sort());
		assert.ok(view.migration?.folders.every((found) => found.sessions === 2));
		assert.equal(view.migration?.more, 0);
		assert.deepEqual(view.folders, []);
		assert.equal(existsSync(w.file), false);
		const one = view.migration!.folders[0];
		const after = await folders.answerMigration({ add: [one.id] });
		shaped(MIGRATED, after);
		assert.deepEqual(after.folders.map((each) => each.path), [one.path]);
		assert.equal(after.migration?.folders.length, 19);
		assert.equal(JSON.parse(readFileSync(w.file, "utf8")).migrated, false);
		const again = await w.open();
		assert.equal(again.view().migration?.folders.length, 19, "the card comes back until « Tout ajouter » or « Ignorer »");
		const all = await again.answerMigration({ all: true });
		shaped(MIGRATED, all);
		assert.equal(all.folders.length, 20);
		assert.equal(all.migration, null);
		assert.equal(JSON.parse(readFileSync(w.file, "utf8")).migrated, true);
		assert.equal((await w.open()).view().migration, null);
	});

	it("are left on « Ignorer », which writes `migrated`, and nothing of them is touched", async () => {
		const w = world();
		oldFolders(w, 3);
		const folders = await w.open();
		const ignored = await folders.answerMigration({ ignore: true });
		shaped(MIGRATED, ignored);
		assert.equal(ignored.migration, null);
		assert.deepEqual(ignored.folders, []);
		assert.equal(JSON.parse(readFileSync(w.file, "utf8")).migrated, true);
		assert.equal(readdirSync(path.join(w.agent, "sepia", "gui-sessions")).length, 3 + 8);
		for (const body of [{}, { add: [] }, { add: ["m_x"] }, { all: true, ignore: true }]) assert.equal((await refused(() => folders.answerMigration(body))).status, 400, JSON.stringify(body));
	});

	it("are looked for among MAX_MIGRATION entries at most, the others counted", async () => {
		const w = world();
		const sessions = path.join(w.agent, "sepia", "gui-sessions");
		for (let index = 0; index < MAX_MIGRATION + 30; index++) {
			const cwd = w.folder(`many/${index}`);
			mkdirSync(path.join(sessions, digest(cwd)), { recursive: true });
			writeFileSync(path.join(sessions, digest(cwd), "a.jsonl"), header(cwd));
		}
		const view = (await w.open()).view();
		shaped(FOLDERS, view);
		assert.equal(view.migration?.folders.length, MAX_MIGRATION);
		assert.equal(view.migration?.more, 30);
	});

	it("ask before the home folder is added", async () => {
		const w = world();
		const sessions = path.join(w.agent, "sepia", "gui-sessions", digest(w.home));
		mkdirSync(sessions, { recursive: true });
		writeFileSync(path.join(sessions, "a.jsonl"), header(w.home));
		const folders = await w.open();
		assert.deepEqual(await refused(() => folders.answerMigration({ all: true })), { status: 428, code: "folder.home" });
		assert.equal((await folders.answerMigration({ all: true, confirmed: true })).folders[0].path, w.home);
	});

	it("are added by the path found, never resolved again: one a link was put in the place of since is left, and said", async () => {
		const w = world();
		const [old] = oldFolders(w, 1);
		const folders = await w.open();
		const found = folders.view().migration!.folders.find((each) => each.path === old)!;
		const elsewhere = w.folder("elsewhere-old");
		renameSync(old, path.join(w.home, "old.moved"));
		symlinkSync(elsewhere, old);
		const view = await folders.answerMigration({ add: [found.id] });
		assert.deepEqual(view.folders, []);
		assert.deepEqual(view.notice, [said("notice.migrationLeft", { left: [said("notice.migrationItem", { path: old, why: said(ERRORS.gone) })] })]);
	});
});

describe("the private folders of « Sans dossier »", () => {
	it("are made by the server alone, 0700, under the data root and outside the agent directory, whatever it is handed", async () => {
		const w = world();
		const folders = await w.open();
		const made = (folders.privateFolder as (from: unknown) => string)({ id: "AAAAAAAAAAAAAAAAAAAAAA", path: path.join(w.root, "chosen") });
		assert.equal(path.dirname(made), path.join(w.data, "gui-private"));
		assert.notEqual(path.basename(made), "AAAAAAAAAAAAAAAAAAAAAA");
		assert.equal(existsSync(path.join(w.root, "chosen")), false);
		assert.ok(!made.startsWith(`${w.agent}/`));
		for (const at of [made, path.join(w.data, "gui-private")]) assert.equal(statSync(at).mode & 0o777, 0o700, at);
		assert.equal(folders.isPrivateFolder(made), true);
		assert.notEqual(folders.privateFolder(), made);
		assert.deepEqual(await refused(() => folders.check(made)), { status: 422, code: ERRORS.internal });
	});

	it("are refused when a link stands in the place of their folder, and nothing is made where it leads", async () => {
		const w = world();
		const outside = path.join(w.root, "outside");
		mkdirSync(outside);
		mkdirSync(w.data, { recursive: true });
		symlinkSync(outside, path.join(w.data, "gui-private"));
		const folders = await w.open();
		assert.equal((await refused(() => folders.privateFolder())).status, 500);
		assert.deepEqual(readdirSync(outside), []);
	});

	it("are told by their shape, whether they stand or not, and made again for a session opened again", async () => {
		const w = world();
		const folders = await w.open();
		const made = folders.privateFolder();
		assert.equal(folders.isPrivateFolder(path.join(path.dirname(made), "short")), false);
		assert.equal(folders.isPrivateFolder(path.join(w.home, path.basename(made))), false);
		assert.equal(folders.isPrivateFolder(path.join(made, "sub")), false);
		rmdirSync(made);
		assert.equal(folders.isPrivateFolder(made), true);
		assert.equal(folders.privateFolderAgain(made), made);
		assert.equal(statSync(made).mode & 0o777, 0o700);
		assert.deepEqual(await refused(() => folders.privateFolderAgain(w.start)), { status: 409, code: ERRORS.notPrivate });
		rmdirSync(made);
		symlinkSync(w.start, made);
		assert.equal((await refused(() => folders.privateFolderAgain(made))).status, 500);
		assert.ok(lstatSync(made).isSymbolicLink());
		renameSync(made, path.join(w.root, "link-away"));
		folders.privateFolderAgain(made);
		writeFileSync(path.join(made, "kept.txt"), "x");
		folders.dropPrivateFolder(made);
		assert.ok(existsSync(path.join(made, "kept.txt")), "a private folder that holds something is never taken back");
		const empty = folders.privateFolder();
		folders.dropPrivateFolder(empty);
		assert.equal(existsSync(empty), false);
	});
});

describe("the deletion of a session « Sans dossier »", () => {
	/** A private folder, its session in `gui-sessions/private`, and a folder outside both that a link may lead to. */
	async function privateSession() {
		const w = world();
		const folders = await w.open();
		const made = folders.privateFolder();
		makeSessionFolder(w.agent, folders.privateSessions);
		const file = path.join(folders.privateSessions, "2026-11-25_x.jsonl");
		writeFileSync(file, header(made));
		const outside = path.join(w.root, "outside");
		mkdirSync(path.join(outside, "deep"), { recursive: true });
		writeFileSync(path.join(outside, "keep.txt"), "keep");
		writeFileSync(path.join(outside, "deep", "keep.txt"), "keep");
		return { w, folders, made, file, outside, outsideKept: () => readFileSync(path.join(outside, "keep.txt"), "utf8") === "keep" && readFileSync(path.join(outside, "deep", "keep.txt"), "utf8") === "keep" };
	}

	it("measures what it takes away, then removes the private folder and the session file, a link inside removed as a link and never followed", async () => {
		const p = await privateSession();
		mkdirSync(path.join(p.made, "src", "nested"), { recursive: true });
		writeFileSync(path.join(p.made, "src", "a.txt"), "12345");
		writeFileSync(path.join(p.made, "src", "nested", "b.txt"), "678");
		symlinkSync(p.outside, path.join(p.made, "to-outside"));
		symlinkSync(path.join(p.outside, "keep.txt"), path.join(p.made, "src", "to-file"));
		mkdirSync(path.join(p.made, "closed"));
		writeFileSync(path.join(p.made, "closed", "c.txt"), "9");
		chmodSync(path.join(p.made, "closed"), 0o000);
		p.folders.pinSession("private", path.basename(p.file), true);
		const measured = await p.folders.measurePrivate(p.made, p.file);
		shaped(MEASURED, measured);
		assert.deepEqual(measured, { files: 4, bytes: 8, bounded: true, kept: false }, "a closed folder is not opened to be measured");
		const deleted = await p.folders.deletePrivate(p.made, p.file);
		shaped(DELETED, deleted);
		assert.deepEqual(deleted, { files: 5, bytes: 9, kept: false });
		assert.equal(existsSync(p.made), false);
		assert.equal(existsSync(p.file), false);
		assert.ok(p.outsideKept());
		assert.deepEqual(p.folders.pinnedOf("private"), []);
	});

	it("leaves the outside as it is when a folder is turned into a link to it during the walk", async () => {
		const p = await privateSession();
		mkdirSync(path.join(p.made, "sub"));
		writeFileSync(path.join(p.made, "sub", "inner.txt"), "inner");
		const away = path.join(p.w.root, "moved-away");
		const deleted = await p.folders.deletePrivate(p.made, p.file, { between: (name) => {
			if (name.toString() !== "sub") return;
			renameSync(path.join(p.made, "sub"), away);
			symlinkSync(p.outside, path.join(p.made, "sub"));
		} });
		assert.deepEqual(deleted, { files: 1, bytes: 0, kept: false });
		assert.ok(p.outsideKept());
		assert.equal(readFileSync(path.join(away, "inner.txt"), "utf8"), "inner");
		assert.equal(existsSync(p.made), false);
	});

	it("stops, and removes nothing, when a link stands in the place of the folder of private folders or of the private folder", async () => {
		const p = await privateSession();
		writeFileSync(path.join(p.made, "kept.txt"), "x");
		const real = path.join(p.w.root, "real-private");
		renameSync(p.made, real);
		symlinkSync(p.outside, p.made);
		const stopped = await refused(() => p.folders.deletePrivate(p.made, p.file));
		assert.equal(stopped.status, 409);
		assert.deepEqual(stopped.said, said("removal.stopped", { reason: said("removal.whyPrivateNotAFolder", { detail: "ENOTDIR" }), left: said("removal.leftNothing", { where: p.made }) }));
		assert.ok(p.outsideKept());
		assert.ok(existsSync(p.file), "the session stays while its folder is not removed");
		const guiPrivate = p.folders.guiPrivate;
		renameSync(guiPrivate, path.join(p.w.root, "gui-private-away"));
		symlinkSync(path.join(p.w.root, "gui-private-away"), guiPrivate);
		for (const run of [() => p.folders.deletePrivate(p.made, p.file), () => p.folders.measurePrivate(p.made, p.file)]) assert.equal(reasonOf(await refused(run)), "removal.whyRootNotAFolder");
		assert.ok(existsSync(path.join(real, "kept.txt")));
	});

	it("stops when another folder is put under the private folder's name during the walk: that folder is left as it is", async () => {
		const p = await privateSession();
		writeFileSync(path.join(p.made, "f"), "x");
		const away = path.join(p.w.root, "taken-away");
		const stopped = await refused(() => p.folders.deletePrivate(p.made, p.file, { between: (name) => {
			if (name.toString() !== "f") return;
			renameSync(p.made, away);
			mkdirSync(p.made);
			writeFileSync(path.join(p.w.root, "marker"), "");
		} }));
		assert.equal(stopped.status, 409);
		assert.equal(reasonOf(stopped), "removal.whyReplaced");
		assert.ok(statSync(p.made).isDirectory(), "the folder put there stays");
		assert.deepEqual(readdirSync(away), [], "what the held folder held is removed");
		assert.ok(existsSync(p.file));
	});

	it("unlinks the session file only when it is a regular file: a link in its place stays, and so does what it leads to", async () => {
		const p = await privateSession();
		renameSync(p.file, path.join(p.w.root, "real-session.jsonl"));
		symlinkSync(path.join(p.outside, "keep.txt"), p.file);
		const stopped = await refused(() => p.folders.deletePrivate(p.made, p.file));
		assert.equal(stopped.status, 409);
		assert.equal(reasonOf(stopped), "removal.whySessionNotRegular");
		assert.ok(lstatSync(p.file).isSymbolicLink());
		assert.ok(p.outsideKept());
	});

	it("stops when the folder of private folders is another user's", async () => {
		assert.ok(statSync("/usr").uid !== process.getuid?.());
		const stopped = await refused(() => removePrivate({ guiPrivate: "/usr", id: "A".repeat(22) }));
		assert.equal(reasonOf(stopped), "removal.whyRootOtherUser");
	});

	it("is refused for a session of an added folder, and for a private session whose header names another folder", async () => {
		const p = await privateSession();
		const added = await p.folders.add(p.w.folder("added"));
		const group = p.folders.sessionFolderFor(added.id);
		makeSessionFolder(p.w.agent, group.dir);
		const theirs = path.join(group.dir, "a.jsonl");
		writeFileSync(theirs, header(added.path));
		for (const [cwd, file] of [[added.path, theirs], [added.path, p.file], [p.made, theirs], [path.join(p.w.home, path.basename(p.made)), p.file]]) {
			assert.deepEqual(await refused(() => p.folders.deletePrivate(cwd, file)), { status: 400, code: ERRORS.notPrivate }, `${cwd} ${file}`);
			assert.deepEqual(await refused(() => p.folders.measurePrivate(cwd, file)), { status: 400, code: ERRORS.notPrivate });
		}
		assert.ok(existsSync(theirs) && existsSync(p.file) && existsSync(p.made) && existsSync(added.path));
	});

	it("measures MAX_MEASURED entries at most, and says so", async () => {
		const p = await privateSession();
		for (let index = 0; index <= MAX_MEASURED; index++) writeFileSync(path.join(p.made, String(index)), "");
		assert.deepEqual(await measurePrivate({ guiPrivate: p.folders.guiPrivate, id: path.basename(p.made) }), { files: MAX_MEASURED, bytes: 0, bounded: true });
		assert.deepEqual(await p.folders.deletePrivate(p.made, p.file), { files: MAX_MEASURED + 1, bytes: 0, kept: false });
	});

	it("lets the server run while it measures and while it deletes, every ENTRIES_PER_YIELD entries", async () => {
		const p = await privateSession();
		for (let index = 0; index < 4 * ENTRIES_PER_YIELD; index++) writeFileSync(path.join(p.made, String(index)), "");
		for (const run of [() => p.folders.measurePrivate(p.made, p.file), () => p.folders.deletePrivate(p.made, p.file)]) {
			const order: string[] = [];
			setImmediate(() => order.push("the server"));
			const walking = Promise.resolve(run()).then(() => order.push("the walk"));
			await walking;
			assert.deepEqual(order, ["the server", "the walk"]);
		}
		assert.equal(existsSync(p.made), false);
	});

	it("stops past the entries one deletion looks at, and when the server stops, saying what is left", async () => {
		const p = await privateSession();
		for (let index = 0; index < 3 * ENTRIES_PER_YIELD; index++) writeFileSync(path.join(p.made, String(index)), "");
		const place = { guiPrivate: p.folders.guiPrivate, id: path.basename(p.made) };
		const cut = await refused(() => removePrivate(place, { most: ENTRIES_PER_YIELD }));
		assert.equal(cut.status, 409);
		assert.deepEqual((cut.said!.params.reason as Said), said("removal.whyTooMany", { most: ENTRIES_PER_YIELD }));
		assert.equal(readdirSync(p.made).length, 2 * ENTRIES_PER_YIELD);
		const stopped = await refused(() => removePrivate(place, { ending: () => true }));
		assert.equal(reasonOf(stopped), "removal.whyEnding");
		assert.equal(readdirSync(p.made).length, ENTRIES_PER_YIELD + 1);
		assert.ok(existsSync(p.file), "the session stays while its folder is not removed");
	});

	it("keeps the private folder while a thread or another session works in it, and takes it with the last session that names it", async () => {
		const p = await privateSession();
		writeFileSync(path.join(p.made, "work.txt"), "le travail du fork");
		// A fork works in the folder of the session it forked from.
		const fork = path.join(p.folders.privateSessions, "2026-11-25_fork.jsonl");
		writeFileSync(fork, header(p.made));
		const kept = { files: 0, bytes: 0, bounded: false, kept: true };
		assert.deepEqual(await p.folders.measurePrivate(p.made, p.file), kept);
		const first = await p.folders.deletePrivate(p.made, p.file);
		shaped(DELETED, first);
		assert.deepEqual(first, { files: 0, bytes: 0, kept: true });
		assert.deepEqual([existsSync(p.file), readFileSync(path.join(p.made, "work.txt"), "utf8")], [false, "le travail du fork"]);
		// A thread at work in it keeps it too, whatever names it.
		assert.deepEqual(await p.folders.measurePrivate(p.made, fork, { inUse: () => true }), kept);
		assert.deepEqual(await p.folders.deletePrivate(p.made, fork, { inUse: () => true }), { files: 0, bytes: 0, kept: true });
		assert.deepEqual([existsSync(fork), existsSync(path.join(p.made, "work.txt"))], [false, true]);
		// The last session that names it takes it.
		const last = path.join(p.folders.privateSessions, "2026-11-25_last.jsonl");
		writeFileSync(last, header(p.made));
		assert.deepEqual(await p.folders.measurePrivate(p.made, last), { files: 1, bytes: 18, bounded: false, kept: false });
		assert.deepEqual(await p.folders.deletePrivate(p.made, last), { files: 1, bytes: 18, kept: false });
		assert.equal(existsSync(p.made), false);
	});

	it("keeps the private folder when another session file cannot be read, and reads no link, no name that is no text and no other folder's header for it", async () => {
		const p = await privateSession();
		const other = path.join(p.folders.privateSessions, "2026-11-25_other.jsonl");
		// A header cut by the bound of what is read cannot be told.
		writeFileSync(other, `${JSON.stringify({ type: "session", version: 3, id: "s2", timestamp: "x", cwd: p.made, pad: "x".repeat(40 * 1024) })}\n`);
		assert.equal((await p.folders.measurePrivate(p.made, p.file)).kept, true);
		// Another folder's header, a link, a name that is no text, a file that is no session's: none keeps it.
		writeFileSync(other, header(path.join(p.folders.guiPrivate, "B".repeat(22))));
		symlinkSync(p.file, path.join(p.folders.privateSessions, "link.jsonl"));
		writeFileSync(Buffer.concat([Buffer.from(`${p.folders.privateSessions}/`), Buffer.from([0xff]), Buffer.from(".jsonl")]), header(p.made));
		writeFileSync(path.join(p.folders.privateSessions, "notes.txt"), header(p.made));
		assert.equal((await p.folders.measurePrivate(p.made, p.file)).kept, false);
		// One that cannot be read may name it.
		writeFileSync(other, header(p.made));
		chmodSync(other, 0o000);
		try { assert.equal((await p.folders.measurePrivate(p.made, p.file)).kept, true); } finally { chmodSync(other, 0o600); }
	});

	it("keeps the private folder past MAX_SHARING_LOOK other sessions, any of which may name it", async () => {
		const p = await privateSession();
		const elsewhere = header(path.join(p.folders.guiPrivate, "B".repeat(22)));
		for (let index = 1; index < MAX_SHARING_LOOK; index++) writeFileSync(path.join(p.folders.privateSessions, `${index}.jsonl`), elsewhere);
		assert.equal((await p.folders.measurePrivate(p.made, p.file)).kept, false, "the session itself and MAX_SHARING_LOOK - 1 others are looked at whole");
		writeFileSync(path.join(p.folders.privateSessions, "one-more.jsonl"), elsewhere);
		assert.equal((await p.folders.measurePrivate(p.made, p.file)).kept, true);
	});

	it("answers what went once the folder and the file are gone, when the pin cannot be written, and says so until the next write", async () => {
		const p = await privateSession();
		p.folders.pinSession("private", path.basename(p.file), true);
		const sepia = path.dirname(p.w.file);
		chmodSync(sepia, 0o500);
		let deleted: Awaited<ReturnType<typeof p.folders.deletePrivate>>;
		try {
			deleted = await p.folders.deletePrivate(p.made, p.file);
		} finally { chmodSync(sepia, 0o700); }
		assert.deepEqual(deleted, { files: 0, bytes: 0, kept: false });
		assert.deepEqual([existsSync(p.made), existsSync(p.file), p.folders.pinnedOf("private")], [false, false, []]);
		assert.deepEqual(p.folders.view().notice, [said("notice.pinNotWritten", { detail: "EACCES" })]);
		p.folders.change({ id: "private", folded: true });
		assert.equal(p.folders.view().notice, null);
		assert.deepEqual(JSON.parse(readFileSync(p.w.file, "utf8")).pinnedSessions, []);
	});

	const MOUNTS = spawnSync("unshare", ["-rm", "true"]).status === 0;
	const fixture = new URL("./fixtures/remove-private.ts", import.meta.url).pathname;
	/** The removal in a mount namespace of its own, where `mount` first mounts what the test asks. */
	const inMounts = (mount: string, args: string[]) => {
		const run = spawnSync("unshare", ["-rm", "sh", "-c", `${mount} && exec "$@"`, "sh", process.execPath, fixture, ...args], { encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL" });
		assert.equal(run.status, 0, run.stderr);
		return JSON.parse(run.stdout.trim().split("\n").pop() ?? "null") as { removed?: { files: number; bytes: number }; stopped?: string; status?: number };
	};

	it("stops, and removes nothing, when a mount point stands in the private folder: a folder mounted there, or another place bound there", { skip: MOUNTS ? false : "no mount namespace here (unshare -rm)" }, async () => {
		const p = await privateSession();
		writeFileSync(path.join(p.made, "a.txt"), "a");
		mkdirSync(path.join(p.made, "mounted"));
		mkdirSync(path.join(p.made, "bound"));
		const id = path.basename(p.made);
		for (const mount of [`mount -t tmpfs none '${p.made}/mounted'`, `mount --bind '${p.outside}' '${p.made}/bound'`]) {
			const result = inMounts(mount, [p.folders.guiPrivate, id]);
			assert.equal(result.status, 409, JSON.stringify(result));
			assert.match(result.stopped ?? "", /un point de montage se tient dans le dossier privé .* rien n’est supprimé/);
			assert.ok(existsSync(path.join(p.made, "a.txt")));
			assert.ok(p.outsideKept());
		}
	});

	it("stops at a folder of another device met on the way: one mounted during the walk, after the look at the mount points", { skip: MOUNTS ? false : "no mount namespace here (unshare -rm)" }, async () => {
		const p = await privateSession();
		mkdirSync(path.join(p.made, "later"));
		writeFileSync(path.join(p.made, "later", "kept.txt"), "x");
		const result = inMounts("true", [p.folders.guiPrivate, path.basename(p.made), "later", path.join(p.made, "later")]);
		assert.equal(result.status, 409, JSON.stringify(result));
		assert.match(result.stopped ?? "", /^La suppression s’est arrêtée \(un point de montage\) : « later » et ce qui n’a pas encore été supprimé restent dans /);
		assert.ok(existsSync(path.join(p.made, "later", "kept.txt")));
	});
});
