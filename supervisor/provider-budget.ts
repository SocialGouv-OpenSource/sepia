/** Host-only limits and conservative reservations for strict providers. */
import { closeSync, fstatSync, lstatSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { holdFolder, readRegularBytes, withNoLeaseWait } from "../extensions/shared/regular-file.ts";

export type Limits = { maxTokens: number | null; maxMicroUsd: number | null };
type Rates = { input: number; output: number; cacheRead: number; cacheWrite: number };
export type Tariff = {
	api?: string;
	provider?: string;
	baseUrl?: string;
	samplingParams?: object;
	samplingParamsByThinkingLevel?: object;
	id?: string;
	compat?: object;
	contextWindow: number;
	maxTokens: number;
	cost: Rates & { tiers?: (Rates & { inputTokensAbove: number })[] };
};
export type Reservation = { tokens: number; microUsd: number | null };

const refused = (): never => { throw new Error("SEPIA_PROVIDER_BUDGET_REFUSED"); };
const unlimited = (): Limits => ({ maxTokens: null, maxMicroUsd: null });
const integer = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function parseLimits(bytes: Buffer): Limits {
	const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	const value: unknown = JSON.parse(text);
	if (!value || typeof value !== "object" || Array.isArray(value)) return refused();
	const keys = Object.keys(value);
	if (!Object.hasOwn(value, "version") || (value as { version: unknown }).version !== 1 || keys.length < 2) return refused();
	// Every legal member is a simple key and an unsigned integer. Each colon
	// must survive parsing as a distinct key, even with Unicode escapes. Check
	// the original digits too, before a fraction can round to a safe integer.
	const members = text.split(":").slice(1);
	if (members.length !== keys.length || members.some((s) => !/^\s*(0|[1-9]\d*)\s*[,}]/.test(s))) return refused();
	const limits = unlimited();
	for (const [key, amount] of Object.entries(value)) {
		if (key === "version") continue;
		if ((key !== "maxTokens" && key !== "maxMicroUsd") || !integer(amount)) return refused();
		limits[key] = amount;
	}
	return limits;
}

/** Only absence disables the limits. Refuse unreadable or replaced files. */
export function readProviderLimits(dir: string): Limits {
	const held: number[] = [];
	try {
		if (!isAbsolute(dir)) return refused();
		let path = dir;
		for (const child of ["sepia", "provider-budget.json"]) {
			if (!lstatSync(path, { throwIfNoEntry: false })) return unlimited();
			const fd = holdFolder(path);
			held.push(fd);
			const folder = fstatSync(fd);
			if (folder.uid !== process.getuid?.() || (folder.mode & 0o022) !== 0) return refused();
			path = join("/proc/self/fd", String(fd), child);
		}
		const before = lstatSync(path, { bigint: true, throwIfNoEntry: false });
		if (!before) return unlimited();
		if (!before.isFile() || before.nlink !== 1n || Number(before.uid) !== process.getuid?.() ||
			(before.mode & 0o077n) !== 0n || (before.mode & 0o400n) === 0n) return refused();
		const expected = join(dir, "sepia/provider-budget.json");
		const read = withNoLeaseWait(() => readRegularBytes(path, 4096, { follow: false, authorize: (actual) => actual === expected }));
		if (!("bytes" in read)) return refused();
		const after = lstatSync(expected, { bigint: true });
		if (before.dev !== after.dev || before.ino !== after.ino || before.ctimeNs !== after.ctimeNs ||
			after.size !== BigInt(read.bytes.length)) return refused();
		return parseLimits(read.bytes);
	} catch {
		return refused();
	} finally {
		for (const fd of held) closeSync(fd);
	}
}

// A JS number's shortest decimal spelling has at most 324 fractional
// places (Number.MIN_VALUE is 5e-324). Keep every digit through the sum.
const places = 324;
const scale = 10n ** BigInt(places);
function decimal(value: number): bigint {
	if (!Number.isFinite(value) || value < 0) return refused();
	const [mantissa, exponent = "0"] = value.toString().split("e");
	const [whole, fraction = ""] = mantissa.split(".");
	return BigInt(whole + fraction) * 10n ** BigInt(places + Number(exponent) - fraction.length);
}

function ceiling(amount: bigint, units = scale): number | null {
	const rounded = Number((amount + units - 1n) / units);
	return integer(rounded) ? rounded : null;
}

export function microUsd(usd: number): number {
	return ceiling(decimal(usd) * 1_000_000n) ?? refused();
}

function quote({ api, id, compat }: Tariff, amount: bigint): number | null {
	// pi-ai applies the actual Responses tier, even if none was requested.
	// Reserve priority/fast and keep the 5/2 multiplier exact until rounding.
	if (api === "openai-responses") {
		return id === "gpt-5.5" ? ceiling(amount * 5n, scale * 2n) : ceiling(amount * 2n);
	}
	// The response may select another model with an independent cost table.
	if (api === "anthropic-messages" && compat && "allowedFallbackModels" in compat) {
		const fallbacks = compat.allowedFallbackModels;
		if (fallbacks !== undefined && (!Array.isArray(fallbacks) || fallbacks.length > 0)) return null;
	}
	return ceiling(amount);
}

/** Rates are USD per million tokens, equivalently micro-USD per token.
 * The SDK can charge a one-hour cache write at twice the input rate. */
export function reserveProvider(tariff: Tariff): Reservation {
	if (!tariff || !integer(tariff.contextWindow) || !tariff.contextWindow || !integer(tariff.maxTokens) || !tariff.maxTokens) return refused();
	const { contextWindow, cost } = tariff;
	// Responses omits the output parameter for some accounts. Reserve
	// a full extra window on that endpoint without inspecting credentials.
	const openAI = tariff.api === "openai-responses" || tariff.api === "openai-completions";
	const overrides = openAI && (tariff.samplingParams || tariff.samplingParamsByThinkingLevel);
	const mayOmit = tariff.api === "openai-responses" && (
		(tariff.provider === "openai" && tariff.baseUrl === "https://api.openai.com/v1") ||
		(tariff.compat && "supportsMaxOutputTokens" in tariff.compat && !tariff.compat.supportsMaxOutputTokens));
	const outputLimit = tariff.api === "openai-responses" ? Math.max(16, tariff.maxTokens) : tariff.maxTokens;
	const maxTokens = mayOmit || overrides ? Math.max(contextWindow, outputLimit) : outputLimit;
	const tokens = contextWindow + maxTokens;
	if (!integer(tokens) || !cost || typeof cost !== "object" || Array.isArray(cost)) return refused();
	const tiers = cost.tiers === undefined ? [] : cost.tiers;
	// The SDK compares numeric thresholds, including fractional ones. A
	// malformed optional table invalidates only the price projection.
	if (!Array.isArray(tiers) || tiers.some((tier) => !tier || !Number.isFinite(tier.inputTokensAbove))) return { tokens, microUsd: null };

	// Arbitrary sampling overrides can also retarget the model or service tier.
	let priced = !overrides;
	let highest = 0n;
	for (const tier of [cost, ...tiers]) {
		const [input, output, read, write] = [tier.input, tier.output, tier.cacheRead, tier.cacheWrite]
			.map((rate) => {
				// Optional tiers can be incomplete even with valid base pricing.
				if (rate === undefined || (tier !== cost && (!Number.isFinite(rate) || rate < 0))) return undefined;
				return decimal(rate);
			});
		if (!input || !output || read === undefined || write === undefined) {
			priced = false;
			continue;
		}
		const rate = [2n * input, read, write].reduce((a, b) => a > b ? a : b);
		const charge = rate * BigInt(contextWindow) + output * BigInt(maxTokens);
		if (charge > highest) highest = charge;
	}
	return { tokens, microUsd: priced ? quote(tariff, highest) : null };
}
