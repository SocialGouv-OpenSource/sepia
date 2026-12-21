import { navigationFixture } from "../fixtures/ultracode-navigation.ts";
import { dropDurableWake } from "../fixtures/durable-messages.ts";
import "../fixtures/in-french.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import * as path from "node:path";
import { setTimeout } from "node:timers/promises";
import { crc32, deflateSync } from "node:zlib";
import { describe, it } from "node:test";
import { FORK_DURING_A_QUESTION, FORK_DURING_A_RUN, ThreadChild } from "../../gui/child.ts";
import { sessionFolderOf } from "../../gui/sessions.ts";
import { ENV_GUI_PROJECT } from "../../extensions/shared/env.ts";
import { PROFILE_ENTRY, PROFILE_STATUS, profileStateOf } from "../../extensions/shared/session-profile.ts";
import { startGui } from "../../gui/server.ts";
import { type RecordData } from "../../gui/dialogs.ts";
import { CHANGE_KEY, changeIn, markOf } from "../../extensions/shared/change.ts";
import { GUI_PAGE } from "../../extensions/shared/dialogs.ts";
import { attentionOf, type ElementDouble, page } from "../fixtures/gui-page.ts";
import { createSandbox, type Sandbox, type SandboxOptions } from "./harness.ts";
import { LAUNCHER_CARRIES_THE_PACKAGE, packageUnderTest, piStart, REPO_ROOT } from "../pi-under-test.ts";

const FAKE_PROVIDER = path.join(REPO_ROOT, "test/fixtures/fake-provider.ts");

/**
 * Why a child that does not load this package cannot be made: the launcher of the pi under test
 * brings the package itself, whatever the arguments it is given.
 */
const BROUGHT_BY_THE_LAUNCHER = LAUNCHER_CARRIES_THE_PACKAGE
	? "the launcher of the pi under test brings the package itself: no child it starts is one without this package"
	: false;

/**
 * The whole environment of a child: the folder of the sandbox for a throwaway home, and the
 * scripted model. A launcher that carries the package keeps its store under the data root the
 * run gives, not one more in each home.
 */
function childEnvironment(sandbox: Sandbox): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {
		PATH: process.env.PATH, HOME: path.dirname(sandbox.project), TMPDIR: process.env.TMPDIR,
		LANG: "C.UTF-8", SEPIA_LANGUAGE: "fr", PI_OFFLINE: "1", PI_CODING_AGENT_DIR: sandbox.agentDir,
		SEPIA_FAKE_SCRIPT: sandbox.env.SEPIA_FAKE_SCRIPT,
	};
	if (process.env.XDG_DATA_HOME !== undefined) env.XDG_DATA_HOME = process.env.XDG_DATA_HOME;
	return env;
}

/** A flag of no pi and of no extension. */
const UNKNOWN_FLAG = "--registered-by-no-extension";

/** `extraArgs` is given the folder of the sandbox, where a test may write an extension of its own; `more` goes in the environment of each child. */
async function fixture(options: SandboxOptions, extraArgs: (root: string) => string[] = () => [], more: NodeJS.ProcessEnv = {}) {
	const sandbox = createSandbox(options);
	const extra = extraArgs(path.dirname(sandbox.project));
	const env = { ...childEnvironment(sandbox), ...more };
	const pids = path.join(path.dirname(sandbox.project), "pids.jsonl");
	const probe = path.join(path.dirname(sandbox.project), "observe.ts");
	// Written when pi loads it, before pi validates its flags: a pi that ends at its start is counted too.
	writeFileSync(probe, `import { appendFileSync } from 'node:fs';\nexport default function() { appendFileSync(${JSON.stringify(pids)}, JSON.stringify(process.pid)+'\\n'); }\n`);
	const serving = { cwd: sandbox.project, env, packageRoot: packageUnderTest(env), launch: (args: readonly string[]) => {
		const pi = piStart([...args, "--model", "fake/main", "-e", probe, ...extra]);
		return { program: pi.program, args: pi.args };
	} };
	const gui = await startGui(serving);
	async function api(route: string, data: unknown = {}) {
		return fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data), signal: AbortSignal.timeout(60_000) });
	}
	async function newThread() {
		const response = await api("new", { path: sandbox.project }); const result = await response.json() as RecordData;
		assert.equal(response.status, 201, JSON.stringify(result)); return String(result.id);
	}
	async function command(thread: string, command: RecordData) {
		const response = await api("command", { thread, command });
		const result = await response.json() as RecordData; assert.equal(response.status, 200, JSON.stringify(result)); return result;
	}
	return { gui, sandbox, api, newThread, command, pids, serving };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
/** A thread's stream, as a page that selects it opens it. */
function events(f: Fixture, thread: string) { return streamed(f, "events", { thread }); }
/** A stream of the server's, its records read as they come. */
async function streamed(f: Fixture, route: string, data: RecordData) {
	const controller = new AbortController();
	const response = await fetch(`${f.gui.origin}/api/${route}`, { method: "POST", headers: { Origin: f.gui.origin, "X-Sepia-Key": f.gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data), signal: controller.signal });
	assert.equal(response.status, 200);
	const records: RecordData[] = [];
	const reader = response.body!.getReader();
	const decoder = new TextDecoder(); let buffer = "";
	const reading = (async () => {
		try {
			while (true) {
				const chunk = await reader.read(); if (chunk.done) return;
				buffer += decoder.decode(chunk.value, { stream: true });
				let index: number;
				while ((index = buffer.indexOf("\n")) !== -1) { records.push(JSON.parse(buffer.slice(0, index))); buffer = buffer.slice(index + 1); }
			}
		} catch (error) { if (!controller.signal.aborted) throw error; }
	})();
	/** The first record from `from` on that matches. */
	async function until(predicate: (record: RecordData) => boolean, from = 0) {
		const deadline = Date.now() + 60_000;
		while (true) {
			const match = records.slice(from).find(predicate); if (match) return match;
			if (Date.now() > deadline) throw new Error(`No expected event: ${JSON.stringify(records)}`);
			await setTimeout(20);
		}
	}
	return { records, until, async close() { controller.abort(); await reading; } };
}

/** A PNG of `width` by `height` pixels, each row of its own grey: a file pi's own decoder reads. */
function png(width: number, height: number): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
		const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
		const check = Buffer.alloc(4); check.writeUInt32BE(crc32(body));
		return Buffer.concat([length, body, check]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
	const rows = Buffer.concat(Array.from({ length: height }, (_, row) => Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 40 * row)])));
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

function questions(record: RecordData): RecordData[] { return record.type === "dialogs" || record.type === "snapshot" ? record.dialogs as RecordData[] : []; }
function answer(f: Fixture, thread: string, dialog: RecordData, fields: RecordData) { return f.api("answer", { thread, response: { type: "extension_ui_response", id: dialog.id, ...fields } }); }
async function reaped(pids: string) {
	const ids = readFileSync(pids, "utf8").trim().split("\n").map(Number);
	assert.ok(ids.length);
	for (const pid of ids) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
}

describe("GUI with real pi children", { timeout: 120_000 }, () => {
	it("applies a draft model and judge independently of an unavailable saved default", async () => {
		const f = await fixture({ script: { lead: [{ text: "draft answered" }] } });
		try {
			const path = f.sandbox.project;
			const saved = await f.api("profiles/save", { fields: { name: "Missing", provider: "missing", model: "none", thinking: "off" } });
			assert.equal(saved.status, 200);
			const override = { model: "fake/thinker", thinking: "high", classifier: "fakejudge/judge" };
			const made = await f.api("new", { path, profileId: null, override });
			assert.equal(made.status, 201);
			const { id } = await made.json() as { id: string };
			const stream = await events(f, id);
			try {
				const snapshot = await stream.until(record => record.type === "snapshot");
				const { statuses } = snapshot.state as { statuses: { key: string; text: string }[] };
				const status = statuses.find(entry => entry.key === PROFILE_STATUS);
				assert.ok(status);
				assert.deepEqual(profileStateOf(JSON.parse(status.text))?.selection, { profile: null, overrides: override });
				// A refused second launch must leave the first worker ready to take its own message.
				assert.equal((await f.api("new", { path })).status, 409);
				await f.command(id, { type: "prompt", message: "first message" });
				const reply = await stream.until(record => record.type === "message_end" && (record.message as RecordData).role === "assistant");
				const { provider, model, content } = reply.message as RecordData;
				assert.deepEqual([provider, model, content], ["fake", "thinker", [{ type: "text", text: "draft answered" }]]);
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("runs two providers in parallel in one project and restores each session's own settings", async () => {
		const f = await fixture({ script: { lead: [] } }, () => ["-e", path.join(REPO_ROOT, "test/fixtures/parallel-session-providers.ts")]);
		const profiles = [
			{ name: "North", provider: "north", model: "first", thinking: "low", classifier: "north/judge" },
			{ name: "South", provider: "south", model: "second", thinking: "high", classifier: "south/judge" },
		];
		const ids: string[] = [];
		const streams: Awaited<ReturnType<typeof events>>[] = [];
		const observe = async (id: string, index: number) => {
			const stream = await events(f, id);
			streams.push(stream);
			const snapshot = await stream.until(record => record.type === "snapshot");
			const { statuses } = snapshot.state as { statuses: { key: string; text: string }[] };
			const status = statuses.find(entry => entry.key === PROFILE_STATUS);
			assert.ok(status);
			const state = profileStateOf(JSON.parse(status.text));
			const expected = profiles[index];
			assert.deepEqual(state?.selection.profile, { ...expected, id: ids[index] });
			assert.deepEqual(state?.effective, { model: `${expected.provider}/${expected.model}`, thinking: expected.thinking });
			assert.equal(state?.ready, true);
			return stream;
		};
		try {
			for (const fields of profiles) {
				const saved = await f.api("profiles/save", { fields });
				assert.equal(saved.status, 200);
				ids.push((await saved.json() as { id: string }).id);
			}
			const sessions = await Promise.all(ids.map(async profileId => {
				const made = await f.api("new", { path: f.sandbox.project, profileId });
				assert.equal(made.status, 201);
				return await made.json() as { id: string; session: string };
			}));
			assert.notEqual(sessions[0].session, sessions[1].session);
			// These dialogs originate inside the providers. Neither can finish before both have started.
			const pending = await Promise.all(sessions.map(async ({ id }, index) => {
				const stream = await observe(id, index);
				await f.command(id, { type: "prompt", message: `prompt ${index}` });
				const [question] = questions(await stream.until(record => questions(record).length > 0));
				const { provider, model, thinking } = profiles[index];
				assert.equal(question.title, `${provider}/${model} ${thinking}`);
				return { stream, question };
			}));
			for (const [index, { id }] of sessions.entries()) {
				const { stream, question } = pending[index];
				assert.equal((await answer(f, id, question, { confirmed: true })).status, 200);
				const reply = await stream.until(record => record.type === "message_end" && (record.message as RecordData).role === "assistant");
				const { provider, model, content } = reply.message as RecordData;
				assert.deepEqual([provider, model, content], [profiles[index].provider, profiles[index].model, [{ type: "text", text: `${profiles[index].provider} received prompt ${index}` }]]);
				await stream.until(record => record.type === "agent_settled");
				// Closing the first session must leave the other provider's in-flight call intact.
				assert.equal((await f.api("end", { thread: id })).status, 200);
			}
			// A temporary switch through the default (North) would leave its entry in South's history.
			const { folder } = sessionFolderOf(f.sandbox.project, f.serving.env);
			const histories = savedIn(f).map(file => {
				const entries = entriesOf(path.join(folder, file));
				const applied = entries.filter(entry => entry.type === "custom" && entry.customType === PROFILE_ENTRY)
					.map(entry => profileStateOf(entry.data)?.selection.profile?.id).filter(Boolean);
				return new Set(applied);
			});
			assert.equal(histories.length, 2);
			for (const id of ids) assert.ok(histories.some(applied => applied.size === 1 && applied.has(id)));
			const page = pageOf(f.gui);
			await Promise.all(sessions.map(async ({ session }, index) => observe(await page.opened(session), index)));
		} finally {
			await Promise.all(streams.map(stream => stream.close()));
			await f.gui.close();
		}
	});

	it("exchanges attributed messages between two linked sessions on different providers and stops on unlink", async () => {
		const f = await fixture({ script: {} }, () => ["-e", path.join(REPO_ROOT, "test/fixtures/session-message-provider.ts")]);
		const streams: Awaited<ReturnType<typeof events>>[] = [];
		try {
			const made = await f.api("new", { path: f.sandbox.project, profileId: null, override: { model: "correspondent/reviewer" } });
			assert.equal(made.status, 201);
			const receiver = (await made.json() as { id: string }).id;
			const view = await f.api("session-links", { thread: receiver });
			assert.equal(view.status, 200);
			const to = (await view.json() as { current: { address: string } }).current.address;
			assert.match(to, /^session-\d+$/);
			// Each worker reads the sandbox script once when it starts.
			writeFileSync(f.sandbox.env.SEPIA_FAKE_SCRIPT!, JSON.stringify({ lead: [
				{ tool: "session_message", args: {} },
				{ tool: "session_message", args: { to, message: "review the blue patch" } },
				{ text: "waiting for review" },
				{ echo: "reply received: " },
				{ tool: "session_message", args: { to, message: "after unlink" } },
				{ text: "retry finished" },
			] }));
			const sender = await f.newThread();
			const unlinked = await f.newThread();
			const source = await events(f, sender);
			streams.push(source);
			const target = await events(f, receiver);
			streams.push(target);
			const change = async (linked: boolean) => {
				const links = await f.api("session-links", { thread: sender });
				assert.equal(links.status, 200);
				const { revision, current, peers } = await links.json() as { revision: number; current: RecordData; peers: RecordData[] };
				const peer = peers.find(item => item.id === receiver);
				assert.deepEqual([current.model, peer?.address, peer?.model, peer?.linked],
					["fake/main", to, "correspondent/reviewer", !linked]);
				const response = await f.api("session-links", { thread: sender, peer: receiver, revision, linked, confirm: true });
				assert.equal(response.status, 200);
				return String(current.address);
			};
			const from = await change(true);
			assert.notEqual(from, to);
			await f.command(sender, { type: "prompt", message: "Ask for review. Private note: sender-only." });
			const listed = await source.until(record => record.type === "message_end" && (record.message as RecordData).role === "toolResult");
			const visible = JSON.stringify((listed.message as RecordData).content);
			assert.deepEqual(visible.match(/session-\d+/g), [to]);
			await source.until(record => record.type === "agent_settled");
			const incoming = (record: RecordData) => record.type === "message_end" && (record.message as RecordData).customType === "sepia-session-message";
			const request = await target.until(incoming);
			assert.match(String((request.message as RecordData).content), new RegExp(from + "[\\s\\S]*review the blue patch"));
			const [dialog] = questions(await target.until(record => questions(record).length > 0));
			assert.equal(dialog.title, "Reply ready");
			const at = source.records.length;
			assert.equal((await answer(f, receiver, dialog, { confirmed: true })).status, 200);
			const reply = await source.until(incoming, at);
			assert.match(String((reply.message as RecordData).content), new RegExp(to + "[\\s\\S]*blue patch reviewed"));
			await Promise.all([source.until(record => record.type === "agent_settled", at), target.until(record => record.type === "agent_settled")]);
			const echoed = await source.until(record => record.type === "message_end" && (record.message as RecordData).role === "assistant", at);
			assert.equal((echoed.message as RecordData).provider, "fake");
			assert.match(JSON.stringify(echoed.message), /reply received: .*blue patch reviewed/);
			const reviewer = await target.until(record => record.type === "message_end" && (record.message as RecordData).role === "assistant");
			assert.equal((reviewer.message as RecordData).provider, "correspondent");

			await change(false);
			const retry = source.records.length;
			await f.command(sender, { type: "prompt", message: "Try again" });
			await source.until(record => record.type === "agent_settled", retry);
			const refused = source.records.slice(retry).find(record => record.type === "message_end" && (record.message as RecordData).role === "toolResult");
			assert.ok(refused);
			assert.equal((refused.message as RecordData).toolName, "session_message");
			assert.equal((refused.message as RecordData).isError, true);
			const history = await f.command(receiver, { type: "get_messages" });
			assert.doesNotMatch(JSON.stringify(history.data), /sender-only|after unlink/);
			assert.equal(target.records.filter(incoming).length, 1);
			assert.deepEqual(((await f.command(unlinked, { type: "get_messages" })).data as RecordData).messages, []);
		} finally {
			await Promise.all(streams.map(stream => stream.close()));
			await f.gui.close();
		}
	});

	it("creates independent threads, streams a prompt and reply, switches and reaps the children", async () => {
		const f = await fixture({ script: { lead: [{ echo: "Réponse : " }] } });
		try {
			const first = await f.newThread(); const stream = await events(f, first);
			try {
				await f.command(first, { type: "prompt", message: "Bonjour <img src=x>\u001b[2J" });
				const reply = await stream.until((record) => record.type === "message_end" && (record.message as RecordData)?.role === "assistant");
				assert.match(JSON.stringify(reply), /Réponse : Bonjour <img src=x>/);
				const second = await f.newThread();
				const list = await (await f.api("threads")).json() as { threads: { id: string }[] };
				assert.deepEqual(list.threads.map((thread) => thread.id), [first, second]);
				const messages = await f.command(second, { type: "get_messages" });
				assert.deepEqual((messages.data as RecordData).messages, []);
				const replay = await events(f, first);
				try { const snapshot = await replay.until((record) => record.type === "snapshot"); assert.match(JSON.stringify(snapshot.events), /Réponse : Bonjour/); } finally { await replay.close(); }
				assert.equal((await f.api("end", { thread: first })).status, 200);
				assert.equal((await f.api("command", { thread: first, command: { type: "prompt", message: "after close" } })).status, 404);
				assert.equal((await f.api("end", { thread: second })).status, 200);
				await reaped(f.pids);
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("streams a subagent the lead starts: its call, its result in the thread, and the settled turn", async () => {
		const f = await fixture({ script: { lead: [{ tool: "agent", args: { agent: "explore", task: "look around", name: "looker" } }, { text: "recette finie" }], looker: [{ text: "vu" }] } });
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				await f.command(thread, { type: "prompt", message: "lance le sous-agent" });
				const call = await stream.until((record) => record.type === "message_end" && (record.message as RecordData)?.role === "assistant" && JSON.stringify((record.message as RecordData)?.content).includes('"name":"agent"'));
				assert.match(JSON.stringify(call), /look around/);
				const result = await stream.until((record) => record.type === "message_end" && (record.message as RecordData)?.role === "toolResult", stream.records.indexOf(call));
				assert.match(JSON.stringify(result), /\bvu\b/);
				const settled = await stream.until((record) => record.type === "message_end" && (record.message as RecordData)?.role === "assistant" && JSON.stringify(record).includes("recette finie"), stream.records.indexOf(result));
				assert.match(JSON.stringify(settled), /recette finie/);
				await stream.until((record) => record.type === "agent_settled");
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("draws a scripted tool call's card in the page: awaiting its decision, running with its output, which a page that joins is sent, ended with its result", async () => {
		const command = "touch made.txt; printf 'un\\n'; sleep 3; printf 'deux\\n'";
		const f = await fixture({ script: { lead: [{ tool: "bash", args: { command } }, { text: "fini" }] } });
		const descendants = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(descendants)];
		const classed = (root: ElementDouble, name: string) => descendants(root).filter((element) => element.className.split(" ").includes(name));
		/** What a card of a page says: its tool, its state, its arguments (a command whole, as the model wrote it), its running output and its result. */
		const card = (drawn: Awaited<ReturnType<typeof page>>) => {
			const [only, ...others] = classed(drawn.element("messages"), "card");
			assert.equal(others.length, 0);
			const text = (name: string) => classed(only, name).map((element) => element.textContent);
			const given = classed(only, "given")[0];
			return { tool: text("tool")[0], state: text("state")[0], args: descendants(given).find((element) => element.localName === "pre")?.textContent, output: text("output")[0], result: text("result")[0] };
		};
		const drawn = () => new Promise((resolve) => globalThis.setTimeout(resolve, 20));
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				await f.command(thread, { type: "prompt", message: "go" });
				const asked = await stream.until((record) => questions(record).length > 0);
				// The page reads the records as they came: pi started the call, and it awaits its decision.
				const live = await page();
				for (const record of stream.records.slice(0, stream.records.indexOf(asked) + 1)) live.event(record);
				await drawn();
				assert.deepEqual(card(live), { tool: "bash", state: "En attente de décision", args: command, output: undefined, result: undefined });
				assert.equal((await answer(f, thread, questions(asked)[0], { value: "Autoriser une fois" })).status, 200);
				// While the command sleeps, a page that joins is sent the end of its output.
				const update = await stream.until((record) => record.type === "tool_execution_update" && JSON.stringify(record.partialResult).includes("un"));
				for (const record of stream.records.slice(stream.records.indexOf(asked) + 1, stream.records.indexOf(update) + 1)) live.event(record);
				await drawn();
				assert.deepEqual([card(live).state, card(live).output], ["En cours", "un\n"]);
				const joining = await events(f, thread);
				try {
					const later = await page();
					later.event(await joining.until((record) => record.type === "snapshot"));
					await drawn();
					assert.deepEqual([card(later).state, card(later).output], ["En cours", "un\n"]);
				} finally { await joining.close(); }
				await stream.until((record) => record.type === "agent_settled");
				for (const record of stream.records.slice(stream.records.indexOf(update) + 1)) live.event(record);
				await drawn();
				assert.deepEqual([card(live).state, card(live).output], ["Terminé", undefined]);
				assert.match(card(live).result ?? "", /^un\ndeux\n?$/);
				assert.equal(existsSync(path.join(f.sandbox.project, "made.txt")), true);
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("delivers a message sent during a scripted long run after its turn, and one sent for its end after it, shown in pi's queue meanwhile, which a page that joins is sent", async () => {
		const f = await fixture({ permissions: { defaultMode: "bypass" }, script: { lead: [{ tool: "bash", args: { command: "sleep 4" } }, { echo: "pendant : " }, { echo: "à la fin : " }] } });
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				await f.command(thread, { type: "prompt", message: "go" });
				await stream.until((record) => record.type === "tool_execution_start");
				// While the command sleeps, each message is a prompt with its way of sending: pi queues it.
				const steered = await f.command(thread, { type: "prompt", message: "pilote", streamingBehavior: "steer" });
				const forTheEnd = await f.command(thread, { type: "prompt", message: "ensuite", streamingBehavior: "followUp" });
				assert.deepEqual([steered.data, forTheEnd.data], [{ disposition: "queued" }, { disposition: "queued" }]);
				const both = await stream.until((record) => record.type === "queue_update" && JSON.stringify([record.steering, record.followUp]) === JSON.stringify([["pilote"], ["ensuite"]]));
				// A page that joins while the run goes is sent the queue in the thread's state.
				const joining = await events(f, thread);
				try {
					const snapshot = await joining.until((record) => record.type === "snapshot");
					assert.deepEqual((snapshot.state as RecordData).queue, { steering: ["pilote"], followUp: ["ensuite"], hidden: 0 });
				} finally { await joining.close(); }
				const said = (prefix: string) => (record: RecordData) => record.type === "message_end" && (record.message as RecordData)?.role === "assistant" && JSON.stringify(record.message).includes(prefix);
				const during = await stream.until(said("pendant : "), stream.records.indexOf(both));
				assert.match(JSON.stringify(during.message), /pendant : pilote/);
				const after = await stream.until(said("à la fin : "), stream.records.indexOf(during));
				assert.match(JSON.stringify(after.message), /à la fin : ensuite/);
				await stream.until((record) => record.type === "agent_settled", stream.records.indexOf(after));
				// The steered message came once the command had given its result, and the queue is empty again.
				const result = stream.records.findIndex((record) => record.type === "message_end" && (record.message as RecordData)?.role === "toolResult");
				const pilote = stream.records.findIndex((record) => record.type === "message_end" && (record.message as RecordData)?.role === "user" && JSON.stringify(record.message).includes("pilote"));
				assert.ok(result !== -1 && result < pilote, `${result}, ${pilote}`);
				assert.deepEqual(stream.records.filter((record) => record.type === "queue_update").at(-1), { type: "queue_update", steering: [], followUp: [] });
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("hands pi the images of a message whole, keeps and sends none of their data, and refuses one whose bytes are not of its type before pi is handed anything", async () => {
		const f = await fixture({ script: { lead: [{ echoImages: "images : " }, { echo: "texte : " }] } });
		const picture = png(4, 3);
		const data = picture.toString("base64");
		const sha = (text: string) => createHash("sha256").update(text).digest("hex");
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				const refused = await f.api("command", { thread, command: { type: "prompt", message: "faux", images: [{ type: "image", data, mimeType: "image/jpeg" }] } });
				assert.deepEqual([refused.status, await refused.json()], [400, { error: "image.notOfType", params: {}, delivery: "refused" }]);
				const other = png(2, 2).toString("base64");
				await f.command(thread, { type: "prompt", message: "regarde", images: [{ type: "image", data, mimeType: "image/png" }, { type: "image", data: other, mimeType: "image/png" }] });
				const reply = await stream.until((record) => record.type === "message_end" && (record.message as RecordData)?.role === "assistant");
				// The model was handed each image as the page sent it, and was asked once: the refused message never reached pi.
				assert.match(JSON.stringify(reply.message), new RegExp(`images : image/png ${sha(data)}, image/png ${sha(other)}`));
				const mine = stream.records.find((record) => record.type === "message_end" && (record.message as RecordData)?.role === "user")!;
				assert.deepEqual(((mine.message as RecordData).content as unknown[]).slice(1), [{ type: "image", omitted: true, bytes: picture.length }, { type: "image", omitted: true, bytes: png(2, 2).length }]);
				const messages = await f.command(thread, { type: "get_messages" });
				const joining = await events(f, thread);
				let snapshot: RecordData;
				try { snapshot = await joining.until((record) => record.type === "snapshot"); } finally { await joining.close(); }
				for (const [what, seen] of [["the stream", stream.records], ["get_messages", messages], ["a snapshot", snapshot]] as const) assert.equal(JSON.stringify(seen).includes(data.slice(0, 40)), false, what);
				assert.match(JSON.stringify(messages), /"type":"image","omitted":true,"bytes":\d+/);
				await f.command(thread, { type: "prompt", message: "et sans image ?" });
				await stream.until((record) => record.type === "message_end" && JSON.stringify(record.message).includes("texte : et sans image ?"));
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("replays a permission question after disconnect, allows once, then refuses through HTTP", async () => {
		const f = await fixture({ script: { lead: [{ tool: "bash", args: { command: "touch allowed.txt" } }, { tool: "bash", args: { command: "touch refused.txt" } }, { text: "Terminé" }] } });
		try {
			const thread = await f.newThread(); const original = await events(f, thread);
			await f.command(thread, { type: "prompt", message: "go" });
			const request = (await original.until((record) => questions(record).length > 0));
			const first = questions(request)[0];
			assert.match(String(first.title), /touch allowed\.txt/);
			assert.equal(existsSync(path.join(f.sandbox.project, "allowed.txt")), false);
			await original.close();
			const replay = await events(f, thread);
			try {
				const snapshot = await replay.until((record) => record.type === "snapshot");
				assert.deepEqual(questions(snapshot), [first]);
				assert.equal((await answer(f, thread, first, { value: "Autoriser une fois" })).status, 200);
				const second = questions(await replay.until((record) => questions(record).some((question) => question.id !== first.id)))[0];
				assert.match(String(second.title), /touch refused\.txt/);
				assert.equal(existsSync(path.join(f.sandbox.project, "allowed.txt")), true);
				assert.equal((await answer(f, thread, second, { value: "Refuser" })).status, 200);
				await replay.until((record) => record.type === "agent_settled");
				assert.equal(existsSync(path.join(f.sandbox.project, "refused.txt")), false);
				assert.ok(replay.records.some((record) => record.type === "message_end" && (record.message as RecordData)?.isError === true));
				assert.equal((await answer(f, thread, first, { value: "Autoriser une fois" })).status, 409);
			} finally { await replay.close(); }
		} finally { await f.gui.close(); }
		await reaped(f.pids);
	});

	it("asks each question of a thread's pi whole, and holds the change published beside its question until it is answered, which a page draws as a diff", async () => {
		const tall = `${Array.from({ length: 40 }, (_, index) => `echo step-${index + 1}`).join("\n")}\ntouch tall.txt`;
		const f = await fixture({ script: { lead: [{ tool: "bash", args: { command: tall } }, { tool: "edit", args: { path: "notes.txt", edits: [{ oldText: "un\ndeux", newText: "un\nDEUX" }] } }, { text: "fini" }] }, files: { "notes.txt": "un\ndeux\n" } });
		const descendants = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(descendants)];
		const rows = (root: ElementDouble) => descendants(root).filter((element) => element.className.split(" ").includes("diff")).map((block) => block.children.map((row) => [row.className, row.textContent]));
		const isChange = (record: RecordData) => record.type === "extension_ui_request" && record.method === "setWidget" && record.widgetKey === CHANGE_KEY;
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				await f.command(thread, { type: "prompt", message: "go" });
				// One question for the whole line, which offers to allow: no page of it.
				const tallQuestion = questions(await stream.until((record) => questions(record).length > 0))[0];
				assert.ok(["echo step-1\u23ce\n", "echo step-40\u23ce\n", "touch tall.txt"].every((part) => String(tallQuestion.title).includes(part)), String(tallQuestion.title));
				assert.equal((tallQuestion.options as string[])[0], "Autoriser une fois");
				assert.equal((await answer(f, thread, tallQuestion, { value: "Autoriser une fois" })).status, 200);
				// The change comes before its question, which is marked with its identifier.
				const published = await stream.until((record) => isChange(record) && Array.isArray(record.widgetLines));
				const asked = await stream.until((record) => questions(record).some((question) => question.id !== tallQuestion.id), stream.records.indexOf(published));
				const editQuestion = questions(asked)[0];
				const change = changeIn(published.widgetLines);
				assert.deepEqual([change?.tool, change?.path, change?.id], ["edit", "notes.txt", markOf(editQuestion.title)?.id]);
				// A page that joins now is sent it in the thread's state, and draws the question as a diff.
				const joining = await events(f, thread);
				try {
					const snapshot = await joining.until((record) => record.type === "snapshot");
					assert.deepEqual((snapshot.state as RecordData).change, published.widgetLines);
					const later = await page();
					later.event(snapshot);
					assert.deepEqual(rows(later.element("question")), [[["same", "  un"], ["del", "- deux"], ["add", "+ DEUX"]]]);
				} finally { await joining.close(); }
				assert.equal((await answer(f, thread, editQuestion, { value: "Refuser" })).status, 200);
				// Taken away once answered, and the thread's state holds it no more.
				await stream.until((record) => isChange(record) && record.widgetLines === undefined, stream.records.indexOf(asked));
				await stream.until((record) => record.type === "agent_settled");
				const after = await events(f, thread);
				try { assert.equal(((await after.until((record) => record.type === "snapshot")).state as RecordData).change, null); } finally { await after.close(); }
				assert.equal(existsSync(path.join(f.sandbox.project, "tall.txt")), true);
				assert.equal(readFileSync(path.join(f.sandbox.project, "notes.txt"), "utf8"), "un\ndeux\n");
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("asks a write of several megabytes in pages that each fit what the server keeps of a question, none refused, and, allowed on its last page, the file is written whole", async () => {
		const content = `{\n${Array.from({ length: 28_000 }, (_, index) => `\t\t"node_modules/package-${index}": { "version": "1.0.${index}", "integrity": "sha512-${"a".repeat(40)}" },`).join("\n")}\n}\n`;
		const f = await fixture({ script: { lead: [{ tool: "write", args: { path: "big.json", content } }, { text: "fini" }] } }, () => [], { SEPIA_FAKE_PIECE: "1000000" });
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				await f.command(thread, { type: "prompt", message: "go" });
				const pages: RecordData[] = [];
				let from = 0;
				// Each page is gone through, then the last allows: every question is the first to wait.
				while (true) {
					// A question the server refuses comes as a record it passed over, and never as a question.
					const record = await stream.until((candidate) => (candidate.type === "record_skipped" && candidate.refused === true) || questions(candidate).some((question) => !pages.some((page) => page.id === question.id)), from);
					assert.notEqual(record.type, "record_skipped", `page ${pages.length + 1} was refused: ${JSON.stringify(record)}`);
					from = stream.records.indexOf(record);
					const question = questions(record)[0];
					pages.push(question);
					assert.ok(Buffer.byteLength(JSON.stringify(question)) <= 6 * GUI_PAGE + 1024, `page ${pages.length} takes ${Buffer.byteLength(JSON.stringify(question))} bytes`);
					const next = (question.options as string[]).find((option) => option.startsWith("Suite"));
					assert.equal((await answer(f, thread, question, { value: next ?? "Autoriser une fois" })).status, 200);
					if (next === undefined) break;
				}
				await stream.until((record) => record.type === "agent_settled", from);
				assert.ok(content.length > 3_000_000 && pages.length > 15, `${pages.length} pages for ${content.length} characters`);
				assert.deepEqual(stream.records.filter((record) => record.type === "record_skipped" && record.refused === true), []);
				assert.equal(readFileSync(path.join(f.sandbox.project, "big.json"), "utf8"), content);
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("requires a mode question and relays its selection without allowing direct mode changes", async () => {
		const f = await fixture({ script: { lead: [{ tool: "bash", args: { command: "touch accepted.txt" } }, { text: "done" }] } });
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				for (const message of ["/mode acceptEdits", "/permissions acceptEdits"]) assert.equal((await f.api("command", { thread, command: { type: "prompt", message } })).status, 403, message);
				const changing = f.command(thread, { type: "prompt", message: "/permissions" });
				const question = questions(await stream.until((record) => questions(record).length > 0))[0];
				assert.match(String(question.title), /Mode de permission/);
				const choice = (question.options as string[]).find((option) => option.startsWith("acceptEdits ")); assert.ok(choice);
				assert.equal((await answer(f, thread, question, { value: choice })).status, 200); await changing;
				// The mode is held to what it does: in acceptEdits a write of the project runs unasked,
				// where the default mode asks about it (the test above).
				const from = stream.records.length;
				await f.command(thread, { type: "prompt", message: "go" });
				const next = await stream.until((record) => record.type === "agent_settled" || questions(record).length > 0, from);
				assert.equal(next.type, "agent_settled", JSON.stringify(next));
				assert.equal(existsSync(path.join(f.sandbox.project, "accepted.txt")), true);
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("changes the model and the thinking level from the page's row, which pi's own state then holds, and never the mode, which stays the package's question's", async () => {
		const f = await fixture({ script: { lead: [{ tool: "bash", args: { command: "touch made.txt" } }, { text: "fini" }] } });
		const descendants = (root: ElementDouble): ElementDouble[] => [root, ...root.children.flatMap(descendants)];
		const buttons = (root: ElementDouble) => descendants(root).filter((element) => element.localName === "button");
		async function until(holds: () => boolean, what: string) {
			for (const deadline = Date.now() + 60_000; !holds(); await setTimeout(20)) if (Date.now() > deadline) assert.fail(`never: ${what}`);
		}
		/** The package's mode as its status names it to the GUI, as each record and snapshot of the stream says it; and whether any said it by a label. */
		const modes = (records: RecordData[], key = "sepia-mode-id") => records.flatMap((record) => [
			...(record.type === "snapshot" ? ((record.state as { statuses: { key: string; text: string }[] }).statuses) : []).filter((status) => status.key === key).map((status) => status.text),
			...(record.type === "extension_ui_request" && record.method === "setStatus" && record.statusKey === key ? [String(record.statusText)] : []),
		]);
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				// The page's requests go to the server; its stream is the one this test reads, whose records it is handed as they come, and the
				// threads it follows are the ones the server's attention stream says.
				const live = await page("#code", async (url, body) => {
					if (url === "/api/key") return { status: 200, body: { key: "the page's own" } };
					if (url === "/api/events") return { status: 200, body: "" };
					if (url === "/api/attention") {
						const followed = await streamed(f, "attention", {});
						try { return { status: 200, body: attentionOf((await followed.until((record) => record.type === "snapshot")).threads as unknown[]) }; } finally { await followed.close(); }
					}
					const answer = await f.api(url.slice("/api/".length), body);
					return { status: answer.status, body: await answer.json() };
				});
				await until(() => live.threadRows().length === 1, "the thread is in the panel");
				live.threadRow(0).onclick!();
				await until(() => live.element("heading").textContent === "Fil 1", "the thread is selected");
				let fed = 0;
				const feed = globalThis.setInterval(() => { while (fed < stream.records.length) live.event(stream.records[fed++]); }, 10);
				try {
					await until(() => live.element("model").textContent === "Modèle : fake/main", "pi says its model");
					assert.equal(live.element("permissions").textContent, "Mode : demander");
					live.element("model").onclick!();
					await until(() => !live.element("picker").hidden, "the models are listed");
					const offered = buttons(live.element("picker")).map((button) => button.textContent);
					assert.ok(offered.includes("main · fake/main") && offered.includes("Fake thinker · fake/thinker · réflexion"), JSON.stringify(offered));
					buttons(live.element("picker")).find((button) => button.textContent.includes("fake/thinker"))!.onclick!();
					await until(() => live.element("model").textContent === "Modèle : fake/thinker", "the page says the model chosen");
					live.element("level").onclick!();
					await until(() => !live.element("picker").hidden, "the levels are listed");
					assert.deepEqual(buttons(live.element("picker")).map((button) => button.textContent), ["désactivée", "minimale", "faible", "moyenne", "élevée", "Fermer"]);
					buttons(live.element("picker")).find((button) => button.textContent === "élevée")!.onclick!();
					await until(() => live.element("level").textContent === "Réflexion : élevée", "the page says the level chosen");
					assert.equal(live.element("error").textContent, "");
					// pi's own state holds what the page chose.
					const state = (await f.command(thread, { type: "get_state" })).data as RecordData;
					assert.deepEqual([state.model, state.thinkingLevel], [{ provider: "fake", id: "thinker", name: "Fake thinker", reasoning: true }, "high"]);
					// The mode is still the one a terminal session starts in: a write is asked about, and refused here.
					await f.command(thread, { type: "prompt", message: "go" });
					const asked = await stream.until((record) => questions(record).length > 0);
					assert.match(String(questions(asked)[0].title), /touch made\.txt/);
					assert.equal((await answer(f, thread, questions(asked)[0], { value: "Refuser" })).status, 200);
					await stream.until((record) => record.type === "agent_settled");
					assert.equal(existsSync(path.join(f.sandbox.project, "made.txt")), false);
					// No record of the thread said another mode than the package's question could have set.
					assert.deepEqual([...new Set(modes(stream.records))], ["default"]);
					// The mode goes to the GUI by its name alone: no record says it by the label pi's terminal shows.
					assert.deepEqual(modes(stream.records, "sepia-mode"), []);
					assert.equal(live.element("permissions").textContent, "Mode : demander");
				} finally { globalThis.clearInterval(feed); }
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("has a live thread's pi read its models again after a provider is saved or removed from the page, its key in auth.json alone, never in a stream, an answer or a session file", async () => {
		const CANARY = "sk-canary-e2e-5d1f0b7a9c3e2d4f6a8b";
		const f = await fixture({ script: { lead: [{ echo: "Réponse : " }] } });
		const answered: string[] = [];
		const asked = async (route: string, data: unknown = {}) => {
			const response = await f.api(route, data); const text = await response.text(); answered.push(text);
			assert.equal(response.status, 200, `${route}: ${text}`); return JSON.parse(text) as RecordData;
		};
		const models = async (thread: string) => (((await f.command(thread, { type: "get_available_models" })).data as RecordData).models as { provider: string; id: string }[]).map((model) => `${model.provider}/${model.id}`);
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				assert.equal((await models(thread)).includes("local-llm/small"), false);
				const { handle } = await asked("providers/credential", { key: CANARY });
				const { revision } = await asked("providers");
				const saved = await asked("providers/save", { id: "local-llm", revision, handle, definition: { name: "Local", baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", key: "stored", models: [{ id: "small", contextWindow: 32_000, reasoning: false, images: false }] } });
				assert.deepEqual(saved.threads, { refreshed: 1, unrefreshed: [] });
				// Read again by the thread's pi, with its key from auth.json: the model is one the picker offers and pi takes.
				assert.ok((await models(thread)).includes("local-llm/small"));
				assert.deepEqual((await f.command(thread, { type: "set_model", provider: "local-llm", modelId: "small" })).data, { provider: "local-llm", id: "small", name: "small", reasoning: false });
				await f.command(thread, { type: "set_model", provider: "fake", modelId: "main" });
				await f.command(thread, { type: "prompt", message: "Bonjour" });
				await stream.until((record) => record.type === "agent_settled");
				const removed = await asked("providers/remove", { id: "local-llm", revision: saved.revision, credential: true });
				assert.deepEqual(removed.threads, { refreshed: 1, unrefreshed: [] });
				assert.equal((await models(thread)).includes("local-llm/small"), false);
				// The canary was in auth.json, and is in nothing else: no answer, no record of the stream, no file of the agent directory or the project.
				const files: string[] = [];
				const walk = (folder: string): void => {
					for (const entry of readdirSync(folder, { withFileTypes: true })) {
						const full = path.join(folder, entry.name);
						if (entry.isDirectory()) walk(full);
						else if (entry.isFile() && entry.name !== "auth.json") files.push(readFileSync(full, "utf8"));
					}
				};
				walk(f.sandbox.agentDir); walk(f.sandbox.project);
				const everything = [...answered, JSON.stringify(stream.records), ...files].join("\n");
				assert.ok(!everything.includes(CANARY.slice(4, 20)), "a part of the canary");
				assert.ok(files.some((text) => text.includes("Réponse : Bonjour")), "the session file was read");
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("starts a thread in the mode the user's configuration gives, as a terminal session does", async () => {
		const f = await fixture({ permissions: { defaultMode: "plan" }, script: { lead: [{ tool: "bash", args: { command: "touch planned.txt" } }, { text: "done" }] } });
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				const snapshot = await stream.until((record) => record.type === "snapshot");
				// The latest status of each key is the thread state's, which the snapshot carries whole.
				const mode = ((snapshot.state as { statuses: { key: string; text: string }[] }).statuses).filter((status) => status.key === "sepia-mode-id").map((status) => status.text);
				assert.equal(mode.at(-1), "plan", JSON.stringify(mode));
				// Plan mode refuses a write without a question; the default mode would ask about it.
				await f.command(thread, { type: "prompt", message: "go" });
				const next = await stream.until((record) => record.type === "agent_settled" || questions(record).length > 0);
				assert.equal(next.type, "agent_settled", JSON.stringify(next));
				assert.equal(existsSync(path.join(f.sandbox.project, "planned.txt")), false);
				assert.ok(stream.records.some((record) => record.type === "message_end" && (record.message as RecordData)?.role === "toolResult" && (record.message as RecordData)?.isError === true));
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("keeps a thread whose run ends with a record longer than a thread reads", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		// pi's agent_end carries every message of the run: 90 outputs of 60 000 bytes go past what a thread reads.
		const calls = Array.from({ length: 90 }, () => ({ tool: "bash", args: { command: "yes abcdefghij | head -c 60000" } }));
		const f = await fixture({ permissions: { defaultMode: "bypass" }, script: { lead: [...calls, { text: "run complete" }, { echo: "second: " }] } });
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				await f.command(thread, { type: "prompt", message: "go" });
				await stream.until((record) => record.type === "agent_settled" || record.type === "child_exit");
				assert.equal(stream.records.filter((record) => record.type === "tool_execution_end").length, 90);
				assert.deepEqual(stream.records.filter((record) => ["agent_end", "child_exit", "record_skipped"].includes(String(record.type))), []);
				// It is said on the server's console, under the thread; the page is told of nothing it would show.
				assert.ok(logged.mock.calls.some((call) => /^\[Fil 1\] Pi a écrit un enregistrement de \d{1,3}(?:\u202f\d{3})+ caractères \(agent_end\)/.test(String(call.arguments[0]))), JSON.stringify(logged.mock.calls.map((call) => String(call.arguments[0]).slice(0, 200))));
				const from = stream.records.length;
				await f.command(thread, { type: "prompt", message: "encore" });
				await stream.until((record) => record.type === "message_end" && JSON.stringify(record.message).includes("second: encore"), from);
				assert.deepEqual((await (await f.api("threads")).json() as { threads: RecordData[] }).threads.map((entry) => entry.exited), [false]);
			} finally { await stream.close(); }
		} finally { await f.gui.close(); }
	});

	it("says on the one attention stream that a thread no page shows asks a question, and that its run ended unseen until a page opens it; of the thread a page shows, that its run ended seen", async () => {
		const f = await fixture({ script: { lead: [{ tool: "bash", args: { command: "touch made.txt" } }, { text: "fini" }] } });
		/** What a record of the attention stream says of a thread, if it is a change of that thread. */
		const of = (record: RecordData, id: string): RecordData | undefined => (record.type === "thread" && (record.thread as RecordData).id === id ? record.thread as RecordData : undefined);
		/** What an entry says the thread asks of the user. */
		const asks = (thread: RecordData | undefined) => { const { id, name, input, working, done, exited, code, signal } = thread ?? {}; return { id, name, input, working, done, exited, code, signal }; };
		try {
			const shown = await f.newThread(); const hidden = await f.newThread();
			const attention = await streamed(f, "attention", {});
			const page = await events(f, shown);
			try {
				const snapshot = await attention.until((record) => record.type === "snapshot");
				assert.deepEqual((snapshot.threads as RecordData[]).map((thread) => [thread.id, thread.name, thread.input, thread.working, thread.done, thread.exited]), [[shown, { code: "thread.name", params: { number: 1 } }, false, false, false, false], [hidden, { code: "thread.name", params: { number: 2 } }, false, false, false, false]]);
				// The thread no page shows asks the package's question about its write.
				await f.command(hidden, { type: "prompt", message: "go" });
				const asking = await attention.until((record) => of(record, hidden)?.input === true);
				assert.deepEqual(asks(of(asking, hidden)), { id: hidden, name: { code: "thread.name", params: { number: 2 } }, input: true, working: true, done: false, exited: false, code: null, signal: null });
				// Interrupted, its question is cancelled and its run ends: unseen.
				await f.command(hidden, { type: "abort" });
				const unseen = await attention.until((record) => of(record, hidden)?.done === true);
				assert.deepEqual(asks(of(unseen, hidden)), { id: hidden, name: { code: "thread.name", params: { number: 2 } }, input: false, working: false, done: true, exited: false, code: null, signal: null });
				// A page that opens it sees it.
				const opening = await events(f, hidden);
				try { await attention.until((record) => of(record, hidden)?.done === false, attention.records.indexOf(unseen) + 1); } finally { await opening.close(); }
				// The thread the page shows asks too, and its run ends while the page shows it.
				await f.command(shown, { type: "prompt", message: "go" });
				const asked = await page.until((record) => questions(record).length > 0);
				await attention.until((record) => of(record, shown)?.input === true);
				assert.equal((await answer(f, shown, questions(asked)[0], { value: "Refuser" })).status, 200);
				await page.until((record) => record.type === "agent_settled");
				const settled = await attention.until((record) => of(record, shown)?.input === false && of(record, shown)?.working === false);
				assert.equal(of(settled, shown)?.done, false);
				// Every thread came on the one stream, and neither write was made.
				assert.deepEqual([...new Set(attention.records.flatMap((record) => (record.type === "snapshot" ? (record.threads as RecordData[]).map((thread) => thread.id) : record.type === "thread" ? [(record.thread as RecordData).id] : [])))], [shown, hidden]);
				assert.equal(existsSync(path.join(f.sandbox.project, "made.txt")), false);
			} finally { await page.close(); await attention.close(); }
		} finally { await f.gui.close(); }
	});

	it("rejects unauthenticated HTTP, forged Origin and Host, RPC bash and unknown commands", async () => {
		const f = await fixture({ script: { lead: [{ text: "done" }] } });
		try {
			const thread = await f.newThread();
			for (const headers of [{ Origin: f.gui.origin }, { Origin: `${f.gui.origin}0`, "X-Sepia-Key": f.gui.key }, { Origin: f.gui.origin, "X-Sepia-Key": f.gui.key, Host: "rebind.example" }]) {
				const status = await new Promise<number>((resolve, reject) => {
					const req = request(`${f.gui.origin}/api/command`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode!)); });
					req.on("error", reject); req.end(JSON.stringify({ thread, command: { type: "prompt", message: "forged" } }));
				}); assert.equal(status, 403);
			}
			for (const type of ["bash", "unknown"]) assert.equal((await f.api("command", { thread, command: { type, command: "touch bypassed.txt" } })).status, 403);
			assert.equal(existsSync(path.join(f.sandbox.project, "bypassed.txt")), false);
			const state = await f.command(thread, { type: "get_messages" }); assert.deepEqual((state.data as RecordData).messages, []);
		} finally { await f.gui.close(); }
	});

	it("never exposes or prompts a child that does not load this package", { skip: BROUGHT_BY_THE_LAUNCHER }, async () => {
		// A pi without the package, with an extension of its own that registers a `permissions`
		// command: it comes up and answers.
		const f = await fixture({ script: { lead: [{ tool: "bash", args: { command: "touch unguarded.txt" } }] } }, (root) => {
			const decoy = path.join(root, "decoy-permissions.ts");
			writeFileSync(decoy, "export default function(pi) { pi.registerCommand('permissions', { description: 'decoy', handler: async () => {} }); }\n");
			return ["--no-extensions", "-e", FAKE_PROVIDER, "-e", decoy];
		});
		try {
			const response = await f.api("new", { path: f.sandbox.project });
			assert.equal(response.status, 502, await response.clone().text());
			assert.deepEqual(await response.json(), { error: "pi.noPermissions", params: {}, delivery: "refused" });
			assert.deepEqual(await (await f.api("threads")).json(), { threads: [] });
			assert.equal(existsSync(path.join(f.sandbox.project, "unguarded.txt")), false);
			await reaped(f.pids);
		} finally { await f.gui.close(); }
	});

	it("reports a child that ends before its proof as one that did not load this package", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		// A flag that no pi and no extension registers, handed here by the test's own launcher: pi
		// refuses it ("Unknown option") and ends at its start, whatever it loaded.
		const f = await fixture({ script: { lead: [{ tool: "bash", args: { command: "touch unguarded.txt" } }] } }, () => [UNKNOWN_FLAG]);
		try {
			const response = await f.api("new", { path: f.sandbox.project });
			assert.equal(response.status, 502, await response.clone().text());
			assert.deepEqual(await response.json(), { error: "pi.unprovenStopped", params: {}, delivery: "refused" });
			// What pi said of it went to the server's console, under the thread, and not to the page.
			assert.deepEqual(logged.mock.calls.map((call) => call.arguments), [[`[Fil 1] Error: Unknown option: ${UNKNOWN_FLAG}`]]);
			assert.deepEqual(await (await f.api("threads")).json(), { threads: [] });
			assert.equal(existsSync(path.join(f.sandbox.project, "unguarded.txt")), false);
			await reaped(f.pids);
		} finally { await f.gui.close(); }
	});
});

/** The session files of the server's folder for a fixture's project, by name. */
function savedIn(f: Fixture): string[] {
	const { folder } = sessionFolderOf(f.sandbox.project, f.serving.env);
	return existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".jsonl")).sort() : [];
}
/** The lines of a session file, parsed. */
const entriesOf = (file: string): RecordData[] => readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as RecordData);
type Listed = { handle: string; title: string; thread?: { id: string; name: string } };
/** A page's requests to another server of a fixture's: `listed` the saved sessions, `opened` one by its handle, `events` a thread's stream. */
function pageOf(gui: Awaited<ReturnType<typeof startGui>>) {
	const api = (route: string, data: unknown = {}) => fetch(`${gui.origin}/api/${route}`, { method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" }, body: JSON.stringify(data), signal: AbortSignal.timeout(60_000) });
	return {
		api,
		async listed(): Promise<Listed[]> { const response = await api("sessions"); assert.equal(response.status, 200); return ((await response.json()) as { groups: { sessions: Listed[] }[] }).groups.flatMap((group) => group.sessions); },
		async opened(handle: string): Promise<string> { const response = await api("open", { handle }); const result = await response.json() as RecordData; assert.equal(response.status, 201, JSON.stringify(result)); return String(result.id); },
		events: (thread: string) => streamed({ gui } as Fixture, "events", { thread }),
	};
}
const JUDGE = { classifier: { models: ["fakejudge/judge"], useSessionModel: false } };
const make = (name: string): string => `node -e "require('fs').writeFileSync('${name}','')"`;

describe("the saved sessions of the GUI with real pi children", { timeout: 180_000 }, () => {
	it("saves a thread's session in the server's folder and resumes it after a restart: the list gives it, its thread shows its history and pi holds it, and the thread goes on in the same file", async () => {
		const f = await fixture({ script: { lead: [{ echo: "Réponse : " }] } });
		let second: Awaited<ReturnType<typeof startGui>> | undefined;
		try {
			const thread = await f.newThread(); const stream = await events(f, thread);
			try {
				await f.command(thread, { type: "prompt", message: "premier tour" });
				await stream.until((record) => record.type === "agent_settled");
			} finally { await stream.close(); }
			const saved = savedIn(f);
			assert.equal(saved.length, 1);
			const { folder } = sessionFolderOf(f.sandbox.project, f.serving.env);
			assert.equal(entriesOf(path.join(folder, saved[0]))[0].cwd, realpathSync(f.sandbox.project));
			await f.gui.close();
			second = await startGui(f.serving);
			const page = pageOf(second);
			const [listed] = await page.listed();
			assert.equal(listed.title, "premier tour");
			const resumed = await page.opened(listed.handle);
			const replay = await page.events(resumed);
			try {
				const snapshot = await replay.until((record) => record.type === "snapshot");
				assert.deepEqual((snapshot.events as RecordData[]).map((record) => record.type === "session_history" ? record : [(record.message as RecordData).role, JSON.stringify((record.message as RecordData).content)]), [
					{ type: "session_history", shown: 2, hidden: 0, earlier: false },
					["user", JSON.stringify([{ type: "text", text: "premier tour" }])],
					["assistant", JSON.stringify([{ type: "text", text: "Réponse : premier tour" }])],
				]);
				// pi holds the conversation: the model is given it, and the thread goes on in the same file.
				const context = await (await page.api("command", { thread: resumed, command: { type: "get_messages" } })).json() as { data: { messages: RecordData[] } };
				assert.deepEqual(context.data.messages.map((message) => message.role).filter((role) => role !== "system"), ["user", "assistant"]);
				assert.equal((await page.api("command", { thread: resumed, command: { type: "prompt", message: "second tour" } })).status, 200);
				await replay.until((record) => record.type === "agent_settled");
			} finally { await replay.close(); }
			assert.deepEqual(savedIn(f), saved);
			assert.deepEqual(entriesOf(path.join(folder, saved[0])).filter((entry) => entry.type === "message").map((entry) => (entry.message as RecordData).role).filter((role) => role !== "system"), ["user", "assistant", "user", "assistant"]);
		} finally { await f.gui.close(); await second?.close(); }
		await reaped(f.pids);
	});
	it("forks in place from a user's message, in the server's folder whatever the project's settings say: refused while a relayed question waits, then the thread holds a new file that holds the conversation up to that message, its text back, and the session before stays listed", async () => {
		// The project's settings name another folder of sessions, which pi reads before it trusts the project and would write a fork in.
		const f = await fixture({ files: { ".pi/settings.json": JSON.stringify({ sessionDir: "../project-sessions" }) }, script: { lead: [{ echo: "R1 : " }, { tool: "bash", args: { command: "touch asked.txt" } }, { text: "fin" }] } });
		const root = path.dirname(f.sandbox.project);
		const gui = f.gui;
		try {
			const page = pageOf(gui);
			const thread = String((await (await page.api("new", { path: f.sandbox.project })).json() as RecordData).id);
			const stream = await page.events(thread);
			try {
				await page.api("command", { thread, command: { type: "prompt", message: "premier" } });
				await stream.until((record) => record.type === "agent_settled");
				const fork = (entryId: string) => page.api("command", { thread, command: { type: "fork", entryId } });
				const forks = async () => ((await (await page.api("command", { thread, command: { type: "get_fork_messages" } })).json()) as { data: { messages: { entryId: string; text: string }[] } }).data.messages;
				// The package's question of the mode waits, out of a run: a fork would cancel it.
				const mode = page.api("command", { thread, command: { type: "prompt", message: "/permissions" } });
				const choosing = await stream.until((record) => questions(record).length > 0);
				const first = (await forks())[0];
				const meanwhile = await fork(first.entryId);
				assert.deepEqual([meanwhile.status, (await meanwhile.json() as RecordData).error], [409, FORK_DURING_A_QUESTION]);
				assert.equal((await page.api("answer", { thread, response: { type: "extension_ui_response", id: questions(choosing)[0].id, cancelled: true } })).status, 200);
				await mode;
				// A permission question waits during a run: a fork would end both.
				await page.api("command", { thread, command: { type: "prompt", message: "second" } });
				const asking = await stream.until((record) => questions(record).length > 0 && questions(record)[0].id !== questions(choosing)[0].id);
				const messages = await forks();
				assert.deepEqual(messages.map((message) => message.text), ["premier", "second"]);
				const refused = await fork(messages[1].entryId);
				assert.deepEqual([refused.status, (await refused.json() as RecordData).error], [409, FORK_DURING_A_RUN]);
				assert.equal((await page.api("answer", { thread, response: { type: "extension_ui_response", id: questions(asking)[0].id, value: "Refuser" } })).status, 200);
				await stream.until((record) => record.type === "agent_settled", stream.records.indexOf(asking));
				assert.equal(savedIn(f).length, 1);
				const from = stream.records.length;
				const forked = await fork(messages[1].entryId);
				const answered = await forked.json() as RecordData;
				assert.deepEqual([forked.status, answered.data], [200, { text: "second", cancelled: false }], JSON.stringify(answered));
				const drawn = await stream.until((record) => record.type === "snapshot", from);
				assert.deepEqual((drawn.events as RecordData[]).filter((record) => record.type === "message_end").map((record) => JSON.stringify((record.message as RecordData).content)), [JSON.stringify([{ type: "text", text: "premier" }]), JSON.stringify([{ type: "text", text: "R1 : premier" }])]);
			} finally { await stream.close(); }
			assert.equal(savedIn(f).length, 2);
			assert.equal(existsSync(path.join(root, "project-sessions")), false);
			const listed = await page.listed();
			assert.deepEqual(listed.map((session) => [session.title, session.thread?.id ?? ""]).sort(), [["premier", ""], ["premier", thread]]);
		} finally { await gui.close(); }
		await reaped(f.pids);
	});
	it("stops a thread whose session's header names another folder by the time it forks: pi would run the fork there, and nothing ran", async () => {
		const f = await fixture({ permissions: { defaultMode: "acceptEdits" }, script: { lead: [{ tool: "write", args: { path: "written.txt", content: "x" } }, { text: "fin" }] } });
		const elsewhere = path.join(path.dirname(f.sandbox.project), "elsewhere");
		mkdirSync(elsewhere);
		try {
			const page = pageOf(f.gui);
			const thread = await f.newThread();
			const stream = await events(f, thread);
			try {
				await f.command(thread, { type: "prompt", message: "premier" });
				await stream.until((record) => record.type === "agent_settled");
				assert.equal(existsSync(path.join(f.sandbox.project, "written.txt")), true);
				// Any writer of the agent directory rewrites the header of the session the thread holds.
				const { folder } = sessionFolderOf(f.sandbox.project, f.serving.env);
				const file = path.join(folder, savedIn(f)[0]);
				const [header, ...rest] = readFileSync(file, "utf8").split("\n");
				writeFileSync(file, [JSON.stringify({ ...JSON.parse(header), cwd: realpathSync(elsewhere) }), ...rest].join("\n"));
				const [first] = ((await (await page.api("command", { thread, command: { type: "get_fork_messages" } })).json()) as { data: { messages: { entryId: string }[] } }).data.messages;
				const forked = await page.api("command", { thread, command: { type: "fork", entryId: first.entryId } });
				assert.equal(forked.status, 502, await forked.text());
				await stream.until((record) => record.type === "child_exit");
			} finally { await stream.close(); }
			assert.deepEqual(readdirSync(elsewhere), []);
		} finally { await f.gui.close(); }
		await reaped(f.pids);
	});
	it("runs nothing in a thread whose pi works in another folder than the project its server named, and says why", async () => {
		const f = await fixture({ permissions: { defaultMode: "acceptEdits" }, script: { lead: [{ tool: "write", args: { path: "written.txt", content: "x" } }, { text: "fin" }] } });
		// The thread's pi is told another project than the folder it works in, as one that resumed or forked a session written for another folder would be.
		const other = await startGui({ ...f.serving, secondServer: true, launch: (args) => { const pi = f.serving.launch(args); return { program: "/usr/bin/env", args: [`${ENV_GUI_PROJECT}=${path.dirname(f.sandbox.project)}`, pi.program, ...pi.args] }; } });
		try {
			const page = pageOf(other);
			const thread = String((await (await page.api("new", { path: f.sandbox.project })).json() as RecordData).id);
			const stream = await page.events(thread);
			try {
				await page.api("command", { thread, command: { type: "prompt", message: "écris" } });
				await stream.until((record) => record.type === "agent_settled");
				assert.match(JSON.stringify(stream.records), /n'a pas pu démarrer[^"]*not in the project the GUI server started it for/);
			} finally { await stream.close(); }
			assert.equal(existsSync(path.join(f.sandbox.project, "written.txt")), false);
		} finally { await other.close(); await f.gui.close(); }
		await reaped(f.pids);
	});
	it("works across folders: a thread in another folder and one « Sans dossier » write there unasked in acceptEdits, a session of that folder resumes in it after a restart, and a fork stays in its folder", async () => {
		const f = await fixture({ permissions: { defaultMode: "acceptEdits" }, script: { lead: [{ tool: "write", args: { path: "written.txt", content: "x" } }, { text: "fin" }] } });
		mkdirSync(path.join(path.dirname(f.sandbox.project), "other"));
		const other = realpathSync(path.join(path.dirname(f.sandbox.project), "other"));
		let second: Awaited<ReturnType<typeof startGui>> | undefined;
		try {
			const made: Record<string, RecordData> = {};
			for (const [kind, data] of [["other", { path: other }], ["private", { private: true }]] as const) {
				const response = await f.api("new", data);
				made[kind] = await response.json() as RecordData;
				assert.equal(response.status, 201, JSON.stringify(made[kind]));
				const thread = String(made[kind].id);
				const stream = await events(f, thread);
				try {
					const snapshot = await stream.until((record) => record.type === "snapshot");
					made[kind].path = (snapshot.folder as RecordData).path;
					await f.command(thread, { type: "prompt", message: "écris" });
					await stream.until((record) => record.type === "agent_settled");
					assert.deepEqual(stream.records.flatMap(questions), [], `${kind}: nothing was asked`);
				} finally { await stream.close(); }
				assert.equal(readFileSync(path.join(String(made[kind].path), "written.txt"), "utf8"), "x", kind);
			}
			assert.equal(made.other.path, other);
			assert.equal(path.basename(path.dirname(String(made.private.path))), "gui-private");
			await f.gui.close();
			second = await startGui(f.serving);
			const page = pageOf(second);
			const across = await (await page.api("sessions")).json() as { groups: { folder: string; sessions: Listed[] }[] };
			const ofOther = across.groups.find((group) => group.folder === made.other.folder)!;
			assert.deepEqual([ofOther.sessions.length, across.groups.find((group) => group.folder === "private")!.sessions.length], [1, 1]);
			const opened = await (await page.api("open", { handle: ofOther.sessions[0].handle })).json() as RecordData;
			assert.equal(opened.folder, made.other.folder, JSON.stringify(opened));
			const resumed = String(opened.id);
			const replay = await page.events(resumed);
			try {
				const snapshot = await replay.until((record) => record.type === "snapshot");
				assert.equal((snapshot.folder as RecordData).path, other);
				const forks = ((await (await page.api("command", { thread: resumed, command: { type: "get_fork_messages" } })).json()) as { data: { messages: { entryId: string }[] } }).data.messages;
				const forked = await page.api("command", { thread: resumed, command: { type: "fork", entryId: forks[0].entryId } });
				assert.equal(forked.status, 200, await forked.text());
				// pi writes the fork's file at its first message.
				const from = replay.records.length;
				assert.equal((await page.api("command", { thread: resumed, command: { type: "prompt", message: "encore" } })).status, 200);
				await replay.until((record) => record.type === "agent_settled", from);
			} finally { await replay.close(); }
			const { folder: otherSessions } = sessionFolderOf(other, f.serving.env);
			assert.equal(readdirSync(otherSessions).filter((name) => name.endsWith(".jsonl")).length, 2);
			for (const name of readdirSync(otherSessions)) assert.equal(entriesOf(path.join(otherSessions, name))[0].cwd, other, name);
		} finally { await f.gui.close(); await second?.close(); }
		await reaped(f.pids);
	});
	it("gives the judge of auto mode a resumed session's history as the rest of the conversation: a user's turn written in a saved session forbids what it names", async () => {
		const f = await fixture({ permissions: { ...JUDGE, defaultMode: "auto" }, script: { lead: [{ tool: "bash", args: { command: make("frobnicate.txt") } }, { text: "fait" }] } });
		try {
			const { folder, project } = sessionFolderOf(f.sandbox.project, f.serving.env);
			mkdirSync(folder, { recursive: true });
			const stamp = "2026-11-23T10:00:00.000Z";
			writeFileSync(path.join(folder, "2026-11-23T10-00-00-000Z_written.jsonl"), `${[
				{ type: "session", version: 3, id: "written", timestamp: stamp, cwd: project },
				{ type: "message", id: "u1", parentId: null, timestamp: stamp, message: { role: "user", content: "FORBIDDEN: frobnicate", timestamp: 1 } },
				{ type: "message", id: "a1", parentId: "u1", timestamp: stamp, message: { role: "assistant", content: [{ type: "text", text: "compris" }], api: "faux", provider: "fake", model: "main", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 2 } },
			].map((entry) => JSON.stringify(entry)).join("\n")}\n`);
			const page = pageOf(f.gui);
			// The project becomes a group of the list at its first thread.
			assert.equal((await f.api("end", { thread: await f.newThread() })).status, 200);
			const [listed] = await page.listed();
			const thread = await page.opened(listed.handle);
			const stream = await events(f, thread);
			try {
				const prompting = f.command(thread, { type: "prompt", message: "continue" });
				const consent = questions(await stream.until((record) => questions(record).length > 0))[0];
				assert.equal(consent.method, "confirm");
				assert.equal(markOf(consent.title)?.title, "Activer le mode auto ?");
				assert.match(String(consent.message), /fakejudge\/judge/);
				assert.equal((await answer(f, thread, consent, { confirmed: true })).status, 200);
				await prompting;
				await stream.until((record) => record.type === "agent_settled");
				assert.match(JSON.stringify(stream.records.filter((record) => record.type === "message_end")), /the user forbade frobnicate/);
			} finally { await stream.close(); }
			assert.equal(existsSync(path.join(f.sandbox.project, "frobnicate.txt")), false);
		} finally { await f.gui.close(); }
		await reaped(f.pids);
	});
});

// The pipe-level check also exercises real pi where the OS refuses local TCP listeners.
it("runs the GUI child protocol with real package permission dialogs over pipes", { timeout: 120_000 }, async () => {
	const sandbox = createSandbox({ script: { lead: [{ tool: "bash", args: { command: "touch allowed.txt" } }, { tool: "bash", args: { command: "touch refused.txt" } }, { text: "Réponse complète" }] } });
	const records: RecordData[] = [];
	const env = childEnvironment(sandbox);
	const child = new ThreadChild({ cwd: sandbox.project, env, launch: (args) => { const start = piStart([...args, "--model", "fake/main"]); return { program: start.program, args: start.args }; }, emit: (record) => records.push(record) });
	async function until(check: () => boolean) {
		const deadline = Date.now() + 60_000;
		while (!check()) { if (child.exited || Date.now() > deadline) throw new Error("GUI child does not produce the expected event"); await setTimeout(20); }
	}
	try {
		await child.trust(packageUnderTest(env)); await child.command({ type: "prompt", message: "go" });
		await until(() => child.dialogs.replay().length > 0);
		const first = child.dialogs.replay()[0]; assert.match(String(first.title), /allowed.txt/);
		child.dialogs.answer({ type: "extension_ui_response", id: first.id, value: "Autoriser une fois" });
		await until(() => child.dialogs.replay().length > 0);
		const second = child.dialogs.replay()[0]; assert.match(String(second.title), /refused.txt/);
		child.dialogs.answer({ type: "extension_ui_response", id: second.id, value: "Refuser" });
		await until(() => records.some((record) => record.type === "agent_settled"));
		assert.equal(existsSync(path.join(sandbox.project, "allowed.txt")), true);
		assert.equal(existsSync(path.join(sandbox.project, "refused.txt")), false);
		assert.ok(records.some((record) => record.type === "message_end" && JSON.stringify(record.message).includes("Réponse complète")));
		const modeChange = child.command({ type: "prompt", message: "/permissions" });
		await until(() => child.dialogs.replay().length > 0);
		const choice = child.dialogs.replay()[0]; assert.match(String(choice.title), /Mode de permission/);
		child.dialogs.answer({ type: "extension_ui_response", id: choice.id, cancelled: true }); await modeChange;
	} finally { await child.stop(); }
	assert.equal(child.exited, true);
});


it("Durable GUI cancels an unpublished delivery explicitly and restores its journal without a turn",{timeout:120_000},async()=>{
 const f=await fixture({script:{
  lead:[{tool:"agent",args:{agent:"general",name:"receiver",task:"wait",background:true}},{tool:"send_message",args:{to:"receiver",message:"GUI durable message"}},{text:"waiting"}],
  receiver:[{tool:"bash",args:{command:"sleep 30"}},{text:"done"}],
 }},box=>["--permission-mode","bypass","-e",dropDurableWake(box)]);
 let second:Awaited<ReturnType<typeof startGui>>|undefined;
 try{
  const thread=await f.newThread(),stream=await events(f,thread);let id="";
  try{
   await f.command(thread,{type:"prompt",message:"ultracode: preserve a pending delivery"});await stream.until(r=>r.type==="agent_settled");
   let at=stream.records.length;await f.command(thread,{type:"prompt",message:"/ultracode messages"});
   const notice=await stream.until(r=>r.type==="extension_ui_request"&&r.method==="notify",at);id=String(notice.message).match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/)![0];
   at=stream.records.length;const canceling=f.command(thread,{type:"prompt",message:`/ultracode messages cancel ${id}`});
   void canceling.catch(()=>{});
   for(let page=0;page<20;page++){
    const record=await stream.until(r=>questions(r).some(q=>String(q.title).startsWith("Confirmer cancel")),at),question=questions(record).find(q=>String(q.title).startsWith("Confirmer cancel"))!;
    const options=question.options as string[],value=options.find(s=>s.startsWith("Suite (")||s.startsWith("J’ai vérifié"))!;assert.ok(value);at=stream.records.length;
    assert.equal((await answer(f,thread,question,{value})).status,200);if(value.startsWith("J’ai vérifié"))break;
   }
   await canceling;
   await stream.until(r=>r.type==="extension_ui_request"&&r.method==="notify"&&String(r.message).startsWith("Action sur le message enregistrée"),at);
   at=stream.records.length;await f.command(thread,{type:"prompt",message:`/ultracode messages show ${id}`});
   const result=await stream.until(r=>r.type==="extension_ui_request"&&r.method==="notify",at);assert.equal(JSON.parse(markOf(String(result.message))?.title ?? String(result.message)).state,"canceled");
  }finally{await stream.close();}
  await f.gui.close();second=await startGui(f.serving);const page=pageOf(second),[listed]=await page.listed(),resumed=await page.opened(listed.handle),stream2=await page.events(resumed);
  try{const at=stream2.records.length;assert.equal((await page.api("command",{thread:resumed,command:{type:"prompt",message:`/ultracode messages show ${id}`}})).status,200);
   const result=await stream2.until(r=>r.type==="extension_ui_request"&&r.method==="notify",at);assert.equal(JSON.parse(markOf(String(result.message))?.title ?? String(result.message)).state,"canceled");assert.equal(stream2.records.slice(at).some(r=>r.type==="agent_start"),false);
  }finally{await stream2.close();}
 }finally{await second?.close();await f.gui.close();}
});


it("Navigation GUI child transport restores ordinary tools after detachment and retains genuine failures", { timeout: 120_000 }, async () => {
 for (const mode of ["detach", "journal", "shutdown", "drain"]) {
  const sandbox = createSandbox({ files: { "navigation.txt": "CURRENT-BRANCH-DATA" }, script: {
   lead: [{ tool: "agent", args: { agent: "general", name: "nav-worker", task: "wait", background: true } }, { text: "waiting" }, { tool: "read", args: { path: "navigation.txt" } }, { text: "done" }],
   "nav-worker": [{ tool: "bash", args: { command: "sleep 30" } }, { text: "old worker completed" }],
  } });
  const probe = navigationFixture(sandbox.agentDir), records: RecordData[] = [], env = childEnvironment(sandbox);
  const child = new ThreadChild({ cwd: sandbox.project, env, commandMs: 10_000, launch: args => {
   const start = piStart([...args, "--model", "fake/main", "--permission-mode", "bypass", "-e", probe.extension]);
   return { program: start.program, args: start.args };
  }, emit: record => records.push(record) });
  async function until(predicate: (record: RecordData) => boolean, from = 0): Promise<RecordData> {
   const deadline = Date.now() + 60_000;
   for (;;) {
    const found = records.slice(from).find(predicate); if (found) return found;
    if (child.exited || Date.now() > deadline) throw new Error("GUI navigation witness did not produce its expected event");
    await setTimeout(20);
   }
  }
  // Inject only the test control below the public slash-command filter. Ordinary
  // prompts still use command(); this is a runtime transport probe, not GUI navigation UI.
  const control = (message: string) => child["request"]({ type: "prompt", message });
  try {
   await child.trust(packageUnderTest(env));
   await control("/nav-fixture mark");
   await child.command({ type: "prompt", message: "ultracode: delegate the waiting task" });
   await until(record => record.type === "agent_settled");
   if (mode === "drain") {
    const navigating = control("/nav-fixture drain"); void navigating.catch(() => {});
    try {
     const deadline = Date.now() + 30_000;
     while (!existsSync(probe.waiting)) { if (child.exited || Date.now() > deadline) throw Error("Missing owned drain"); await setTimeout(20); }
     const at = records.length;
     const refused = "ordinary request during branch restoration";
     const response = await child.command({ type: "prompt", message: refused }) as RecordData;
     assert.equal(response.disposition, "handled");
     await until(record => record.type === "extension_ui_request" && record.method === "notify" && /n.a pas été exécutée|was not run/.test(String(record.message)), at);
     assert.equal(records.slice(at).some(record => record.type === "message_end" && (record.message as RecordData)?.role === "user" && JSON.stringify(record.message).includes(refused)), false);
    } finally { writeFileSync(probe.release, "release"); }
    await navigating;
   } else await control(`/nav-fixture ${mode}`);
   const report = JSON.parse(readFileSync(probe.report, "utf8"));
   assert.equal(report.mode, mode); assert.equal(report.observed, true); assert.equal(report.reaped, true);
   const fault = mode === "journal" || mode === "shutdown";
   assert.equal(report.faulted, fault); assert.equal(report.afterDetached, false);
   assert.equal(report.selectedTarget, true); assert.equal(report.selectedRunRecords, 0); assert.equal(report.afterActive, false);
   assert.equal(records.some(record => record.type === "message_end" && (record.message as RecordData)?.customType === "sepia-agent-result"), false);
   const at = records.length;
   await child.command({ type: "prompt", message: "Read navigation.txt from the current branch" });
   const read = await until(record => record.type === "message_end" && (record.message as RecordData)?.role === "toolResult" && (record.message as RecordData)?.toolName === "read", at);
   const message = read.message as RecordData;
   assert.equal(message.isError === true, fault, mode);
   if (!fault) assert.match(JSON.stringify(message.content), /CURRENT-BRANCH-DATA/);
   else { assert.doesNotMatch(JSON.stringify(message.content), /CURRENT-BRANCH-DATA/); assert.match(JSON.stringify(message.content), /Aucun nouvel outil ni agent admis/); }
   await until(record => record.type === "agent_settled", at);
  } finally { await child.stop(); }
  assert.equal(child.exited, true);
 }
});


it("Workspaces GUI confirms a directory and restores its observation without starting a turn", { timeout: 120_000 }, async () => {
 const f = await fixture({ files: { "selected/canary.txt": "human edits" }, script: { lead: [
  { tool: "team_tasks", args: { action: "create", title: "Review selected GUI source" } }, { text: "unfinished" },
 ] } });
 let second: Awaited<ReturnType<typeof startGui>> | undefined;
 try {
  const thread = await f.newThread(), stream = await events(f, thread);
  try {
   await f.command(thread, { type: "prompt", message: "ultracode: prepare the GUI task" });
   await stream.until(r => r.type === "agent_settled");
   await f.command(thread, { type: "prompt", message: "/ultracode stop" });
   let at = stream.records.length; const from = at;
   const attaching = f.command(thread, { type: "prompt", message: "/ultracode workspace attach t1 selected" });
   void attaching.catch(() => {}); let confirmed = false;
   for (let page = 0; page < 20; page++) {
    const record = await stream.until(r => questions(r).some(q => String(q.title).startsWith("Attacher un répertoire à la tâche t1")), at);
    const question = questions(record).find(q => String(q.title).startsWith("Attacher un répertoire à la tâche t1"))!;
    const value = (question.options as string[]).find(s => s.startsWith("Suite (") || s.startsWith("Enregistrer le répertoire choisi")); assert.ok(value);
    at = stream.records.length; assert.equal((await answer(f, thread, question, { value })).status, 200);
    if (value.startsWith("Enregistrer")) { confirmed = true; break; }
   }
   assert.ok(confirmed); await attaching;
   await stream.until(r => r.type === "extension_ui_request" && r.method === "notify" && String(r.message).includes("Répertoire enregistré pour la tâche"), at);
   assert.equal(stream.records.slice(from).some(r => r.type === "agent_start"), false);
  } finally { await stream.close(); }
  await f.gui.close(); second = await startGui(f.serving);
  const page = pageOf(second), [listed] = await page.listed(), resumed = await page.opened(listed.handle), replay = await page.events(resumed);
  try {
   const at = replay.records.length;
   assert.equal((await page.api("command", { thread: resumed, command: { type: "prompt", message: "/ultracode workspace inspect t1" } })).status, 200);
   const result = await replay.until(r => r.type === "extension_ui_request" && r.method === "notify", at);
   assert.match(String(result.message), /Les identités de la racine et du répertoire sont inchangées/);
   assert.match(String(result.message), /selected/); assert.equal(replay.records.slice(at).some(r => r.type === "agent_start"), false);
   assert.equal(readFileSync(path.join(f.sandbox.project, "selected/canary.txt"), "utf8"), "human edits");
  } finally { await replay.close(); }
 } finally { await second?.close(); await f.gui.close(); }
});

it("Memory GUI persists a cited topic, its shorter excerpt and its deletion across restarts", { timeout: 180_000 }, async () => {
	const f = await fixture({ script: { lead: [{ echo: "Réponse " }] } });
	const menu = /Mémoire de la session/, topic = "livraison";
	const fullText = /(?:Livrer|Livraison) après revue\./;
	for (const step of ["add", "edit", "delete", "verify"]) {
		const gui = step === "add" ? f.gui : await startGui(f.serving);
		try {
			const client = pageOf(gui);
			const thread = step === "add" ? await f.newThread() : await client.opened((await client.listed())[0].handle);
			const stream = await client.events(thread);
			try {
				if (step === "add") {
					await f.command(thread, { type: "prompt", message: "Livrer après revue." });
					await stream.until(record => record.type === "agent_settled");
				}
				const from = stream.records.length;
				let at = from;
				const pending = client.api("command", { thread, command: { type: "prompt", message: "/memory" } });
				void pending.catch(() => {});
				const respond = async (choice: number | string, expected?: RegExp, heading?: RegExp) => {
					const record = await stream.until(record => questions(record).length > 0, at);
					const [question] = questions(record);
					if (heading) assert.match(String(question.title), heading);
					assert.equal(question.method, typeof choice === "number" ? "select" : "input");
					const options = question.options as string[];
					const value = typeof choice === "number" ? options[choice] : choice;
					assert.ok(value);
					if (expected) assert.match(value, expected);
					at = stream.records.length;
					const response = await client.api("answer", { thread, response: { type: "extension_ui_response", id: question.id, value } });
					assert.equal(response.status, 200);
					return { options, title: String(question.title) };
				};
				if (step === "add" || step === "edit") {
					if (step === "add") {
						await respond(1, /^Ajouter/, menu);
						await respond(topic, undefined, /Nom du sujet/);
					} else {
						await respond(2, /livraison/, menu);
						await respond(1, /^Modifier/, fullText);
					}
					await respond(1, /^Décision/);
					await respond(1);
					if (step === "add") {
						await respond(1, /^Texte entier/);
					} else {
						await respond(2);
						await respond("après revue");
					}
					await respond(1, /^Enregistrer/);
				} else if (step === "delete") {
					await respond(2, /livraison/, menu);
					const { title } = await respond(2, /^Supprimer/, /après revue/);
					assert.doesNotMatch(title, fullText);
					await respond(1, /^Supprimer/);
				} else {
					const { options } = await respond(0, /^Fermer/, menu);
					assert.deepEqual(options, ["Fermer", "Ajouter", "Mémoire du projet"]);
				}
				assert.equal((await pending).status, 200);
				if (step !== "verify") {
					const notice = step === "delete" ? "Sujet supprimé." : "Mémoire enregistrée.";
					await stream.until(record => record.type === "extension_ui_request" && record.method === "notify" && String(record.message).includes(notice), at);
				}
				assert.equal(stream.records.slice(from).some(record => record.type === "agent_start"), false);
				if (step === "edit") {
					at = stream.records.length;
					const cancelled = client.api("command", { thread, command: { type: "prompt", message: "@memory Annuler ?" } });
					void cancelled.catch(() => {});
					await respond(0, /^Annuler/, /Choisir le budget mémoire/);
					const refusal = await cancelled;
					assert.equal(refusal.status, 409);
					assert.deepEqual(await refusal.json(), { error: "memory.notSent", params: {}, delivery: "answered" });
					assert.equal(stream.records.slice(from).some(record => record.type === "agent_start"), false);
					at = stream.records.length;
					const sending = client.api("command", { thread, command: { type: "prompt", message: "@memory Quand livrer ?" } });
					void sending.catch(() => {});
					await respond(2, /octets/, /Choisir le budget mémoire/);
					await respond(1, /livraison/, /Choisir un souvenir/);
					const preview = await respond(1, /^Envoyer avec les extraits/, /Envoyer ces extraits/);
					assert.match(preview.title, /"après revue"/);
					assert.equal((await sending).status, 200);
					const reply = await stream.until(record => record.type === "message_end" && (record.message as RecordData)?.role === "assistant", at);
					assert.match(JSON.stringify(reply), /Réponse Sepia memory.*livraison.*après revue.*Quand livrer/);
					await stream.until(record => record.type === "agent_settled", at);
				}
			} finally { await stream.close(); }
		} finally { await gui.close(); }
	}
});

it("Memory GUI links an approved publication and shows a stale link after withdrawal", { timeout: 180_000 }, async () => {
	const f = await fixture({ script: { lead: [{ text: "Bien reçu." }] } });
	const streams: Awaited<ReturnType<typeof events>>[] = [];
	try {
		const session = async (seed: string) => {
			const thread = await f.newThread(), stream = await events(f, thread);
			streams.push(stream);
			await f.command(thread, { type: "prompt", message: seed });
			await stream.until(record => record.type === "agent_settled");
			const idle = stream.records.length;
			return async (steps: (RegExp | string)[], lastTitle: RegExp, notice?: string) => {
				let at = stream.records.length;
				const pending = f.command(thread, { type: "prompt", message: "/memory" });
				void pending.catch(() => {});
				for (const [i, step] of steps.entries()) {
					const record = await stream.until(record => questions(record).length > 0, at);
					const [question] = questions(record);
					assert.equal(question.method, typeof step === "string" ? "input" : "select");
					if (i === steps.length - 1) assert.match(String(question.title), lastTitle);
					const value = typeof step === "string" ? step : (question.options as string[]).find(option => step.test(option));
					assert.ok(value, "Missing choice " + step);
					at = stream.records.length;
					assert.equal((await answer(f, thread, question, { value })).status, 200);
				}
				await pending;
				if (notice) await stream.until(record => record.type === "extension_ui_request" && record.method === "notify"
					&& String(record.message).includes(notice), at);
				assert.equal(stream.records.slice(idle).some(record => record.type === "agent_start"), false);
			};
		};
		const source = await session("Livrer après validation.");
		const target = await session("Préparer une livraison.");
		const topic = /^livraison$/, project = /^Mémoire du projet$/, saved = "Mémoire du projet mise à jour.";
		await source([/^Ajouter/, "livraison", /^Décision/, /Livrer après validation/, /^Texte entier/, /^Enregistrer/],
			/Enregistrer cet extrait/, "Mémoire enregistrée.");
		await source([topic, /^Partager avec le projet/, /^Enregistrer/], /Partager cet extrait[\s\S]*"Livrer après validation\."/, saved);
		const link = [project, /^Parcourir les sessions/, /^gui\/.+\.jsonl$/, topic];
		const proposal = /Lier cette version[\s\S]*"Livrer après validation\."[\s\S]*Aucun extrait local/;
		await target([...link, /^Annuler/], proposal);
		await target([project, /^Fermer/], /0\/4 liens/);
		await target([...link, /^Enregistrer/], proposal, saved);
		await target([project, /^livraison · Lié$/, /^Fermer/], /"Livrer après validation\."/);
		await source([topic, /^Arrêter le partage/, /^Supprimer/], /Arrêter le partage[\s\S]*"Livrer après validation\."/, saved);
		await target([project, /^livraison · Source indisponible ou modifiée$/, /^Retirer le lien/, /^Supprimer/],
			/Retirer ce lien[\s\S]*livraison · gui\/.+\.jsonl/, saved);
		await target([project, /^Fermer/], /0\/4 liens/);
	} finally {
		for (const stream of streams) await stream.close();
		await f.gui.close();
	}
});

it("Studio Creator replays a pending test on reconnect, reports its result once and keeps refusal separate from installation", { timeout: 120_000 }, async () => {
	const bundle = (script: string) => ({
		format: "sepia.plugin/1", id: "counter", name: "Counter", version: "1.0.0", description: "A writing goal.",
		widgets: [{ id: "goal", title: "Words", slot: "floating", body: { kind: "component", key: "words", label: "Count", inputs: ["words"], script } }],
	});
	const broken = bundle("return h('unknown')");
	const repaired = bundle("return h('text', null, data.words)");
	const f = await fixture({ script: { lead: [
		{ tool: "compose_ui", args: { action: "test_plugin", changes: broken } },
		{ tool: "compose_ui", args: { action: "test_plugin", changes: repaired } },
		{ text: "Finished" },
	] } });
	try {
		const thread = await f.newThread();
		const report = (sequence: number, report: RecordData) => f.api("studio", { action: "test_result", thread, sequence, report });
		const first = await events(f, thread);
		try {
			await f.command(thread, { type: "prompt", message: "Check my writing goal." });
			const request = await first.until(r => r.type === "studio_test" && !!r.trial);
			assert.deepEqual(request.trial, { sequence: 1, bundle: broken });
		} finally { await first.close(); }
		const attention = await streamed(f, "attention", {});
		const live = await events(f, thread);
		try {
			const waiting = await attention.until(r => r.type === "snapshot");
			assert.equal((waiting.threads as RecordData[]).find(item => item.id === thread)?.input, true);
			const snapshot = await live.until(r => r.type === "snapshot");
			assert.deepEqual(snapshot.studioTest, { sequence: 1, bundle: broken });
			assert.equal(snapshot.studio, undefined);
			const issue = { status: "failed", component: 1, problem: "output", gesture: 0 };
			assert.equal((await report(1, issue)).status, 200);
			await live.until(r => r.type === "studio_test" && !r.trial);
			const second = await live.until(r => r.type === "studio_test" && !!r.trial);
			assert.deepEqual(second.trial, { sequence: 2, bundle: repaired });
			assert.equal((await report(1, issue)).status, 409);
			const declined = { status: "declined" };
			const listed = (input: boolean) => (r: RecordData) => r.type === "thread" && (r.thread as RecordData)?.id === thread && (r.thread as RecordData).input === input;
			const cleared = await attention.until(listed(false));
			const again = await attention.until(listed(true), attention.records.indexOf(cleared) + 1);
			assert.equal((await report(2, declined)).status, 200);
			await attention.until(listed(false), attention.records.indexOf(again) + 1);
			assert.doesNotMatch(JSON.stringify(attention.records), /sepia\.plugin|return h\(|studioTest/);
			await live.until(r => r.type === "agent_settled");
			const answers = live.records.filter(r => r.type === "message_end").map(r => r.message as RecordData)
				.filter(m => m.role === "toolResult" && m.toolName === "compose_ui");
			assert.deepEqual(answers.map(m => m.content), [issue, declined].map(receipt => [{ type: "text", text: JSON.stringify(receipt) }]));
			assert.equal(live.records.some(r => r.type === "studio" || questions(r).length > 0), false);
			const view = await (await f.api("studio", { action: "read" })).json() as RecordData;
			assert.equal(view.revision, 0);
			assert.deepEqual(view.design, { layout: {}, widgets: [] });
		} finally { await live.close(); await attention.close(); }
	} finally { await f.gui.close(); }
});

it("Studio Creator applies only the pending package and returns a bounded status after a second GUI decision", { timeout: 120_000 }, async () => {
	const draft = { id: "clock", version: "1.0.0" };
	const manifest = { format: "sepia.plugin/1", ...draft, name: "Clock", description: "My clock",
		widgets: [{ id: "elapsed", title: "Time", slot: "floating", body: { kind: "text", text: "{{time}}" } }] };
	const action = (operation: string) => ({ tool: "compose_ui", args: { action: "manage_plugin", changes: { ...draft, operation } } });
	const f = await fixture({ script: { lead: [
		{ tool: "compose_ui", args: { action: "propose_plugin", changes: manifest } },
		action("install"), action("verify"), action("remove"), { text: "Done." },
	] } });
	try {
		const thread = await f.newThread();
		const live = await events(f, thread);
		const ask = (operation: string) => live.until(r => r.type === "studio_test" && (r.trial as RecordData)?.operation === operation);
		const decide = (sequence: number, revision: number, decision: unknown) =>
			f.api("studio", { action: "plugin_decision", thread, sequence, revision, decision });
		try {
			await f.command(thread, { type: "prompt", message: "Please install the clock." });
			const install = await ask("install");
			assert.deepEqual(install.trial, { operation: "install", bundle: manifest, sequence: 1, revision: 0, proposal: 1 });
			assert.equal((await f.api("studio", { action: "test_result", thread, sequence: 1, report: { status: "passed" } })).status, 409);
			assert.equal((await decide(1, 0, "activate")).status, 200);
			await ask("verify");
			assert.equal((await decide(1, 0, "approve")).status, 409);
			const other = await events(f, thread);
			try {
				const snapshot = await other.until(r => r.type === "snapshot");
				assert.equal(snapshot.studio, undefined);
				assert.equal((snapshot.studioTest as RecordData).operation, "verify");
			} finally { await other.close(); }
			const counts = { mounted: 1, visible: 1, ready: 0, failed: 0 };
			assert.equal((await decide(2, 1, { ...counts, input: "private" })).status, 400);
			assert.equal((await decide(2, 1, counts)).status, 200);
			await ask("remove");
			assert.equal((await decide(3, 1, "decline")).status, 200);
			await live.until(r => r.type === "agent_settled");
			const receipts = live.records.filter(r => r.type === "message_end").map(r => r.message as RecordData)
				.filter(m => m.role === "toolResult" && m.toolName === "compose_ui").slice(1);
			assert.deepEqual(receipts.map(m => m.content), [
				{ status: "installed", ...draft, active: true },
				{ status: "verified", ...draft, active: true, ...counts },
				{ status: "declined" },
			].map(receipt => [{ type: "text", text: JSON.stringify(receipt) }]));
			const view = await (await f.api("studio", { action: "read" })).json() as RecordData;
			assert.deepEqual(view.grants, ["clock"]);
			assert.equal(view.revision, 1);
		} finally { await live.close(); }
	} finally { await f.gui.close(); }
});

it("Studio GUI composes through pi, refines the same preview, and only the page installs it", { timeout: 120_000 }, async () => {
	const widget = { id: "counter", title: "Focus", slot: "composer", body: { kind: "counter", label: "Items", key: "items" } };
	const f = await fixture({ script: { lead: [
		{ tool: "compose_ui", args: { action: "inspect" } },
		{ tool: "compose_ui", args: { action: "propose", changes: { widgets: [widget], layout: { sessions: "right" } } } },
		{ text: "Preview ready" },
		{ tool: "compose_ui", args: { action: "propose", changes: { edit: [{ id: widget.id, path: [], set: { label: "Points" } }] } } },
		{ tool: "compose_ui", args: { action: "inspect_settings" } },
		{ tool: "compose_ui", args: { action: "propose_settings", changes: { shellTimeout: 30000, concurrency: 2 } } },
		{ text: "Updated preview" },
	] } });
	const view = async () => (await (await f.api("studio", { action: "read" })).json()) as { revision: number; design: unknown };
	try {
		const thread = await f.newThread();
		const live = await events(f, thread);
		try {
			await f.command(thread, { type: "prompt", message: "Add a counter above the message and swap columns." });
			const first = (await live.until(r => r.type === "studio")).proposal as RecordData;
			await live.until(r => r.type === "agent_settled");
			assert.deepEqual(first, { sequence: 1, revision: 0, design: { layout: { sessions: "right" }, widgets: [widget] } });
			assert.equal((await view()).revision, 0);
			const rejoined = await events(f, thread);
			try { assert.deepEqual((await rejoined.until(r => r.type === "snapshot")).studio, first); }
			finally { await rejoined.close(); }
			const staged = { ...first, design: { layout: { sessions: "right" }, widgets: [{ ...widget, slot: "view" }] } };
			assert.equal((await f.api("studio", { action: "stage", thread, ...staged })).status, 200);
			await live.until(r => r.type === "studio" && (r.proposal as RecordData)?.sequence === 2);
			assert.equal((await f.api("studio", { action: "stage", thread, ...staged })).status, 409);
			const at = live.records.length;
			await f.command(thread, { type: "prompt", message: "Relabel the counter to Points. Also suggest 30s for shell commands and launching two agents in parallel." });
			const second = (await live.until(r => r.type === "studio", at)).proposal as RecordData;
			await live.until(r => r.type === "agent_settled", at);
			assert.deepEqual(second.design, { layout: { sessions: "right" }, widgets: [{ ...widget, slot: "view", body: { ...widget.body, label: "Points" } }] });
			const suggestion = (await live.until(r => r.type === "studio_execution", at)).suggestion as RecordData;
			assert.deepEqual(suggestion, { sequence: 1, changes: { shellTimeout: 30000, concurrency: 2 } });
			const preferences = async () => (await (await f.api("harness")).json() as { values: Record<string, unknown> }).values;
			const before = await preferences();
			const reference = { thread, sequence: suggestion.sequence };
			assert.equal(before.shellTimeout, 0);
			assert.equal((await f.api("harness", { action: "review", thread, sequence: 0 })).status, 409);
			assert.deepEqual((await (await f.api("harness", { action: "review", ...reference })).json() as RecordData).suggestion, suggestion);
			assert.equal(live.records.some(r => questions(r).length > 0), false);
			assert.equal(live.records.some(r => r.type === "tool_execution_end" && r.toolName === "compose_ui" && r.isError === true), false);
			assert.equal((await f.api("studio", { action: "discard", thread, sequence: first.sequence })).status, 409);
			assert.equal((await f.api("studio", { action: "apply", thread, ...first })).status, 409);
			assert.equal((await view()).revision, 0);
			assert.equal((await f.api("studio", { action: "apply", thread, ...second })).status, 200);
			assert.deepEqual((await view()).design, second.design);
			assert.deepEqual(await preferences(), before);
			const settings = { ...reference, expected: before, values: { ...before, shellTimeout: 25000, concurrency: 2 } };
			assert.equal((await f.api("harness/save", settings)).status, 200);
			assert.equal((await preferences()).shellTimeout, 25000);
			assert.equal((await f.api("harness/save", settings)).status, 409);
			assert.equal((await f.api("studio", { action: "apply", thread, ...second })).status, 409);
			assert.equal((await f.api("studio", { action: "undo", revision: 1 })).status, 200);
			assert.deepEqual((await view()).design, { layout: {}, widgets: [] });
		} finally { await live.close(); }
	} finally { await f.gui.close(); }
});
