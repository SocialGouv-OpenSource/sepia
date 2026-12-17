/** Trusted host surface shared by the strict CLI and GUI. No worker-supplied
 * identity, model, route, price, path or transcript is accepted here. */
import { budgetSnapshot } from "./provider-accounting.ts";
import type { Reservation } from "./provider-budget.ts";

export type BudgetChange = {
	action: "set"; revision: string; confirm: true; maxTokens?: string; maxMicroUsd?: string;
};
type Alert = {
	dimension: "tokens" | "microUsd";
	reason: "overflow" | "overrun" | "unknown" | "exhausted" | "unpriced" | "insufficient" | "near";
};
const invalid = (): never => { throw new Error("SEPIA_BUDGET_REFUSED"); };
const valid = (value: unknown) => typeof value === "string" && /^(0|[1-9][0-9]{0,15})$/.test(value) && Number.isSafeInteger(Number(value));

/** Keep decimal digits through JSON parsing. Zero explicitly stops admission. */
export function budgetChange(value: unknown): BudgetChange {
	if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
	const fields = Object.keys(value);
	if (fields.some(k => !["action", "revision", "confirm", "maxTokens", "maxMicroUsd"].includes(k))) return invalid();
	const { action, revision, confirm, maxTokens, maxMicroUsd } = { ...value } as Partial<BudgetChange>;
	if (action !== "set" || confirm !== true || typeof revision !== "string" || !/^[0-9a-f]{96}$/.test(revision)) return invalid();
	if (!fields.includes("maxTokens") && !fields.includes("maxMicroUsd")) return invalid();
	if (fields.includes("maxTokens") && !valid(maxTokens) || fields.includes("maxMicroUsd") && !valid(maxMicroUsd)) return invalid();
	return { action, revision, confirm, ...(maxTokens === undefined ? {} : { maxTokens }), ...(maxMicroUsd === undefined ? {} : { maxMicroUsd }) };
}

export function budgetReport(dir: string, session: string, quote: Reservation | null, input?: BudgetChange) {
	const change = input === undefined ? undefined : budgetChange(input);
	const { view, amounts, revision } = budgetSnapshot(dir, session, change && {
		revision: change.revision, limits: {
			maxTokens: change.maxTokens === undefined ? null : Number(change.maxTokens),
			maxMicroUsd: change.maxMicroUsd === undefined ? null : Number(change.maxMicroUsd),
		},
	});
	const alerts: Alert[] = [];
	let calls: number | null = null;
	for (const dimension of ["tokens", "microUsd"] as const) {
		const tokens = dimension === "tokens";
		const limit = tokens ? view.limits.maxTokens : view.limits.maxMicroUsd;
		const room = view.remaining[dimension];
		const price = quote?.[dimension];
		const overflow = tokens ? view.tokenOverflow : view.costOverflow;
		const overrun = tokens ? view.tokenOverruns : view.costOverruns;
		const unknown = tokens ? view.unknownTokens : view.unknownCost;
		if (room !== null) {
			const n = price ? Number(BigInt(room) / BigInt(price)) : 0;
			calls = calls === null ? n : Math.min(calls, n);
		}
		const reason = overflow ? "overflow" : overrun ? "overrun"
			: limit === null || room === null ? null : unknown ? "unknown" : room === 0 ? "exhausted"
			: !price ? "unpriced" : price > room ? "insufficient"
			: BigInt(room) * 5n <= BigInt(limit) ? "near" : null;
		if (reason) alerts.push({ dimension, reason });
	}
	// Explicit allowlist. In particular no account, agent or model identifiers,
	// request data, lease handles or individual receipts cross this boundary.
	return {
		version: 1 as const, revision, calls: view.calls, ...amounts,
		limits: view.limits, held: view.held, committed: view.committed, remaining: view.remaining,
		forecast: quote && { tokens: quote.tokens, microUsd: quote.microUsd, calls }, alerts,
	};
}

export type BudgetReport = ReturnType<typeof budgetReport>;
