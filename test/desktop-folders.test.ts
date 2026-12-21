/** Run after building bin/desktop-store[.exe] on macOS and Windows. No Pi,
 * browser, application profile or network service is needed. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { atOrBelow, dataRootOf, isLocalPath, isPlainEntry } from "../extensions/shared/data-root.ts";
import { desktopStore, readRegularBytes } from "../extensions/shared/regular-file.ts";
import { Folders } from "../gui/folders.ts";
import { whereOf } from "../gui/page/listing.js";
import { removePrivate } from "../gui/private-removal.ts";
import { GuiError } from "../gui/protocol.ts";
import { Handles, historyOf, holdServer, holdSession, makeSessionFolder, SessionFolder } from "../gui/sessions.ts";

test("local accented paths accepted, Windows device, stream and network names rejected", () => {
	for (const path of ["C:\\Users\\Noé\\Mon projet", "d:/Données/projet 2"]) assert.ok(isLocalPath(path, "win32"));
	for (const path of ["relative", "C:projet", "\\dossier", "/dossier", "\\\\serveur\\partage", "\\\\?\\C:\\projet", "//./pipe/name",
		"C:\\projet:flux", "C:\\nul.txt", "C:\\AUX ", "C:\\COM¹", "C:\\PROGRA~1", "C:\\test.\\projet", "C:\\..\\x"]) assert.equal(isLocalPath(path, "win32"), false, path);
	assert.equal(isPlainEntry("..\\a.jsonl", "win32"), false);
	assert.equal(isPlainEntry("NUL.jsonl", "win32"), false);
	assert.equal(isPlainEntry("a:stream.jsonl", "win32"), false);
	assert.equal(isPlainEntry("a:b.jsonl", "linux"), true);
	assert.ok(atOrBelow("c:\\SEPia\\agent", "C:\\Sepia", "win32"));
	assert.ok(!atOrBelow("D:\\Sepia", "C:\\Sepia", "win32"));
	assert.ok(!atOrBelow("C:\\Sepia2", "C:\\Sepia", "win32"));
	assert.ok(atOrBelow("/Users/e\u0301/SEPIA/a", "/Users/é/Sepia", "darwin"));
	assert.ok(!atOrBelow("/home/u/SEPIA", "/home/u/sepia", "linux"));
	assert.equal(whereOf("C:\\Users\\Noé\\Mes projets", "C:\\Users\\Noé\\"), "~\\Mes projets");
	assert.equal(whereOf("C:\\Users\\Noémie", "C:\\Users\\Noé"), "C:\\Users\\Noémie");
	assert.equal(whereOf("/home/jo\\direct", "/home/jo"), "/home/jo\\direct");
});

test("project with spaces and accents, parallel session locks, saved project, resume and identity check", async t => {
	const root = realpathSync.native(mkdtempSync(join(tmpdir(), "Sepia été ")));
	const env = { HOME: root, USERPROFILE: root, LOCALAPPDATA: join(root, "AppData", "Local") };
	const data = dataRootOf(env);
	if (process.platform === "win32") assert.equal(data, join(env.LOCALAPPDATA, "Sepia"));
	if (process.platform === "darwin") assert.equal(data, join(root, "Library", "Application Support", "Sepia"));
	const agent = join(data, "agent");
	if (desktopStore) {
		mkdirSync(dirname(data), { recursive: true });
		desktopStore.ensurePrivateFolder(data, data);
	}
	const before = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agent;
	t.after(() => {
		if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = before;
	});
	const path = join(root, "Projet déjà ouvert");
	mkdirSync(path);
	const project = realpathSync.native(path);
	const server = await holdServer(agent);
	assert.ok(server);
	t.after(() => server.release());
	assert.equal(await holdServer(agent), undefined);
	const folders = await Folders.open({ agent, env });
	const added = await folders.add(project);
	await assert.rejects(folders.add(agent), (error: unknown) => error instanceof GuiError && error.said.code === "folder.internal");
	const resumed = await Folders.open({ agent, env });
	assert.ok(await resumed.look());
	assert.equal(resumed.view().folders[0]?.exists, true);
	assert.equal((await resumed.usable(added.id)).path, project);
	const group = resumed.sessionFolderFor(added.id);
	makeSessionFolder(agent, group.dir);
	const sessions = new SessionFolder(group.dir, added.id, group.accepts, new Handles(randomBytes(32)));
	const file = sessions.newFile();
	const another = sessions.newFile();
	const first = await holdSession(agent, file);
	assert.ok(first);
	t.after(() => first.release());
	const second = await holdSession(agent, another);
	assert.ok(second);
	t.after(() => second.release());
	assert.equal(await holdSession(agent, file), undefined);
	if (desktopStore) {
		assert.equal(await holdSession(agent, join(group.dir, basename(file).toLowerCase())), undefined);
		assert.throws(() => makeSessionFolder(agent, project));
		await assert.rejects(removePrivate({ guiPrivate: path, id: "A".repeat(22) }),
			(error: unknown) => error instanceof GuiError && error.status === 501 && error.said.code === "removal.unsupported");
	}
	const write = (target: string, cwd: string) => {
		const lines = [
			{ type: "session", version: 3, cwd, id: "session-id" },
			{ type: "message", id: "a", parentId: null, message: { role: "user", content: "Bonjour été" } },
		].map(value => JSON.stringify(value)).join("\n") + "\n";
		if (desktopStore) desktopStore.writePrivateFile(target, lines, false);
		else writeFileSync(target, lines, { flag: "wx", mode: 0o600 });
	};
	write(file, project);
	write(another, root);
	first.release();
	const reacquired = await holdSession(agent, file);
	assert.ok(reacquired);
	t.after(() => reacquired.release());
	const listing = await sessions.list({ query: "", reads: 2 }, () => undefined, () => false);
	assert.ok(listing);
	assert.equal(listing.sessions.length, 1, "an unrelated project must remain invisible");
	assert.equal(listing.sessions[0].title, "Bonjour été");
	const opened = sessions.toOpen(sessions.named(listing.sessions[0].handle), () => undefined);
	assert.equal(opened.cwd, project);
	assert.ok(sessions.stillOpened(opened, project));
	assert.equal(historyOf(opened.file).records.length, 1);
	renameSync(file, file + ".old");
	write(file, project);
	assert.ok(!sessions.stillOpened(opened, project), "same header, different physical file");
	if (desktopStore) {
		assert.ok("problem" in readRegularBytes(file, 4096, { authorize: () => true }));
		linkSync(file, file + ".alias");
		assert.ok(!sessions.ofTheFolder(file, project), "a linked file cannot be used as a transcript");
	}
	server.release();
	const again = await holdServer(agent);
	assert.ok(again);
	again.release();
});
