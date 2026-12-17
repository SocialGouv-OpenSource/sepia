import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { brokerArm } from "../eval/arm-broker.ts";
import { type ArmRequest, type ArmResult, ArmUnavailable } from "../eval/arms.ts";
import { loadCorpus } from "../eval/corpus/schema.ts";
import { accountedAdapter } from "../supervisor/provider-accounting.ts";
import { SessionModelStore } from "../supervisor/session-model-store.ts";
import { CORPUS } from "./eval-support.ts";

const corpus = loadCorpus(CORPUS);
if ("problems" in corpus) throw new Error("Missing synthetic trial");
const task = corpus.corpus.tasks[0]!;
const session = "trial.jsonl", model = "fixture/main";
const initial = () => ({ model, selection: { profile: null, overrides: {} } });
const observed = {
	model, stop: { kind: "arm-error" as const, timedOut: false, sessionError: "fixture stopped" },
	commands: [{ command: "synthetic", ran: false }], commandsComplete: false, refusedCalls: 1, interventions: 2,
};
const result: ArmResult = {
	...observed, tokenLowerBound: 999, usageComplete: true,
	usage: { inputTokens: 700, outputTokens: 299, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 999, costSource: "catalog", costUsd: 99 },
};
const charge = { input: 4, output: 3, cacheRead: 2, cacheWrite: 1, totalTokens: 10 };
const paid = { ...charge, cost: { total: 0.125, totalFromProvider: true } };
const refused = (error: unknown) => error instanceof ArmUnavailable && error.message === "The strict trial's provider accounting is unavailable" && error.cause === undefined;

function fixture() {
	const root = mkdtempSync(join(tmpdir(), "sepia-eval-broker-"));
	const agent = join(root, "agent"), workspace = join(root, "workspace");
	for (const dir of [agent, workspace]) mkdirSync(dir, { mode: 0o700 });
	const request: ArmRequest = { runId: "trial", task, workspace, signal: new AbortController().signal };
	const store = new SessionModelStore(agent);
	const bind = (file = session, dir = workspace) => store.bind(dir, file, initial);
	const arm = (work: () => Promise<unknown>) => brokerArm(() => agent, async () => {
		await work();
		return { session, result };
	});
	return { root, agent, workspace, request, bind, arm };
}

async function admit(dir: string, id: string, usage: unknown, role: "primary" | "classifier" | "delegate" = "primary", pending = false) {
	const agent = role === "delegate" ? "00000000-0000-4000-8000-000000000001" : null;
	const call = accountedAdapter(dir, { session: id, agent, model, task: null, role }, () => ({
		events: (async function* () { yield { type: "done", message: { usage } }; })(), settled: Promise.resolve(),
	}))({ model, messages: [], maxTokens: 64 }, new AbortController().signal);
	if (!pending) for await (const _ of call.events) { /* consume the terminal receipt */ }
	await call.settled;
}

it("the strict trial replaces transcript figures with the whole broker team after close", async () => {
	const f = fixture();
	let calls = 0;
	const arm = brokerArm(() => f.agent, async (request) => {
		assert.equal(request, f.request);
		calls++;
		const { id } = await f.bind();
		await admit(f.agent, id, paid);
		await admit(f.agent, id, { ...charge, cost: { total: 0.25 } }, "classifier");
		await admit(f.agent, id, paid, "delegate");
		return { session, result: { ...result, usageComplete: false, privateField: id } };
	});
	assert.deepEqual(await arm.run(f.request), {
		...observed, usageComplete: true, usage: {
			inputTokens: 12, outputTokens: 9, cacheReadTokens: 6, cacheWriteTokens: 3,
			totalTokens: 30, costUsd: 0.5, costSource: "mixed",
		},
	});
	assert.equal(calls, 1);
});

it("strict unpriced totals keep only a positive token floor and empty accounting remains unknown", async () => {
	for (const count of [0, 2]) {
		const f = fixture();
		const arm = f.arm(async () => {
			const { id } = await f.bind();
			for (let n = 0; n < count; n++) await admit(f.agent, id, charge);
		});
		assert.deepEqual(await arm.run(f.request), {
			...observed, usage: undefined, usageComplete: false, ...(count ? { tokenLowerBound: 20 } : {}),
		});
	}
});

it("a strict pending call keeps settled costs partial even with an explicit provider zero", async () => {
	const f = fixture();
	const arm = f.arm(async () => {
		const { id } = await f.bind();
		await admit(f.agent, id, { ...charge, cost: { total: 0, totalFromProvider: true } });
		await admit(f.agent, id, paid, "delegate", true);
	});
	assert.deepEqual(await arm.run(f.request), {
		...observed, usageComplete: false, usage: {
			inputTokens: 4, outputTokens: 3, cacheReadTokens: 2, cacheWriteTokens: 1,
			totalTokens: 10, costUsd: 0, costSource: "provider",
		},
	});
});

it("a strict trial cannot launch twice or reuse another trial's binding or ledger", async () => {
	const f = fixture(), g = fixture();
	let calls = 0;
	const trial = brokerArm(() => calls === 0 ? f.agent : g.agent, async () => {
		calls++;
		await f.bind();
		return { session, result };
	});
	await trial.run(f.request);
	await assert.rejects(trial.run(g.request), refused);
	assert.equal(calls, 1);
	await assert.rejects(f.arm(async () => { calls++; }).run({ ...f.request, runId: "other" }), refused);
	mkdirSync(join(g.agent, "sepia/provider-usage-v1"), { recursive: true, mode: 0o700 });
	await assert.rejects(g.arm(async () => { calls++; await g.bind(); }).run(g.request), refused);
	assert.equal(calls, 1);
});

it("concurrent strict trials cannot share a fresh host directory", async () => {
	const f = fixture();
	const ready = Promise.withResolvers<void>();
	let other = false;
	const first = f.arm(async () => { await ready.promise; await f.bind(); }).run(f.request);
	try {
		await assert.rejects(f.arm(async () => { other = true; }).run({ ...f.request, runId: "other" }), refused);
		assert.equal(other, false);
	} finally { ready.resolve(); await first; }
});

it("strict attribution requires the sole host binding to match the workspace and trailer", async () => {
	for (const reason of ["absent", "another project", "another file", "two sessions", "swapped root"]) {
		const f = fixture();
		const arm = f.arm(async () => {
			if (reason === "absent") return;
			if (reason === "swapped root") {
				renameSync(f.agent, join(f.root, "old"));
				mkdirSync(f.agent, { mode: 0o700 });
			}
			await f.bind(reason === "another file" ? "other.jsonl" : session, reason === "another project" ? f.root : f.workspace);
			if (reason === "two sessions") await f.bind("extra.jsonl");
		});
		await assert.rejects(arm.run(f.request), refused, reason);
	}
});

it("strict metering refuses unsafe agent directories before spending", async () => {
	const f = fixture();
	const nested = join(f.workspace, "data"), link = join(f.root, "linked");
	mkdirSync(nested, { mode: 0o700 });
	symlinkSync(f.agent, link);
	const publicDir = join(f.root, "shared");
	mkdirSync(publicDir, { mode: 0o700 });
	chmodSync(publicDir, 0o755);
	const alias = join(f.root, "alias");
	symlinkSync(f.root, alias);
	let launches = 0;
	for (const path of [nested, f.workspace, link, publicDir, join(alias, "agent"), join(f.root, "missing")]) {
		const arm = brokerArm(() => path, async () => { launches++; return { session, result }; });
		await assert.rejects(arm.run(f.request), refused);
	}
	await assert.rejects(f.arm(async () => { launches++; }).run({ ...f.request, workspace: join(alias, "workspace") }), refused);
	const nestedTrial = fixture();
	const registry = join(nestedTrial.agent, "sepia");
	mkdirSync(registry, { mode: 0o700 });
	await assert.rejects(nestedTrial.arm(async () => { launches++; }).run({ ...nestedTrial.request, workspace: registry }), refused);
	symlinkSync(f.workspace, join(f.agent, "sepia"));
	await assert.rejects(f.arm(async () => { launches++; }).run(f.request), refused);
	assert.equal(launches, 0);
});

it("strict metering hides preflight, launcher, binding and ledger errors behind one refusal", async () => {
	const f = fixture();
	const broken = () => { throw new Error("SYNTHETIC_PRIVATE_DETAIL"); };
	await assert.rejects(brokerArm(broken, async () => ({ session, result })).run(f.request), refused);
	await assert.rejects(f.arm(async () => broken()).run(f.request), refused);
	const corrupted = f.arm(async () => {
		const host = join(f.agent, "sepia");
		mkdirSync(host, { mode: 0o700 });
		writeFileSync(join(host, "session-model-bindings.json"), "SYNTHETIC_PRIVATE_DETAIL");
	});
	await assert.rejects(corrupted.run(f.request), refused);
	const g = fixture();
	const unreadable = g.arm(async () => {
		const { id } = await g.bind();
		await admit(g.agent, id, paid);
		chmodSync(join(g.agent, "sepia/provider-usage-v1/calls.sqlite"), 0o644);
	});
	await assert.rejects(unreadable.run(g.request), refused);
});
