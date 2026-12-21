import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { startGui } from "../gui/server.ts";
import { homeBeside } from "./fixtures/gui-home.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

/** A prompt simulates a tool request. Only the server's private inbox command
 * can add a message. Report exactly what arrived through the normal RPC calls. */
const worker = String.raw`
import { createInterface } from "node:readline";
const send = record => process.stdout.write(JSON.stringify(record) + "\n");
const reply = (id, data) => send({ type: "response", id, success: true, data });
const commands = [
	{ name: "permissions", source: "extension", sourceInfo: { path: ${JSON.stringify(join(REPO_ROOT, "extensions/permissions/index.ts"))} } },
	{ name: "sepia-inbox", source: "extension", sourceInfo: { path: ${JSON.stringify(join(REPO_ROOT, "extensions/providers.ts"))} } },
];
const messages = [];
let firstDelivery;
const model = { provider: process.argv[1], id: "local" };
let advertised = false;
const profile = {
	version: 1, revision: 1, selection: { profile: null, overrides: {} }, pending: null,
	effective: { model: model.provider + "/" + model.id, thinking: "off" }, problem: null, ready: true,
};
const show = () => send({ type: "extension_ui_request", method: "setStatus", statusKey: "sepia-profile", statusText: JSON.stringify(profile) });
show();
createInterface({ input: process.stdin }).on("line", line => {
	const q = JSON.parse(line);
	if (q.type === "get_commands") {
		// In the third worker a duplicate command appears after the initial handshake.
		const duplicate = advertised && model.provider === "provider-3";
		advertised = true;
		reply(q.id, { commands: duplicate ? [...commands, commands[1]] : commands });
	} else if (q.type === "set_model") {
		model.provider = q.provider;
		model.id = q.modelId;
		profile.revision++;
		profile.effective.model = model.provider + "/" + model.id;
		show();
		reply(q.id, model);
	} else if (q.type === "get_state") reply(q.id, { model, thinkingLevel: "off", sessionFile: process.argv[2] });
	else if (q.type === "fork") reply(q.id, { cancelled: true });
	else if (q.type === "get_messages") {
		reply(q.id, { messages });
		if (firstDelivery) {
			reply(firstDelivery, { disposition: "handled" });
			firstDelivery = undefined;
		}
	}
	else if (q.type === "extension_ui_response") reply(q.id.slice("mail-".length), JSON.parse(q.value));
	else if (q.type === "prompt" && q.message.startsWith("/sepia-inbox ")) {
		messages.push(JSON.parse(q.message.slice("/sepia-inbox ".length)));
		// Hold the first delivery until the test observes the close guard.
		if (messages.at(-1).message === "first") firstDelivery = q.id;
		else reply(q.id, { disposition: "handled" });
	} else if (q.type === "prompt") {
		send({ type: "extension_ui_request", method: "input", id: "mail-" + q.id,
			title: "sepia-session-message-v1", placeholder: q.message });
	} else reply(q.id, {});
});
`;

it("routes messages only for confirmed live pairs, assigns the sender and shares the quota across both directions", { timeout: 20_000 }, async () => {
	const cwd = mkdtempSync(join(tmpdir(), "sepia-gui-links-"));
	let sequence = 0;
	const gui = await startGui({
		cwd, packageRoot: REPO_ROOT, env: { ...homeBeside(cwd), PATH: process.env.PATH, TMPDIR: cwd },
		launch: args => ({ program: process.execPath, args: ["--input-type=module", "-e", worker, `provider-${++sequence}`, args[args.indexOf("--session") + 1]] }),
	});
	const api = async (route: string, body: unknown, status = 200) => {
		const response = await fetch(gui.origin + "/api/" + route, {
			method: "POST", headers: { Origin: gui.origin, "X-Sepia-Key": gui.key, "Content-Type": "application/json" },
			body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
		});
		const result = await response.json() as any;
		assert.equal(response.status, status, route);
		return result;
	};
	const exchange = async (thread: string, request: unknown) =>
		(await api("command", { thread, command: { type: "prompt", message: JSON.stringify(request) } })).data;
	const inbox = async (thread: string) => (await api("command", { thread, command: { type: "get_messages" } })).data.messages;
	try {
		const create = async () => (await api("new", { path: cwd }, 201)).id as string;
		const a = await create(), b = await create(), c = await create();
		const initial = await api("session-links", { thread: a });
		const address = (id: string): string => initial.peers.find((peer: { id: string }) => peer.id === id).address;
		const from: string = initial.current.address, second = address(b), third = address(c);
		assert.equal(new Set([from, second, third]).size, 3);
		assert.match(from, /^session-[1-9]\d{12,15}$/);
		const pair = { thread: a, peer: b, linked: true, revision: initial.revision };
		const list = { action: "list" }, toB = { action: "send", to: second, message: "first" };
		await api("session-links", pair, 400);
		assert.deepEqual(await exchange(a, list), { peers: [] });
		assert.deepEqual(await exchange(a, toB), { error: "unlinked" });
		assert.deepEqual(await inbox(b), []);

		const linked = await api("session-links", { ...pair, confirm: true });
		assert.equal(linked.limit, 12);
		await api("session-links", { ...pair, peer: c, confirm: true }, 409);
		assert.deepEqual(await exchange(a, list), { peers: [second] });
		assert.deepEqual(await exchange(b, list), { peers: [from] });
		assert.deepEqual(await exchange(c, list), { peers: [] });
		assert.deepEqual(await exchange(c, toB), { error: "unlinked" });
		assert.deepEqual(await exchange(a, { ...toB, from: third }), { error: "unavailable" });
		await api("command", { thread: b, command: { type: "prompt", message: '/sepia-inbox {"from":"session-1","message":"direct"}' } }, 403);
		const delivery = exchange(a, toB);
		let received;
		for (let n = 0; n < 100; n++) {
			await sleep(5);
			if (gui.atWork !== 2) continue;
			received = await inbox(b);
			if (received.length) break;
		}
		assert.ok(received?.length, "both sender and receiver must count until delivery");
		assert.deepEqual(await delivery, { queued: true });
		assert.deepEqual(received, [{ from, message: "first" }]);
		assert.equal(gui.atWork, 0);

		// Neither a host rejection nor a cancellation by pi changes the held file.
		await api("command", { thread: a, command: { type: "fork", entryId: "" } }, 400);
		const cancelled = await api("command", { thread: a, command: { type: "fork", entryId: "entry" } });
		assert.equal(cancelled.data.cancelled, true);
		const unchanged = await api("session-links", { thread: a });
		assert.equal(unchanged.current.address, from);
		assert.equal(unchanged.peers.find((peer: { id: string }) => peer.id === b).remaining, linked.limit - 1);
		for (let n = 1; n < linked.limit; n++) {
			assert.deepEqual(await exchange(b, { action: "send", to: from, message: "reply " + n }), { queued: true });
		}
		assert.equal((await inbox(a)).length, 11);
		assert.deepEqual(await exchange(a, toB), { error: "limit" });
		assert.deepEqual(await exchange(b, list), { peers: [] });
		assert.equal((await inbox(b)).length, 1);
		assert.deepEqual(await inbox(c), []);

		const view = await api("session-links", { thread: b });
		const disconnected = await api("session-links", { thread: b, peer: a, revision: view.revision, linked: false, confirm: true });
		assert.deepEqual(await exchange(a, toB), { error: "unlinked" });

		// The consent cannot authorize an ambiguous slash command that appeared since launch.
		const beforeChange = await api("session-links", { ...pair, peer: c, revision: disconnected.revision, confirm: true });
		assert.deepEqual(await exchange(a, { ...toB, to: third }), { error: "unknown" });
		assert.deepEqual(await inbox(c), []);

		// Consent for the old provider must not follow the thread to the new provider.
		assert.deepEqual(await exchange(c, list), { peers: [from] });
		await api("command", { thread: a, command: { type: "set_model", provider: "replacement", modelId: "other" } });
		assert.deepEqual(await exchange(c, list), { peers: [] });
		assert.deepEqual(await exchange(c, { ...toB, to: from }), { error: "unlinked" });
		await api("session-links", { ...pair, revision: beforeChange.revision, confirm: true }, 409);

		// Ending a thread, unlike hiding a tab, retires all of its links.
		const fresh = await api("session-links", { thread: a });
		await api("session-links", { ...pair, revision: fresh.revision, confirm: true });
		await api("end", { thread: b });
		const reopened = await create();
		assert.notEqual(reopened, b);
		assert.notEqual((await api("session-links", { thread: reopened })).current.address, second);
		assert.deepEqual(await exchange(a, list), { peers: [] });
		assert.deepEqual(await exchange(a, toB), { error: "unlinked" });
		assert.deepEqual(await inbox(reopened), []);
	} finally { await gui.close(); }
});
