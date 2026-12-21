import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { ThreadChild } from "../gui/child.ts";
import { GuiError } from "../gui/protocol.ts";
import { withTimeout } from "./fixtures/with-timeout.ts";
import { REPO_ROOT } from "./pi-under-test.ts";

const commands = [
	{ name: "permissions", source: "extension", sourceInfo: { path: join(REPO_ROOT, "extensions/permissions/index.ts") } },
	...["sepia-inbox", "sepia-models"].map(name => ({ name, source: "extension", sourceInfo: { path: join(REPO_ROOT, "extensions/providers.ts") } })),
];

// Hold exactly one RPC response until the test releases it with a read-only request.
// The worker reports every operation it sees, including any erroneously forwarded one.
const worker = String.raw`
import { createInterface } from "node:readline";
const send = record => process.stdout.write(JSON.stringify(record) + "\n");
const commands = ${JSON.stringify(commands)};
let trusted = false, release, pause = process.argv[1];
createInterface({ input: process.stdin }).on("line", line => {
	const q = JSON.parse(line);
	const reply = data => send({ type: "response", id: q.id, success: true, data });
	if (!trusted && q.type === "get_commands") { trusted = true; return reply({ commands }); }
	if (q.type === "get_session_stats") { release?.(); return reply({}); }
	const op = q.type === "get_commands" ? "lookup" : q.message === "/sepia-models" ? "refresh"
		: q.message?.startsWith("/sepia-inbox ") ? "inbox" : q.type;
	const finish = () => reply(op === "lookup" ? { commands } : { disposition: "handled" });
	send({ type: "observed", op });
	if (op === pause) { pause = undefined; release = finish; }
	else finish();
});
`;

const receive = (child: ThreadChild) => child.receive({ from: "session-2", message: "Ready for review" }, () => true);
const unavailable = (error: unknown) => error instanceof GuiError && error.status === 409 && error.said.code === "links.unavailable";
const prompt = { type: "prompt", message: "A local prompt" } as const;
const compact = { type: "compact" } as const;

async function during(
	step: "prompt" | "compact" | "lookup" | "inbox" | "refresh",
	start: (child: ThreadChild) => Promise<unknown>,
	check: (child: ThreadChild) => Promise<void>,
) {
	const observed: string[] = [];
	const held = Promise.withResolvers<void>();
	const child = new ThreadChild({
		launch: () => ({ program: process.execPath, args: ["--input-type=module", "-e", worker, step] }),
		cwd: REPO_ROOT, env: { PI_OFFLINE: "1" },
		exchange: async () => ({ peers: [] }),
		emit(record) {
			if (record.type === "observed") {
				observed.push(String(record.op));
				if (record.op === step) held.resolve();
			}
		},
	});
	try {
		await child.trust(REPO_ROOT);
		assert.equal(child.messaging, true);
		const pending = start(child);
		try {
			const phase = Promise.race([held.promise.then(() => "held"), pending.then(() => "finished")]);
			assert.equal(await withTimeout(phase, 3000, "timeout"), "held");
			await check(child);
		} finally {
			await child.command({ type: "get_session_stats" });
			await pending;
		}
		assert.deepEqual(observed, step === "lookup" || step === "inbox" ? ["lookup", "inbox"] : [step]);
		assert.equal(child.messaging, true);
		await receive(child);
		assert.deepEqual(observed.slice(-2), ["lookup", "inbox"]);
	} finally { await child.stop(); }
}

for (const command of [prompt, compact]) {
	it(`refuses an incoming message while a ${command.type} awaits its first response`, async () => {
		await during(command.type, child => child.command(command), async child => {
			await assert.rejects(receive(child), unavailable);
		});
	});
}

for (const step of ["lookup", "inbox"] as const) {
	it(`refuses prompts and compaction while awaiting the ${step} response`, async () => {
		await during(step, receive, async child => {
			await assert.rejects(child.command(prompt), unavailable);
			await assert.rejects(child.command(compact), unavailable);
		});
	});
}

it("suspends session messaging throughout a provider refresh", async () => {
	await during("refresh", async child => {
		assert.equal(await child.refreshModels(), undefined);
	}, async child => {
		assert.equal(child.messaging, false);
		await assert.rejects(receive(child), unavailable);
	});
});
