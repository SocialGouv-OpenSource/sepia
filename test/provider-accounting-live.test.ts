import "./fixtures/own-agent-directory.ts";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { CONTROL_MODEL, LiveModels } from "../supervisor/live-models.ts";
import type { ModelAdapter, ModelOperation } from "../supervisor/model-channel.ts";
import { ProductModels } from "../supervisor/product-models.ts";
import { providerBudget, providerCalls } from "../supervisor/provider-accounting.ts";

const primary = "fixture/one";
const other = "fixture/two";
const judge = "fixture/judge";
const profile = { id: "pr_" + "A".repeat(22), name: "Other", provider: "fixture", model: "two", thinking: "off" as const, classifier: judge };
const model = {
	provider: "fixture", id: "one", name: "Fixture", api: "openai-completions" as const, baseUrl: "https://synthetic.invalid/v1",
	reasoning: false, input: ["text" as const], contextWindow: 8192, maxTokens: 128,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};

const respond: ModelAdapter = (request) => {
	const input = request.model === primary ? 10 : request.model === other ? 20 : 30;
	const usage = {
		input, output: 3, reasoning: 1, cacheRead: 2, cacheWrite: 0, totalTokens: input + 5,
		cost: { total: input / 1000, totalFromProvider: request.model !== judge },
	};
	const end = Promise.withResolvers<void>();
	return {
		events: (async function* () {
			try { yield { type: "done", message: { usage } }; }
			finally { end.resolve(); }
		})(),
		settled: end.promise,
	};
};

async function fixture(adapter: ModelAdapter = respond) {
	const agent = mkdtempSync(join(tmpdir(), "sepia-usage-live-"));
	const project = join(agent, "project");
	const file = join(agent, "one.jsonl");
	for (const dir of [project, join(agent, "sepia")]) mkdirSync(dir, { mode: 0o700 });
	writeFileSync(join(agent, "auth.json"), JSON.stringify({ fixture: { type: "api_key", key: "SYNTHETIC" } }), { mode: 0o600 });
	writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fixture: {
		api: model.api, baseUrl: model.baseUrl, models: ["one", "two", "judge"].map((id) => ({ ...model, id })),
	} } }), { mode: 0o600 });
	writeFileSync(join(agent, "sepia/profiles.json"), JSON.stringify({ version: 1, default: profile.id, profiles: [profile] }), { mode: 0o600 });
	const dispatched: string[] = [];
	const product = new ProductModels({
		agent, fallback: model, credential: "fixture", native: { program: "/unused", cgroup: "/sys/fs/cgroup/unused" },
		adapter: () => (request, signal) => {
			dispatched.push(request.model);
			return adapter(request, signal);
		},
	});
	const policy = await product.prepare(project, file, { profile: null, overrides: { model: primary } });
	const session = policy.identity;
	const live = new LiveModels(product, policy);
	return { agent, product, project, file, live, session, dispatched, rows: (after?: number) => providerCalls(agent, session, after) };
}

type Endpoint = Pick<LiveModels, "resolve">;

function start(endpoint: Endpoint, name: string, messages: unknown[] = [], signal = AbortSignal.timeout(5_000)): ModelOperation {
	const adapter = endpoint.resolve(name);
	assert.ok(adapter);
	return adapter({ model: name, maxTokens: 10, messages }, signal);
}

async function consume(operation: ModelOperation) {
	let result: unknown;
	try {
		for await (const event of operation.events) result = event;
	} finally {
		await operation.settled;
	}
	return result;
}

const control = (live: Endpoint, input: Record<string, unknown>) => consume(start(live, CONTROL_MODEL, [input]));
const invoke = (live: Endpoint, name: string) => consume(start(live, name));
const leased = (id: string) => "lease:" + id + ":" + primary;

async function delegate(live: LiveModels) {
	const prepared = await control(live, { action: "prepare", parent: null, request: { model: primary } }) as { lease: { id: string } };
	return prepared.lease.id;
}

it("live accounting ignores control traffic and refusals before provider admission", async (t) => {
	const f = await fixture();
	t.after(() => f.live.revoke());
	await control(f.live, { action: "bootstrap", parent: null });
	const id = await delegate(f.live);
	await control(f.live, { action: "release", parent: null, id });
	assert.equal(f.live.resolve(leased(id)), undefined);
	assert.equal(f.live.resolve(other), undefined);
	await assert.rejects(control(f.live, { action: "prepare", parent: null, request: { profile: profile.name } }));
	assert.throws(() => start(f.live, primary, [], AbortSignal.abort()));
	assert.deepEqual(f.dispatched, []);
	assert.deepEqual(f.rows(), []);
});

it("live accounting follows a hot profile and its classifier across reopen", async (t) => {
	const f = await fixture();
	t.after(() => f.live.revoke());
	await invoke(f.live, primary);
	await f.live.change({ profile, overrides: {} }, async (choice) => {
		assert.deepEqual(choice.profile, profile);
		assert.equal(f.live.resolve(other), undefined);
		assert.equal(f.rows().length, 1);
	});
	assert.equal(f.live.resolve(primary), undefined);
	await invoke(f.live, other);
	await invoke(f.live, judge);
	f.live.revoke();
	const reopened = new LiveModels(f.product, await f.product.prepare(f.project, f.file));
	t.after(() => reopened.revoke());
	assert.equal(reopened.identity, f.session);
	await invoke(reopened, other);

	assert.deepEqual(f.dispatched, [primary, other, judge, other]);
	const rows = f.rows();
	assert.deepEqual(rows.map(({ model, role, usage }) => [model, role, usage?.totalTokens, usage?.cost]), [
		[primary, "primary", 15, { source: "provider", usd: 0.01 }],
		[other, "primary", 25, { source: "provider", usd: 0.02 }],
		[judge, "classifier", 35, { source: "estimate", usd: 0.03 }],
		[other, "primary", 25, { source: "provider", usd: 0.02 }],
	]);
	for (const row of rows) {
		assert.equal(row.session, f.session);
		assert.equal(row.state, "completed");
		assert.equal(row.task, null);
		assert.equal(row.agent, null);
	}
	assert.deepEqual(f.rows(rows[1]!.id), rows.slice(2));
});

it("live accounting separates same-model delegates without recording lease handles", async (t) => {
	const f = await fixture();
	t.after(() => f.live.revoke());
	const a = await delegate(f.live);
	const b = await delegate(f.live);
	await invoke(f.live, primary);
	await invoke(f.live, leased(a));
	await invoke(f.live, leased(b));
	await invoke(f.live, leased(a));
	await control(f.live, { action: "release", parent: null, id: a });
	const rows = f.rows();
	assert.deepEqual(rows.map((row) => row.role), ["primary", "delegate", "delegate", "delegate"]);
	assert.equal(rows[0]!.agent, null);
	assert.ok(rows[1]!.agent && rows[2]!.agent);
	assert.notEqual(rows[1]!.agent, rows[2]!.agent);
	assert.equal(rows[1]!.agent, rows[3]!.agent);
	for (const id of [a, b]) assert.equal(JSON.stringify(rows).includes(id), false);
	for (const row of rows) {
		assert.equal(row.model, primary);
		assert.equal(row.state, "completed");
		assert.equal(row.task, null);
		assert.equal(row.usage?.totalTokens, 15);
	}
});

it("live accounting attributes isolated calls to the host task only", async (t) => {
	const f = await fixture();
	t.after(() => f.live.revoke());
	const native = "task-" + "a".repeat(59);
	const endpoint = await f.live.prepareTask({}, AbortSignal.timeout(5_000), native);
	const id = endpoint.lease.id;
	await control(endpoint, { action: "bootstrap", parent: id });
	assert.equal(f.live.resolve(leased(id)), undefined);
	assert.deepEqual(f.rows(), []);
	await invoke(endpoint, leased(id));
	await invoke(f.live, primary);
	endpoint.revoke();
	assert.equal(endpoint.resolve(leased(id)), undefined);
	const rows = f.rows();
	assert.deepEqual(rows.map(({ task, role, model, state }) => [task, role, model, state]), [
		[native, "delegate", primary, "completed"],
		[null, "primary", primary, "completed"],
	]);
	assert.ok(rows[0]!.agent);
	assert.equal(JSON.stringify(rows).includes(id), false);
	assert.equal(rows[0]!.usage?.totalTokens, 15);
});

it("live accounting rechecks the broker deadline after root and task admission", async (t) => {
	const f = await fixture();
	t.after(() => f.live.revoke());
	const endpoint = await f.live.prepareTask({}, AbortSignal.timeout(5_000), "task-" + "c".repeat(59));
	for (const [source, model] of [[f.live, primary], [endpoint, leased(endpoint.lease.id)]] as const) {
		const before = f.rows().length;
		const adapter = source.resolve(model)!;
		const op = adapter({ model, messages: [], maxTokens: 10 }, AbortSignal.timeout(5_000),
			() => f.rows().length === before);
		await assert.rejects(consume(op));
		assert.equal(f.rows().at(-1)?.state, "uncertain");
	}
	endpoint.revoke();
	assert.deepEqual(f.dispatched, []);
	assert.equal(f.rows().length, 2);
});

it("live accounting revalidates the account at handoff after committing admission", async (t) => {
	const f = await fixture();
	t.after(() => f.live.revoke());
	let flipped = false;
	const op = f.live.resolve(primary)!({ model: primary, messages: [], maxTokens: 10 }, AbortSignal.timeout(5_000), () => {
		if (!flipped) {
			flipped = true;
			writeFileSync(join(f.agent, "auth.json"), "{}");
		}
		return true;
	});
	await assert.rejects(consume(op));
	assert.deepEqual(f.dispatched, []);
	assert.equal(f.rows()[0]?.state, "uncertain");
});

it("live accounting keeps a revoked in-flight call uncertain", async (t) => {
	const f = await fixture((_request, signal) => {
		const stopped = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
		return {
			events: (async function* () {
				yield { type: "start" };
				await stopped;
				throw new Error("synthetic cancellation");
			})(),
			settled: stopped,
		};
	});
	t.after(() => f.live.revoke());
	const operation = start(f.live, primary);
	const events = operation.events[Symbol.asyncIterator]();
	assert.equal((await events.next()).done, false);
	const before = f.rows();
	assert.deepEqual(before.map((row) => row.state), ["pending"]);
	f.live.revoke();
	await assert.rejects(events.next());
	await assert.rejects(operation.settled);
	const after = f.rows();
	assert.equal(after.length, 1);
	assert.equal(after[0]!.id, before[0]!.id);
	assert.equal(after[0]!.state, "uncertain");
	assert.equal(after[0]!.usage, null);
	assert.deepEqual(f.dispatched, [primary]);
});

it("live token budget covers the lead delegate and switched classifier across reopen", async (t) => {
	const f = await fixture();
	t.after(() => f.live.revoke());
	const file = join(f.agent, "sepia/provider-budget.json");
	const reservation = model.contextWindow + model.maxTokens;
	// The judge fits exactly after two calls at 15 tokens and one at 25.
	const maxTokens = reservation + 15 + 15 + 25;
	writeFileSync(file, JSON.stringify({ version: 1, maxTokens }), { mode: 0o600 });
	const balance = () => providerBudget(f.agent, f.session);
	await invoke(f.live, primary);
	const id = await delegate(f.live);
	await invoke(f.live, leased(id));
	assert.equal(balance().committed.tokens, 30);
	assert.equal(f.live.budget().forecast?.calls, 1);
	await f.live.change({ profile, overrides: {} }, async () => {});
	await invoke(f.live, other);
	assert.equal(balance().remaining.tokens, reservation);
	await invoke(f.live, judge);
	const before = f.rows();
	assert.deepEqual(before.map((r) => r.role), ["primary", "delegate", "primary", "classifier"]);
	assert.equal(balance().committed.tokens, 90);
	assert.equal(f.live.budget().forecast?.tokens, reservation);
	assert.deepEqual(f.live.budget().alerts, [{ dimension: "tokens", reason: "insufficient" }]);
	assert.equal(balance().remaining.tokens, reservation - 35);
	// The request asks for only ten output tokens. Admission must still
	// reserve the output ceiling of the model on the host.
	await assert.rejects(invoke(f.live, other), /SEPIA_PROVIDER_BUDGET_REFUSED/);
	f.live.revoke();
	assert.throws(() => f.live.budget());
	writeFileSync(file, JSON.stringify({ version: 1, maxTokens: 2 * maxTokens }), { mode: 0o600 });
	const reopened = new LiveModels(f.product, await f.product.prepare(f.project, f.file));
	t.after(() => reopened.revoke());
	assert.equal(reopened.identity, f.session);
	assert.equal(balance().limits.maxTokens, maxTokens);
	assert.equal(reopened.budget().remaining.tokens, reservation - 35);
	await assert.rejects(invoke(reopened, judge), /SEPIA_PROVIDER_BUDGET_REFUSED/);
	assert.deepEqual(f.dispatched, [primary, primary, other, judge]);
	assert.deepEqual(f.rows(), before);
	assert.equal(balance().calls, 4);
	assert.equal(balance().held.tokens, 0);
});

it("live delegate reservation blocks the lead until token reconciliation", async (t) => {
	const f = await fixture((request, signal) => {
		const response = respond(request, signal);
		return {
			settled: response.settled,
			events: (async function* () {
				yield { type: "start" };
				yield* response.events;
			})(),
		};
	});
	t.after(() => f.live.revoke());
	const reservation = model.contextWindow + model.maxTokens;
	writeFileSync(join(f.agent, "sepia/provider-budget.json"), JSON.stringify({ version: 1, maxTokens: reservation + 15 }), { mode: 0o600 });
	const balance = () => providerBudget(f.agent, f.session);
	const operation = start(f.live, leased(await delegate(f.live)));
	let checked = false;
	for await (const event of operation.events) {
		if (checked) continue;
		assert.deepEqual(event, { type: "start" });
		const before = f.rows();
		assert.deepEqual(before.map((r) => [r.role, r.state]), [["delegate", "pending"]]);
		assert.equal(balance().held.tokens, reservation);
		assert.equal(balance().remaining.tokens, 15);
		await assert.rejects(invoke(f.live, primary), /SEPIA_PROVIDER_BUDGET_REFUSED/);
		assert.deepEqual(f.dispatched, [primary]);
		assert.deepEqual(f.rows(), before);
		checked = true;
	}
	await operation.settled;
	assert.ok(checked);
	assert.equal(balance().remaining.tokens, reservation);
	await invoke(f.live, primary);
	assert.deepEqual(f.dispatched, [primary, primary]);
	assert.equal(balance().committed.tokens, 30);
	assert.equal(balance().held.tokens, 0);
	assert.equal(balance().calls, 2);
});
