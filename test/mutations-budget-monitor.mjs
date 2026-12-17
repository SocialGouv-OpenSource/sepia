const edit = "budget changes require explicit confirmation and exact decimal fields";
const live = "budget monitoring separates holds, reports and estimates on each settlement";
const change = "budget ceilings bind a revision to one session and preserve in-flight debits";
const forecast = "budget alerts use both dimensions and conservative forecast boundaries";
const overflow = "budget monitoring retains overrun and overflow warnings after tightening";
const lost = "budget changes report unconfirmed publication on a lost commit reply and never retry";
const poll = "budget polling visits only pending and new receipts despite unrelated ledger writes";
const mutation = (name, find, replace, expect, file = "supervisor/provider-monitor.ts") =>
	({ name: "COST-C " + name, find, replace, expect, file, tests: ["test/provider-monitor.test.ts"] });
const ledger = (name, find, replace, expect) => mutation(name, find, replace, expect, "supervisor/provider-accounting.ts");
const rejected = "budget CLI distinguishes a stale review and a lost acknowledgement";
const run = (name, find, replace, file, expect, test) =>
	({ name: "COST-C " + name, find, replace, expect, file: "supervisor/" + file + ".ts", tests: ["test/" + test + ".test.ts"] });
export const mutations = [
	ledger("call a read an uncertain write", 'access === "admit" && !allowUpgrade', '!allowUpgrade', lost),
	run("permit a revoked budget interface", "if(this.#revoked||this.#changing)return refused();", "", "live-models", "live token budget covers the lead delegate and switched classifier across reopen", "provider-accounting-live"),
	run("drop active model forecast", "budgetReport(this.#agent,record.id,forecast,change)", "budgetReport(this.#agent,record.id,null,change)", "product-models", "live token budget covers the lead delegate and switched classifier across reopen", "provider-accounting-live"),
	run("misreport a dropped acknowledgement", "if (applied) throw", "if (false) throw", "budget-cli", rejected, "budget-cli"),
	run("hide a stale operator revision", 'error.message==="SEPIA_BUDGET_STALE"', 'false', "public-start", rejected, "budget-cli"),
	run("hide an uncertain operator update", 'error.message==="SEPIA_BUDGET_UNCONFIRMED"', 'false', "public-start", rejected, "budget-cli"),
	mutation("accept non-string budgets", 'typeof value === "string" && ', "", edit),
	mutation("allow unsafe decimals", " && Number.isSafeInteger(Number(value))", "", edit),
	mutation("permit unknown budget fields", "if (fields.some(", "if (false && fields.some(", edit),
	mutation("allow an empty limit choice", 'if (!fields.includes("maxTokens") && !fields.includes("maxMicroUsd"))', "if (false)", edit),
	mutation("skip host confirmation", "confirm !== true || ", "", edit),
	mutation("allow another budget operation", 'action !== "set" || ', "", edit),
	mutation("drop decimal spelling", "/^(0|[1-9][0-9]{0,15})$/.test(value)", "true", edit),
	mutation("treat empty view as unconfirmed set", "input === undefined ?", "false ?", live),
	mutation("discard monetary selection", "Number(change.maxMicroUsd)", "null", change),
	mutation("ignore forecast token ceiling", "Math.min(calls, n)", "n", change),
	mutation("inflate remaining calls", "BigInt(room) / BigInt(price)", "BigInt(room) / BigInt(price) + 1n", forecast),
	mutation("omit 80 percent warning", "5n <= BigInt(limit)", "5n < BigInt(limit)", forecast),
	mutation("deny an exact fit", "price > room", "price >= room", forecast),
	mutation("ignore unpriced admission", '!price ? "unpriced"', 'false ? "unpriced"', forecast),
	mutation("miss exhausted budget", 'room === 0 ? "exhausted"', 'false ? "exhausted"', change),
	mutation("ignore overrun", 'overrun ? "overrun"', 'false ? "overrun"', overflow),
	mutation("hide overflow", 'overflow ? "overflow"', 'false ? "overflow"', overflow),
	ledger("skip account revision", "change.revision !== current.revision", "false", change),
	ledger("reuse revision for other session", "[session, limits.maxTokens, limits.maxMicroUsd]", "[limits.maxTokens, limits.maxMicroUsd]", change),
	ledger("ignore revisions of money limits", "limits.maxTokens, limits.maxMicroUsd]", "limits.maxTokens]", forecast),
	ledger("permit funding on edit", "prior !== null && next > prior", "false", change),
	ledger("accept unchanged policy", "if (!lowered) return refused();", "", change),
	ledger("skip policy save", "save(db, session, data.balance);", "", change),
	ledger("drop pending receipts from report", "amounts.pending = pending.size;", "", live),
	ledger("stop watching admitted calls", 'if (state === "pending") pending.add(id);', "", live),
	ledger("omit early debits", "reserve(balance, unbounded, quote);", "", live),
	ledger("count uncertain calls as completed", 'if (state === "uncertain") amounts.uncertain++;', "", live),
	ledger("omit missing cost", "amounts.missingCost++;", "{}", live),
	ledger("omit missing tokens", "amounts.missingTokens++;", "{}", live),
	ledger("show estimates as confirmed charges", 'usage.cost.source === "provider") amounts.providerUsd', 'true) amounts.providerUsd', live),
	ledger("lose priced settlement", "amounts.missingCost--;", "", live),
	ledger("lose token settlement", "amounts.missingTokens--;", "", live),
	ledger("publish mutable aggregate", "return structuredClone(result);", "return result;", live),
	ledger("report failed acknowledgement as refusal", "if (publishingBudget) throw", "if (false) throw", lost),
	ledger("rebuild every monitored page", "previous.tail === tail(previous.data.through)", "false", poll),
	ledger("ignore pending settlement", "const ids = [...data.pending];", "const ids = [];", poll),
];
