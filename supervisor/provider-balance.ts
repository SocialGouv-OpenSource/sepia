/** Conservative exposure for one host session, in whole tokens and millionths
 * of a US dollar. Only a fully settled receipt can release a reservation. */
import { microUsd, type Limits, type Reservation } from "./provider-budget.ts";
import type { Usage } from "./provider-usage.ts";

export function emptyBalance() {
	return {
		calls: 0, limits: { maxTokens: null, maxMicroUsd: null } as Limits,
		committed: { tokens: 0, microUsd: 0 }, held: { tokens: 0, microUsd: 0 },
		tokenOverflow: false, costOverflow: false,
		unknownTokens: 0, unknownCost: 0, overruns: 0, tokenOverruns: 0, costOverruns: 0,
	};
}
export type Balance = ReturnType<typeof emptyBalance>;
const amount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const invalid = (): never => { throw new Error("SEPIA_PROVIDER_BALANCE_INVALID"); };

export function validateBalance(b: Balance): Balance {
	const { calls, committed, held, limits, unknownTokens, unknownCost, overruns, tokenOverruns, costOverruns } = b;
	if (typeof b.tokenOverflow !== "boolean" || typeof b.costOverflow !== "boolean") return invalid();
	if (![calls, committed.tokens, committed.microUsd, held.tokens, held.microUsd, unknownTokens, unknownCost,
		overruns, tokenOverruns, costOverruns, committed.tokens + held.tokens, committed.microUsd + held.microUsd].every(amount)) return invalid();
	if (limits.maxTokens !== null && !amount(limits.maxTokens) || limits.maxMicroUsd !== null && !amount(limits.maxMicroUsd)) return invalid();
	if (Math.max(unknownTokens, unknownCost, overruns) > calls || Math.max(tokenOverruns, costOverruns) > overruns ||
		overruns > tokenOverruns + costOverruns) return invalid();
	return b;
}

// A changed or removed defaults file cannot give an existing team more credit.
function tighter(prior: number | null, next: number | null) {
	return prior === null ? next : next === null ? prior : Math.min(prior, next);
}

export function budgetView(b: Balance, configured: Limits) {
	validateBalance(b);
	const maxTokens = tighter(b.limits.maxTokens, configured.maxTokens);
	const maxMicroUsd = tighter(b.limits.maxMicroUsd, configured.maxMicroUsd);
	const remaining = {
		tokens: maxTokens === null ? null : b.unknownTokens || b.tokenOverruns || b.tokenOverflow ? 0 : Math.max(0, maxTokens - b.committed.tokens - b.held.tokens),
		microUsd: maxMicroUsd === null ? null : b.unknownCost || b.costOverruns || b.costOverflow ? 0 : Math.max(0, maxMicroUsd - b.committed.microUsd - b.held.microUsd),
	};
	return { ...b, limits: { maxTokens, maxMicroUsd }, remaining };
}

// Overflow in one dimension cannot erase a valid receipt for the other.
// Preserve the last representable lower bound and freeze that dimension.
function credit(b: Balance, kind: "tokens" | "microUsd", committed: number, held: number) {
	if (kind === "tokens" ? b.tokenOverflow : b.costOverflow) return;
	if (committed < 0 || held < 0) return invalid();
	if (!amount(committed + held)) {
		if (kind === "tokens") b.tokenOverflow = true;
		else b.costOverflow = true;
		return;
	}
	b.committed[kind] = committed;
	b.held[kind] = held;
}

export function reserve(b: Balance, configured: Limits, quote: Reservation | null): boolean {
	const { limits, remaining } = budgetView(b, configured);
	b.limits = limits;
	if (remaining.tokens !== null && (!quote || quote.tokens > remaining.tokens)) return false;
	if (remaining.microUsd !== null && (!quote?.microUsd || quote.microUsd > remaining.microUsd)) return false;
	b.calls++;
	if (quote) credit(b, "tokens", b.committed.tokens, b.held.tokens + quote.tokens);
	else b.unknownTokens++;
	if (quote?.microUsd != null) credit(b, "microUsd", b.committed.microUsd, b.held.microUsd + quote.microUsd);
	else b.unknownCost++;
	validateBalance(b);
	return true;
}

export function reconcile(b: Balance, quote: Reservation | null, completed: boolean, usage: Usage | null) {
	const tokens = usage?.totalTokens ?? 0;
	let price: number | null = null;
	if (usage?.cost) {
		try { price = microUsd(usage.cost.usd); }
		catch { b.costOverflow = true; }
	}
	const reservedPrice = quote?.microUsd;
	const tokenExcess = !!quote && tokens > quote.tokens;
	const costExcess = reservedPrice != null && price !== null && price > reservedPrice;
	if (tokenExcess || costExcess) b.overruns++;
	if (tokenExcess) b.tokenOverruns++;
	if (costExcess) b.costOverruns++;

	if (completed && tokens > 0) {
		if (!quote) b.unknownTokens--;
		credit(b, "tokens", b.committed.tokens + tokens, b.held.tokens - (quote?.tokens ?? 0));
	} else if (tokenExcess) credit(b, "tokens", b.committed.tokens, b.held.tokens - quote.tokens + tokens);

	// An SDK estimate is evidence of a possible overrun, never a refund.
	if (completed && price !== null && usage?.cost?.source === "provider") {
		if (reservedPrice == null) b.unknownCost--;
		credit(b, "microUsd", b.committed.microUsd + price, b.held.microUsd - (reservedPrice ?? 0));
	} else if (costExcess && price !== null) credit(b, "microUsd", b.committed.microUsd, b.held.microUsd - reservedPrice + price);
	validateBalance(b);
}
