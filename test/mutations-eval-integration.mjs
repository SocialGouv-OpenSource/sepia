const floor = "keeps the broker token floor without inventing a price or a complete run";
const image = "refuses an unsealed descriptor and a sealed image outside the pin";
const guard = (name, file, find, replace, expect) => ({
	name: "EVAL " + name, file: "eval/" + file + ".ts", find, replace, expect,
	tests: [expect === floor ? "test/eval-run.test.ts" : "test/eval-confine.test.ts"],
});
export const mutations = [
	{ name: "EVAL retain stale stop on oversized session record", file: "eval/arm-session.ts",
		find: "seen.passedOver++;\n\t\t\t\t\t\tseen.lastStop = undefined;", replace: "seen.passedOver++;",
		expect: "forgets an earlier stop after a record too large for the session reader", tests: ["test/eval-arm-session.test.ts"] },
	{ name: "EVAL publish contradictory usage", file: "eval/run.ts", find: "!usageUnreadable && usage !== null", replace: "usage !== null",
		expect: "keeps contradictory usage out of the report", tests: ["test/eval-run.test.ts"] },
	{ name: "EVAL reopen the script after preflight", file: "eval/run.ts", find: 'JSON.parse(steps.toString("utf8"))',
		replace: 'JSON.parse(readBoundedFile(stepsFileOf(configuration, file), 8 << 20).toString("utf8"))',
		expect: "runs the verified bytes even when no file remains at the script path", tests: ["test/eval-run.test.ts"] },
	...[' || typeof record.type !== "string") {', 'if (typeof message?.role !== "string" || !message.role.length) {'].map((find, index) => ({
		name: "EVAL retain stale stop on " + (index ? "missing message" : "missing record type"), file: "eval/arm-session.ts", find,
		replace: index ? "if (false) {" : ") {", expect: "invalidates an earlier stop when the final answer is cut or unreadable",
		tests: ["test/eval-arm-session.test.ts"],
	})),
	guard("overlook missing prices above token limit", "run", "tokenLowerBound: lower,", "", floor),
	guard("accept malformed token floor", "run", "!Number.isSafeInteger(lower) || ", "", floor),
	guard("reject an exact token fit", "classify", "run.tokenLowerBound > run.budget.tokens", "run.tokenLowerBound >= run.budget.tokens", floor),
	guard("skip kernel seals", "confine", " || !sealed(fd)", "", image),
	guard("omit the sealed image pin", "confine", "if (pin && pin.digest", "if (false && pin.digest", image),
];
