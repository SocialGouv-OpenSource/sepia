import assert from "node:assert/strict";
import { it } from "node:test";
import { providerUsage } from "../supervisor/provider-usage.ts";

const tokens = { input: 11, output: 7, cacheRead: 5, cacheWrite: 3, totalTokens: 26 };
const empty = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

it("provider usage projects only explicit fields from records", () => {
	for (const value of [undefined, null, false, 1, "usage", {}, Object.assign([], tokens), Object.assign(() => {}, tokens), Object.create(tokens)]) {
		assert.equal(providerUsage(value), null);
	}
	const inherited = Object.assign(Object.create({ cost: { total: 99 }, reasoning: 1 }), tokens);
	assert.deepEqual(providerUsage(inherited), { ...tokens, cost: null });
	const cost = Object.freeze({ total: 0.0625, totalFromProvider: true, input: 7, output: 8, extra: "ignored" });
	const raw = Object.freeze({ ...tokens, cost, other: "ignored", metadata: { rate: 3 } });
	assert.deepEqual(providerUsage(raw), { ...tokens, cost: { source: "provider", usd: 0.0625 } });
});

it("provider usage requires complete safe counters and the exact sum", () => {
	for (const key of ["input", "output", "cacheRead", "cacheWrite"] as const) {
		const rest = tokens.totalTokens - tokens[key];
		for (const value of [undefined, null, false, "0", NaN, Infinity, -1, 0.25]) {
			const totalTokens = rest + (typeof value === "number" ? value : 0);
			assert.equal(providerUsage({ ...tokens, [key]: value, totalTokens }), null, key);
		}
	}
	for (const totalTokens of [undefined, null, "26", 0, 18, 25, 27, NaN, Infinity]) {
		assert.equal(providerUsage({ ...tokens, totalTokens }), null);
	}
	const max = Number.MAX_SAFE_INTEGER;
	const largest = { ...empty, input: max, totalTokens: max };
	assert.deepEqual(providerUsage(largest), { ...largest, cost: null });
	assert.equal(providerUsage({ ...largest, output: 1, totalTokens: max + 1 }), null);
	assert.equal(providerUsage({ ...tokens, input: 1.5, output: 16.5 }), null);
	assert.equal(providerUsage({ ...tokens, totalTokens: 28, cost: { totalFromProvider: true, total: 1 } }), null);
});

it("provider usage keeps optional subsets within their own counters", () => {
	for (const [reasoning, cacheWrite1h] of [[0, 0], [1, 2], [tokens.output, tokens.cacheWrite]]) {
		const raw = { ...tokens, reasoning, cacheWrite1h };
		assert.deepEqual(providerUsage(raw), { ...raw, cost: null });
	}
	for (const value of [null, false, "1", -1, 0.5, NaN, Infinity]) {
		assert.equal(providerUsage({ ...tokens, reasoning: value }), null);
		assert.equal(providerUsage({ ...tokens, cacheWrite1h: value }), null);
	}
	assert.equal(providerUsage({ ...tokens, reasoning: tokens.output + 1 }), null);
	assert.equal(providerUsage({ ...tokens, cacheWrite1h: tokens.cacheWrite + 1 }), null);
	assert.equal(providerUsage({ ...tokens, reasoning: 1, cacheWrite1h: 2, totalTokens: 29 }), null);
});

it("provider usage distinguishes reported totals from estimates", () => {
	for (const totalFromProvider of [false, undefined]) {
		const priced = { ...tokens, cost: { total: 0.000001, totalFromProvider } };
		assert.deepEqual(providerUsage(priced)?.cost, { source: "estimate", usd: 0.000001 });
		assert.equal(providerUsage({ ...tokens, cost: { total: 0, totalFromProvider } })?.cost, null);
	}
	assert.deepEqual(providerUsage({ ...tokens, cost: { total: 2 } })?.cost, { source: "estimate", usd: 2 });
	const billed = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, totalFromProvider: true };
	for (const total of [0, 0.037]) {
		assert.deepEqual(providerUsage({ ...tokens, cost: { ...billed, total } })?.cost, { source: "provider", usd: total });
	}
});

it("provider usage preserves counts when pricing is absent or invalid", () => {
	const unknown = { ...tokens, cost: null };
	for (const cost of [undefined, null, false, 123, {}, Object.assign([], { total: 1 }), Object.create({ total: 1 })]) {
		assert.deepEqual(providerUsage({ ...tokens, cost }), unknown);
	}
	for (const total of [undefined, null, false, "1", -0.5, NaN, -Infinity, Infinity]) {
		for (const totalFromProvider of [true, false]) {
			assert.deepEqual(providerUsage({ ...tokens, cost: { total, totalFromProvider } }), unknown);
		}
	}
	for (const totalFromProvider of [1, 0, "true", "false", null, []]) {
		assert.deepEqual(providerUsage({ ...tokens, cost: { total: 1, totalFromProvider } }), unknown);
	}
});

it("provider usage retains only actual positive spend with unknown tokens", () => {
	for (const cost of [undefined, { total: 0 }, { total: 1 }, { total: 0, totalFromProvider: true }, { total: -1, totalFromProvider: true }]) {
		assert.equal(providerUsage({ ...empty, cost }), null);
	}
	const cost = { total: 0.1, totalFromProvider: true };
	assert.deepEqual(providerUsage({ ...empty, cost }), { ...empty, cost: { source: "provider", usd: 0.1 } });
	assert.equal(providerUsage({ cost }), null);
	assert.equal(providerUsage({ ...empty, reasoning: 1, cost }), null);
});
