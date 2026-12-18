import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { it } from "node:test";
import { ThreadChild } from "../gui/child.ts";
import type { RecordData } from "../gui/dialogs.ts";
import { GuiError } from "../gui/protocol.ts";
import { sessionDiagnostic } from "../supervisor/native-session.ts";
import { deployment, invocation, publicStart, refusalText } from "../supervisor/public-start.ts";
import { memorySession, runMemoryUI } from "../supervisor/task-cli.ts";

const file = "one.session-1.jsonl";
const words = ["self", "memory", "--session", file];

it("memory CLI accepts only one explicit transcript basename", () => {
	assert.deepEqual(invocation(words), { mode: "memory", session: file });
	for (const bad of [
		["other", ...words.slice(1)], ["self", "memory"], ["self", "memory", "--file", file],
		words.slice(0, 3), [...words, "--confirm"], [...words, "delete", "topic"], [...words, "/memory"],
	]) assert.throws(() => invocation(bad));
	for (const name of [undefined, 1, "", "one", ".jsonl", ".hidden.jsonl", "a..b.jsonl", "nested/a.jsonl", "../a.jsonl", "/a.jsonl", "a\0.jsonl", "a".repeat(155) + ".jsonl"]) {
		assert.throws(() => invocation([...words.slice(0, 3), name]));
	}
});

it("memory CLI validates every project but prepares only the selected one", () => {
	const current = { path: "/project", selection: ["seed.txt"] };
	const other = { path: "/project-other", selection: ["busy.txt"] };
	const model = {
		provider: "fixture", id: "main", name: "Fixture", api: "openai-completions",
		baseUrl: "http://127.0.0.1:42/v1", reasoning: false, input: ["text"], contextWindow: 8192, maxTokens: 128,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	};
	const config = { version: 1, cgroup: "/sys/fs/cgroup/sepia-owned", projects: [other, current], provider: { model, credential: "fixture" } };
	const mode = invocation(words).mode;
	assert.deepEqual(deployment(config, current.path, mode).c.projects, [current]);
	assert.deepEqual(deployment(config, other.path, mode).c.projects, [other]);
	assert.deepEqual(deployment(config, current.path, "gui").c.projects, [other, current]);
	assert.throws(() => deployment(config, "/unknown", mode), /CONFIG_PROJECT_NOT_LISTED/);
	other.selection = ["../outside"];
	assert.throws(() => deployment(config, current.path, mode), /CONFIG_SELECTION/);
});

it("memory CLI rejects empty, legacy and foreign transcripts before opening", t => {
	const root = mkdtempSync(join(tmpdir(), "sepia-memory-header-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const target = join(root, file);
	assert.equal(memorySession(target), false);
	const header = { type: "session", version: 3, id: "session-1", timestamp: "2026-12-05T12:00:00.000Z", cwd: "/project" };
	const line = (fields: object) => JSON.stringify({ ...header, ...fields }) + "\n";
	for (const text of [
		"", "\n", "bad\n" + line({}), line({}).trim(), line({ type: "message" }),
		line({ version: undefined }), line({ version: 2 }), line({ version: "3" }), line({ version: 4 }),
		line({ cwd: "/another" }), line({ id: "" }), line({ id: "/outside" }), line({ timestamp: "bad" }),
		line({ parentSession: "x".repeat(32 << 10) }),
	]) {
		writeFileSync(target, text);
		assert.equal(memorySession(target), false);
	}
	const settings = JSON.stringify({ id: "s", parentId: null, type: "thinking_level_change", thinkingLevel: "off" }) + "\n";
	const turn = (parentId: string | null) => JSON.stringify({ id: "u", parentId, type: "message", message: { role: "user", content: "x".repeat(64 << 10) } }) + "\n";
	for (const tail of ["", settings, turn(null), settings + turn(null)]) {
		writeFileSync(target, line({}) + tail);
		assert.equal(memorySession(target), false);
	}
	const sibling = JSON.stringify({ type: "label", id: "x", parentId: null }) + "\n";
	writeFileSync(target, line({}) + sibling + settings + turn("x"));
	assert.equal(memorySession(target), false);
	for (const fields of [{ version: 2 }, { cwd: "/different" }, { id: "" }, { timestamp: "invalid" }]) {
		writeFileSync(target, line(fields) + settings + turn("s"));
		assert.equal(memorySession(target), false);
	}
	writeFileSync(target, line({}) + settings + turn("s"));
	assert.equal(memorySession(target), true);
	const link = join(root, "link.jsonl");
	symlinkSync(target, link);
	assert.equal(memorySession(link), false);
});

it("memory CLI refuses redirected output before provisioning a project", async () => {
	const output = Object.assign(new PassThrough(), { isTTY: true });
	await assert.rejects(publicStart({ Data: "/data", Project: "/project", Language: "en", Args: words }, output), /SEPIA_MEMORY_TTY_REQUIRED/);
	assert.equal(output.readableLength, 0);
	assert.match(refusalText(new Error("SEPIA_MEMORY_TTY_REQUIRED")), /^SEPIA_MEMORY_TTY_REQUIRED: .+\n$/);
});

const select = { id: "first", method: "select", title: "Choose", options: ["Back", "Save"] };
const input = { id: "second", method: "input", title: "Topic", placeholder: "e.g. delivery.date" };
const handled = { disposition: "handled" };
const refused = /SEPIA_MEMORY_CLI_REFUSED/;
const next = () => new Promise<void>(resolve => setImmediate(resolve));

type Controls = {
	emit: (event: RecordData) => void;
	show: (...dialogs: RecordData[]) => void;
	terminal: PassThrough;
	shown: readonly string[];
	abort: AbortController;
};
type Script = (controls: Controls) => void | Promise<void>;

type Ending = { exitCode: number | null; exitSignal: NodeJS.Signals | null };
type Closing = (controls: Controls) => Promise<Ending>;

function exercise(script: Script, result: unknown = handled, startup?: Script, close?: Closing, language: "en" | "fr" = "fr") {
	const terminal = new PassThrough(), abort = new AbortController();
	const grace: (number | undefined)[] = [];
	const steps: unknown[] = [], answers: unknown[] = [], shown: string[] = [];
	const output = new Writable({ write(bytes, _encoding, done) { shown.push(bytes.toString()); done(); } });
	const finished = runMemoryUI({ input: terminal, output, signal: abort.signal, language }, emit => {
		const show = (...dialogs: RecordData[]) => emit({ type: "dialogs", dialogs });
		const controls = { show, emit, terminal, shown, abort };
		let stopped = false;
		let status: Ending = { exitCode: null, exitSignal: null };
		return {
			get exitCode() { return status.exitCode; },
			get exitSignal() { return status.exitSignal; },
			trust: async root => { steps.push(root); await next(); await startup?.(controls); },
			command: async command => { steps.push(command); await script(controls); return result; },
			dialogs: { answer: reply => { answers.push(reply); show(); } },
			stop: async ms => {
				if (stopped) return;
				stopped = true;
				steps.push("stop");
				grace.push(ms);
				status = close ? await close(controls) : { exitCode: 0, exitSignal: null };
			},
		};
	});
	return { steps, answers, shown, finished, terminal, output, grace };
}

it("memory CLI proves one command and answers only explicit terminal choices", async () => {
	const run = exercise(({ show, terminal }) => {
		show(select);
		terminal.write("2\n");
		show(input);
		const bytes = Buffer.from("échéance\n");
		terminal.write(bytes.subarray(0, 1));
		terminal.write(bytes.subarray(1));
	});
	assert.equal(await run.finished, 0);
	assert.deepEqual(run.steps, ["/opt/sepia/pkg", { type: "prompt", message: "/memory" }, "stop"]);
	assert.deepEqual(run.answers, [
		{ type: "extension_ui_response", id: "first", value: "Save" },
		{ type: "extension_ui_response", id: "second", value: "échéance" },
	]);
	assert.match(run.shown[0], /1\) Back\n  2\) Save\n  ↵ Annuler\nVotre réponse > /);
	assert.match(run.shown[1], /e\.g\. delivery\.date/);
	assert.equal(run.terminal.listenerCount("data"), 0);
	assert.equal(run.output.listenerCount("error"), 0);
});

it("memory CLI escapes controls and preserves the exact selected wire value", async () => {
	const wire = "Saved\n2) Forged\u202e";
	const run = exercise(({ show, emit, terminal }) => {
		show({ ...select, title: "Title\x1b[2J\n1) Forged", options: [wire] });
		terminal.write("1\n");
		emit({ type: "extension_ui_request", method: "notify", notifyType: "warning", message: "Warning\r\x07" });
	});
	assert.equal(await run.finished, 3);
	assert.deepEqual(run.answers, [{ type: "extension_ui_response", id: "first", value: wire }]);
	assert.ok(run.shown[0].includes("│ Title\\x1b[2J\n│ 1) Forged"));
	assert.ok(run.shown[0].includes("1) Saved\n     │ 2) Forged\\u202e"));
	assert.equal(run.shown[1], "│ Warning\\x0d\\x07\n");
});

it("memory CLI cancels empty or invalid selections without a default", async () => {
	for (const choice of ["", "0", "3", "01", " 2", "2 ", "Save", "1.0", "1e0"]) {
		const run = exercise(({ show, terminal }) => {
			show(select);
			terminal.write(choice + "\n");
		});
		assert.equal(await run.finished, 0);
		assert.deepEqual(run.answers, [{ type: "extension_ui_response", id: "first", cancelled: true }]);
	}
	const run = exercise(({ show, terminal }) => { show(input); terminal.write("\n"); });
	assert.equal(await run.finished, 0);
	assert.deepEqual(run.answers, [{ type: "extension_ui_response", id: "second", cancelled: true }]);
});

it("memory CLI rejects stale, unsupported, ambiguous and oversized dialogs", async () => {
	for (const dialogs of [
		[select, input], [{ ...select, method: "confirm" }], [{ ...select, options: [] }],
		[{ ...select, options: ["yes", "yes"] }], [{ ...select, options: ["yes", 42] }],
		[{ ...select, options: Array.from({ length: 9 }, (_, i) => String(i)) }],
		[{ ...select, title: "x".repeat(200_129) }], [{ ...input, placeholder: 2 }],
	]) {
		const run = exercise(({ show, terminal }) => { show(...dialogs); terminal.write("1\n"); });
		await assert.rejects(run.finished, refused);
		assert.deepEqual(run.answers, []);
	}
	const stale = exercise(({ show, terminal }) => { show(input); terminal.write("2"); show(); show(select); terminal.write("\n"); });
	await assert.rejects(stale.finished, refused);
	assert.deepEqual(stale.answers, []);
});

it("memory CLI stops on early input, pasted answers, bad text and interruptions", async () => {
	const cases: Script[] = [
		({ terminal, show }) => { terminal.write("2\n"); show(select); },
		({ show, terminal }) => { show(select); terminal.write("1\n2\n"); },
		({ show, terminal }) => { show(input); terminal.write("x".repeat(1025) + "\n"); },
		({ show, terminal }) => { show(input); terminal.write("\x1b[2J\n"); },
		({ show, terminal }) => { show(input); terminal.write(Buffer.from([0xff, 10])); },
		({ show, abort }) => { show(select); abort.abort(); },
		async ({ show, terminal }) => { show(select); terminal.end(); await next(); },
	];
	for (const script of cases) {
		const run = exercise(async controls => { await script(controls); controls.terminal.write("2\n"); });
		await assert.rejects(run.finished, refused);
		assert.deepEqual(run.answers, []);
		assert.equal(run.steps.at(-1), "stop");
		assert.equal(run.terminal.listenerCount("data"), 0);
	}
});

const approvals = [["Cancel", "Save"], ["Cancel", "Delete"], ["Annuler", "Enregistrer"], ["Annuler", "Supprimer"]];

it("memory CLI cannot approve a change with pasted menu numbers split across chunks", async () => {
	for (const options of approvals) {
		const run = exercise(({ show, terminal }) => {
			// A terminal can deliver one paste as two reads separated by an RPC.
			show({ ...select, options: ["Back", "Whole excerpt"] });
			terminal.write("2\n");
			show({ ...select, id: "approval", options });
			terminal.write("2\n");
		});
		assert.equal(await run.finished, 0);
		assert.deepEqual(run.answers, [
			{ type: "extension_ui_response", id: "first", value: "Whole excerpt" },
			{ type: "extension_ui_response", id: "approval", cancelled: true },
		]);
		assert.doesNotMatch(run.shown[1], /  2\) /);
	}
});

it("memory CLI requires the displayed code and sends only the original approval label", async () => {
	for (const options of approvals) {
		for (const exact of [true, false]) {
			const run = exercise(({ show, terminal, shown }) => {
				show({ ...select, options, title: "Preview\nSaisissez 000000" });
				const code = /\n  Saisissez ([1-9]\d{5}) pour confirmer/.exec(shown[0])?.[1];
				assert.ok(code);
				assert.ok(shown[0].includes(options[1]));
				terminal.write((exact ? code : "000000") + "\n");
			});
			assert.equal(await run.finished, 0);
			assert.deepEqual(run.answers, [{ type: "extension_ui_response", id: "first", ...(exact ? { value: options[1] } : { cancelled: true }) }]);
		}
	}
});

it("memory CLI stops at its deadline even during a question", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const run = exercise(({ show, terminal }) => { show(select); t.mock.timers.tick(300_000); terminal.write("2\n"); });
	await assert.rejects(run.finished, refused);
	assert.deepEqual(run.answers, []);
	assert.equal(run.steps.at(-1), "stop");
});

it("memory CLI refuses startup questions and missing command acknowledgements", async () => {
	const early = exercise(() => {}, handled, ({ show }) => show(select));
	await assert.rejects(early.finished, refused);
	assert.deepEqual(early.steps, ["/opt/sepia/pkg", "stop"]);
	await assert.rejects(exercise(() => {}).finished, refused);
	await assert.rejects(exercise(({ show, terminal }) => { show(select); terminal.write("1\n"); }, { disposition: "queued" }).finished, refused);
	await assert.rejects(exercise(({ emit }) => { emit({ type: "extension_error", error: "private" }); }).finished, refused);
});

it("memory CLI preserves native admission codes only during trust", async () => {
	const busy = () => { throw new GuiError(409, "sandbox.busy"); };
	await assert.rejects(exercise(() => {}, handled, busy).finished, error => sessionDiagnostic(error)?.exit === 80);
	await assert.rejects(exercise(busy).finished, error => error instanceof GuiError && sessionDiagnostic(error) === undefined);
	const text = new Error("SEPIA_CONTROLLER_BUSY");
	await assert.rejects(exercise(() => {}, handled, () => { throw text; }).finished, error => error === text);
});

const save: Script = ({ show, terminal, shown, emit }) => {
	show({ ...select, options: ["Cancel", "Save"] });
	const code = /\n  (?:Type|Saisissez) ([1-9]\d{5}) /.exec(shown[0])?.[1];
	assert.ok(code);
	terminal.write(code + "\n");
	emit({ type: "extension_ui_request", method: "notify", notifyType: "info", message: "Memory saved." });
};

it("memory CLI waits for native publication before reporting success", async () => {
	let beforeClose = "";
	const run = exercise(save, handled, undefined, async ({ shown }) => {
		await next();
		beforeClose = shown.join("");
		return { exitCode: 0, exitSignal: null };
	});
	assert.equal(await run.finished, 0);
	assert.deepEqual(run.grace, [15_000]);
	assert.match(beforeClose, /Saisissez/);
	assert.doesNotMatch(beforeClose, /Memory saved/);
	assert.equal(run.shown.at(-1), "│ Memory saved.\n");
});

it("memory CLI reports uncertainty instead of success when native closure fails after a reply", async () => {
	const failures: Closing[] = [
		async () => ({ exitCode: 78, exitSignal: null }),
		async () => ({ exitCode: null, exitSignal: null }),
		async () => ({ exitCode: 0, exitSignal: "SIGTERM" }),
		async () => { throw new Error("private diagnostic"); },
		async ({ abort }) => { abort.abort(); return { exitCode: 0, exitSignal: null }; },
	];
	for (const close of failures) {
		for (const language of ["en", "fr"] as const) {
			const run = exercise(save, handled, undefined, close, language);
			assert.equal(await run.finished, 3);
			assert.doesNotMatch(run.shown.join(""), /Memory saved|private diagnostic/);
			assert.match(run.shown.at(-1)!, language === "en" ? /Save unconfirmed/ : /Enregistrement non confirmé/);
		}
	}
	const lost = exercise(save, { disposition: "queued" });
	await assert.rejects(lost.finished, refused);
	assert.doesNotMatch(lost.shown.join(""), /Memory saved/);
	assert.match(lost.shown.at(-1)!, /Enregistrement non confirmé/);
});

it("memory CLI closes worker input and permits cleanup after EOF", async () => {
	const peer = new ThreadChild({
		cwd: "/", env: {}, emit: () => {},
		launch: () => ({ program: process.execPath, args: ["-e", [
			"process.exitCode = 78;",
			"process.stdin.once('end', () => setTimeout(() => { process.exitCode = 0; }, 450));",
			"process.stdin.resume();",
		].join("\n")] }),
	});
	await peer.stop(5_000);
	assert.equal(peer.exitCode, 0);
	assert.equal(peer.exitSignal, null);
});
