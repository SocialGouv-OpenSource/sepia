/** Public accounting fields of a final pi-ai assistant message.
 * A zero token total survives only to retain a positive reported charge.
 * In that case the token count is unknown. */
export type Usage = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	totalTokens: number;
	reasoning?: number;
	cacheWrite1h?: number;
	cost: { source: "provider" | "estimate"; usd: number } | null;
};

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function field(object: Record<string, unknown>, name: string): unknown {
	return Object.hasOwn(object, name) ? object[name] : undefined;
}

function count(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function costOf(raw: unknown): Usage["cost"] {
	if (!record(raw)) return null;
	const usd = field(raw, "total");
	const reported = field(raw, "totalFromProvider");
	if (typeof usd !== "number" || !Number.isFinite(usd) || usd < 0) return null;
	// pi-ai keeps catalog estimates in the individual cost fields even when
	// the provider supplies a different billed total.
	if (reported === true) return { source: "provider", usd };
	if (reported !== undefined && reported !== false) return null;
	// Unpriced catalog entries also produce a zero estimate.
	return usd > 0 ? { source: "estimate", usd } : null;
}

export function providerUsage(raw: unknown): Usage | null {
	if (!record(raw)) return null;
	const input = field(raw, "input");
	const output = field(raw, "output");
	const cacheRead = field(raw, "cacheRead");
	const cacheWrite = field(raw, "cacheWrite");
	const totalTokens = field(raw, "totalTokens");
	if (!count(input) || !count(output) || !count(cacheRead) || !count(cacheWrite) || !count(totalTokens)) return null;
	if (input + output + cacheRead + cacheWrite !== totalTokens) return null;

	const reasoning = field(raw, "reasoning");
	const cacheWrite1h = field(raw, "cacheWrite1h");
	if (reasoning !== undefined && (!count(reasoning) || reasoning > output)) return null;
	if (cacheWrite1h !== undefined && (!count(cacheWrite1h) || cacheWrite1h > cacheWrite)) return null;

	const cost = costOf(field(raw, "cost"));
	// The SDK initializes missing usage to all zeros.
	if (totalTokens === 0 && (cost?.source !== "provider" || cost.usd === 0)) return null;
	const usage: Usage = { input, output, cacheRead, cacheWrite, totalTokens, cost };
	if (reasoning !== undefined) usage.reasoning = reasoning;
	if (cacheWrite1h !== undefined) usage.cacheWrite1h = cacheWrite1h;
	return usage;
}
