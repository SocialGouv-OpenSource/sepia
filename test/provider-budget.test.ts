import assert from "node:assert/strict";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { microUsd, readProviderLimits, reserveProvider, type Tariff } from "../supervisor/provider-budget.ts";

const error = /SEPIA_PROVIDER_BUDGET_REFUSED/;
const policy = '{"version":1,"maxTokens":12}';
const rates = { input: 2, output: 5, cacheRead: 1, cacheWrite: 3 };
const model: Tariff = { contextWindow: 100, maxTokens: 10, cost: rates };
const folder = () => mkdtempSync(join(tmpdir(), "sepia-provider-budget-"));

function fixture() {
	const agent = folder();
	const directory = join(agent, "sepia");
	mkdirSync(directory, { mode: 0o700 });
	const file = join(directory, "provider-budget.json");
	const write = (value: string) => writeFileSync(file, value, { mode: 0o600 });
	const read = () => readProviderLimits(agent);
	return { agent, directory, file, write, read };
}

it("provider budgets distinguish omitted limits from zero and reread changes", () => {
	const agent = folder();
	const none = { maxTokens: null, maxMicroUsd: null };
	assert.deepEqual(readProviderLimits(agent), none);
	assert.equal(existsSync(join(agent, "sepia")), false);
	const f = fixture();
	assert.deepEqual(f.read(), none);
	assert.equal(existsSync(f.file), false);
	f.write(policy);
	assert.deepEqual(f.read(), { maxTokens: 12, maxMicroUsd: null });
	f.write('{"maxMicroUsd":0,"version":1}');
	assert.deepEqual(f.read(), { maxTokens: null, maxMicroUsd: 0 });
	f.write('{\n "maxTokens": 0, "maxMicroUsd": 9007199254740991, "version": 1\n}');
	assert.deepEqual(f.read(), { maxTokens: 0, maxMicroUsd: Number.MAX_SAFE_INTEGER });
});

it("provider budgets reject malformed and duplicate limits before rounding", () => {
	const f = fixture();
	for (const text of [
		"", "{", "null", "[]", "false", "{}", '{"version":1}', '{"maxTokens":1}',
		'{"version":2,"maxTokens":1}', '{"version":"1","maxTokens":1}', '{"version":1,"other":0}',
		'{"version":1,"maxTokens":1,"extra":2}', '{"version":1,"__proto__":1}',
		'{"version":1,"version":1,"maxTokens":0}', '{"version":1,"maxTokens":0,"maxTokens":10}',
		'{"version":1,"maxMicroUsd":0,"maxMicro\\u0055sd":1}',
		'{"version":1,"maxTokens":0,"maxMicroUsd":0,"maxTokens":1}',
	]) {
		f.write(text);
		assert.throws(f.read, error);
	}
	for (const key of ["maxTokens", "maxMicroUsd"]) {
		for (const number of ["null", "true", '"1"', "-1", "0.5", "1.00000000000000001", "1e-500", "9007199254740992", "1e9999"]) {
			f.write('{"version":1,"' + key + '":' + number + "}");
			assert.throws(f.read, error);
		}
	}
});

it("provider budgets refuse oversized public unreadable and multiply linked files", () => {
	const f = fixture();
	f.write(policy.padEnd(4096));
	assert.equal(f.read().maxTokens, 12);
	f.write(policy.padEnd(4097));
	assert.throws(f.read, error);
	f.write(policy);
	for (const mode of [0o640, 0o604, 0o620, 0o200]) {
		chmodSync(f.file, mode);
		assert.throws(f.read, error);
	}
	chmodSync(f.file, 0o400);
	assert.equal(f.read().maxTokens, 12);
	linkSync(f.file, join(f.agent, "alias"));
	assert.throws(f.read, error);
});

it("provider budgets refuse redirected paths and unsafe parent directories", () => {
	const f = fixture();
	const alternate = join(f.agent, "other");
	writeFileSync(alternate, policy, { mode: 0o600 });
	symlinkSync(alternate, f.file);
	assert.throws(f.read, error);
	const g = fixture();
	mkdirSync(g.file);
	assert.throws(g.read, error);
	const linked = folder();
	symlinkSync(folder(), join(linked, "sepia"));
	assert.throws(() => readProviderLimits(linked), error);
	const alias = join(linked, "agent");
	symlinkSync(folder(), alias);
	assert.throws(() => readProviderLimits(alias), error);
	assert.throws(() => readProviderLimits("relative"), error);
	const h = fixture();
	h.write(policy);
	for (const parent of [h.agent, h.directory]) {
		chmodSync(parent, 0o770);
		assert.throws(h.read, error);
		chmodSync(parent, 0o700);
	}
});

it("provider amounts round decimal USD up once to safe microdollars", () => {
	for (const [usd, expected] of [
		[0, 0], [1, 1_000_000], [0.000123, 123], [0.000123000000001, 124],
		[Number.MIN_VALUE, 1], [1.01e-7, 1], [0.000001, 1], [1.00000001, 1_000_001],
		[9_007_199_254, 9_007_199_254_000_000],
	]) assert.equal(microUsd(usd), expected);
	for (const usd of [-1, NaN, Infinity, -Infinity, 9_007_199_255, Number.MAX_VALUE]) assert.throws(() => microUsd(usd), error);
});

it("provider reservations cover both model bounds and the highest cache rate", () => {
	assert.deepEqual(reserveProvider(model), { tokens: 110, microUsd: 450 });
	const price = (cacheRead: number, cacheWrite: number) => reserveProvider({ ...model, cost: { ...rates, cacheRead, cacheWrite } });
	assert.equal(price(9, 8).microUsd, 950);
	assert.equal(price(7, 8).microUsd, 850);
	assert.equal(price(0, 0).microUsd, 450);
	const fraction = (output: number) => reserveProvider({
		contextWindow: 4, maxTokens: 1, cost: { input: 0.1, output, cacheRead: 0, cacheWrite: 0 },
	});
	assert.equal(fraction(0.2).microUsd, 1);
	// The floating-point sum 0.8 + 0.20000000000000004 would lose the excess.
	assert.equal(fraction(0.20000000000000004).microUsd, 2);
});

it("provider reservations take the highest complete price across every tier", () => {
	const tiers = [
		{ ...rates, inputTokensAbove: 10, cacheWrite: 12, output: 1 },
		{ ...rates, inputTokensAbove: 20, input: 1, output: 105 },
		{ ...rates, inputTokensAbove: 30, output: 2 },
	];
	assert.equal(reserveProvider({ ...model, cost: { ...rates, tiers } }).microUsd, 1350);
	assert.equal(reserveProvider({ ...model, cost: { ...rates, tiers: [tiers[2]!] } }).microUsd, 450);
	for (const field of ["input", "output"] as const) {
		const free = { ...rates, [field]: 0 };
		assert.deepEqual(reserveProvider({ ...model, cost: free }), { tokens: 110, microUsd: null });
		const unknown = { ...free, inputTokensAbove: 50 };
		assert.equal(reserveProvider({ ...model, cost: { ...rates, tiers: [unknown, ...tiers] } }).microUsd, null);
	}
	for (const field of ["input", "output", "cacheRead", "cacheWrite"]) {
		const missing = { ...rates, inputTokensAbove: 1 };
		Reflect.deleteProperty(missing, field);
		assert.equal(reserveProvider({ ...model, cost: { ...rates, tiers: [missing] } }).microUsd, null);
	}
});

it("provider reservations cover the highest Responses service tier before rounding", () => {
	const responses = { ...model, api: "openai-responses" };
	assert.deepEqual(reserveProvider({ ...responses, id: "another" }), { tokens: 116, microUsd: 960 });
	assert.deepEqual(reserveProvider({ ...responses, id: "gpt-5.5" }), { tokens: 116, microUsd: 1200 });
	assert.deepEqual(reserveProvider({ ...responses, id: "another", maxTokens: 19 }), { tokens: 119, microUsd: 990 });
	for (const api of ["openai-completions", "google-generative-ai", "anthropic-messages"]) {
		assert.equal(reserveProvider({ ...model, api, id: "gpt-5.5" }).microUsd, 450);
	}
	const fractional = (output: number) => reserveProvider({
		api: "openai-responses", id: "gpt-5.5", contextWindow: 1, maxTokens: 1,
		cost: { input: 0.1, output, cacheRead: 0, cacheWrite: 0 },
	});
	assert.equal(fractional(0.0125).microUsd, 1);
	assert.equal(fractional(0.012500000000000002).microUsd, 2);
	const tier = { ...rates, inputTokensAbove: 10, cacheRead: 8 };
	assert.equal(reserveProvider({ ...responses, id: "gpt-5.5", cost: { ...rates, tiers: [tier] } }).microUsd, 2200);
});

it("provider reservations cover omitted output ceilings and unknown sampling overrides", () => {
	const api = "openai-responses";
	assert.deepEqual(reserveProvider({ ...model, api, provider: "openai", baseUrl: "https://api.openai.com/v1" }), { tokens: 200, microUsd: 1800 });
	assert.deepEqual(reserveProvider({ ...model, api, compat: { supportsMaxOutputTokens: false } }), { tokens: 200, microUsd: 1800 });
	for (const family of [api, "openai-completions"]) {
		for (const field of ["samplingParams", "samplingParamsByThinkingLevel"]) {
			assert.deepEqual(reserveProvider({ ...model, api: family, [field]: { max_tokens: 100 } }), { tokens: 200, microUsd: null });
		}
	}
});

it("provider reservations keep tokens when Anthropic can switch price tables", () => {
	const anthropic = { ...model, api: "anthropic-messages" };
	const compat = { allowedFallbackModels: [{ provider: "fixture", model: "alternate", cost: { ...rates, input: 90 } }] };
	assert.deepEqual(reserveProvider({ ...anthropic, compat }), { tokens: 110, microUsd: null });
	assert.equal(reserveProvider({ ...anthropic, compat: { allowedFallbackModels: [] } }).microUsd, 450);
	assert.equal(reserveProvider({ ...anthropic, compat: {} }).microUsd, 450);
	assert.equal(reserveProvider({ ...model, api: "openai-completions", compat }).microUsd, 450);
});

it("provider reservations keep independent token limits on monetary overflow", () => {
	for (const field of ["input", "output", "cacheRead", "cacheWrite"]) {
		const cost = { ...rates, [field]: Number.MAX_VALUE };
		assert.deepEqual(reserveProvider({ ...model, cost }), { tokens: 110, microUsd: null });
	}
	const edge = {
		contextWindow: 1, maxTokens: 1,
		cost: { ...rates, input: 4_503_599_627_370_495, output: 1 },
	};
	assert.equal(reserveProvider(edge).microUsd, Number.MAX_SAFE_INTEGER);
	assert.deepEqual(reserveProvider({ ...edge, api: "openai-responses", id: "other" }), { tokens: 17, microUsd: null });
	for (const output of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
		const tiers = [{ ...rates, inputTokensAbove: 10, output }];
		assert.deepEqual(reserveProvider({ ...model, cost: { ...rates, tiers } }), { tokens: 110, microUsd: null });
	}
	assert.throws(() => microUsd(Number.MAX_VALUE), error);
});

it("provider reservations reject invalid dimensions rates thresholds and overflow", () => {
	for (const dimension of ["contextWindow", "maxTokens"]) {
		for (const n of [0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER]) {
			assert.throws(() => reserveProvider({ ...model, [dimension]: n }), error);
		}
	}
	assert.throws(() => reserveProvider({ ...model, contextWindow: Number.MAX_SAFE_INTEGER, cost: { ...rates, input: 0 } }), error);
	for (const field of ["input", "output", "cacheRead", "cacheWrite"]) {
		for (const value of [-1, Infinity, NaN, "1", null]) {
			assert.throws(() => reserveProvider({ ...model, cost: { ...rates, [field]: value } }), error);
		}
	}
	for (const inputTokensAbove of [1.5, 10.5, Number.MAX_SAFE_INTEGER + 1]) {
		assert.equal(reserveProvider({ ...model, cost: { ...rates, tiers: [{ ...rates, input: 5, inputTokensAbove }] } }).microUsd, 1050);
	}
	for (const tiers of [null, [{ ...rates, inputTokensAbove: Infinity }]]) {
		assert.deepEqual(reserveProvider({ ...model, cost: { ...rates, tiers } } as unknown as Tariff), { tokens: 110, microUsd: null });
	}
});
