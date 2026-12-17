const debit = "team budget debits both ceilings before dispatch and only releases confirmed usage";
const strict = "team budget rejects unpriced monetary calls and honors independent exact caps";
const pending = "team budget keeps estimates, unknowns, interruptions and orphaned reservations";
const pin = "team budget pins tighter operator limits even after a refused first call or file removal";
const active = "team budget imports prior admissions including running calls when limits first appear";
const excess = "team budget freezes an exceeded reservation and retains the larger observed exposure";
const lost = "team budget reconciles concurrent settlements exactly once even after a lost commit reply";
const overflow = "team budget isolates unsafe spend or aggregate counters without losing receipts";
const invalid = "team budget refuses broken balances or a mismatched last admission";
const migration = "team budget preserves legacy observations and charges on the first write";
const offline = "team budget requires explicit offline confirmation to carry orphaned legacy holds forward";
const live = "live token budget covers the lead delegate and switched classifier across reopen";
const concurrency = "live delegate reservation blocks the lead until token reconciliation";
const pricing = "provider reservations cover omitted output ceilings and unknown sampling overrides";
const bundle = "strict public runtime carries the provider ledger and usage projection";

function mutation(name, find, replace, expect, file = "supervisor/provider-balance.ts", test = "provider-team-budget") {
	return { name: "COST-B " + name, file, find, replace, expect, tests: ["test/" + test + ".test.ts"] };
}
const store = (name, find, replace, expect) => mutation(name, find, replace, expect, "supervisor/provider-accounting.ts");
const tariff = (name, find, replace) => mutation(name, find, replace, pricing, "supervisor/provider-budget.ts", "provider-budget");

export const teamBudgetMutations = [
	tariff("assume Responses always sends output limits", "mayOmit || overrides", "overrides"),
	tariff("miss the direct OpenAI endpoint", 'tariff.provider === "openai"', "false"),
	tariff("miss omitted output in compatibility options", "!tariff.compat.supportsMaxOutputTokens", "false"),
	tariff("trust sampling overrides", "let priced = !overrides", "let priced = true"),
	tariff("miss per-level overrides", " || tariff.samplingParamsByThinkingLevel", ""),
	mutation("omit model bounds on live calls", ",adapter,authority.model);", ",adapter);", live, "supervisor/product-models.ts", "provider-accounting-live"),
	mutation("lend pending tokens to a sibling", "maxTokens - b.committed.tokens - b.held.tokens", "maxTokens - b.committed.tokens", concurrency, "supervisor/provider-balance.ts", "provider-accounting-live"),
	mutation("erase prior token limit", "tighter(b.limits.maxTokens, configured.maxTokens)", "configured.maxTokens", pin),
	mutation("erase prior money limit", "tighter(b.limits.maxMicroUsd, configured.maxMicroUsd)", "configured.maxMicroUsd", pin),
	mutation("raise a pinned limit", "Math.min(prior, next)", "Math.max(prior, next)", pin),
	mutation("ignore token spend", "maxTokens - b.committed.tokens", "maxTokens", debit),
	mutation("ignore monetary spend", "maxMicroUsd - b.committed.microUsd", "maxMicroUsd", debit),
	mutation("lend pending spend", " - b.held.microUsd)", ")", debit),
	mutation("omit token ceiling", "quote.tokens > remaining.tokens", "false", strict),
	mutation("omit monetary ceiling", "quote.microUsd > remaining.microUsd", "false", strict),
	mutation("reject exact token capacity", "quote.tokens > remaining.tokens", "quote.tokens >= remaining.tokens", debit),
	mutation("reject exact monetary capacity", "quote.microUsd > remaining.microUsd", "quote.microUsd >= remaining.microUsd", debit),
	mutation("fund unpriced models", "!quote?.microUsd || ", "!quote || ", strict),
	mutation("forget unresolved admission count", "b.calls++;", "", debit),
	mutation("forget unpriced exposure", "else b.unknownCost++;", "", strict),
	mutation("refund tokens after failure", "completed && tokens > 0", "tokens > 0", pending),
	mutation("refund charged failure", "completed && price !== null", "price !== null", pending),
	mutation("refund estimates", ' && usage?.cost?.source === "provider"', "", pending),
	mutation("ignore reported amounts", "b.committed.microUsd + price", "b.committed.microUsd", debit),
	mutation("drop token overrun", "tokens > quote.tokens", "false", excess),
	mutation("drop cost overrun", "price > reservedPrice", "false", excess),
	mutation("ignore larger failed token receipt", "b.held.tokens - quote.tokens + tokens", "b.held.tokens", excess),
	mutation("ignore larger failed monetary receipt", "b.held.microUsd - reservedPrice + price", "b.held.microUsd", excess),
	mutation("double count overruns", "b.overruns++;", "b.overruns+=2;", excess),
	mutation("keep spending after token breach", " || b.tokenOverruns", "", excess),
	mutation("keep spending after monetary breach", " || b.costOverruns", "", excess),
	mutation("allow monetary overflow to cancel settlement", "catch { b.costOverflow = true; }", "catch { return invalid(); }", overflow),
	mutation("silently round exposure", "if (!amount(committed + held))", "if (false)", overflow),
	mutation("allow negative balance", " && v >= 0", "", invalid),
	mutation("accept nonboolean overflow flags", 'typeof b.costOverflow !== "boolean"', "false", invalid),
	mutation("accept malformed limits", "!amount(limits.maxMicroUsd)", "false", invalid),
	mutation("trust impossible counts", "Math.max(unknownTokens, unknownCost, overruns) > calls", "false", invalid),
	store("omit the budget transaction", "if (balance && !reserve(balance, limits, quote))", "if (false)", debit),
	store("lose rejected cap write", "save(db, a.session, balance);\n\t\t\treturn null;", "return null;", pin),
	store("ignore historical charges", "limited(limits) ? history(db, a.session, false)", "limited(limits) ? emptyBalance()", active),
	store("discard prior identity", "row.throughId !== latest(db, session)", "false", invalid),
	store("skip ledger debit", "if (balance) save(db, a.session, balance);", "", debit),
	store("lose reconciled amounts", 'reconcile(balance, quote, state === "completed", usage);', "", debit),
	store("apply lost receipt twice", "if (!same) return refused();\n\t\t\t\treturn;", "if (!same) return refused();", lost),
	store("trust malformed token quote", "!positive(tokens) || ", "", invalid),
	store("trust malformed cost quote", "cost !== null && !positive(cost)", "false", invalid),
	store("forget quote on persisted calls", "reservation: reservation(reservedTokens, reservedMicroUsd)", "reservation:null", debit),
	store("discard the admission tariff", "tariff ? reserveProvider(tariff) : null", "null", debit),
	store("skip session validation on budget view", "if (!uuid(session)) return refused();\n\tconst value = ledger", "const value = ledger", pin),
	store("refuse COST-A migration", 'legacy && access === "admit"', "false", migration),
	store("migrate while previous broker is active", "if (db.prepare(\"SELECT 1 FROM calls WHERE state = 'pending' LIMIT 1\").get()) return refused();", "", migration),
	store("omit stopped owner confirmation", " || confirmation.ownersStopped !== true", "", offline),
	store("omit latest admission at cutover", " || actual.lastId !== confirmation.lastId", "", offline),
	store("omit unresolved count at cutover", "actual.pending !== confirmation.pending || ", "", offline),
	store("lose imported receipt", 'if (call.state !== "pending") reconcile', "if (false) reconcile", migration),
	...["provider-budget", "provider-balance"].map((name) =>
		mutation("omit packaged " + name, '"supervisor/' + name + '.ts", ', "", bundle, "scripts/payload.mjs", "payload")),
];
