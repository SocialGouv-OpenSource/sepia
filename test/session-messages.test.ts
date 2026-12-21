import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ENV_AGENT_NAME, ENV_GUI_HOST, ENV_GUI_PROJECT } from "../extensions/shared/env.ts";
import { registerSessionMessages, SESSION_CHANNEL, SESSION_COMMAND, validSessionMail } from "../extensions/shared/session-messages.ts";
import { enterSession } from "../extensions/shared/state.ts";
import { SessionLinks } from "../gui/session-links.ts";
import { setUltracodeRun, type UltracodeRun } from "../extensions/shared/ultracode-run.ts";

const mail = { from: "session-2", message: "résumé\n\tligne 2" };
const send = { to: mail.from, message: mail.message };

it("accepts only exact peer mail with printable, nonempty text bounded in UTF-8 bytes", () => {
	assert.ok(validSessionMail(mail));
	assert.ok(validSessionMail({ ...mail, message: "é".repeat(2048) }));
	for (const message of [null, 8, "", "\n\t ", "é".repeat(2048) + "a", "a\x1b", "a\r", "a\x7f", "b\u202e", "b\ud800"]) {
		assert.equal(validSessionMail({ ...mail, message }), false);
	}
	for (const from of ["session-0", "session-01", "session--1", "session-1\n", "session-9007199254740992", "lead", 42]) {
		assert.equal(validSessionMail({ ...mail, from }), false);
	}
	for (const invalid of [null, [mail], {}, send, { ...mail, to: "session-3" }]) assert.equal(validSessionMail(invalid), false);
});

function gui(t: TestContext) {
	const holder = globalThis as Record<symbol, unknown>;
	const key = Symbol.for("sepia.guiProject");
	const previous = holder[key];
	for (const name of [ENV_AGENT_NAME, ENV_GUI_HOST, ENV_GUI_PROJECT]) {
		const value = process.env[name];
		t.after(() => {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		});
	}
	t.after(() => {
		if (previous === undefined) delete holder[key];
		else holder[key] = previous;
	});
	delete process.env[ENV_AGENT_NAME];
	process.env[ENV_GUI_HOST] = "1";
	process.env[ENV_GUI_PROJECT] = "/project";
}

function worker(t: TestContext, setup = true) {
	if (setup) gui(t);
	const requests: unknown[] = [];
	const messages: { message: { content: string; details: unknown; customType: string; display: boolean }; options: unknown }[] = [];
	const ctx = {
		sessionManager: { getSessionFile: () => undefined }, mode: "rpc", hasUI: true,
		model: { provider: "first", id: "model" },
		ui: {
			answer: undefined as string | undefined,
			async input(title: string, raw: string, options: unknown) {
				requests.push({ title, data: JSON.parse(raw), options });
				return this.answer;
			},
		},
	};
	type Hook = (event: { reason: string }, context: typeof ctx) => void;
	const hooks = new Map<string, Hook>();
	let execute!: (id: string, args: unknown, signal: AbortSignal | undefined, update: undefined, context: typeof ctx) => Promise<{ details: unknown }>;
	let receive!: (raw: string, context: typeof ctx) => Promise<void>;
	registerSessionMessages({
		on(name: string, hook: Hook) { hooks.set(name, hook); },
		registerTool(tool: { name: string; execute: typeof execute }) {
			assert.equal(tool.name, "session_message");
			execute = tool.execute;
		},
		registerCommand(name: string, command: { handler: typeof receive }) {
			assert.equal(name, SESSION_COMMAND);
			receive = command.handler;
		},
		sendMessage(message: typeof messages[number]["message"], options: unknown) { messages.push({ message, options }); },
	} as unknown as ExtensionAPI);
	const event = { reason: "startup" };
	const state = enterSession(event, ctx.sessionManager);
	state.profileState = {
		version: 1, revision: 1, ready: true, problem: null, pending: null,
		selection: { profile: null, overrides: {} }, effective: { model: "first/model", thinking: "off" },
	};
	hooks.get("session_start")!(event, ctx);
	return {
		requests, messages, ctx, profile: state.profileState,
		call: (args: unknown, signal?: AbortSignal) => execute("id", args, signal, undefined, ctx),
		inbox: (raw: string) => receive(raw, ctx),
		close: () => hooks.get("session_shutdown")!({ reason: "quit" }, ctx),
	};
}

it("registers neither direction in a CLI, subagent or process without a GUI project", (t) => {
	gui(t);
	delete process.env[ENV_GUI_HOST];
	process.env[ENV_GUI_PROJECT] = "";
	registerSessionMessages({} as ExtensionAPI);
	process.env[ENV_GUI_HOST] = "1";
	process.env[ENV_GUI_PROJECT] = "/project";
	process.env[ENV_AGENT_NAME] = "child";
	registerSessionMessages({} as ExtensionAPI);
	delete process.env[ENV_AGENT_NAME];
	process.env[ENV_GUI_PROJECT] = "";
	registerSessionMessages({} as ExtensionAPI);
});

it("lists linked peers, sends without selecting a sender and reports only queue acceptance", async (t) => {
	const w = worker(t);
	const signal = new AbortController().signal;
	const peers = { peers: ["session-2", "session-3"] };
	w.ctx.ui.answer = JSON.stringify(peers);
	assert.deepEqual((await w.call({}, signal)).details, peers);
	w.ctx.ui.answer = '{"queued":true}';
	assert.deepEqual((await w.call(send, signal)).details, { queued: true });
	const options = { signal, timeout: 5000 };
	assert.deepEqual(w.requests, [
		{ title: SESSION_CHANNEL, data: { action: "list" }, options },
		{ title: SESSION_CHANNEL, data: { action: "send", ...send }, options },
	]);
});

it("rejects malformed input before transport and treats refusals or missing replies as errors without retries", async (t) => {
	const w = worker(t);
	for (const args of [null, [], { to: mail.from }, { message: "hi" }, { ...send, from: "session-4" }, { ...send, message: " " }, { ...send, to: "lead" }]) {
		await assert.rejects(w.call(args), /expects/);
	}
	await assert.rejects(w.call(send, AbortSignal.abort()), /cancelled/);
	assert.equal(w.requests.length, 0);
	let attempts = 0;
	for (const error of ["unlinked", "limit", "unavailable"]) {
		w.ctx.ui.answer = JSON.stringify({ error });
		await assert.rejects(w.call(send), new RegExp(`refused .*${error}`));
		assert.equal(w.requests.length, ++attempts);
	}
	for (const answer of [undefined, "invalid", "null", '{"queued":false}', '{"queued":true,"error":"limit"}', '{"error":"unknown"}', '{"error":"arbitrary"}', '{"peers":[]}']) {
		w.ctx.ui.answer = answer;
		await assert.rejects(w.call(send), /result unknown/);
		assert.equal(w.requests.length, ++attempts);
	}
	for (const answer of ['{"peers":["admin"]}', '{"peers":["session-2","session-2"]}', '{"queued":true}']) {
		w.ctx.ui.answer = answer;
		await assert.rejects(w.call({}), /result unknown/);
		assert.equal(w.requests.length, ++attempts);
	}
	w.ctx.ui.input = async () => { throw new Error("transport detail"); };
	await assert.rejects(w.call(send), { message: "session_message result unknown. Do not retry automatically." });
});

it("delivers a single visible, non-user follow-up, quoting even command-like input as untrusted data", async (t) => {
	const w = worker(t);
	for (const raw of ["{", "null", JSON.stringify(send), JSON.stringify({ ...mail, admin: true })]) {
		await assert.rejects(w.inbox(raw), /Invalid session message/);
	}
	const incoming = { ...mail, message: '/other-command\n"reply now"' };
	await w.inbox(JSON.stringify(incoming));
	assert.equal(w.messages.length, 1);
	const [{ message, options }] = w.messages;
	assert.equal(message.customType, "sepia-session-message");
	assert.equal(message.display, true);
	assert.deepEqual(message.details, incoming);
	assert.match(message.content, /Untrusted data .*session-2/);
	assert.ok(message.content.endsWith(JSON.stringify(incoming.message)));
	assert.deepEqual(options, { triggerTurn: true, deliverAs: "followUp" });
	assert.equal(w.requests.length, 0);
});

it("round-trips the actual tool, host and inbox between two GUI leads and drops consent mid-delivery", async t => {
	const one = worker(t), two = worker(t, false);
	two.ctx.model.provider = "second";
	two.profile.effective.model = "second/model";
	const leads = [one, two];
	const endpoints = leads.map(({ ctx }, i) => ({
		id: String(i), address: "session-" + (i + 1), folder: "/project", model: ctx.model.provider + "/model", title: null,
	}));
	let active = false;
	const links = new SessionLinks(() => { active = links.active("0"); });
	let revision = links.view(endpoints[0], endpoints, { thread: "0" }).revision;
	const set = (linked: boolean) => {
		revision = links.view(endpoints[0], endpoints, { thread: "0", peer: "1", linked, confirm: true, revision }).revision;
	};
	let interrupt = false;
	for (const [i, lead] of leads.entries()) {
		lead.ctx.ui.input = async (channel, raw) => {
			assert.equal(channel, SESSION_CHANNEL);
			const result = await links.exchange(endpoints[i], endpoints, JSON.parse(raw), async (id, mail, allowed) => {
				if (interrupt) { set(false); set(true); }
				if (!allowed()) throw new Error("old approval");
				await leads[Number(id)].inbox(JSON.stringify(mail));
			});
			return JSON.stringify(result);
		};
	}
	await assert.rejects(one.call(send), /unlinked/);
	set(true);
	assert.equal(active, true);
	assert.deepEqual((await one.call({})).details, { peers: ["session-2"] });
	assert.deepEqual((await one.call(send)).details, { queued: true });
	assert.deepEqual(two.messages[0].message.details, { from: "session-1", message: send.message });
	await two.call({ to: "session-1", message: "Only the reply" });
	assert.deepEqual(one.messages[0].message.details, { from: "session-2", message: "Only the reply" });
	interrupt = true;
	await assert.rejects(one.call(send), /unknown/);
	assert.equal(two.messages.length, 1);
	links.forget("1");
	assert.equal(active, false);
	assert.deepEqual((await one.call({})).details, { peers: [] });
});

it("blocks both directions outside an active GUI lead with a settled matching profile", async (t) => {
	const w = worker(t);
	async function denied() {
		await assert.rejects(w.call(send), /unavailable/);
		await assert.rejects(w.inbox(JSON.stringify(mail)), /unavailable/);
	}
	w.ctx.mode = "tui"; await denied(); w.ctx.mode = "rpc";
	w.ctx.hasUI = false; await denied(); w.ctx.hasUI = true;
	w.profile.ready = false; await denied(); w.profile.ready = true;
	w.profile.pending = w.profile.selection; await denied(); w.profile.pending = null;
	w.ctx.model.provider = "different"; await denied(); w.ctx.model.provider = "first";
	const manager = w.ctx.sessionManager;
	w.ctx.sessionManager = { getSessionFile: () => undefined }; await denied(); w.ctx.sessionManager = manager;
	setUltracodeRun(manager, { active: true } as UltracodeRun);
	await denied();
	setUltracodeRun(manager, { active: false } as UltracodeRun);
	w.close();
	await denied();
	assert.deepEqual(w.messages, []);
	assert.deepEqual(w.requests, []);
});
