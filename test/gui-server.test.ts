import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { changeIn, publishedChange } from "../extensions/shared/change.ts";
import { editable, printable } from "../extensions/shared/visible.ts";
import { defaults, readHarness } from "../extensions/shared/harness.ts";
import { ROUTES, startGui } from "../gui/server.ts";
import { REPO_ROOT } from "./pi-under-test.ts";
import { homeBeside } from "./fixtures/gui-home.ts";
import { ABOUT, check } from "./fixtures/gui-l9a-api.ts";

const permissions = path.join(REPO_ROOT, "extensions/permissions/index.ts");
/** A child that proves this package, writes to its error output at its start, for a prompt and when its input ends, and answers any other command with nothing. */
const script = `import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
process.stderr.write('MARK-start \\x1b[31mrouge\\x1b[39m\\x1b[2J <img src=x>\\n');
const input = createInterface({ input: process.stdin });
input.on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') send({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] } });
	else if (request.type === 'prompt') { process.stderr.write('MARK-prompt\\n'); send({ type: 'message_end', message: { role: 'assistant', content: 'réponse' } }); send({ type: 'response', id: request.id, success: true }); }
	else send({ type: 'response', id: request.id, success: true, data: {} });
});
input.on('close', () => process.stderr.write('MARK-end\\n'));`;

describe("the GUI server and the error output of a thread's child", () => {
	it("gives each new child its page's language and each reconnecting page its own image marker", async () => {
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-language-"));
		const child = ending(`(request, send) => {
			if (request.type === 'prompt') send({type:'tool_execution_update',toolCallId:'image',toolName:'read',partialResult:{content:[{type:'text',text:'source {language}'},{type:'image',bytes:2048,omitted:true}]}});
			send({type:'response',id:request.id,success:true,data:process.env.SEPIA_LANGUAGE});
		}`, `() => process.exit(0)`);
		const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, SEPIA_LANGUAGE: "fr", LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", child] }) });
		try {
			for (const language of ["xx", {}, null]) {
				assert.equal((await asked(gui, "new", { path: place, language })).status, 400);
				assert.equal((await asked(gui, "open", { handle: "missing", language })).status, 400);
			}
			assert.deepEqual((await asked(gui, "threads", {})).body.threads, []);
			for (const language of ["en", "fr"]) {
				const { body: { id } } = await asked(gui, "new", { path: place, language });
				const answer = await asked(gui, "command", { thread: id, command: { type: "prompt", message: "language" } });
				assert.equal(answer.body.data, language);
				assert.equal((await asked(gui, "events", { thread: id, language: "xx" })).status, 400);
				for (const pageLanguage of ["fr", "en", "fr"]) {
					const controller = new AbortController();
					try {
						const response = await fetch(`${gui.origin}/api/events`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify({ thread: id, language: pageLanguage }), signal: controller.signal });
						const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
						let first = "";
						while (!first.includes("\n")) first += (await reader.read()).value;
						const snapshot = JSON.parse(first.split("\n")[0]);
						assert.equal(snapshot.state.calls[0].tail, `source {language}\n${pageLanguage === "en" ? "[Image of 2 KiB, not shown]" : "[Image de 2 Kio, non affichée]"}`);
						assert.equal(JSON.stringify(snapshot.state).includes('"localized"'), false);
					} finally { controller.abort(); }
				}
				await asked(gui, "end", { thread: id });
			}
		} finally { await gui.close(); }
	});

	it("writes it to the server's console under the name of the thread, and into no record or answer the page gets", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-server-"));
		const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script] }) });
		const page: string[] = [];
		const api = async (route: string, data: unknown = {}) => {
			const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) });
			const text = await response.text(); page.push(text);
			assert.ok(response.ok, text);
			return JSON.parse(text) as Record<string, unknown>;
		};
		try {
			const { id } = await api("new", { path: place });
			const controller = new AbortController();
			const events = await fetch(`${gui.origin}/api/events`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify({ thread: id }), signal: controller.signal });
			const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
			let streamed = "";
			await api("command", { thread: id, command: { type: "prompt", message: "go" } });
			while (!streamed.includes("réponse")) {
				const chunk = await reader.read(); if (chunk.done) break;
				streamed += chunk.value;
			}
			page.push(streamed);
			await api("threads");
			await api("end", { thread: id });
			controller.abort();
		} finally { await gui.close(); }
		assert.match(page.join("\n"), /réponse/);
		assert.doesNotMatch(page.join("\n"), /MARK/);
		assert.deepEqual(logged.mock.calls.map((call) => call.arguments), [["[Fil 1] MARK-start rouge\\x1b[2J <img src=x>"], ["[Fil 1] MARK-prompt"], ["[Fil 1] MARK-end"]]);
	});
});

/** A child that proves this package and runs `onPrompt` and `onEnd` (sources of functions of `request` and `send`) at a prompt and when its input ends. */
function ending(onPrompt: string, onEnd: string): string {
	return `import { spawn } from 'node:child_process'; import { createInterface } from 'node:readline';
const send = (record) => process.stdout.write(JSON.stringify(record) + '\\n');
const input = createInterface({ input: process.stdin });
input.on('line', (line) => {
	const request = JSON.parse(line);
	if (request.type === 'get_commands') send({ type: 'response', id: request.id, success: true, data: { commands: [{ name: 'permissions', sourceInfo: { path: ${JSON.stringify(permissions)} } }] } });
	else (${onPrompt})(request, send);
});
input.on('close', () => (${onEnd})(send));`;
}

/** A request of the page's, with its status and its answer. */
async function asked(gui: { origin: string; key: string }, route: string, data: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
	const response = await fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) });
	return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

/** Whether a promise settles within `ms`. */
const within = (promise: Promise<unknown>, ms: number): Promise<"settled" | "pending"> => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<"pending">((resolve) => { timer = setTimeout(() => resolve("pending"), ms); });
	return Promise.race([promise.then(() => "settled" as const, () => "settled" as const), late]).finally(() => clearTimeout(timer));
};

describe("the GUI server and the end of a thread", () => {
	it("ends a thread and closes while a process its child left behind holds the child's output", async () => {
		// At a prompt the child leaves behind a process that holds the output the prompt names, and it ends when its input does, as pi does.
		const script = ending(`(request, send) => { const kept = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: request.message === 'stdout' ? ['ignore', 'inherit', 'ignore'] : ['ignore', 'ignore', 'inherit'], detached: true }); kept.unref(); send({ type: 'response', id: request.id, success: true, data: kept.pid }); }`, `() => process.exit(0)`);
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-server-"));
		const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script] }) });
		const kept: number[] = [];
		try {
			const ended = await asked(gui, "new", { path: place });
			const closed = await asked(gui, "new", { path: place });
			for (const [thread, output] of [[ended, "stderr"], [closed, "stdout"]] as const) kept.push((await asked(gui, "command", { thread: thread.body.id, command: { type: "prompt", message: output } })).body.data as number);
			assert.equal(await within(asked(gui, "end", { thread: ended.body.id }), 8000), "settled", "/api/end of a thread whose child's error output is held");
			assert.equal(await within(gui.close(), 8000), "settled", "the close of the server, with a thread whose child's output is held");
		} finally {
			for (const pid of kept) process.kill(pid, "SIGKILL");
			await gui.close();
		}
	});

	it("shows no question written once the thread's input has ended, and takes no answer to it", async () => {
		// When its input ends the child asks a question, then notifies; it lets a first SIGTERM pass, as pi does while it shuts down.
		const script = ending(`() => {}`, `(send) => { process.on('SIGTERM', () => {}); send({ type: 'extension_ui_request', id: 'late-q', method: 'confirm', title: 'Asked while ending', message: 'm' }); send({ type: 'extension_ui_request', id: 'after', method: 'notify', message: 'after the question' }); setTimeout(() => process.exit(0), 1200); }`);
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-server-"));
		const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script] }) });
		try {
			const { body: { id } } = await asked(gui, "new", { path: place });
			const controller = new AbortController();
			const events = await fetch(`${gui.origin}/api/events`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify({ thread: id }), signal: controller.signal });
			const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
			let streamed = "";
			const end = asked(gui, "end", { thread: id });
			while (!streamed.includes("after the question")) {
				const chunk = await reader.read(); if (chunk.done) break;
				streamed += chunk.value;
			}
			const seen = streamed.split("\n").filter(Boolean).map((line) => JSON.parse(line) as { type: string; dialogs?: { id: string }[] });
			assert.deepEqual(seen.flatMap((record) => record.dialogs ?? []).map((dialog) => dialog.id), []);
			assert.deepEqual(((await asked(gui, "threads", {})).body.threads as { questions: number }[]).map((thread) => thread.questions), [0]);
			const answer = await asked(gui, "answer", { thread: id, response: { type: "extension_ui_response", id: "late-q", confirmed: true } });
			assert.equal(answer.status, 409, JSON.stringify(answer.body));
			assert.equal((await end).status, 200);
			controller.abort();
		} finally { await gui.close(); }
	});
});

describe("the pi of a thread", () => {
	it("is marked as the GUI's own (SEPIA_GUI_HOST=1), in its environment alone, whatever environment the server is given or inherits", async () => {
		// At a prompt the child answers with the mark it was started with.
		const script = ending(`(request, send) => send({ type: 'response', id: request.id, success: true, data: process.env.SEPIA_GUI_HOST ?? null })`, `() => process.exit(0)`);
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-server-"));
		const before = process.env.SEPIA_GUI_HOST;
		delete process.env.SEPIA_GUI_HOST;
		// A server that inherits this process's environment finds a throwaway home and agent directory there.
		const kept = { HOME: process.env.HOME, PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR };
		Object.assign(process.env, homeBeside(place));
		try {
			for (const env of [{ PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" }, { PATH: process.env.PATH, ...homeBeside(place), SEPIA_GUI_HOST: "0" }, undefined]) {
				const gui = await startGui({ cwd: place, env, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script] }) });
				try {
					const { body: { id } } = await asked(gui, "new", { path: place });
					const answer = await asked(gui, "command", { thread: id, command: { type: "prompt", message: "mark" } });
					assert.deepEqual([answer.status, answer.body.data], [200, "1"], JSON.stringify(env));
					assert.equal(process.env.SEPIA_GUI_HOST, undefined, "the server's own environment");
				} finally { await gui.close(); }
			}
		} finally {
			if (before !== undefined) process.env.SEPIA_GUI_HOST = before;
			for (const [name, value] of Object.entries(kept)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
		}
	});
});

/** An environment whose home and agent directory are a folder of the test's own. */
function throwaway(): NodeJS.ProcessEnv {
	const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-server-"));
	return { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" };
}

describe("the page the GUI server serves", () => {
	it("reads a change with the package's own changeIn, from the file the server serves at the URL review.js imports", async () => {
		const gui = await startGui({ env: throwaway(), launch: () => { throw new Error("must not start"); } });
		try {
			const served = async (url: string | URL) => {
				const response = await fetch(url);
				assert.equal(response.status, 200, String(url)); assert.equal(response.headers.get("content-type"), "text/javascript; charset=utf-8");
				return response.text();
			};
			const review = await served(`${gui.origin}/review.js`);
			const specifier = "../../extensions/shared/change.ts";
			assert.ok(review.includes(`from "${specifier}";`), "review.js imports the package's definition");
			const imported = await served(new URL(specifier, `${gui.origin}/review.js`));
			assert.doesNotMatch(imported, /^import /m, `${specifier} imports nothing`);
			const page = await import(`data:text/javascript,${encodeURIComponent(imported)}`) as { changeIn(lines: unknown): unknown; CHANGE_KEY: string };
			const asked = { id: "0f1e2d3c-4b5a-4968-8776-655443322110", head: "h", foot: "f" };
			for (const lines of [[publishedChange("edit", { path: "a", edits: [{ oldText: "x", newText: "y" }] }, asked)], [publishedChange("write", { path: "a", content: "c" }, asked)], ["{"], [JSON.stringify({ tool: "edit", path: "a", edits: [null], ...asked })], undefined]) {
				assert.deepEqual(page.changeIn(lines), changeIn(lines), JSON.stringify(lines));
			}
			assert.equal(page.CHANGE_KEY, "sepia-change");
		} finally { await gui.close(); }
	});

	it("spells text out with the package's own printable(), from the file the server serves at the URL text.js imports", async () => {
		const gui = await startGui({ env: throwaway(), launch: () => { throw new Error("must not start"); } });
		try {
			const served = async (url: string | URL) => {
				const response = await fetch(url);
				assert.equal(response.status, 200, String(url)); assert.equal(response.headers.get("content-type"), "text/javascript; charset=utf-8");
				return response.text();
			};
			const text = await served(`${gui.origin}/text.js`);
			const specifiers = [...text.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]);
			// The package's definition, the bounds and the words of the page (relative: the server's node loads text.js too).
			assert.deepEqual(specifiers, ["../../extensions/shared/visible.ts", "./bounds.js", "./words.js"]);
			// What a browser does: resolve each import from the module that names it, fetch it, and link it there, down to modules that import nothing.
			const asData = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
			const linkedFrom = async (url: URL, source: string, depth = 0): Promise<string> => {
				assert.ok(depth < 4, `${url} is imported through fewer than four modules`);
				let linked = source;
				for (const [, specifier] of source.matchAll(/^import .* from "([^"]+)";$/gm)) {
					const at = new URL(specifier, url);
					linked = linked.replace(`"${specifier}"`, JSON.stringify(asData(await linkedFrom(at, await served(at), depth + 1))));
				}
				return linked;
			};
			const linked = await linkedFrom(new URL(`${gui.origin}/text.js`), text);
			const page = await import(asData(linked)) as { visibleText(value: unknown): string; editableText(value: unknown): string };
			for (let code = 0; code <= 0x10ffff; code++) {
				const sample = `a${String.fromCodePoint(code)}b`;
				if (page.visibleText(sample) !== printable(sample) || page.editableText(sample) !== editable(sample)) assert.fail(`U+${code.toString(16).padStart(4, "0")}: the page gives ${JSON.stringify([page.visibleText(sample), page.editableText(sample)])}, the package ${JSON.stringify([printable(sample), editable(sample)])}`);
			}
		} finally { await gui.close(); }
	});
});

/** Every word `route` of a source, with what stands around it: the forms a census of the routes knows, and the others. */
function routeUses(source: string): { compared: string[]; other: string[] } {
	const compared: string[] = [];
	const other: string[] = [];
	for (const match of source.matchAll(/\broute\b/g)) {
		const at = match.index;
		const after = source.slice(at, at + 80);
		const before = source.slice(Math.max(0, at - 40), at);
		const exact = /^route === "([^"]+)"/.exec(after);
		if (exact) { compared.push(exact[1]); continue; }
		if (/^route = request\.url \?\? "";/.test(after) && /const $/.test(before)) continue;
		if (/^route\.startsWith\("\/api\/"\);/.test(after)) continue;
		if (/ROUTES\.has\($/.test(before) || /PAGE\.get\($/.test(before)) continue;
		// studio.test.ts checks the two exact component paths and rejects lookalikes.
		if (before.endsWith("const component = componentAsset(") && after.startsWith("route);")) continue;
		other.push(`${before.slice(-25)}⟦route⟧${after.slice(5, 40)}`);
	}
	return { compared, other };
}
/** The methods of the folders the server calls. */
const foldersCalled = (source: string): string[] => [...new Set([...source.matchAll(/(?<![.\w])folders\.(\w+)\(/g)].map((match) => match[1]))].sort();
const SERVER_FOLDERS_CALLS = ["acceptProposal", "activity", "addReal", "answerMigration", "change", "check", "deletePrivate", "dropPrivateFolder", "flush", "forget", "isPrivateFolder", "look", "measurePrivate", "pinSession", "pinnedOf", "privateFolder", "privateFolderAgain", "propose", "sessionFolderFor", "sessionsOfPath", "usable", "used", "view"];

describe("the routes of the GUI server", () => {
	it("are a closed list of exact paths: no route takes a prefix of an address or lists a folder", () => {
		const source = readFileSync(path.join(REPO_ROOT, "gui/server.ts"), "utf8");
		assert.deepEqual([...ROUTES].sort(), [
			"/api/about", "/api/answer", "/api/attention", "/api/budget", "/api/checkpoints", "/api/command", "/api/end", "/api/events", "/api/folders", "/api/folders/change", "/api/folders/check",
			"/api/folders/forget", "/api/folders/migration", "/api/folders/proposal", "/api/grants/change", "/api/grants/list", "/api/harness", "/api/harness/save", "/api/key", "/api/new", "/api/open",
			"/api/profile", "/api/profiles", "/api/profiles/default", "/api/profiles/remove", "/api/profiles/save",
			"/api/providers", "/api/providers/catalog", "/api/providers/credential", "/api/providers/discover",
			"/api/providers/import/preview", "/api/providers/import/save", "/api/providers/login/answer", "/api/providers/login/cancel",
			"/api/providers/login/start", "/api/providers/login/state", "/api/providers/remove", "/api/providers/save",
			"/api/session-links", "/api/sessions", "/api/sessions/delete", "/api/sessions/measure", "/api/sessions/pin", "/api/studio", "/api/tasks", "/api/tasks/action", "/api/threads",
		]);
		const { compared, other } = routeUses(source);
		// Every test of `route` is one of the forms read here: a route written another way is no route the census sees.
		assert.deepEqual(other, []);
		assert.deepEqual(source.match(/\bcomponentAsset\([^\n]*/g), ["componentAsset(route);"]);
		assert.deepEqual([...new Set(compared)].filter((route) => !ROUTES.has(route)), []);
		assert.deepEqual([...ROUTES].filter((route) => !compared.includes(route)), []);
		// What the server asks of the folders lists no folder: a method added is looked at here first.
		assert.deepEqual(foldersCalled(source), SERVER_FOLDERS_CALLS);
		assert.doesNotMatch(source, /new URL\(request\.url|searchParams|readdir|opendir|folderEntries/);
	});

	it("are held by a census that sees a route written the other way round, tested in a list, or a method of the folders added", () => {
		const source = readFileSync(path.join(REPO_ROOT, "gui/server.ts"), "utf8");
		const branch = 'if (route === "/api/folders/check") {';
		for (const planted of ['const component = componentAsset(route.slice(1));\n', 'if ("/api/folders/complete" === route) { json(response, 200, {}); return; }\n', 'if (["/api/folders/ls"].includes(route)) { json(response, 200, {}); return; }\n']) {
			assert.notDeepEqual(routeUses(source.replace(branch, `${planted}${branch}`)).other, [], planted);
		}
		assert.notDeepEqual(foldersCalled(source.replace(branch, `json(response, 200, folders.complete(data.prefix));\n${branch}`)), SERVER_FOLDERS_CALLS);
	});

	it("answer 404 to an address that is none of them, before its body is read", async () => {
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-routes-"));
		const project = path.join(place, "project");
		mkdirSync(project);
		const gui = await startGui({ cwd: project, env: { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => { throw new Error("no thread is made"); } });
		try {
			for (const route of ["/api/folders/complete", "/api/folders/", "/api/sessions/pin/x", "/api/folders?x=1"]) {
				const answer = await fetch(`${gui.origin}${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "text/plain" }, body: "not json" });
				assert.deepEqual([answer.status, await answer.json()], [404, { error: "address.notFound", params: {} }], route);
			}
		} finally { await gui.close(); }
	});
});

/**
 * The options a call of `startGui` is given, as the top-level keys of its object, a spread written
 * `...name`; or the name the call is given instead of an object. Strings, templates and comments are
 * passed over; undefined for a call that cannot be read.
 */
function startGuiOptions(text: string, at: number): { keys: string[]; spreads: string[] } | { name: string } | undefined {
	let index = text.indexOf("(", at) + 1;
	while (/\s/.test(text[index] ?? "")) index++;
	if (text[index] !== "{") {
		const name = /^[\w.]+/.exec(text.slice(index))?.[0];
		return name === undefined ? undefined : { name };
	}
	const keys: string[] = [];
	const spreads: string[] = [];
	let depth = 0;
	let expectKey = true;
	for (; index < text.length; index++) {
		const char = text[index];
		if (char === '"' || char === "'" || char === "`") {
			for (index++; index < text.length && text[index] !== char; index++) if (text[index] === "\\") index++;
			expectKey = false;
			continue;
		}
		if (char === "/" && text[index + 1] === "/") { index = text.indexOf("\n", index); if (index < 0) return undefined; continue; }
		if (char === "/" && text[index + 1] === "*") { index = text.indexOf("*/", index) + 1; if (index <= 0) return undefined; continue; }
		if ("({[".includes(char)) { depth++; if (depth === 1) expectKey = true; continue; }
		if (")}]".includes(char)) { depth--; if (depth === 0) return { keys, spreads }; continue; }
		if (depth === 1 && char === ",") { expectKey = true; continue; }
		if (depth === 1 && expectKey && !/\s/.test(char)) {
			const spread = /^\.\.\.([\w.]+)/.exec(text.slice(index));
			const key = /^(\w+)\s*(?=[:,}(])/.exec(text.slice(index));
			if (spread) { spreads.push(spread[1]); index += spread[0].length - 1; }
			else if (key) { keys.push(key[1]); index += key[0].length - 1; }
			expectKey = false;
		}
	}
	return undefined;
}

/** Whether a call of `startGui` gives the server an environment of the test's own: an `env` key of its options, or the options of the fixture that hold one (`serving`). */
const ownEnvironment = (options: ReturnType<typeof startGuiOptions>): boolean => options !== undefined && ("name" in options ? /(^|\.)serving$/.test(options.name) : options.keys.includes("env") || options.spreads.some((spread) => /(^|\.)serving$/.test(spread)));

describe("the tests that start a GUI server", () => {
	it("each give it an environment of their own, whose home and agent directory are throwaway", () => {
		const files = [...readdirSync(path.join(REPO_ROOT, "test"), { recursive: true, encoding: "utf8" })].filter((name) => /\.(ts|mts)$/.test(name) && !name.includes("node_modules"));
		const bare: string[] = [];
		for (const name of files) {
			const text = readFileSync(path.join(REPO_ROOT, "test", name), "utf8");
			for (const match of text.matchAll(/\bstartGui\(/g)) {
				if (!ownEnvironment(startGuiOptions(text, match.index))) bare.push(`${name}: ${text.slice(match.index, match.index + 100)}`);
			}
		}
		assert.deepEqual(bare, []);
	});

	it("are read by the options object the call is given, never by a word of it", () => {
		const call = "start" + "Gui(";
		const read = (text: string) => ownEnvironment(startGuiOptions(text, 0));
		assert.equal(read(`${call}{ cwd: dir, launch: () => { throw new Error("no env needed"); } });`), false);
		assert.equal(read(`${call}{ cwd: dir, launch: () => { const environment = 1; return x; } }); // env`), false);
		assert.equal(read(`${call}options);`), false);
		assert.equal(read(`${call}{ cwd, launch: () => ({ env: {} }) });`), false);
		assert.equal(read(`${call}{ cwd: "{env:", launch });`), false);
		assert.equal(read(`${call}{ cwd, env, launch });`), true);
		assert.equal(read(`${call}{ cwd, env: { HOME: x }, launch });`), true);
		assert.equal(read(`${call}{ ...f.serving, secondServer: true });`), true);
		assert.equal(read(`${call}f.serving);`), true);
	});
});

describe("the About tab's route", () => {
	it("answers the version and the licence of the package's manifest and the version of pi's, each null where its manifest cannot be read, and refuses a body that is not empty", async (t) => {
		t.mock.method(console, "error", () => {});
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-about-"));
		const own = path.join(place, "package");
		mkdirSync(path.join(own, "node_modules", "@earendil-works", "pi-coding-agent"), { recursive: true });
		writeFileSync(path.join(own, "package.json"), JSON.stringify({ name: "sepia", version: "7.8.9", license: "MIT" }));
		// pi's manifest that is no JSON, and a version that is no text: each says nothing.
		writeFileSync(path.join(own, "node_modules", "@earendil-works", "pi-coding-agent", "package.json"), "{ not json");
		const bare = path.join(place, "bare");
		mkdirSync(bare);
		writeFileSync(path.join(bare, "package.json"), JSON.stringify({ version: 3, license: "" }));
		// A manifest that is a link to a file outside says nothing; a `node_modules` that is a link leads to pi as it leads node.
		const outside = path.join(place, "outside.json");
		writeFileSync(outside, JSON.stringify({ version: "outside", license: "outside" }));
		const modules = path.join(place, "modules");
		mkdirSync(path.join(modules, "@earendil-works", "pi-coding-agent"), { recursive: true });
		writeFileSync(path.join(modules, "@earendil-works", "pi-coding-agent", "package.json"), JSON.stringify({ version: "1.2.3" }));
		const linked = path.join(place, "linked");
		mkdirSync(linked);
		symlinkSync(outside, path.join(linked, "package.json"));
		symlinkSync(modules, path.join(linked, "node_modules"));
		const piLinked = path.join(place, "pi-linked");
		mkdirSync(path.join(piLinked, "node_modules", "@earendil-works", "pi-coding-agent"), { recursive: true });
		writeFileSync(path.join(piLinked, "package.json"), JSON.stringify({ version: "4.5.6", license: "ISC" }));
		symlinkSync(outside, path.join(piLinked, "node_modules", "@earendil-works", "pi-coding-agent", "package.json"));
		const answers: unknown[] = [];
		for (const packageRoot of [REPO_ROOT, own, bare, linked, piLinked]) {
			const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, ...homeBeside(place), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot, launch: () => ({ program: process.execPath, args: ["-e", ""] }) });
			try {
				const ask = async (data: unknown) => {
					const response = await fetch(`${gui.origin}/api/about`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data) });
					return { status: response.status, body: await response.json() };
				};
				const about = await ask({});
				assert.deepEqual([about.status, check(ABOUT, about.body)], [200, []]);
				answers.push(about.body);
				assert.equal((await ask({ more: 1 })).status, 400);
			} finally { await gui.close(); }
		}
		const manifest = JSON.parse(readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
		const pi = JSON.parse(readFileSync(path.join(REPO_ROOT, "node_modules", "@earendil-works", "pi-coding-agent", "package.json"), "utf8"));
		assert.deepEqual(answers, [
			{ sepia: manifest.version, pi: pi.version, license: manifest.license },
			{ sepia: "7.8.9", pi: null, license: "MIT" },
			{ sepia: null, pi: null, license: null },
			{ sepia: null, pi: "1.2.3", license: null },
			{ sepia: "4.5.6", pi: null, license: "ISC" },
		]);
	});
});

it("validates harness updates and rejects stale GUI saves without starting a thread", async () => {
	const env = throwaway();
	const gui = await startGui({ env, launch: () => { throw new Error("must not start"); } });
	try {
		const first = await asked(gui, "harness", {});
		assert.deepEqual(first.body.values, defaults);
		const values = { ...defaults, active: 2, shellTimeout: 9000 };
		const update = { expected: defaults, values };
		assert.equal((await asked(gui, "harness/save", { ...update, extra: true })).status, 400);
		assert.equal((await asked(gui, "harness/save", { ...update, values: { ...values, active: 13 } })).status, 400);
		assert.equal((await asked(gui, "harness/save", update)).status, 200);
		assert.equal((await asked(gui, "harness/save", update)).status, 409);
		assert.deepEqual(readHarness(env.PI_CODING_AGENT_DIR!), values);
		assert.deepEqual((await asked(gui, "harness", {})).body.values, values);
	} finally { await gui.close(); }
});
