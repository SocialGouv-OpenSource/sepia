import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { changeIn, publishedChange } from "../extensions/shared/change.ts";
import { editable, printable } from "../extensions/shared/visible.ts";
import { startGui } from "../gui/server.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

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
	it("writes it to the server's console under the name of the thread, and into no record or answer the page gets", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const place = mkdtempSync(path.join(os.tmpdir(), "sepia-gui-server-"));
		const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, HOME: path.join(place, "home"), PI_CODING_AGENT_DIR: path.join(place, "agent"), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script] }) });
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
		const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, HOME: path.join(place, "home"), PI_CODING_AGENT_DIR: path.join(place, "agent"), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script] }) });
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
		const gui = await startGui({ cwd: place, env: { PATH: process.env.PATH, HOME: path.join(place, "home"), PI_CODING_AGENT_DIR: path.join(place, "agent"), TMPDIR: place, LANG: "C.UTF-8" }, packageRoot: REPO_ROOT, launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", script] }) });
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
		process.env.HOME = path.join(place, "home");
		process.env.PI_CODING_AGENT_DIR = path.join(place, "agent");
		try {
			for (const env of [{ PATH: process.env.PATH, HOME: path.join(place, "home"), PI_CODING_AGENT_DIR: path.join(place, "agent"), TMPDIR: place, LANG: "C.UTF-8" }, { PATH: process.env.PATH, HOME: path.join(place, "home"), PI_CODING_AGENT_DIR: path.join(place, "agent"), SEPIA_GUI_HOST: "0" }, undefined]) {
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
	return { PATH: process.env.PATH, HOME: path.join(place, "home"), PI_CODING_AGENT_DIR: path.join(place, "agent"), TMPDIR: place, LANG: "C.UTF-8" };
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
			const asked = { title: "t", head: "h", foot: "f" };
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
			// The package's definition, and the bounds of the page (relative: the server's node loads text.js too).
			assert.deepEqual(specifiers, ["../../extensions/shared/visible.ts", "./bounds.js"]);
			// What a browser does: resolve each import from /text.js, fetch it, and link it to text.js.
			const asData = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
			let linked = text;
			for (const specifier of specifiers) {
				const imported = await served(new URL(specifier, `${gui.origin}/text.js`));
				assert.doesNotMatch(imported, /^import /m, `${specifier} imports nothing`);
				linked = linked.replace(`"${specifier}"`, JSON.stringify(asData(imported)));
			}
			const page = await import(asData(linked)) as { visibleText(value: unknown): string; editableText(value: unknown): string };
			for (let code = 0; code <= 0x10ffff; code++) {
				const sample = `a${String.fromCodePoint(code)}b`;
				if (page.visibleText(sample) !== printable(sample) || page.editableText(sample) !== editable(sample)) assert.fail(`U+${code.toString(16).padStart(4, "0")}: the page gives ${JSON.stringify([page.visibleText(sample), page.editableText(sample)])}, the package ${JSON.stringify([printable(sample), editable(sample)])}`);
			}
		} finally { await gui.close(); }
	});
});

describe("the routes of the GUI server", () => {
	it("are a closed list of exact paths: no route takes a prefix of an address or lists a folder", () => {
		const source = readFileSync(path.join(REPO_ROOT, "gui/server.ts"), "utf8");
		const routes = [...source.matchAll(/route === "([^"]+)"/g)].map((match) => match[1]).sort();
		assert.deepEqual([...new Set(routes)], [
			"/api/answer", "/api/attention", "/api/command", "/api/end", "/api/events", "/api/folders", "/api/folders/change", "/api/folders/check",
			"/api/folders/forget", "/api/folders/migration", "/api/folders/proposal", "/api/key", "/api/new", "/api/open", "/api/sessions", "/api/sessions/delete",
			"/api/sessions/measure", "/api/sessions/pin", "/api/threads",
		]);
		// A route is matched whole: no prefix, no pattern, no part of the address read.
		assert.deepEqual([...source.matchAll(/route\.(startsWith|endsWith|includes|match|slice|split|replace)\(([^)]*)\)/g)].map((match) => `${match[1]}(${match[2]})`), ['startsWith("/api/")']);
		assert.doesNotMatch(source, /new URL\(request\.url|searchParams|readdir|opendir|folderEntries/);
	});
});

describe("the tests that start a GUI server", () => {
	it("each give it an environment of their own, whose home and agent directory are throwaway", () => {
		const files = [...readdirSync(path.join(REPO_ROOT, "test"), { recursive: true, encoding: "utf8" })].filter((name) => /\.(ts|mts)$/.test(name) && !name.includes("node_modules"));
		const bare: string[] = [];
		for (const name of files) {
			const text = readFileSync(path.join(REPO_ROOT, "test", name), "utf8");
			for (const match of text.matchAll(/startGui\(([^;]*)/g)) {
				// The call's own words: an options object that names `env`, or the options of a fixture that hold one (`serving`).
				if (!/\benv\b|serving/.test(match[1])) bare.push(`${name}: ${match[0].slice(0, 100)}`);
			}
		}
		assert.deepEqual(bare, []);
	});
});
