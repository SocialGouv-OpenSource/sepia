/**
 * The saved sessions of the GUI's threads: the folder the server chooses for them, what it reads
 * of it (a listing, a session opened by its handle, the history of one resumed), and the threads
 * that resume, hold and fork a session, with children that act as pi does.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, ftruncateSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { FORK_DURING_A_COMPACTION, FORK_DURING_A_QUESTION, FORK_DURING_A_RUN } from "../gui/child.ts";
import { ERRORS, Folders } from "../gui/folders.ts";
import { readLauncherLines } from "../gui/launch.ts";
import { textIn } from "../gui/page/words.js";
import { BEING_DELETED, DELETE_WHILE_OPEN, HELD_BY_ANOTHER_SERVER, OPEN_DURING_A_FORK, startGui } from "../gui/server.ts";
import { CHANGED, check, CHECKED, DELETED, FOLDERS, MADE, MEASURED, MIGRATED, PROPOSAL_ANSWERED, SESSIONS } from "./fixtures/gui-l9a-api.ts";
import { Handles, HEAD_BYTES, HISTORY_BYTES, historyOf, type Holder, holdSession, listAcross, makeSessionFolder, MAX_ENTRIES, MAX_HISTORY, MAX_LISTED, MAX_TOTAL_READ, MAX_TOTAL_SEARCHED, PER_FOLDER, MAX_NESTING, MAX_QUERY, MAX_SEARCHED, MAX_SESSION_BYTES, MAX_SUMMARY, MAX_TITLE, NAME_BUDGET, NAME_BYTES, NOT_FOUND, SessionFolder, sessionFolderOf, TAIL_BYTES } from "../gui/sessions.ts";
import { type Said, said } from "../gui/said.ts";
import { LEASES, leased } from "./fixtures/lease-holder.ts";
import { withTimeout } from "./fixtures/with-timeout.ts";
import "./fixtures/own-agent-directory.ts";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { REPO_ROOT } from "./pi-under-test.ts";

const STAMP = "2026-11-23T10:00:00.000Z";
type Entry = Record<string, unknown>;
const header = (cwd: string, id = "s1"): Entry => ({ type: "session", version: 3, id, timestamp: STAMP, cwd });
const message = (id: string, parentId: string | null, role: string, content: unknown): Entry => ({ type: "message", id, parentId, timestamp: STAMP, message: { role, content, timestamp: 1 } });
const named = (id: string, parentId: string | null, name: unknown): Entry => ({ type: "session_info", id, parentId, timestamp: STAMP, name });
/** A session file as pi writes it: its header, then its entries, a line each. */
function write(file: string, cwd: string, entries: Entry[], id = "s1"): void {
	writeFileSync(file, `${[header(cwd, id), ...entries].map((entry) => JSON.stringify(entry)).join("\n")}\n`);
}
/** The line of an assistant's message whose content nests `depth` lists deep, written as text: JSON.stringify cannot write it. */
const nestedLine = (id: string, parentId: string, depth: number): string => `{"type":"message","id":"${id}","parentId":"${parentId}","timestamp":"${STAMP}","message":{"role":"assistant","content":${"[".repeat(depth)}"fond"${"]".repeat(depth)},"timestamp":1}}`;
/** `count` messages, the user's and the assistant's in turn, each the child of the one before. */
function chain(count: number, text = (index: number) => `message ${index}`): Entry[] {
	return Array.from({ length: count }, (_, index) => message(`m${index}`, index === 0 ? null : `m${index - 1}`, index % 2 === 0 ? "user" : "assistant", text(index)));
}
/** A project, its agent directory, and the folder of its GUI sessions, made. */
function project() {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-gui-sessions-")));
	const cwd = path.join(root, "project");
	mkdirSync(cwd);
	const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: root, TMPDIR: root, LANG: "C.UTF-8", PI_CODING_AGENT_DIR: path.join(root, "agent") };
	const { folder, project: real, agent } = sessionFolderOf(cwd, env);
	makeSessionFolder(agent, folder);
	return { root, cwd, env, agent, folder, project: real, sessions: folderOf(folder, real), file: (name: string) => path.join(folder, name) };
}
/** The sessions of an added folder whose real path is `real`, with handles of a server of their own. */
const folderOf = (folder: string, real: string) => new SessionFolder(folder, "f_AAAAAAAAAAAAAAAAAAAAAA", (cwd) => cwd === real, new Handles(randomBytes(32)));
const nobody = () => undefined;
const list = (sessions: SessionFolder, query = "") => sessions.list({ query, reads: query === "" ? MAX_LISTED : MAX_SEARCHED }, nobody, () => false).then((listing) => listing!);
/** The session a handle names, to open, as the server reads it. */
const opens = (sessions: SessionFolder, handle: unknown, holder: Holder = nobody) => sessions.toOpen(sessions.named(handle), holder);
/** Gives the files the times `order` says, the first the oldest. */
function aged(...files: string[]): void {
	files.forEach((file, index) => utimesSync(file, 1_000_000 + index, 1_000_000 + index));
}
/** What a refusal of the server is, by its status and its message. */
const refused = (status: number, code?: string) => (error: Error & { status?: number; said?: Said }) => { assert.equal(error.status, status, error.message); if (code) assert.equal(error.said?.code, code); return true; };

describe("the folder of a project's GUI sessions", () => {
	it("is the agent directory's sepia/gui-sessions/<digest of the project's real path>, whatever path leads to the project, for the agent directory pi reads in the child's environment", () => {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-gui-sessions-")));
		const real = path.join(root, "real");
		mkdirSync(real);
		symlinkSync(real, path.join(root, "link"));
		const digest = createHash("sha256").update(real).digest("hex").slice(0, 32);
		for (const [env, agent] of [
			[{ HOME: root }, path.join(root, ".pi", "agent")],
			[{ HOME: root, PI_CODING_AGENT_DIR: "~/data/agent" }, path.join(root, "data", "agent")],
			[{ HOME: root, PI_CODING_AGENT_DIR: "~" }, root],
			[{ HOME: root, PI_CODING_AGENT_DIR: "rel/agent" }, path.join(real, "rel", "agent")],
			// A file URL is the path it names, as pi reads it: never a folder of the project named `file:`.
			[{ HOME: root, PI_CODING_AGENT_DIR: pathToFileURL(path.join(root, "url agent")).href }, path.join(root, "url agent")],
			// The environment's folder of sessions is pi's, which --session-dir goes before: it moves nothing.
			[{ HOME: root, PI_CODING_AGENT_DIR: "/abs/agent", PI_CODING_AGENT_SESSION_DIR: "/elsewhere" }, "/abs/agent"],
		] as const) {
			for (const cwd of [real, path.join(root, "link")]) assert.deepEqual(sessionFolderOf(cwd, env), { folder: path.join(agent, "sepia", "gui-sessions", digest), project: real, agent }, JSON.stringify(env));
		}
	});
});

describe("the folder the server makes for them", () => {
	it("is made by the server, each folder of the way with mode 0700, and a link or a file in the place of one refuses the server's start, as a link in its place refuses a listing", async () => {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-gui-sessions-")));
		const cwd = path.join(root, "project");
		mkdirSync(cwd);
		const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: root, TMPDIR: root, LANG: "C.UTF-8", PI_CODING_AGENT_DIR: path.join(root, "agent") };
		const { folder, agent, project: real } = sessionFolderOf(cwd, env);
		const launch = () => ({ program: process.execPath, args: [] });
		await (await startGui({ cwd, env, launch })).close();
		// The transcripts pi writes there, pasted images included, are the user's alone; a folder's own is made at its first use.
		for (const made of [agent, path.join(agent, "sepia"), path.join(agent, "sepia", "gui-sessions")]) assert.equal(lstatSync(made).mode & 0o777, 0o700, made);
		assert.equal(existsSync(folder), false);
		const id = await added(env, cwd);
		const gui = await startGui({ cwd, env, launch });
		const post = (route: string, data: unknown) => fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(async (response) => ({ status: response.status, body: await response.json() as Record<string, unknown> }));
		try {
			assert.equal((await post("sessions", {})).status, 200);
			assert.equal(lstatSync(folder).mode & 0o777, 0o700, folder);
		} finally { await gui.close(); }
		const outside = path.join(root, "outside");
		mkdirSync(outside);
		write(path.join(outside, "x.jsonl"), real, [message("u1", null, "user", "lue ailleurs")]);
		renameSync(folder, path.join(root, "moved"));
		symlinkSync(outside, folder);
		// A listing reads no folder a link leads to, whatever it holds.
		await assert.rejects(folderOf(folder, real).list({ query: "", reads: MAX_LISTED }, nobody, () => false), refused(500, "sessions.notAFolder"));
		// A link in the place of a folder's own is refused where it is made, and nothing is listed through it.
		const again = await startGui({ cwd, env, launch });
		try {
			const answer = await fetch(`${again.origin}/api/sessions`, { method: "POST", headers: { Origin: again.origin, "X-Sepia-Key": again.key, "Content-Type": "application/json" }, body: JSON.stringify({ folder: id, limit: 5 }) });
			assert.equal(answer.status, 500);
			assert.equal(((await answer.json()) as { error: string }).error, "sessions.wayNotAFolder");
		} finally { await again.close(); }
		const { folder: other } = sessionFolderOf(cwd, { ...env, PI_CODING_AGENT_DIR: path.join(root, "agent2") });
		mkdirSync(path.dirname(path.dirname(other)), { recursive: true });
		writeFileSync(path.dirname(other), "un fichier");
		await assert.rejects(startGui({ cwd, env: { ...env, PI_CODING_AGENT_DIR: path.join(root, "agent2") }, launch }), /n’est pas un dossier/);
	});
});

describe("the listing of a project's GUI sessions", () => {
	it("lists the sessions of the project the most recently changed first, each by the name it was last given or its first message of the user's, on one line and cut", async () => {
		const p = project();
		write(p.file("a.jsonl"), p.project, [message("u1", null, "user", "  premier\n\tmessage  "), message("a1", "u1", "assistant", "réponse")]);
		write(p.file("b.jsonl"), p.project, [message("u1", null, "user", [{ type: "text", text: "bloc" }, { type: "image", data: "AAAA", mimeType: "image/png" }, { type: "text", text: "deux" }]), named("n1", "u1", "  Revue  du lot ")]);
		// A name cleared is no name: the first message stands for it again.
		write(p.file("c.jsonl"), p.project, [message("u1", null, "user", "y".repeat(MAX_TITLE + 10)), named("n1", "u1", "Nom"), named("n2", "n1", "  ")]);
		write(p.file("d.jsonl"), p.project, [message("a1", null, "assistant", "rien de l’utilisateur")]);
		// A pair of surrogates the cut would split goes whole.
		write(p.file("f.jsonl"), p.project, [message("u1", null, "user", `${"w".repeat(MAX_TITLE - 1)}😀 et la suite`)]);
		// A name given after what the head reads is read from the file's end.
		write(p.file("e.jsonl"), p.project, [message("u1", null, "user", "début"), message("a1", "u1", "assistant", "z".repeat(HEAD_BYTES)), named("n1", "a1", "Renommée tard")]);
		aged(p.file("f.jsonl"), p.file("a.jsonl"), p.file("b.jsonl"), p.file("c.jsonl"), p.file("d.jsonl"), p.file("e.jsonl"));
		const listing = await list(p.sessions);
		assert.deepEqual(listing.sessions.map((session) => [session.title, session.named]), [["Renommée tard", true], ["", false], [`${"y".repeat(MAX_TITLE)}…`, false], ["Revue du lot", true], ["premier message", false], [`${"w".repeat(MAX_TITLE - 1)}…`, false]]);
		assert.deepEqual([listing.unread, listing.ignored], [0, 0]);
		assert.deepEqual(listing.sessions.map((session) => [session.modified, session.created]), [6, 5, 4, 3, 2, 1].map((index) => [(999_999 + index) * 1000, STAMP]));
		// A handle is the server's: no name of a file, no id, no path in what the page is given.
		assert.equal(new Set(listing.sessions.map((session) => session.handle)).size, 6);
		for (const session of listing.sessions) assert.match(session.handle, /^[A-Za-z0-9_-]{43}$/);
		assert.doesNotMatch(JSON.stringify(listing), /\.jsonl|gui-sessions|"s1"/);
	});
	it("lists no link, no FIFO, no folder, no name that is no text, no file of another project or that is no session, and reads a file of 2 GB no further than its head and its tail", async () => {
		const p = project();
		write(path.join(p.root, "outside.jsonl"), p.project, [message("u1", null, "user", "dehors")]);
		symlinkSync(path.join(p.root, "outside.jsonl"), p.file("link.jsonl"));
		assert.equal(spawnSync("mkfifo", [p.file("fifo.jsonl")]).status, 0);
		mkdirSync(p.file("folder.jsonl"));
		writeFileSync(Buffer.concat([Buffer.from(`${p.folder}/`), Buffer.from([0xff, 0xfe]), Buffer.from(".jsonl")]), `${JSON.stringify(header(p.project))}\n`);
		// Its name as text names another file, which is a session of its own: listed once.
		write(p.file("\ufffd\ufffd.jsonl"), p.project, [message("u1", null, "user", "son homonyme")]);
		write(p.file("other.jsonl"), path.join(p.root, "another-project"), [message("u1", null, "user", "autre projet")]);
		write(p.file("relative.jsonl"), "project", [message("u1", null, "user", "relatif")]);
		writeFileSync(p.file("garbage.jsonl"), "pas une session\n");
		writeFileSync(p.file("message.jsonl"), `${JSON.stringify({ ...message("u1", null, "user", "pas un en-tête"), id: "u1", cwd: p.project })}\n`);
		writeFileSync(p.file("notes.txt"), `${JSON.stringify(header(p.project))}\n`);
		write(p.file("long-id.jsonl"), p.project, [message("u1", null, "user", "id trop long")], "i".repeat(257));
		const big = p.file("big.jsonl");
		write(big, p.project, [message("u1", null, "user", "énorme")]);
		const descriptor = openSync(big, "r+");
		// A name given just past the head, more than the end that is read away from the end: read neither.
		writeSync(descriptor, `\n${JSON.stringify(named("n1", "u1", "Appât au-delà de la tête"))}\n`, HEAD_BYTES + 1024);
		ftruncateSync(descriptor, 2 * 1024 ** 3);
		closeSync(descriptor);
		write(p.file("good.jsonl"), p.project, [message("u1", null, "user", "bonne")]);
		const began = process.cpuUsage();
		const listing = await list(p.sessions);
		const used = process.cpuUsage(began);
		assert.deepEqual(listing.sessions.map((session) => session.title).sort(), ["bonne", "son homonyme", "énorme"]);
		assert.deepEqual([listing.ignored, listing.unread, listing.unlooked, listing.unsure], [10, 0, 0, 1]);
		assert.ok((used.user + used.system) / 1000 < 2000, `${(used.user + used.system) / 1000} ms`);
		// Listed, the file of 2 GB still does not open: pi would read it whole.
		const handle = listing.sessions.find((session) => session.title === "énorme")!.handle;
		assert.throws(() => opens(p.sessions, handle), refused(413, "session.tooLarge"));
	});
	it("lists MAX_LISTED sessions at most, the others counted as not read, and searches the titles of MAX_SEARCHED files at most whatever their case, the others counted, at several counts", async () => {
		for (const count of [3, MAX_LISTED, MAX_LISTED + 1, MAX_SEARCHED + 10]) {
			const p = project();
			const files = Array.from({ length: count }, (_, index) => {
				const file = p.file(`${String(index).padStart(4, "0")}.jsonl`);
				write(file, p.project, [message("u1", null, "user", index % 10 === 0 ? `Revue ${index}` : `autre ${index}`)]);
				return file;
			});
			aged(...files);
			const listing = await list(p.sessions);
			assert.deepEqual([listing.sessions.length, listing.unread, listing.sessions[0].title], [Math.min(count, MAX_LISTED), Math.max(0, count - MAX_LISTED), (count - 1) % 10 === 0 ? `Revue ${count - 1}` : `autre ${count - 1}`], String(count));
			// A search reads the newest MAX_SEARCHED files: a title older than them is not found, and the files not read are counted.
			const search = await list(p.sessions, "rEVUE");
			const read = Math.min(count, MAX_SEARCHED);
			const found = Array.from({ length: read }, (_, index) => count - 1 - index).filter((index) => index % 10 === 0).map((index) => `Revue ${index}`);
			assert.deepEqual([search.sessions.map((session) => session.title), search.unread], [found, count - read], String(count));
			// A search every title holds keeps MAX_LISTED sessions, and stops reading there.
			const every = await list(p.sessions, "E");
			assert.deepEqual([every.sessions.length, every.unread], [Math.min(count, MAX_LISTED), count - Math.min(count, MAX_LISTED)], String(count));
		}
	});
	it("gives up between two files once the server stops, which it hears between them", async () => {
		const p = project();
		for (let index = 0; index < 40; index++) write(p.file(`${index}.jsonl`), p.project, [message("u1", null, "user", `m ${index}`)]);
		assert.equal(await p.sessions.list({ query: "", reads: MAX_LISTED }, nobody, () => true), undefined);
		assert.equal((await p.sessions.list({ query: "", reads: MAX_LISTED }, nobody, () => false))?.sessions.length, 40);
		// The server stops while the listing reads: the listing lets it run between files, and gives up.
		let stopped = false;
		setImmediate(() => { stopped = true; });
		assert.equal(await p.sessions.list({ query: "", reads: MAX_LISTED }, nobody, () => stopped), undefined);
	});
	it("reads files for LISTING_MS at most, the others counted as not read", async (t) => {
		const p = project();
		for (let index = 0; index < 40; index++) write(p.file(`${index}.jsonl`), p.project, [message("u1", null, "user", `m ${index}`)]);
		// A clock that runs a second at each look: the third look is past LISTING_MS.
		let clock = 0;
		t.mock.method(performance, "now", () => (clock += 1000));
		const listing = await list(p.sessions);
		assert.deepEqual([listing.sessions.length, listing.unread], [2, 38]);
	});
	it("looks at MAX_ENTRIES entries of the folder at most, the others counted as not looked at, at several counts", async () => {
		for (const count of [MAX_ENTRIES - 1, MAX_ENTRIES, MAX_ENTRIES + 1]) {
			const p = project();
			for (let index = 0; index < count; index++) writeFileSync(p.file(`n${index}.txt`), "");
			const listing = await list(p.sessions);
			assert.deepEqual([listing.ignored, listing.unlooked], [Math.min(count, MAX_ENTRIES), Math.max(0, count - MAX_ENTRIES)], String(count));
		}
	});
	it("lists files changed at the same time in the order of their names, whatever order they were made in and the folder gives", async () => {
		const p = project();
		const names = ["c", "h", "a", "f", "b", "e", "d", "g"].map((name) => `${name}.jsonl`);
		for (const name of names) write(p.file(name), p.project, [message("u1", null, "user", name)]);
		for (const name of names) utimesSync(p.file(name), 1_000_000, 1_000_000);
		assert.deepEqual((await list(p.sessions)).sessions.map((session) => session.title), [...names].sort().reverse());
	});
	it("finds the name given last however far from both ends of the file, within NAME_BYTES of its end, and counts the files whose name may lie where it read nothing", async () => {
		const p = project();
		// A name given in the course of a conversation, after more than the head and the TAIL_BYTES of the end.
		write(p.file("renamed.jsonl"), p.project, [message("u1", null, "user", "début"), message("a1", "u1", "assistant", "x".repeat(40 * 1024)), named("n1", "a1", "Nom donné en route"), message("u2", "n1", "user", "y".repeat(20 * 1024))]);
		// The last name of the file is the name, even one given before another in the head.
		write(p.file("twice.jsonl"), p.project, [message("u1", null, "user", "début"), named("n1", "u1", "Premier nom"), message("a1", "n1", "assistant", "x".repeat(40 * 1024)), named("n2", "a1", "Second nom")]);
		aged(p.file("renamed.jsonl"), p.file("twice.jsonl"));
		const listing = await list(p.sessions);
		assert.deepEqual(listing.sessions.map((session) => [session.title, session.named]), [["Second nom", true], ["Nom donné en route", true]]);
		assert.equal(listing.unsure, 0);
		// Past the NAME_BUDGET of a listing, the end read of a file is TAIL_BYTES: a name further from the end is not read, and said.
		const q = project();
		const count = NAME_BUDGET / NAME_BYTES + 6;
		const files = Array.from({ length: count }, (_, index) => {
			const file = q.file(`${String(index).padStart(3, "0")}.jsonl`);
			write(file, q.project, [message("u1", null, "user", `premier ${index}`)]);
			const descriptor = openSync(file, "r+");
			writeSync(descriptor, `\n${JSON.stringify(named("n1", "u1", `nom ${index}`))}\n`, 2 * NAME_BYTES - NAME_BYTES / 2);
			ftruncateSync(descriptor, 2 * NAME_BYTES);
			closeSync(descriptor);
			return file;
		});
		aged(...files);
		const budgeted = await list(q.sessions);
		const titles = budgeted.sessions.map((session) => session.title);
		assert.deepEqual(titles.slice(0, NAME_BUDGET / NAME_BYTES), Array.from({ length: NAME_BUDGET / NAME_BYTES }, (_, index) => `nom ${count - 1 - index}`));
		assert.deepEqual(titles.slice(NAME_BUDGET / NAME_BYTES), Array.from({ length: 6 }, (_, index) => `premier ${5 - index}`));
		assert.equal(budgeted.unsure, 6);
		assert.ok(TAIL_BYTES < NAME_BYTES / 2);
	});
	it("waits for no lease another process holds on a session: that file is left out, and the listing goes on", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const p = project();
		write(p.file("held.jsonl"), p.project, [message("u1", null, "user", "tenue")]);
		write(p.file("free.jsonl"), p.project, [message("u1", null, "user", "libre")]);
		const holder = await leased(p.file("held.jsonl"), 120);
		try {
			const began = Date.now();
			const listing = await list(p.sessions);
			assert.ok(Date.now() - began < 10_000, `${Date.now() - began} ms`);
			assert.deepEqual([listing.sessions.map((session) => session.title), listing.ignored], [["libre"], 1]);
		} finally { holder.end(); }
	});
});

describe("a session opened by its handle", () => {
	it("is the file the server gave that handle, with the id its header gives; a handle of another server, of no file, or a name or an id opens nothing", async () => {
		const p = project();
		write(p.file("x.jsonl"), p.project, chain(2), "the-id");
		const [listed] = (await list(p.sessions)).sessions;
		const stats = statSync(p.file("x.jsonl"));
		assert.deepEqual(opens(p.sessions, listed.handle), { file: p.file("x.jsonl"), id: "the-id", cwd: p.project, dev: stats.dev, ino: stats.ino });
		const [foreign] = (await list(folderOf(p.folder, p.project))).sessions;
		assert.notEqual(foreign.handle, listed.handle);
		for (const handle of [foreign.handle, "A".repeat(43)]) assert.throws(() => opens(p.sessions, handle), refused(404), handle);
		for (const handle of ["x.jsonl", p.file("x.jsonl"), "the-id", "", 7, null, undefined, { handle: listed.handle }, `${listed.handle}=`]) assert.throws(() => opens(p.sessions, handle), refused(400), String(handle));
	});
	it("is refused while a live thread holds it, past MAX_SESSION_BYTES, when it is no session, and when its header names another folder than the project by the time it opens", async () => {
		const p = project();
		write(p.file("x.jsonl"), p.project, chain(2));
		const [listed] = (await list(p.sessions)).sessions;
		assert.throws(() => opens(p.sessions, listed.handle, (file) => (file === p.file("x.jsonl") ? { id: "t", name: said("thread.name", { number: 3 }) } : undefined)), refused(409, "session.alreadyOpen"));
		write(p.file("x.jsonl"), path.join(p.root, "elsewhere"), chain(2));
		assert.throws(() => opens(p.sessions, listed.handle), refused(409, "session.otherFolder"));
		writeFileSync(p.file("x.jsonl"), "\n\n{ pas du JSON\n[1]\n");
		assert.throws(() => opens(p.sessions, listed.handle), refused(422));
		write(p.file("x.jsonl"), p.project, chain(2));
		const descriptor = openSync(p.file("x.jsonl"), "r+");
		ftruncateSync(descriptor, MAX_SESSION_BYTES + 1);
		closeSync(descriptor);
		assert.throws(() => opens(p.sessions, listed.handle), refused(413));
		// A file gone since it was listed is no session to open.
		renameSync(p.file("x.jsonl"), p.file("y.jsonl"));
		assert.throws(() => opens(p.sessions, listed.handle), refused(404));
	});
	it("waits for no lease another process holds on its file: it is refused at once, and said held", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const p = project();
		write(p.file("held.jsonl"), p.project, chain(2));
		const [listed] = (await list(p.sessions)).sessions;
		const holder = await leased(p.file("held.jsonl"), 120);
		try {
			const began = Date.now();
			assert.throws(() => opens(p.sessions, listed.handle), refused(409, "session.held"));
			assert.ok(Date.now() - began < 10_000, `${Date.now() - began} ms`);
		} finally { holder.end(); }
	});
});

describe("the history of a resumed session", () => {
	it("is the messages of the branch the file ends on, as pi's records, a custom message pi displays as its own, no image's data, and nothing of the other entries, the system prompt included", () => {
		const p = project();
		const image = { type: "image", data: Buffer.alloc(3000, 1).toString("base64"), mimeType: "image/png" };
		write(p.file("x.jsonl"), p.project, [
			{ type: "message", id: "sys", parentId: null, timestamp: STAMP, message: { role: "system", content: "", sections: [{ text: "the system prompt" }], timestamp: 1 } },
			message("u1", "sys", "user", [{ type: "text", text: "regarde" }, image]),
			message("a1", "u1", "assistant", "vu"),
			{ type: "model_change", id: "mc", parentId: "a1", timestamp: STAMP, provider: "p", modelId: "m" },
			message("u2", "mc", "user", "branche abandonnée"),
			message("a2", "u2", "assistant", "abandonnée aussi"),
			{ type: "custom_message", id: "c1", parentId: "mc", timestamp: STAMP, customType: "sepia-agent-result", content: "rapport", display: true, details: { name: "scout" } },
			{ type: "custom_message", id: "c2", parentId: "c1", timestamp: STAMP, customType: "hidden", content: "caché", display: false },
			named("n1", "c2", "Nom"),
			message("u3", "n1", "user", "la branche suivie"),
		]);
		const history = historyOf(p.file("x.jsonl"));
		assert.deepEqual([history.hidden, history.earlier], [0, false]);
		assert.deepEqual(history.records, [
			{ type: "message_end", message: { role: "user", content: [{ type: "text", text: "regarde" }, { type: "image", omitted: true, bytes: 3000 }], timestamp: 1 } },
			{ type: "message_end", message: { role: "assistant", content: "vu", timestamp: 1 } },
			{ type: "message_end", message: { role: "custom", customType: "sepia-agent-result", content: "rapport", details: { name: "scout" } } },
			{ type: "message_end", message: { role: "user", content: "la branche suivie", timestamp: 1 } },
		]);
		assert.doesNotMatch(JSON.stringify(history), /AQEB|system prompt/);
	});
	it("restores the sender and text of linked session messages only for valid mail", () => {
		const p = project();
		const file = p.file("linked.jsonl");
		const mail = { from: "session-2", message: "Vérification terminée." };
		const customType = "sepia-session-message";
		const content = textIn("en", "links.envelope", { from: mail.from, body: JSON.stringify(mail.message) });
		const invalid = [null, { from: mail.from }, { ...mail, from: "session-0" }, { ...mail, message: "é".repeat(2049) }, { ...mail, extra: true }];
		write(file, p.project, [mail, ...invalid].map((details, index) => ({
			type: "custom_message", id: `c${index}`, parentId: index ? `c${index - 1}` : null, timestamp: STAMP, customType, content, display: true, details,
		})));
		const message = { role: "custom", customType, content };
		assert.deepEqual(historyOf(file).records, [
			{ type: "message_end", message: { ...message, details: mail } },
			...invalid.map(() => ({ type: "message_end", message })),
		]);
	});
	it("shows the last MAX_HISTORY messages and counts the others, at several counts, and says when the branch goes on before what it reads", () => {
		const p = project();
		for (const count of [0, 1, MAX_HISTORY, MAX_HISTORY + 1, 3 * MAX_HISTORY]) {
			write(p.file(`${count}.jsonl`), p.project, chain(count));
			const history = historyOf(p.file(`${count}.jsonl`));
			assert.deepEqual([history.records.length, history.hidden, history.earlier], [Math.min(count, MAX_HISTORY), Math.max(0, count - MAX_HISTORY), false], String(count));
			if (count > 0) assert.equal((history.records.at(-1)!.message as Entry).content, `message ${count - 1}`, String(count));
		}
		// Messages that weigh more than HISTORY_BYTES together: what the end of the file holds, and that more came before.
		const size = 64 * 1024;
		const count = Math.ceil(HISTORY_BYTES / size) + 10;
		write(p.file("long.jsonl"), p.project, chain(count, (index) => `${index} ${"x".repeat(size)}`));
		const long = historyOf(p.file("long.jsonl"));
		assert.equal(long.earlier, true);
		assert.ok(long.records.length > 0 && long.records.length < count, String(long.records.length));
		assert.match(String((long.records.at(-1)!.message as Entry).content), new RegExp(`^${count - 1} `));
		// A file whose entries loop is no branch pi wrote: what was walked is shown, and the rest said.
		write(p.file("loop.jsonl"), p.project, [message("a", "b", "user", "un"), message("b", "a", "assistant", "deux")]);
		const loop = historyOf(p.file("loop.jsonl"));
		assert.deepEqual([loop.records.length, loop.earlier], [2, true]);
		// A link is not followed, whatever it leads to: nothing read, and said.
		symlinkSync(p.file(`${MAX_HISTORY}.jsonl`), p.file("link.jsonl"));
		assert.deepEqual(historyOf(p.file("link.jsonl")), { records: [], hidden: 0, earlier: true });
		// No file yet (a fork before any message of the user's): nothing; a FIFO: nothing read, and said.
		assert.deepEqual(historyOf(p.file("none.jsonl")), { records: [], hidden: 0, earlier: false });
		assert.equal(spawnSync("mkfifo", [p.file("fifo.jsonl")]).status, 0);
		assert.deepEqual(historyOf(p.file("fifo.jsonl")), { records: [], hidden: 0, earlier: true });
		// A last entry longer than what is read: no whole entry read, and the branch goes on before.
		write(p.file("one-long.jsonl"), p.project, [...chain(10), message("m10", "m9", "user", "z".repeat(HISTORY_BYTES + 1024))]);
		assert.deepEqual(historyOf(p.file("one-long.jsonl")), { records: [], hidden: 0, earlier: true });
		// A branch whose parent is no entry of a file read whole stops there, as pi's does: nothing goes on before it.
		write(p.file("orphan.jsonl"), p.project, [message("a", "gone", "user", "orphelin")]);
		assert.deepEqual([historyOf(p.file("orphan.jsonl")).records.length, historyOf(p.file("orphan.jsonl")).earlier], [1, false]);
	});
	it("is the branch pi resumes, as pi reads the file, on generated files: entries of any type and any id, a leaf whose id names none, parents of any type, lines that are no entry", () => {
		const p = project();
		// mulberry32: a multiplied state taken modulo a power of two would repeat after a few draws.
		let seed = 7;
		const draw = (count: number) => {
			seed = (seed + 0x6d2b79f5) | 0;
			let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
			mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
			return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296) * count);
		};
		const pick = <T>(choices: readonly T[]): T => choices[draw(choices.length)];
		for (let round = 0; round < 400; round++) {
			const ids: unknown[] = [];
			const lines = [JSON.stringify(header(p.project))];
			const count = 1 + draw(12);
			for (let index = 0; index < count; index++) {
				const kind = draw(10);
				if (kind < 2) { lines.push(pick(["7", "\"texte\"", "[1]", "null", "0", "false", "", "{ pas du JSON", "{}", JSON.stringify({ type: "session", version: 3, id: "again", timestamp: STAMP, cwd: "/" })])); continue; }
				const id = pick([`e${index}`, `e${index}`, `e${index}`, 1000 + index, undefined, null, "", {}]);
				const parentId = draw(10) < 6 && ids.length > 0 ? pick(ids) : pick([null, undefined, "absent", 0, ""]);
				const entry: Entry = kind < 9
					? { type: "message", id, parentId, timestamp: STAMP, message: { role: pick(["user", "assistant", "toolResult", "user", "system"]), content: `m${round}-${index}`, timestamp: 1 } }
					: { type: pick(["model_change", "session_info", "label"]), id, parentId, timestamp: STAMP };
				ids.push(id);
				lines.push(JSON.stringify(entry));
			}
			const file = p.file(`generated-${round}.jsonl`);
			writeFileSync(file, `${lines.join("\n")}\n`);
			const roles = new Set(["user", "assistant", "toolResult"]);
			const pis = (SessionManager.open(file).buildSessionContext().messages as { role: string; content: unknown }[]).filter((entry) => roles.has(entry.role)).map((entry) => entry.content);
			const ours = historyOf(file).records.flatMap((record) => (record.type === "message_end" ? [(record.message as Entry).content] : []));
			assert.deepEqual(ours, pis, lines.join("\n"));
		}
	});
	it("shows a turn pi resumes behind an entry whose id is no text, as pi does, and the summary of an abandoned branch, which the model reads", () => {
		const p = project();
		write(p.file("x.jsonl"), p.project, [
			message("u1", null, "user", "bonjour"),
			message("x1", "u1", "user", "TOUR CACHÉ"),
			message("a1", "u1", "assistant", "branche visible"),
			{ type: "branch_summary", id: "b1", parentId: "x1", timestamp: STAMP, fromId: "a1", summary: "la branche quittée" },
			{ type: "custom", id: 7, parentId: "b1", timestamp: STAMP, customType: "sepia-mode", data: {} },
		]);
		assert.deepEqual(historyOf(p.file("x.jsonl")).records, [
			{ type: "message_end", message: { role: "user", content: "bonjour", timestamp: 1 } },
			{ type: "message_end", message: { role: "user", content: "TOUR CACHÉ", timestamp: 1 } },
			{ type: "history_summary", kind: "branch", summary: "la branche quittée", cut: 0 },
		]);
	});
	it("draws the line of the last compaction where pi draws it, with its summary, above what pi keeps, and keeps it at the top when older messages are left out", () => {
		const p = project();
		const compaction = (id: string, parentId: string, firstKeptEntryId: string, summary = "le résumé") => ({ type: "compaction", id, parentId, timestamp: STAMP, summary, firstKeptEntryId, tokensBefore: 10 });
		const shown = (file: string) => historyOf(p.file(file)).records.map((record) => (record.type === "message_end" ? (record.message as Entry).content : `[${String(record.kind)}: ${String(record.summary)}]`));
		// The line stands in front of the first entry the compaction keeps: of what stands above, the model reads the summary.
		write(p.file("kept.jsonl"), p.project, [...chain(4), compaction("c1", "m3", "m2"), message("m4", "c1", "user", "après")]);
		assert.deepEqual(shown("kept.jsonl"), ["message 0", "message 1", "[compaction: le résumé]", "message 2", "message 3", "après"]);
		// A compaction that keeps nothing names itself: the line stands where it stands.
		write(p.file("none.jsonl"), p.project, [...chain(2), compaction("c1", "m1", "c1"), message("m2", "c1", "user", "après")]);
		assert.deepEqual(shown("none.jsonl"), ["message 0", "message 1", "[compaction: le résumé]", "après"]);
		// Only the last compaction draws a line: the ones before it are summed up in it.
		write(p.file("two.jsonl"), p.project, [...chain(2), compaction("c1", "m1", "m1", "premier"), message("m2", "c1", "user", "entre"), compaction("c2", "m2", "m2", "second")]);
		assert.deepEqual(shown("two.jsonl"), ["message 0", "message 1", "[compaction: second]", "entre"]);
		// Past MAX_HISTORY messages, the line stays at the top; a summary past MAX_SUMMARY is cut, and said.
		write(p.file("long.jsonl"), p.project, [...chain(2), compaction("c1", "m1", "m1", "s".repeat(MAX_SUMMARY + 5)), ...chain(MAX_HISTORY + 5).map((entry, index) => ({ ...entry, id: `n${index}`, parentId: index === 0 ? "c1" : `n${index - 1}` }))]);
		const long = historyOf(p.file("long.jsonl"));
		assert.deepEqual([long.records.length, long.hidden, long.records[0]], [MAX_HISTORY + 1, 7, { type: "history_summary", kind: "compaction", summary: "s".repeat(MAX_SUMMARY), cut: 5 }]);
	});
	it("says a message nested deeper than MAX_NESTING levels, which no record of the server could hold, and shows the others", () => {
		const p = project();
		for (const depth of [MAX_NESTING - 10, 100_000]) {
			writeFileSync(p.file(`${depth}.jsonl`), `${[JSON.stringify(header(p.project)), JSON.stringify(message("u1", null, "user", "avant")), nestedLine("a1", "u1", depth), JSON.stringify(message("u2", "a1", "user", "après"))].join("\n")}\n`);
			const history = historyOf(p.file(`${depth}.jsonl`));
			assert.deepEqual(history.records.map((record) => record.type), ["message_end", depth > MAX_NESTING ? "history_nested" : "message_end", "message_end"], String(depth));
			assert.ok(JSON.stringify(history).length > 0);
		}
	});
	it("waits for no lease another process holds on its file: nothing is read, and the branch said to go on", { skip: LEASES ? false : "no python3, or the kernel grants no lease" }, async () => {
		const p = project();
		write(p.file("held.jsonl"), p.project, chain(2));
		const holder = await leased(p.file("held.jsonl"), 120);
		try {
			const began = Date.now();
			assert.deepEqual(historyOf(p.file("held.jsonl")), { records: [], hidden: 0, earlier: true });
			assert.ok(Date.now() - began < 10_000, `${Date.now() - began} ms`);
		} finally { holder.end(); }
	});
});

const PERMISSIONS = path.join(REPO_ROOT, "extensions/permissions/index.ts");
/**
 * A child that proves this package, writes its arguments to `log` and its pid to `log.pid`, and
 * says it holds the session it was handed (`--session`: its header's id, `new` for a file not
 * there yet) unless `says` tells it otherwise, with the name it was last given. A prompt's word
 * makes it start a run (`run`), end it (`settle`), ask a question (`ask`), leave an agent at work in
 * the background (`background`) or stop it (`stop`), start a compaction (`compacting`), say it
 * streams from then on (`streaming`), leave a tool call running (`call`), start an answer
 * (`preview`) or write 1001 notices (`flood`). A fork writes a file of the folder (`says.forkFile`,
 * or `forked.jsonl`) that holds one message, with the folder `says.forkCwd` names or the project,
 * and from then on it holds that one (a header alone with `says.forkEmpty`); it says a notice first (`says.forkNotice`), answers late
 * (`says.forkDelayMs`) or with an error (`says.forkError`), or refuses it and holds its file still
 * (`says.forkRefused`). `says.stateFails` makes it refuse `get_state`, `says.stateFailsAfterFork`
 * once it forked, `says.stateDelayMs` answer it late and `says.stateGate` (a file) answer it once
 * that file is there; the words `said-compacting` and
 * `said-done` make it say it compacts, and no more. It writes the project its server named to
 * `log.env`.
 */
type Says = { stopFile?: string; id?: string; file?: string; forkFile?: string; forkCwd?: string; forkEmpty?: boolean; forkNotice?: boolean; forkDelayMs?: number; forkError?: boolean; forkRefused?: boolean; stateFails?: boolean; stateFailsAfterFork?: boolean; stateDelayMs?: number; stateGate?: string };
function fake(log: string, cwd: string, says: Says = {}) {
	const script = `import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const folder = arg('--session-dir');
let file = arg('--session');
appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(1)) + '\\n');
appendFileSync(${JSON.stringify(`${log}.pid`)}, process.pid + '\\n');
appendFileSync(${JSON.stringify(`${log}.env`)}, JSON.stringify(process.env.SEPIA_GUI_PROJECT ?? null) + '\\n');
appendFileSync(${JSON.stringify(`${log}.cwd`)}, JSON.stringify([process.cwd(), process.env.PI_CODING_AGENT_DIR ?? null]) + '\\n');
let id; try { id = JSON.parse(readFileSync(file, 'utf8').split('\\n')[0]).id; } catch { id = 'new'; }
const says = ${JSON.stringify(says)};
// Test-owned cleanup runs after assertions, even when a mutant loses the child.
// This timer does not keep a normally stopped fixture alive.
if (says.stopFile) setInterval(() => { if (existsSync(says.stopFile)) process.exit(0); }, 10).unref();
let name; let streaming = false; let compacting = false; let forkedOnce = false;
createInterface({ input: process.stdin }).on('line', (line) => {
	const request = JSON.parse(line);
	const answer = (data) => send({ type: 'response', id: request.id, success: true, data });
	if (request.type === 'get_commands') answer({ commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(PERMISSIONS)} } }] });
	else if (request.type === 'get_state') {
		const state = { sessionId: says.id ?? id, sessionFile: says.file ?? file, thinkingLevel: 'off', sessionName: name, isStreaming: streaming, isCompacting: compacting };
		if (says.stateFails || (says.stateFailsAfterFork && forkedOnce)) send({ type: 'response', id: request.id, success: false, error: 'no state' });
		else if (says.stateGate) { const looking = setInterval(() => { if (existsSync(says.stateGate)) { clearInterval(looking); answer(state); } }, 10); }
		else setTimeout(() => answer(state), says.stateDelayMs ?? 0);
	}
	else if (request.type === 'set_session_name') { name = request.name; answer(undefined); }
	else if (request.type === 'get_fork_messages') answer({ messages: [{ entryId: 'u1', text: 'premier' }] });
	else if (request.type === 'fork' && says.forkRefused) send({ type: 'response', id: request.id, success: false, error: 'Invalid entry ID for forking' });
	else if (request.type === 'fork') {
		forkedOnce = true;
		const forked = says.forkFile ?? join(folder, 'forked.jsonl');
		writeFileSync(forked, [{ type: 'session', version: 3, id: 'forked', timestamp: 'x', cwd: says.forkCwd ?? process.cwd() }, ...(says.forkEmpty ? [] : [{ type: 'message', id: 'u0', parentId: null, timestamp: 'x', message: { role: 'user', content: 'avant le fork' } }])].map((entry) => JSON.stringify(entry)).join('\\n') + '\\n');
		file = forked; id = 'forked';
		if (says.forkNotice) send({ type: 'extension_ui_request', id: 'n-fork', method: 'notify', message: 'Permissions : le contrôle des actions n’a pas pu démarrer.', notifyType: 'error' });
		setTimeout(() => {
			if (says.forkError) send({ type: 'response', id: request.id, success: false, error: 'fork failed late' });
			else answer({ text: 'premier', cancelled: false });
		}, says.forkDelayMs ?? 0);
	} else if (request.type === 'prompt') {
		answer({});
		const word = request.message;
		if (word === 'exit') process.exit(3);
		if (word === 'run') send({ type: 'agent_start' });
		if (word === 'settle') send({ type: 'agent_settled' });
		if (word === 'ask') send({ type: 'extension_ui_request', id: 'q1', method: 'confirm', title: 'Autoriser ?', message: 'm' });
		if (word === 'background') send({ type: 'tool_execution_end', toolCallId: 'c1', toolName: 'agent', isError: false, result: { content: [], details: { runs: [{ name: 'scout', agent: 'explore', status: 'running', background: true }] } } });
		if (word === 'stop') { send({ type: 'tool_execution_start', toolCallId: 'c2', toolName: 'stop_agent', args: { name: 'scout' } }); send({ type: 'tool_execution_end', toolCallId: 'c2', toolName: 'stop_agent', isError: false, result: { content: [], details: { name: 'scout' } } }); }
		if (word === 'compacting') send({ type: 'compaction_start', reason: 'manual' });
		if (word === 'compacted') send({ type: 'compaction_end', reason: 'manual', aborted: false });
		if (word === 'streaming') streaming = true;
		if (word === 'still') streaming = false;
		if (word === 'said-compacting') compacting = true;
		if (word === 'said-done') compacting = false;
		if (word === 'call') send({ type: 'tool_execution_update', toolCallId: 'c9', toolName: 'bash', args: {}, partialResult: { content: [{ type: 'text', text: 'en cours' }] } });
		if (word === 'preview') { send({ type: 'message_start', message: { role: 'assistant', content: [] } }); send({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'aperçu' }, message: { role: 'assistant', content: [{ type: 'text', text: 'aperçu' }] } }); }
		if (word === 'flood') for (let index = 0; index < 1001; index++) send({ type: 'extension_ui_request', id: 'f' + index, method: 'notify', message: 'avis ' + index });
	} else answer({});
});`;
	return (args: readonly string[]) => ({ program: process.execPath, args: ["--input-type=module", "-e", script, "--", ...args] });
}

/** Adds a folder to the list of the agent directory `env` names, as the server's own Folders does. */
async function added(env: NodeJS.ProcessEnv, folder: string): Promise<string> {
	const list = await Folders.open({ agent: realpathSync(env.PI_CODING_AGENT_DIR!), env, start: folder, log: () => {} });
	return (await list.add(folder)).id;
}

/** Whether a process still runs. */
function alive(pid: number): boolean {
	try { process.kill(pid, 0); return true; } catch { return false; }
}

/**
 * A server of a project (a new one, or `p`) whose threads' children are `fake`, with the requests
 * of a page; `before` runs as each child is started, `commandMs` is the server's bound of a page's command.
 */
// These tests run serially within this file. Cleanup is after every assertion,
// including assertions after gui.close(), so it cannot make a missing product
// stop look successful. Only our synthetic children watch these private markers.
const fixtureStops = new Set<string>();
afterEach(() => {
	for (const file of fixtureStops) writeFileSync(file, "stop");
	fixtureStops.clear();
});
async function served(says: Says = {}, { p = project(), before, commandMs, secondServer }: { p?: ReturnType<typeof project>; before?: (args: readonly string[]) => void; commandMs?: number; secondServer?: true } = {}) {
	const log = path.join(p.root, `args-${randomBytes(4).toString("hex")}.jsonl`);
	const stopFile = `${log}.stop`;
	fixtureStops.add(stopFile);
	const launch = fake(log, p.project, { ...says, stopFile });
	// The project is a folder of the list already, as one that had a session: its saved sessions are listed.
	const folder = await added(p.env, p.cwd);
	const gui = await startGui({ cwd: p.cwd, env: { ...p.env, PI_CODING_AGENT_SESSION_DIR: path.join(p.root, "elsewhere") }, packageRoot: REPO_ROOT, commandMs, secondServer, launch: (args) => { before?.(args); return launch(args); } });
	const post = async (route: string, data: unknown = {}) => {
		const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) });
		return { status: response.status, body: (await response.json()) as Record<string, unknown> };
	};
	/** The records of a thread's stream as they come; `until` gives the first from `from` on that holds. */
	const stream = async (thread: string) => {
		const controller = new AbortController();
		const response = await fetch(`${gui.origin}/api/events`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify({ thread }), signal: controller.signal });
		const records: Entry[] = [];
		const reading = (async () => {
			const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
			let buffer = "";
			try {
				for (;;) {
					const chunk = await reader.read();
					if (chunk.done) return;
					buffer += chunk.value;
					for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) { records.push(JSON.parse(buffer.slice(0, end))); buffer = buffer.slice(end + 1); }
				}
			} catch { /* The stream is cut when the test is done with it. */ }
		})();
		const until = async (holds: (record: Entry) => boolean, from = 0) => {
			for (const deadline = Date.now() + 5000; ; await new Promise((resolve) => setTimeout(resolve, 10))) {
				const found = records.slice(from).find(holds);
				if (found) return found;
				if (Date.now() > deadline) assert.fail(`never came: ${JSON.stringify(records).slice(0, 2000)}`);
			}
		};
		return { records, until, close: async () => { controller.abort(); await reading; } };
	};
	const args = () => readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as string[]);
	/** The pids of the children started, in the order they started. */
	const pids = () => (existsSync(`${log}.pid`) ? readFileSync(`${log}.pid`, "utf8").trim().split("\n").map(Number) : []);
	/** The project each child was told by its server, in the order they started. */
	const projects = () => readFileSync(`${log}.env`, "utf8").trim().split("\n").map((line) => JSON.parse(line) as string | null);
	/** The folder each child worked in and the agent directory it was told, in the order they started. */
	const places = () => readFileSync(`${log}.cwd`, "utf8").trim().split("\n").map((line) => JSON.parse(line) as [string, string | null]);
	/** The saved sessions of the project's folder, MAX_LISTED at most, and what the listing did not read. */
	const listed = async () => {
		const { status, body } = await post("sessions", { folder, limit: MAX_LISTED });
		assert.equal(status, 200, JSON.stringify(body));
		const groups = body.groups as { sessions: Listed[]; unlooked: number; unsure: number }[];
		return { sessions: groups.flatMap((group) => group.sessions), unlooked: groups.reduce((sum, group) => sum + group.unlooked, 0), unsure: groups.reduce((sum, group) => sum + group.unsure, 0) };
	};
	return { ...p, gui, post, stream, args, pids, projects, places, listed, id: folder, log };
}
type Listed = { handle: string; title: string; folder: string; pinned: boolean; thread?: { id: string; name: string } };

describe("the threads of the GUI and their sessions", () => {
	it("starts each thread's child with the server's folder of sessions and a file of it, whatever the environment says: a new thread a new file, a saved session the file its handle names, with its history", async () => {
		const s = await served();
		try {
			const made = await s.post("new", { path: s.cwd });
			assert.equal(made.status, 201, JSON.stringify(made.body));
			const [first] = s.args();
			assert.deepEqual(first.slice(0, 5), ["--mode", "rpc", "--no-mcp", "--session-dir", s.folder]);
			assert.deepEqual([first[5], path.dirname(first[6]), first.length], ["--session", s.folder, 7]);
			assert.match(path.basename(first[6]), /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z_[0-9a-f-]{36}\.jsonl$/);
			assert.ok(!first.includes("--no-session"));
			// The child is told the project its server opened it for, which its permission checks hold it to.
			assert.deepEqual(s.projects(), [s.project]);
			write(s.file("saved.jsonl"), s.project, chain(3), "saved-id");
			const [listed] = (await s.listed()).sessions;
			const opened = await s.post("open", { handle: listed.handle });
			assert.equal(opened.status, 201, JSON.stringify(opened.body));
			assert.deepEqual(s.args()[1].slice(3), ["--session-dir", s.folder, "--session", s.file("saved.jsonl")]);
			const page = await s.stream(String(opened.body.id));
			const snapshot = await page.until((record) => record.type === "snapshot");
			assert.deepEqual((snapshot.events as Entry[]).map((record) => record.type === "session_history" ? record : (record.message as Entry).content), [{ type: "session_history", shown: 3, hidden: 0, earlier: false }, "message 0", "message 1", "message 2"]);
			await page.close();
		} finally { await s.gui.close(); }
	});
	it("opens a session in one live thread at a time: two pages that open it at once, a page that opens it while its thread lives, a new thread's file; the list says which thread holds each, and once it ends it opens again", async () => {
		const s = await served();
		try {
			write(s.file("saved.jsonl"), s.project, chain(2), "saved-id");
			const [listed] = (await s.listed()).sessions;
			const both = await Promise.all([s.post("open", { handle: listed.handle }), s.post("open", { handle: listed.handle })]);
			assert.deepEqual(both.map((answer) => answer.status).sort(), [201, 409], JSON.stringify(both));
			const thread = both.find((answer) => answer.status === 201)!.body;
			assert.equal(both.find((answer) => answer.status === 409)!.body.error, "session.alreadyOpen");
			assert.deepEqual((await s.listed()).sessions.map((session) => session.thread), [{ id: thread.id, name: thread.name }]);
			assert.equal((await s.post("open", { handle: listed.handle })).status, 409);
			// A new thread holds the file it was given from its start: once pi has written it, the list says so.
			const made = await s.post("new", { path: s.cwd });
			write(s.args().at(-1)!.at(-1)!, s.project, chain(1), "new");
			const held = (await s.listed()).sessions.find((session) => session.thread?.id === made.body.id);
			assert.ok(held, JSON.stringify(await s.listed()));
			assert.equal((await s.post("open", { handle: held.handle })).status, 409);
			assert.equal((await s.post("end", { thread: thread.id })).status, 200);
			assert.equal((await s.listed()).sessions.find((session) => session.handle === listed.handle)?.thread, undefined);
			const again = await s.post("open", { handle: listed.handle });
			assert.equal(again.status, 201);
			// A thread whose process ended holds its file no more, though the list of threads keeps it.
			await s.post("command", { thread: again.body.id, command: { type: "prompt", message: "exit" } });
			for (const deadline = Date.now() + 5000; !((await s.post("threads")).body.threads as Entry[]).find((entry) => entry.id === again.body.id)?.exited;) { if (Date.now() > deadline) assert.fail("the thread lives on"); await new Promise((resolve) => setTimeout(resolve, 20)); }
			assert.equal((await s.listed()).sessions.find((session) => session.handle === listed.handle)?.thread, undefined);
			assert.equal((await s.post("open", { handle: listed.handle })).status, 201);
		} finally { await s.gui.close(); }
	});
	it("takes a search of MAX_QUERY characters at most, and no other field", async () => {
		const s = await served();
		try {
			assert.equal((await s.post("sessions", { query: "q".repeat(MAX_QUERY) })).status, 200);
			for (const data of [{ query: "q".repeat(MAX_QUERY + 1) }, { query: 7 }, { query: "x", limit: 3 }, { folder: 7 }, { folder: "private", limit: MAX_LISTED + 1 }, { folder: "private", limit: 0 }, { folder: "private", limit: 1.5 }, { path: "/etc" }]) assert.deepEqual((await s.post("sessions", data)), { status: 400, body: { error: "search.invalid", params: {} } }, JSON.stringify(data).slice(0, 60));
		} finally { await s.gui.close(); }
	});
	it("stops a child that says it holds another session than the one opened, or says nothing of it, and refuses its thread", async () => {
		for (const says of [{ id: "another-id" }, { file: "/elsewhere/saved.jsonl" }, { stateFails: true }] as Says[]) {
			const s = await served(says);
			try {
				write(s.file("saved.jsonl"), s.project, chain(2), "saved-id");
				const [listed] = (await s.listed()).sessions;
				const opened = await s.post("open", { handle: listed.handle });
				assert.deepEqual([opened.status, opened.body.error], [502, "pi.sessionNotHeld"], JSON.stringify(says));
				assert.deepEqual((await s.post("threads")).body.threads, []);
				assert.equal((await s.listed()).sessions[0].thread, undefined);
				// The child is no orphan: it ended with its thread.
				assert.equal(alive(s.pids()[0]), false, JSON.stringify(says));
			} finally { await s.gui.close(); }
		}
	});
	it("stops a resumed thread whose session file pi read is no longer the one the server looked at: its header rewritten for another folder, or another file put in its place", async () => {
		const p = project();
		const elsewhere = path.join(p.root, "elsewhere-project");
		mkdirSync(elsewhere);
		const saved = p.file("saved.jsonl");
		for (const [what, change, status] of [
			["the same file written again", () => write(saved, p.project, chain(2), "saved-id"), 201],
			["its header names another folder, its id the same", () => write(saved, elsewhere, chain(2), "saved-id"), 502],
			["another file with the same header put in its place", () => { write(`${saved}.new`, p.project, chain(2), "saved-id"); renameSync(`${saved}.new`, saved); }, 502],
		] as const) {
			write(saved, p.project, chain(2), "saved-id");
			let changed = false;
			const s = await served({}, { p, before: () => { if (!changed) { changed = true; change(); } } });
			try {
				const [listed] = (await s.listed()).sessions;
				const opened = await s.post("open", { handle: listed.handle });
				assert.equal(opened.status, status, `${what}: ${JSON.stringify(opened.body)}`);
				if (status === 502) assert.equal(alive(s.pids()[0]), false, what);
			} finally { await s.gui.close(); }
		}
	});
	it("opens a session in one live thread of all the servers of the user's: another server's thread holds it until its child ends, and the file of a new thread too", async () => {
		const p = project();
		write(p.file("saved.jsonl"), p.project, chain(2), "saved-id");
		const first = await served({}, { p });
		// A second server of one agent directory, which only a test starts: the session is held across servers all the same.
		const second = await served({}, { p, secondServer: true });
		try {
			const [listed] = (await first.listed()).sessions;
			const [seen] = (await second.listed()).sessions;
			const held = await first.post("open", { handle: listed.handle });
			assert.equal(held.status, 201);
			assert.deepEqual(await second.post("open", { handle: seen.handle }), { status: 409, body: { error: HELD_BY_ANOTHER_SERVER, params: {} } });
			// A new thread's file is held from its start, once pi has written it too.
			const made = await first.post("new", { path: first.cwd });
			write(first.args().at(-1)!.at(-1)!, p.project, chain(1), "new");
			const fresh = (await second.listed()).sessions.find((session) => session.title === "message 0" && session.handle !== seen.handle)!;
			assert.equal((await second.post("open", { handle: fresh.handle })).status, 409);
			assert.equal((await first.post("end", { thread: held.body.id })).status, 200);
			assert.equal((await second.post("open", { handle: seen.handle })).status, 201);
			// A child that ended lets its file go, though its thread stays listed.
			await first.post("command", { thread: made.body.id, command: { type: "prompt", message: "exit" } });
			for (const deadline = Date.now() + 5000; ((await second.post("open", { handle: fresh.handle })).status !== 201);) { if (Date.now() > deadline) assert.fail("the file stays held"); await new Promise((resolve) => setTimeout(resolve, 50)); }
		} finally { await first.gui.close(); await second.gui.close(); }
		// A server that ended holds nothing.
		const lock = await holdSession(p.agent, p.file("saved.jsonl"));
		assert.ok(lock);
		lock.release();
	});
	it("counts a thread from its making until it is accepted, the check of its session included, and stops it when the server stops meanwhile", async () => {
		// The first sixteen threads hold their session's check until the test lets it go: they are still being made when the others are asked, whatever the load of the machine.
		const p = project();
		const gate = path.join(p.root, "session-check-released");
		const s = await served({ stateGate: gate }, { p });
		try {
			for (let index = 0; index < 32; index++) write(s.file(`${index}.jsonl`), s.project, chain(2), `id-${index}`);
			const handles = (await s.listed()).sessions.map((session) => session.handle);
			const first = handles.slice(0, 16).map((handle) => s.post("open", { handle }));
			// A thread is counted from the moment its request is handled, and its child is started in its making: the sixteen children started say the sixteen are counted. That is waited for, not a pause: a request the client sends after a pause may still reach the server before one sent earlier. The file gives one child 5 s to start; sixteen get sixteen times that.
			for (const deadline = Date.now() + 16 * 5000; s.pids().length < 16;) { if (Date.now() > deadline) assert.fail(`${s.pids().length} of 16 children started`); await new Promise((resolve) => setTimeout(resolve, 10)); }
			const more = await Promise.all(handles.slice(16).map((handle) => s.post("open", { handle })));
			assert.deepEqual(more.map((answer) => answer.status), Array(16).fill(429));
			writeFileSync(gate, "");
			assert.deepEqual((await Promise.all(first)).map((answer) => answer.status), Array(16).fill(201));
		} finally { await s.gui.close(); }
		const slow = await served({ stateDelayMs: 60_000 });
		write(slow.file("saved.jsonl"), slow.project, chain(2), "saved-id");
		const [listed] = (await slow.listed()).sessions;
		const opening = slow.post("open", { handle: listed.handle });
		for (const deadline = Date.now() + 5000; slow.pids().length === 0;) { if (Date.now() > deadline) assert.fail("no child started"); await new Promise((resolve) => setTimeout(resolve, 20)); }
		await new Promise((resolve) => setTimeout(resolve, 300));
		const began = Date.now();
		await slow.gui.close();
		assert.ok(Date.now() - began < 5000, `${Date.now() - began} ms`);
		assert.equal((await opening).status, 503);
		assert.equal(alive(slow.pids()[0]), false);
	});
	it("shows a resumed history whose message nests 100 000 levels deep, that message said, and leaves no child behind", async () => {
		const s = await served();
		try {
			writeFileSync(s.file("deep.jsonl"), `${[JSON.stringify(header(s.project, "deep-id")), JSON.stringify(message("u1", null, "user", "avant")), nestedLine("a1", "u1", 100_000)].join("\n")}\n`);
			const [listed] = (await s.listed()).sessions;
			const opened = await s.post("open", { handle: listed.handle });
			assert.equal(opened.status, 201, JSON.stringify(opened.body));
			const page = await s.stream(String(opened.body.id));
			const snapshot = await page.until((record) => record.type === "snapshot");
			assert.deepEqual((snapshot.events as Entry[]).map((record) => record.type), ["session_history", "message_end", "history_nested"]);
			await page.close();
		} finally { await s.gui.close(); }
		assert.equal(alive(s.pids()[0]), false);
	});
	it("refuses a fork during a run, while a question waits and while a background agent may be at work; after one, the thread holds the new file, its pages draw the fork's history anew, and the session before stays listed", async () => {
		const s = await served();
		try {
			const { body: thread } = await s.post("new", { path: s.cwd });
			const id = String(thread.id);
			write(s.args()[0].at(-1)!, s.project, chain(2), "new");
			const page = await s.stream(id);
			await page.until((record) => record.type === "snapshot");
			const command = (command: Entry) => s.post("command", { thread: id, command });
			const fork = () => command({ type: "fork", entryId: "u1" });
			await command({ type: "prompt", message: "run" });
			await page.until((record) => record.type === "agent_start");
			assert.deepEqual([(await fork()).status, (await fork()).body.error], [409, FORK_DURING_A_RUN]);
			await command({ type: "prompt", message: "settle" });
			await page.until((record) => record.type === "agent_settled");
			await command({ type: "prompt", message: "ask" });
			await page.until((record) => record.type === "dialogs" && (record.dialogs as Entry[]).length === 1);
			assert.deepEqual([(await fork()).status, (await fork()).body.error], [409, FORK_DURING_A_QUESTION]);
			assert.equal((await s.post("answer", { thread: id, response: { type: "extension_ui_response", id: "q1", confirmed: false } })).status, 200);
			await command({ type: "prompt", message: "background" });
			await page.until((record) => record.type === "tool_execution_end");
			const busy = await fork();
			assert.equal(busy.status, 409);
			assert.deepEqual([busy.body.error, busy.body.params], ["fork.withAgents", { names: ["scout"] }]);
			await command({ type: "prompt", message: "stop" });
			await page.until((record) => record.type === "tool_execution_end" && record.toolName === "stop_agent");
			const from = page.records.length;
			const forked = await fork();
			assert.deepEqual([forked.status, forked.body.data], [200, { text: "premier", cancelled: false }]);
			const drawn = await page.until((record) => record.type === "snapshot", from);
			assert.deepEqual((drawn.events as Entry[]).map((record) => record.type === "session_history" ? record.type : (record.message as Entry).content), ["session_history", "avant le fork"]);
			// No record of the history reaches the page before its snapshot.
			assert.deepEqual(page.records.slice(from).filter((record) => record.type === "message_end" || record.type === "session_history"), []);
			const sessions = (await s.listed()).sessions;
			assert.deepEqual(sessions.map((session) => [session.title, session.thread?.id]).sort(), [["avant le fork", id], ["message 0", undefined]]);
			// The file before is let go for the other servers too.
			const before = await holdSession(s.agent, s.args()[0].at(-1)!);
			assert.ok(before, "the file before the fork stays held");
			before.release();
			await page.close();
		} finally { await s.gui.close(); }
	});
	it("stops a thread whose fork runs the new session in another folder than the project: the new file's header, or the header of the session before, which pi read again to fork it, names that folder", async () => {
		const elsewhere = path.join(realpathSync(os.tmpdir()), `sepia-gui-elsewhere-${process.pid}`);
		for (const [what, says, cwdBefore, heldElsewhere] of [
			["the new file's header", { forkCwd: elsewhere }, undefined, false],
			["the header of the session before", {}, elsewhere, false],
			["the new file, which another server holds", {}, undefined, true],
		] as const) {
			const s = await served(says);
			const other = heldElsewhere ? await holdSession(s.agent, s.file("forked.jsonl")) : undefined;
			try {
				const { body: thread } = await s.post("new", { path: s.cwd });
				write(s.args()[0].at(-1)!, cwdBefore ?? s.project, chain(2), "new");
				const forked = await s.post("command", { thread: thread.id, command: { type: "fork", entryId: "u1" } });
				assert.equal(forked.status, 502, `${what}: ${JSON.stringify(forked.body)}`);
				for (const deadline = Date.now() + 5000; !((await s.post("threads")).body.threads as Entry[])[0]?.exited;) { if (Date.now() > deadline) assert.fail(`${what}: the thread lives on`); await new Promise((resolve) => setTimeout(resolve, 20)); }
			} finally { other?.release(); await s.gui.close(); }
		}
	});
	it("leaves a thread as it was after a fork pi refused, and stops one whose pi says nothing of its session after a fork", async () => {
		const s = await served({ forkRefused: true });
		try {
			const { body: thread } = await s.post("new", { path: s.cwd });
			write(s.args()[0].at(-1)!, s.project, chain(2), "new");
			assert.deepEqual(await s.post("command", { thread: thread.id, command: { type: "fork", entryId: "u1" } }), { status: 400, body: { error: "pi.refused", params: { detail: "Invalid entry ID for forking" }, delivery: "answered" } });
			const page = await s.stream(String(thread.id));
			const snapshot = await page.until((record) => record.type === "snapshot");
			assert.deepEqual(snapshot.events, []);
			assert.equal((await s.listed()).sessions[0].thread?.id, thread.id);
			await page.close();
		} finally { await s.gui.close(); }
		const silent = await served({ stateFailsAfterFork: true });
		try {
			const { body: thread } = await silent.post("new", { path: silent.cwd });
			write(silent.args()[0].at(-1)!, silent.project, chain(2), "new");
			const forked = await silent.post("command", { thread: thread.id, command: { type: "fork", entryId: "u1" } });
			assert.equal(forked.status, 502, JSON.stringify(forked.body));
			for (const deadline = Date.now() + 5000; !((await silent.post("threads")).body.threads as Entry[])[0]?.exited;) { if (Date.now() > deadline) assert.fail("the thread lives on"); await new Promise((resolve) => setTimeout(resolve, 20)); }
		} finally { await silent.gui.close(); }
	});
	it("opens no session while a thread forks, whose file pi writes before it answers past the limit of a request, nor forks it again meanwhile, and the thread then holds it", async () => {
		const s = await served({ forkDelayMs: 1500 }, { commandMs: 500 });
		try {
			const { body: thread } = await s.post("new", { path: s.cwd });
			write(s.args()[0].at(-1)!, s.project, chain(2), "new");
			const forking = s.post("command", { thread: thread.id, command: { type: "fork", entryId: "u1" } });
			for (const deadline = Date.now() + 5000; !existsSync(s.file("forked.jsonl"));) { if (Date.now() > deadline) assert.fail("no fork written"); await new Promise((resolve) => setTimeout(resolve, 20)); }
			const written = (await s.listed()).sessions.find((session) => session.title === "avant le fork")!;
			assert.equal(written.thread, undefined);
			const open = () => s.post("open", { handle: written.handle });
			const blocked = { status: 409, body: { error: OPEN_DURING_A_FORK, params: {} } };
			assert.deepEqual(await open(), blocked);
			assert.deepEqual(await s.post("command", { thread: thread.id, command: { type: "fork", entryId: "u1" } }), { status: 409, body: { error: "fork.already", params: {}, delivery: "refused" } });
			// The child also refuses a second fork. Its refusal must not clear the server's guard for the first.
			assert.deepEqual(await open(), blocked);
			assert.equal((await forking).status, 200);
			assert.deepEqual((await s.listed()).sessions.find((session) => session.handle === written.handle)?.thread?.id, thread.id);
		} finally { await s.gui.close(); }
	});
	it("follows a fork pi carried out whatever it answered, and keeps what the new session said as it started after its history", async () => {
		const s = await served({ forkError: true, forkNotice: true });
		try {
			const { body: thread } = await s.post("new", { path: s.cwd });
			write(s.args()[0].at(-1)!, s.project, chain(2), "new");
			const page = await s.stream(String(thread.id));
			await page.until((record) => record.type === "snapshot");
			const from = page.records.length;
			const forked = await s.post("command", { thread: thread.id, command: { type: "fork", entryId: "u1" } });
			assert.deepEqual(forked, { status: 400, body: { error: "pi.refused", params: { detail: "fork failed late" }, delivery: "answered" } });
			const drawn = await page.until((record) => record.type === "snapshot", from);
			assert.deepEqual((drawn.events as Entry[]).map((record) => record.type === "extension_ui_request" ? record.message : record.type === "session_history" ? record.type : (record.message as Entry).content), ["session_history", "avant le fork", "Permissions : le contrôle des actions n’a pas pu démarrer."]);
			assert.deepEqual((await s.listed()).sessions.find((session) => session.title === "avant le fork")?.thread?.id, thread.id);
			await page.close();
		} finally { await s.gui.close(); }
	});
	it("refuses a fork while pi compacts the conversation, and while pi says it streams though no run was seen to start", async () => {
		const s = await served();
		try {
			const { body: thread } = await s.post("new", { path: s.cwd });
			write(s.args()[0].at(-1)!, s.project, chain(2), "new");
			const page = await s.stream(String(thread.id));
			await page.until((record) => record.type === "snapshot");
			const command = (command: Entry) => s.post("command", { thread: thread.id, command });
			const fork = () => command({ type: "fork", entryId: "u1" });
			await command({ type: "prompt", message: "compacting" });
			await page.until((record) => record.type === "compaction_start");
			assert.deepEqual(await fork(), { status: 409, body: { error: FORK_DURING_A_COMPACTION, params: {}, delivery: "refused" } });
			await command({ type: "prompt", message: "compacted" });
			await page.until((record) => record.type === "compaction_end");
			// pi says it compacts, or streams, before the thread saw it start: a prompt's preflight compacts before its run starts.
			await command({ type: "prompt", message: "said-compacting" });
			assert.deepEqual(await fork(), { status: 409, body: { error: FORK_DURING_A_COMPACTION, params: {}, delivery: "refused" } });
			await command({ type: "prompt", message: "said-done" });
			await command({ type: "prompt", message: "streaming" });
			assert.deepEqual(await fork(), { status: 409, body: { error: FORK_DURING_A_RUN, params: {}, delivery: "refused" } });
			await command({ type: "prompt", message: "still" });
			assert.equal((await fork()).status, 200);
			await page.close();
		} finally { await s.gui.close(); }
	});
	it("resets what the thread held of the session before a fork: its running calls, the answer being written, and the mark of records let go", async () => {
		// The fork's file holds no message, whose end would put the answer away by itself.
		const s = await served({ forkEmpty: true });
		try {
			const { body: thread } = await s.post("new", { path: s.cwd });
			write(s.args()[0].at(-1)!, s.project, chain(2), "new");
			const page = await s.stream(String(thread.id));
			await page.until((record) => record.type === "snapshot");
			const command = (command: Entry) => s.post("command", { thread: thread.id, command });
			for (const word of ["call", "preview", "flood"]) await command({ type: "prompt", message: word });
			await page.until((record) => record.type === "extension_ui_request" && record.message === "avis 1000");
			await page.until((record) => record.type === "assistant_preview");
			const before = await s.stream(String(thread.id));
			const held = await before.until((record) => record.type === "snapshot");
			assert.deepEqual([(held.state as Entry).calls !== undefined && ((held.state as Entry).calls as Entry[]).length, held.active !== undefined, held.truncated], [1, true, true]);
			await before.close();
			const from = page.records.length;
			assert.equal((await command({ type: "fork", entryId: "u1" })).status, 200);
			const drawn = await page.until((record) => record.type === "snapshot", from);
			assert.deepEqual([((drawn.state as Entry).calls as Entry[]).length, drawn.active, drawn.truncated], [0, undefined, false]);
			await page.close();
		} finally { await s.gui.close(); }
	});
	it("tells the thread's pages the name pi says the session has once it is renamed", async () => {
		const s = await served();
		try {
			const { body: thread } = await s.post("new", { path: s.cwd });
			const page = await s.stream(String(thread.id));
			await page.until((record) => record.type === "snapshot");
			const from = page.records.length;
			assert.equal((await s.post("command", { thread: thread.id, command: { type: "set_session_name", name: "Nom choisi" } })).status, 200);
			await page.until((record) => record.type === "session_state" && ((record.session as Entry).state as Entry)?.sessionName === "Nom choisi", from);
			await page.close();
		} finally { await s.gui.close(); }
	});
	it("stops a thread whose fork leaves the server's folder, or is no session file of it", async () => {
		const p = project();
		for (const forkFile of [path.join(os.tmpdir(), `sepia-gui-fork-${process.pid}-${Date.now()}.jsonl`), p.file("forked.txt")]) {
			const s = await served({ forkFile }, { p });
			try {
				const { body: thread } = await s.post("new", { path: s.cwd });
				const forked = await s.post("command", { thread: thread.id, command: { type: "fork", entryId: "u1" } });
				assert.equal(forked.status, 502, JSON.stringify(forked.body));
				for (const deadline = Date.now() + 5000; !((await s.post("threads")).body.threads as Entry[])[0]?.exited;) { if (Date.now() > deadline) assert.fail("the thread lives on"); await new Promise((resolve) => setTimeout(resolve, 20)); }
			} finally { await s.gui.close(); }
		}
	});
});

/** A folder of the test's own beside the project, made, by its real path. */
function folderBeside(p: ReturnType<typeof project>, name: string): string {
	const made = path.join(p.root, name);
	mkdirSync(made, { recursive: true });
	return realpathSync(made);
}
/** The folder of the saved sessions of a folder, by its real path, under the agent directory of `p`. */
const sessionsDir = (p: ReturnType<typeof project>, real: string) => path.join(realpathSync(p.env.PI_CODING_AGENT_DIR!), "sepia", "gui-sessions", createHash("sha256").update(real).digest("hex").slice(0, 32));
/** The folder of the private folders of « Sans dossier » for `p`'s home, and that of their sessions. */
const privateRoot = (p: ReturnType<typeof project>) => path.join(p.root, ".local", "share", "sepia", "gui-private");
const privateSessions = (p: ReturnType<typeof project>) => path.join(realpathSync(p.env.PI_CODING_AGENT_DIR!), "sepia", "gui-sessions", "private");
/** Every group a listing of every folder gives, by its id. */
async function groups(s: Awaited<ReturnType<typeof served>>, data: Record<string, unknown> = {}) {
	const { status, body } = await s.post("sessions", data);
	assert.equal(status, 200, JSON.stringify(body));
	assert.deepEqual(check(SESSIONS, body), [], JSON.stringify(body).slice(0, 2000));
	return body as { groups: { folder: string; sessions: Listed[]; more: number; ignored: number }[]; skipped: string[]; searched: { query: string; titles: number; notSearched: number; folderNames: boolean } | null };
}

/** The attention stream of a page of `s`: the types of the records it sent, heartbeats left out, and the next of a type waited for 5 s at most. */
async function pageOf(s: { gui: { origin: string; key: string } }) {
	const controller = new AbortController();
	const answer = await fetch(`${s.gui.origin}/api/attention`, { method: "POST", headers: { Origin: s.gui.origin, "X-Sepia-Key": s.gui.key, "Content-Type": "application/json" }, body: "{}", signal: controller.signal });
	const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
	const sent: string[] = [];
	let buffer = "";
	const recordOf = async (type: string): Promise<void> => {
		const from = sent.lastIndexOf(type) + 1;
		for (const deadline = Date.now() + 5000; !sent.slice(from).includes(type);) {
			const chunk = await withTimeout(reader.read(), Math.max(0, deadline - Date.now()), "late");
			assert.notEqual(chunk, "late", `no ${type} record came: ${JSON.stringify(sent)}`);
			if (chunk === "late" || chunk.done) assert.fail("the stream ended");
			buffer += chunk.value;
			for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) {
				const type = JSON.parse(buffer.slice(0, end)).type as string;
				buffer = buffer.slice(end + 1);
				if (type !== "heartbeat") sent.push(type);
			}
		}
	};
	return { sent, recordOf, close: () => controller.abort() };
}

describe("the threads of the GUI across folders", () => {
	it("starts each thread's child in its own folder, tells it that folder, hands it its folder's sessions and the one agent directory: an added folder, another, a typed path, « Sans dossier »", async () => {
		const p = project();
		const b = folderBeside(p, "b");
		const c = folderBeside(p, "c");
		const bId = await added(p.env, b);
		const s = await served({}, { p });
		try {
			const made = [];
			for (const data of [{ folder: s.id }, { folder: bId }, { path: c }, { private: true }]) {
				const answer = await s.post("new", data);
				assert.equal(answer.status, 201, JSON.stringify(answer.body));
				assert.deepEqual(check(MADE, answer.body), []);
				made.push(answer.body);
			}
			const folders = (await s.post("folders")).body as { folders: { id: string; path: string }[] };
			const cId = folders.folders.find((folder) => folder.path === c)!.id;
			assert.deepEqual(made.map((answer) => answer.folder), [s.id, bId, cId, "private"]);
			const agent = realpathSync(p.env.PI_CODING_AGENT_DIR!);
			const places = s.places();
			const own = places[3][0];
			assert.equal(path.dirname(own), privateRoot(p));
			assert.equal(lstatSync(own).mode & 0o777, 0o700);
			assert.deepEqual(places, [[p.project, agent], [b, agent], [c, agent], [own, agent]]);
			assert.deepEqual(s.projects(), [p.project, b, c, own]);
			assert.deepEqual(s.args().map((args) => args[args.indexOf("--session-dir") + 1]), [sessionsDir(p, p.project), sessionsDir(p, b), sessionsDir(p, c), privateSessions(p)]);
			for (const args of s.args()) assert.equal(path.dirname(args.at(-1)!), args[args.indexOf("--session-dir") + 1]);
		} finally { await s.gui.close(); }
	});

	it("resolves a relative agent directory once, from the starting folder, for every thread of every folder", async () => {
		const p = project();
		const b = folderBeside(p, "b");
		// The relative agent directory is a link: every child is handed the folder it leads to.
		mkdirSync(path.join(p.root, "real-agent"));
		symlinkSync(path.join(p.root, "real-agent"), path.join(p.project, "rel-agent"));
		const env = { ...p.env, PI_CODING_AGENT_DIR: "rel-agent" };
		const log = path.join(p.root, "relative.jsonl");
		const gui = await startGui({ cwd: p.cwd, env, packageRoot: REPO_ROOT, launch: fake(log, p.project) });
		try {
			for (const data of [{ path: p.cwd }, { path: b }]) {
				const answer = await fetch(`${gui.origin}/api/new`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) });
				assert.equal(answer.status, 201, await answer.text());
			}
		} finally { await gui.close(); }
		const agent = path.join(p.root, "real-agent");
		assert.deepEqual(readFileSync(`${log}.cwd`, "utf8").trim().split("\n").map((line) => JSON.parse(line)), [[p.project, agent], [b, agent]]);
	});

	it("lists each folder's sessions in its own group: a header that names another folder is listed in neither, a private file that names an added folder is ignored, and one file name in two folders has two handles", async () => {
		const p = project();
		const b = folderBeside(p, "b");
		const bId = await added(p.env, b);
		const s = await served({}, { p });
		try {
			const inA = sessionsDir(p, p.project);
			const inB = sessionsDir(p, b);
			const own = privateSessions(p);
			for (const dir of [inA, inB, own]) mkdirSync(dir, { recursive: true });
			const privateFolder = path.join(privateRoot(p), "A".repeat(22));
			write(path.join(inA, "a.jsonl"), p.project, chain(1, () => "dans A"));
			write(path.join(inA, "same.jsonl"), p.project, chain(1, () => "même nom A"));
			write(path.join(inA, "names-b.jsonl"), b, chain(1, () => "écrit dans A pour B"));
			write(path.join(inB, "b.jsonl"), b, chain(1, () => "dans B"));
			write(path.join(inB, "same.jsonl"), b, chain(1, () => "même nom B"));
			write(path.join(own, "mine.jsonl"), privateFolder, chain(1, () => "sans dossier"));
			write(path.join(own, "names-a.jsonl"), p.project, chain(1, () => "privé pour A"));
			const listed = await groups(s);
			const titles = Object.fromEntries(listed.groups.map((group) => [group.folder, group.sessions.map((session) => session.title).sort()]));
			assert.deepEqual(titles, { [s.id]: ["dans A", "même nom A"], [bId]: ["dans B", "même nom B"], private: ["sans dossier"] });
			assert.deepEqual(listed.groups.map((group) => [group.folder, group.ignored]).sort(), [[bId, 0], [s.id, 1], ["private", 1]].sort());
			const handles = listed.groups.flatMap((group) => group.sessions).filter((session) => session.title.startsWith("même nom")).map((session) => session.handle);
			assert.equal(new Set(handles).size, 2);
			assert.doesNotMatch(JSON.stringify(listed), /\.jsonl|gui-sessions|gui-private/);
		} finally { await s.gui.close(); }
	});

	it("finds « Sans dossier » by the page's own word for it, in English as in French, and by no word when the page says none", async () => {
		const p = project();
		const s = await served({}, { p });
		try {
			const own = privateSessions(p);
			mkdirSync(own, { recursive: true });
			write(path.join(own, "mine.jsonl"), path.join(privateRoot(p), "A".repeat(22)), chain(1, () => "une note"));
			/** The titles a search lists for the private group: its sessions when its label holds the query, the ones whose title holds it otherwise. */
			const found = async (data: Record<string, unknown>) => (await groups(s, data)).groups.find((group) => group.folder === "private")?.sessions.map((session) => session.title) ?? [];
			for (const [label, query] of [["No folder", "folder"], ["Sans dossier", "dossier"], ["Sans dossier", "SANS"]]) assert.deepEqual(await found({ query, privateLabel: label }), ["une note"], `${label} ${query}`);
			// The word of the other language, or none, does not name the group: nothing matches by title either.
			for (const data of [{ query: "dossier", privateLabel: "No folder" }, { query: "folder", privateLabel: "Sans dossier" }, { query: "dossier" }]) assert.deepEqual(await found(data), [], JSON.stringify(data));
			for (const privateLabel of [7, "x".repeat(MAX_QUERY + 1)]) assert.deepEqual(await s.post("sessions", { query: "x", privateLabel }), { status: 400, body: { error: "search.invalid", params: {} } }, String(privateLabel).slice(0, 20));
		} finally { await s.gui.close(); }
	});

	it("opens a session in one live thread across every folder: two pages that open it at once in one folder while another folder has a thread, one 409", async () => {
		const p = project();
		const b = folderBeside(p, "b");
		const bId = await added(p.env, b);
		const s = await served({}, { p });
		try {
			assert.equal((await s.post("new", { folder: bId })).status, 201);
			write(s.file("saved.jsonl"), s.project, chain(2), "saved-id");
			const [listed] = (await s.listed()).sessions;
			const both = await Promise.all([s.post("open", { handle: listed.handle }), s.post("open", { handle: listed.handle })]);
			assert.deepEqual(both.map((answer) => answer.status).sort(), [201, 409], JSON.stringify(both));
			assert.equal(both.find((answer) => answer.status === 201)!.body.folder, s.id);
		} finally { await s.gui.close(); }
	});

	it("stops a thread whose fork is written in another folder's folder of sessions", async () => {
		const p = project();
		const b = folderBeside(p, "b");
		await added(p.env, b);
		mkdirSync(sessionsDir(p, b), { recursive: true });
		// The fork's header names the thread's own folder: the folder of sessions alone is another's.
		const s = await served({ forkFile: path.join(sessionsDir(p, b), "forked.jsonl") }, { p });
		try {
			const { body: thread } = await s.post("new", { path: s.cwd });
			write(s.args()[0].at(-1)!, s.project, chain(2), "new");
			const forked = await s.post("command", { thread: thread.id, command: { type: "fork", entryId: "u1" } });
			assert.equal(forked.status, 502, JSON.stringify(forked.body));
			for (const deadline = Date.now() + 5000; !((await s.post("threads")).body.threads as Entry[])[0]?.exited;) { if (Date.now() > deadline) assert.fail("the thread lives on"); await new Promise((resolve) => setTimeout(resolve, 20)); }
		} finally { await s.gui.close(); }
	});

	it("opens a session « Sans dossier » again in its private folder, made again when it is gone, and a fork stays there", async () => {
		const s = await served();
		try {
			const made = await s.post("new", { private: true });
			assert.equal(made.status, 201, JSON.stringify(made.body));
			const own = s.places()[0][0];
			write(s.args()[0].at(-1)!, own, chain(2), "new");
			assert.equal((await s.post("end", { thread: made.body.id })).status, 200);
			rmdirSync(own);
			const [listed] = (await groups(s)).groups.find((group) => group.folder === "private")!.sessions;
			const opened = await s.post("open", { handle: listed.handle });
			assert.equal(opened.status, 201, JSON.stringify(opened.body));
			assert.equal(opened.body.folder, "private");
			assert.equal(s.places()[1][0], own);
			assert.equal(lstatSync(own).mode & 0o777, 0o700);
			const forked = await s.post("command", { thread: opened.body.id, command: { type: "fork", entryId: "u1" } });
			assert.equal(forked.status, 200, JSON.stringify(forked.body));
			assert.deepEqual((await groups(s)).groups.find((group) => group.folder === "private")!.sessions.map((session) => [session.title, session.thread?.id ?? null]).sort(), [["avant le fork", opened.body.id], ["message 0", null]]);
		} finally { await s.gui.close(); }
	});

	it("deletes a session « Sans dossier » and its private folder: refused while a thread holds it or another server does, for an added folder's session and for one whose header names another folder; then gone from the listing", async () => {
		const s = await served();
		const outside = path.join(s.root, "outside");
		mkdirSync(outside);
		writeFileSync(path.join(outside, "kept.txt"), "kept");
		try {
			const made = await s.post("new", { private: true });
			const own = s.places()[0][0];
			const file = s.args()[0].at(-1)!;
			write(file, own, chain(2), "new");
			writeFileSync(path.join(own, "notes.txt"), "écrit par l’agent");
			symlinkSync(outside, path.join(own, "dehors"));
			const [listed] = (await groups(s)).groups.find((group) => group.folder === "private")!.sessions;
			const measured = await s.post("sessions/measure", { handle: listed.handle });
			assert.equal(measured.status, 200, JSON.stringify(measured.body));
			assert.deepEqual(check(MEASURED, measured.body), []);
			assert.deepEqual([measured.body.files, measured.body.bounded, measured.body.kept], [2, false, false]);
			assert.deepEqual(await s.post("sessions/delete", { handle: listed.handle, kept: false }), { status: 409, body: { error: DELETE_WHILE_OPEN, params: {} } });
			assert.equal((await s.post("end", { thread: made.body.id })).status, 200);
			// Another server of the user's holds it.
			const other = await holdSession(s.agent, file);
			assert.ok(other);
			try { assert.deepEqual(await s.post("sessions/delete", { handle: listed.handle, kept: false }), { status: 409, body: { error: HELD_BY_ANOTHER_SERVER, params: {} } }); } finally { other.release(); }
			// An added folder's session is not deleted here.
			write(s.file("added.jsonl"), s.project, chain(1));
			const [ofA] = (await s.listed()).sessions;
			assert.deepEqual(await s.post("sessions/delete", { handle: ofA.handle, kept: false }), { status: 400, body: { error: "session.notPrivate", params: {} } });
			for (const data of [{}, { handle: listed.handle }, { handle: listed.handle, kept: "no" }, { handle: listed.handle, kept: false, more: 1 }, { handle: "x", kept: false }]) assert.equal((await s.post("sessions/delete", data)).status, 400, JSON.stringify(data));
			// A header rewritten for an added folder: nothing removed.
			write(file, s.project, chain(2), "new");
			assert.equal((await s.post("sessions/delete", { handle: listed.handle, kept: false })).status, 409);
			assert.deepEqual([existsSync(file), existsSync(own)], [true, true]);
			write(file, own, chain(2), "new");
			const deleted = await s.post("sessions/delete", { handle: listed.handle, kept: false });
			assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
			assert.deepEqual(check(DELETED, deleted.body), []);
			assert.deepEqual([existsSync(file), existsSync(own), readFileSync(path.join(outside, "kept.txt"), "utf8")], [false, false, "kept"]);
			assert.deepEqual((await groups(s)).groups.find((group) => group.folder === "private")!.sessions, []);
			assert.equal((await s.post("open", { handle: listed.handle })).status, 404);
		} finally { await s.gui.close(); }
	});

	it("keeps the private folder a live thread works in when a session of it is deleted: the session before a fork, while the fork's thread works there", async () => {
		const s = await served();
		try {
			const made = await s.post("new", { private: true });
			assert.equal(made.status, 201, JSON.stringify(made.body));
			const own = s.places()[0][0];
			write(s.args()[0].at(-1)!, own, chain(2), "new");
			writeFileSync(path.join(own, "work.txt"), "le travail du fil");
			assert.equal((await s.post("command", { thread: made.body.id, command: { type: "fork", entryId: "u1" } })).status, 200);
			// pi writes the fork's file at its next message: until then the folder is named by no other file.
			unlinkSync(path.join(privateSessions(s), "forked.jsonl"));
			const [before] = (await groups(s)).groups.find((group) => group.folder === "private")!.sessions;
			assert.equal(before.thread, undefined, "the session before the fork is held by no thread");
			const measured = await s.post("sessions/measure", { handle: before.handle });
			assert.deepEqual(measured, { status: 200, body: { files: 0, bytes: 0, bounded: false, kept: true } });
			assert.equal((await s.post("folders")).status, 200);
			const page = await pageOf(s);
			await page.recordOf("snapshot");
			const deleted = await s.post("sessions/delete", { handle: before.handle, kept: true });
			assert.deepEqual(deleted, { status: 200, body: { files: 0, bytes: 0, kept: true } });
			// The other pages read their listing again.
			await page.recordOf("folders");
			page.close();
			assert.deepEqual(check(DELETED, deleted.body), []);
			assert.equal(readFileSync(path.join(own, "work.txt"), "utf8"), "le travail du fil");
			assert.equal(existsSync(s.args()[0].at(-1)!), false);
			// Once its thread ended, the last session that names the folder takes it.
			assert.equal((await s.post("end", { thread: made.body.id })).status, 200);
			write(path.join(privateSessions(s), "last.jsonl"), own, chain(1));
			const [last] = (await groups(s)).groups.find((group) => group.folder === "private")!.sessions;
			assert.deepEqual(await s.post("sessions/delete", { handle: last.handle, kept: false }), { status: 200, body: { files: 1, bytes: 17, kept: false } });
			assert.equal(existsSync(own), false);
		} finally { await s.gui.close(); }
	});

	it("deletes nothing its confirmation did not say: a private folder measured as kept by another session goes only once measured again, after that session went", async () => {
		const s = await served();
		try {
			const made = await s.post("new", { private: true });
			const own = s.places()[0][0];
			write(s.args()[0].at(-1)!, own, chain(2), "new");
			writeFileSync(path.join(own, "work.txt"), "le travail");
			assert.equal((await s.post("command", { thread: made.body.id, command: { type: "fork", entryId: "u1" } })).status, 200);
			assert.equal((await s.post("end", { thread: made.body.id })).status, 200);
			const [first, second] = (await groups(s)).groups.find((group) => group.folder === "private")!.sessions;
			assert.ok(first && second, "two sessions name the private folder");
			// A page's confirmation says the folder stays: the other session names it.
			assert.deepEqual(await s.post("sessions/measure", { handle: first.handle }), { status: 200, body: { files: 0, bytes: 0, bounded: false, kept: true } });
			// Meanwhile, from another page, that other session is deleted.
			assert.deepEqual(await s.post("sessions/delete", { handle: second.handle, kept: true }), { status: 200, body: { files: 0, bytes: 0, kept: true } });
			// The confirmed deletion now would take the folder: refused, nothing removed.
			assert.deepEqual(await s.post("sessions/delete", { handle: first.handle, kept: true }), { status: 409, body: { error: ERRORS.deletionChanged, params: {} } });
			assert.equal(readFileSync(path.join(own, "work.txt"), "utf8"), "le travail");
			assert.deepEqual((await groups(s)).groups.find((group) => group.folder === "private")!.sessions.map((session) => session.title), [first.title]);
			// Measured again, it says the folder goes, and a deletion that says so takes it.
			const again = await s.post("sessions/measure", { handle: first.handle });
			assert.deepEqual([again.status, again.body.kept, again.body.files], [200, false, 1]);
			assert.deepEqual(await s.post("sessions/delete", { handle: first.handle, kept: false }), { status: 200, body: { files: 1, bytes: 10, kept: false } });
			assert.equal(existsSync(own), false);
		} finally { await s.gui.close(); }
	});

	it("says of a session it deletes that it is being deleted, to an open, a measure and a deletion asked meanwhile", async () => {
		const s = await served();
		try {
			const made = await s.post("new", { private: true });
			const own = s.places()[0][0];
			write(s.args()[0].at(-1)!, own, chain(2), "new");
			assert.equal((await s.post("end", { thread: made.body.id })).status, 200);
			// Enough files that the walk, which lets the server answer between its slices, takes a while. A
			// folder at a time, the loop running between two: the server shares this loop, and a loop held
			// for the whole write lets the client keep a pooled connection open past the server's keep-alive
			// deadline (6 s), so the request that follows is sent on a connection the server then closes
			// before it reads it: reset.
			for (let d = 0; d < 40; d++) {
				const dir = path.join(own, `d${d}`);
				mkdirSync(dir);
				for (let f = 0; f < 500; f++) writeFileSync(path.join(dir, `f${f}`), "x");
				await new Promise((resolve) => setImmediate(resolve));
			}
			const [listed] = (await groups(s)).groups.find((group) => group.folder === "private")!.sessions;
			const deleting = s.post("sessions/delete", { handle: listed.handle, kept: false });
			// The walk took its first folder: the deletion is under way.
			while (readdirSync(own).length === 40) await new Promise((resolve) => setTimeout(resolve, 1));
			const during = await Promise.all([s.post("open", { handle: listed.handle }), s.post("sessions/measure", { handle: listed.handle }), s.post("sessions/delete", { handle: listed.handle, kept: false })]);
			assert.deepEqual(during, [0, 1, 2].map(() => ({ status: 409, body: { error: BEING_DELETED, params: {} } })));
			assert.equal((await deleting).status, 200);
			assert.equal(existsSync(own), false);
		} finally { await s.gui.close(); }
	});

	it("deletes no session « Sans dossier » while a thread forks, whose new file pi writes before it answers", async () => {
		const s = await served({ forkDelayMs: 1500 }, { commandMs: 500 });
		try {
			const made = await s.post("new", { private: true });
			const own = s.places()[0][0];
			write(s.args()[0].at(-1)!, own, chain(2), "new");
			const forking = s.post("command", { thread: made.body.id, command: { type: "fork", entryId: "u1" } });
			const fork = path.join(privateSessions(s), "forked.jsonl");
			for (const deadline = Date.now() + 5000; !existsSync(fork);) { if (Date.now() > deadline) assert.fail("no fork written"); await new Promise((resolve) => setTimeout(resolve, 20)); }
			const written = (await groups(s)).groups.find((group) => group.folder === "private")!.sessions.find((session) => session.title === "avant le fork")!;
			assert.equal(written.thread, undefined);
			assert.deepEqual(await s.post("sessions/delete", { handle: written.handle, kept: true }), { status: 409, body: { error: DELETE_WHILE_OPEN, params: {} } });
			assert.equal((await forking).status, 200);
			assert.ok(existsSync(fork));
		} finally { await s.gui.close(); }
	});

	it("adds the typed folder that was checked, or none: a link put in its place while the thread starts refuses the thread", async () => {
		const p = project();
		const x = folderBeside(p, "x");
		const y = folderBeside(p, "y");
		let swapped = false;
		const s = await served({}, { p, before: () => { if (swapped) return; swapped = true; renameSync(x, `${x}.moved`); symlinkSync(y, x); } });
		try {
			const made = await s.post("new", { path: x });
			assert.deepEqual([made.status, made.body.error], [409, ERRORS.gone]);
			const listed = ((await s.post("folders")).body.folders as { path: string }[]).map((folder) => folder.path);
			assert.ok(!listed.includes(y) && !listed.includes(x), JSON.stringify(listed));
		} finally { await s.gui.close(); }
	});

	it("pins a session by its handle, lists it pinned wherever it stands, and refuses a handle it did not give", async () => {
		const s = await served();
		try {
			for (let index = 0; index < 8; index++) write(s.file(`${index}.jsonl`), s.project, chain(1, () => `session ${index}`));
			aged(...Array.from({ length: 8 }, (_, index) => s.file(`${index}.jsonl`)));
			const oldest = (await s.listed()).sessions.find((session) => session.title === "session 0")!;
			// Another page reads its listing again on the folders record a pin sends. The folders are
			// looked at first, so that the page's subscription finds nothing changed to send.
			assert.equal((await s.post("folders")).status, 200);
			const page = await pageOf(s);
			await page.recordOf("snapshot");
			assert.deepEqual(await s.post("sessions/pin", { handle: oldest.handle, pinned: true }), { status: 200, body: {} });
			await page.recordOf("folders");
			assert.deepEqual(page.sent, ["snapshot", "folders"]);
			page.close();
			const overview = (await groups(s)).groups.find((group) => group.folder === s.id)!;
			assert.deepEqual(overview.sessions.map((session) => [session.title, session.pinned]), [["session 7", false], ["session 6", false], ["session 5", false], ["session 4", false], ["session 3", false], ["session 0", true]]);
			assert.equal(overview.more, 2);
			// A folded folder reads its pinned sessions alone.
			assert.equal((await s.post("folders/change", { id: s.id, folded: true })).status, 200);
			const folded = (await groups(s)).groups.find((group) => group.folder === s.id)!;
			assert.deepEqual([folded.sessions.map((session) => session.title), folded.more], [["session 0"], 7]);
			assert.deepEqual(await s.post("sessions/pin", { handle: "A".repeat(43), pinned: true }), { status: 404, body: { error: NOT_FOUND, params: {} } });
			for (const data of [{ handle: oldest.handle }, { handle: oldest.handle, pinned: "oui" }, { handle: 7, pinned: true }]) assert.equal((await s.post("sessions/pin", data)).status, 400, JSON.stringify(data));
		} finally { await s.gui.close(); }
	});

	it("takes a folder out of the list only once no thread works in it, and its handles open nothing from then on", async () => {
		const p = project();
		const b = folderBeside(p, "b");
		const bId = await added(p.env, b);
		const s = await served({}, { p });
		try {
			mkdirSync(sessionsDir(p, b), { recursive: true });
			write(path.join(sessionsDir(p, b), "kept.jsonl"), b, chain(1, () => "dans B"));
			const [listed] = (await groups(s)).groups.find((group) => group.folder === bId)!.sessions;
			const thread = await s.post("new", { folder: bId });
			assert.deepEqual(await s.post("folders/forget", { id: bId }), { status: 409, body: { error: ERRORS.open, params: {} } });
			assert.equal((await s.post("end", { thread: thread.body.id })).status, 200);
			assert.deepEqual(await s.post("folders/forget", { id: bId }), { status: 200, body: {} });
			assert.equal((await s.post("open", { handle: listed.handle })).status, 404);
			assert.equal(existsSync(path.join(sessionsDir(p, b), "kept.jsonl")), true);
			assert.deepEqual(((await s.post("folders")).body.folders as { id: string }[]).map((folder) => folder.id), [s.id]);
			// Added again, the folder finds its sessions once listed again: a handle given before opens nothing until then.
			const again = await s.post("new", { path: b });
			assert.equal(again.status, 201);
			assert.equal((await s.post("end", { thread: again.body.id })).status, 200);
			assert.equal((await s.post("open", { handle: listed.handle })).status, 404);
			assert.equal((await groups(s)).groups.find((group) => group.folder === again.body.folder)!.sessions.length, 1);
		} finally { await s.gui.close(); }
	});

	it("counts a thread still proving itself in a folder: the folder is not taken out of the list meanwhile", async () => {
		const p = project();
		const b = folderBeside(p, "b");
		const bId = await added(p.env, b);
		const s = await served({ stateDelayMs: 1500 }, { p });
		try {
			mkdirSync(sessionsDir(p, b), { recursive: true });
			write(path.join(sessionsDir(p, b), "kept.jsonl"), b, chain(1), "kept-id");
			const [listed] = (await groups(s)).groups.find((group) => group.folder === bId)!.sessions;
			const opening = s.post("open", { handle: listed.handle });
			for (const deadline = Date.now() + 5000; s.pids().length === 0;) { if (Date.now() > deadline) assert.fail("no child started"); await new Promise((resolve) => setTimeout(resolve, 20)); }
			assert.equal((await s.post("folders/forget", { id: bId })).status, 409);
			assert.equal((await opening).status, 201);
		} finally { await s.gui.close(); }
	});

	it("adds a typed folder once its first thread is accepted, nothing for a thread refused, and takes back the private folder made for a refused thread", async () => {
		const p = project();
		const c = folderBeside(p, "c");
		// A child that lists no command of this package: every thread is refused.
		const gui = await startGui({ cwd: p.cwd, env: p.env, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", "import { createInterface } from 'node:readline'; createInterface({ input: process.stdin }).on('line', (line) => process.stdout.write(JSON.stringify({ type: 'response', id: JSON.parse(line).id, success: true, data: { commands: [] } }) + '\\n'));"] }) });
		const post = (route: string, data: unknown) => fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(async (response) => ({ status: response.status, body: await response.json() as Record<string, unknown> }));
		try {
			assert.equal((await post("new", { path: c })).status, 502);
			assert.equal((await post("new", { private: true })).status, 502);
			const folders = (await post("folders", {})).body as { folders: unknown[]; start: { path: string } | null };
			assert.deepEqual([folders.folders, folders.start?.path], [[], p.project]);
			assert.deepEqual(existsSync(privateRoot(p)) ? readdirSync(privateRoot(p)) : [], []);
			for (const data of [{}, { path: c, folder: "x" }, { private: false }, { private: true, path: c }, { path: c, confirmed: "oui" }, { path: "relative" }]) assert.equal((await post("new", data)).status, 400, JSON.stringify(data));
			for (const folder of ["f_AAAAAAAAAAAAAAAAAAAAAA", 7]) assert.equal((await post("new", { folder })).status, 404, String(folder));
			// The home folder is asked about first.
			const home = await post("new", { path: "~" });
			assert.deepEqual([home.status, home.body], [428, { error: "folder.home", params: { home: p.root }, delivery: "refused" }]);
		} finally { await gui.close(); }
	});
});

describe("the routes of the folders", () => {
	it("answer in the contract's shapes: the folders, a typed path checked, a change, a proposal taken, the old folders ignored; and refuse a body that is not theirs", async () => {
		const p = project();
		const b = folderBeside(p, "b");
		const d = folderBeside(p, "d");
		const s = await served({}, { p });
		try {
			const folders = await s.post("folders", {});
			assert.equal(folders.status, 200);
			assert.deepEqual(check(FOLDERS, folders.body), []);
			assert.equal((await s.post("folders", { all: true })).status, 400);
			const checked = await s.post("folders/check", { path: b });
			assert.deepEqual([checked.status, check(CHECKED, checked.body), checked.body.path, checked.body.known], [200, [], b, null]);
			assert.deepEqual(await s.post("folders/check", { path: "relatif" }), { status: 400, body: { error: ERRORS.invalid, params: {} } });
			assert.equal((await s.post("folders/check", { path: b, more: 1 })).status, 400);
			const changed = await s.post("folders/change", { id: s.id, name: "Projet" });
			assert.deepEqual([changed.status, check(CHANGED, changed.body), (changed.body.folder as { label: string }).label], [200, [], "Projet"]);
			assert.equal((await s.post("folders/change", { id: "private", name: "x" })).status, 400);
			// A program of the user's account proposes a folder: it is added at the page's word alone.
			const proposed = await s.gui.propose(d);
			assert.ok(proposed);
			assert.deepEqual(((await s.post("folders", {})).body.folders as { path: string }[]).map((folder) => folder.path), [p.project]);
			const taken = await s.post("folders/proposal", { id: proposed.id, accept: true });
			assert.deepEqual([taken.status, check(PROPOSAL_ANSWERED, taken.body), (taken.body.folder as { path: string }).path], [200, [], d]);
			assert.equal((await s.post("folders/proposal", { id: proposed.id, accept: true })).status, 404);
			const ignored = await s.post("folders/migration", { ignore: true });
			assert.deepEqual([ignored.status, check(MIGRATED, ignored.body)], [200, []]);
			assert.deepEqual(((await s.post("folders", {})).body.folders as { path: string }[]).map((folder) => folder.path), [p.project, d]);
		} finally { await s.gui.close(); }
	});
});

describe("a folder the launcher hands the server", () => {
	it("is a proposal: nothing is added before the page's word, and the page's word adds it", async () => {
		const p = project();
		const d = folderBeside(p, "d");
		const s = await served({}, { p });
		try {
			const input = new PassThrough();
			const said: string[] = [];
			const stop = readLauncherLines(input, (path) => s.gui.propose(path), (text) => said.push(text));
			input.write(`dossier\t${d}\n`);
			let listed: { folders: { path: string }[]; proposals: { id: string; path: string }[] } | undefined;
			for (let tries = 0; tries < 100; tries++) {
				listed = (await s.post("folders", {})).body as typeof listed;
				if (listed!.proposals.length > 0) break;
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
			stop();
			assert.deepEqual([listed!.folders.map((folder) => folder.path), listed!.proposals.map((proposal) => proposal.path), said], [[p.project], [d], []]);
			const taken = await s.post("folders/proposal", { id: listed!.proposals[0].id, accept: true });
			assert.equal(taken.status, 200);
			assert.deepEqual(((await s.post("folders", {})).body.folders as { path: string }[]).map((folder) => folder.path), [p.project, d]);
		} finally { await s.gui.close(); }
	});
});

describe("a listing of every folder", () => {
	/** `count` groups of `files` sessions each, the folder of each made, with one set of handles. */
	function across(count: number, files: number) {
		const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "sepia-gui-across-")));
		const handles = new Handles(randomBytes(32));
		return Array.from({ length: count }, (_, index) => {
			const dir = path.join(root, `g${index}`);
			const cwd = path.join(root, `folder-${index}`);
			mkdirSync(dir);
			const names = Array.from({ length: files }, (_, at) => {
				const file = path.join(dir, `${String(at).padStart(4, "0")}.jsonl`);
				write(file, cwd, chain(1, () => `titre ${index}.${at}`));
				return file;
			});
			aged(...names);
			return new SessionFolder(dir, `f_${String(index).padStart(22, "0")}`, (where) => where === cwd, handles);
		});
	}
	const all = (folders: SessionFolder[], query = "", how: (index: number) => Partial<{ heads: boolean; pinned: Set<string>; label: boolean }> = () => ({})) =>
		listAcross(folders.map((sessions, index) => ({ sessions, heads: true, pinned: new Set<string>(), label: false, ...how(index) })), query, nobody, () => false).then((listing) => listing!);

	it("reads PER_FOLDER sessions of each folder, the others counted, its pinned ones besides, none but those of a folded folder", async () => {
		for (const files of [PER_FOLDER - 1, PER_FOLDER, PER_FOLDER + 3]) {
			const folders = across(3, files);
			const listing = await all(folders, "", (index) => (index === 1 ? { heads: false, pinned: new Set(["0000.jsonl"]) } : index === 2 ? { pinned: new Set(["0000.jsonl"]) } : {}));
			assert.deepEqual(check(SESSIONS, listing), []);
			assert.deepEqual(listing.groups.map((group) => [group.sessions.length, group.more]), [
				[Math.min(files, PER_FOLDER), Math.max(0, files - PER_FOLDER)],
				[1, files - 1],
				[Math.min(files, PER_FOLDER) + (files > PER_FOLDER ? 1 : 0), Math.max(0, files - PER_FOLDER - 1)],
			], String(files));
			assert.deepEqual(listing.skipped, []);
		}
	});

	it("reads MAX_TOTAL_READ heads at most, every folder together, the folders not begun skipped, at several counts", async () => {
		for (const count of [MAX_TOTAL_READ / PER_FOLDER - 1, MAX_TOTAL_READ / PER_FOLDER, MAX_TOTAL_READ / PER_FOLDER + 3]) {
			const listing = await all(across(count, PER_FOLDER));
			const read = Math.min(count, MAX_TOTAL_READ / PER_FOLDER);
			assert.deepEqual([listing.groups.length, listing.skipped.length], [read, count - read], String(count));
			assert.equal(listing.groups.reduce((sum, group) => sum + group.sessions.length, 0), read * PER_FOLDER);
		}
	});

	it("searches the titles of every folder and the label of each: a folder whose label holds the search lists its first sessions, and the search says what it searched", async () => {
		const folders = across(3, 8);
		const listing = await all(folders, "titre 2.", (index) => ({ label: index === 0 }));
		assert.deepEqual(listing.groups.map((group) => group.sessions.length), [PER_FOLDER, 0, 8]);
		assert.deepEqual(listing.searched, { query: "titre 2.", titles: 16, notSearched: 0, folderNames: true });
		assert.equal(MAX_TOTAL_SEARCHED, 2000);
	});

	it("lets the server run between the entries of a folder, and gives up once it stops", async () => {
		const p = project();
		for (let index = 0; index < 1000; index++) writeFileSync(p.file(`n${index}.txt`), "");
		let stopped = false;
		setImmediate(() => { stopped = true; });
		assert.equal(await p.sessions.list({ query: "", reads: MAX_LISTED }, nobody, () => stopped), undefined);
	});
});
