const names = "budget CLI admits exact commands for one transcript basename";
const change = "budget CLI requires a confirmed revision and unique safe decimal limits";
const single = "budget CLI prints a single report and never retries a refused update";
const watch = "budget CLI watch emits changes immediately and then every two seconds";
const pressure = "budget CLI watch aborts a blocked write without accumulating more reports";
const timeout = "budget CLI bounds output waits and rejects broken pipes";

function mutation(name, find, replace, expect) {
	return { name: "COST-C budget CLI " + name, file: "supervisor/budget-cli.ts", find, replace, expect, tests: ["test/budget-cli.test.ts"] };
}

export const budgetCLIMutations = [
	mutation("accept extra operator words", "args.length > 8", "args.length > 9", names),
	mutation("accept other entry points", 'self !== "self" || ', "", names),
	mutation("accept another operator group", 'group !== "budget" || ', "", names),
	mutation("skip the session marker", 'flag !== "--session" || ', "", names),
	mutation("accept session paths", '!names.holds("/session/" + session)', "false", names),
	mutation("permit options to read commands", "args.length === 5", "args.length >= 5", names),
	mutation("admit an unconfirmed update", 'confirm !== "--confirm" || ', "", change),
	mutation("allow an empty limit", 'if (!match) return refused();', 'if (!match) continue;', change),
	mutation("take a repeated limit twice", "if (Object.hasOwn(input, name)) return refused();", "", change),
	mutation("confuse monetary and token limits", '? "maxTokens" : "maxMicroUsd"', '? "maxMicroUsd" : "maxTokens"', change),
	mutation("trust raw revisions and large integers", "change: budgetChange(input)", "change: input", change),
	mutation("write too late to notice a closed output", "if (!output.writable) return refused();", "", single),
	mutation("read instead of setting", "read(action.change)", "read()", single),
	mutation("drop the record separator", 'JSON.stringify(report) + "\\n"', "JSON.stringify(report)", single),
	mutation("accept cancelled writes as successful", ' || (signal.aborted && action.action !== "watch")', "", single),
	mutation("emit unchanged reports", "line !== previous", "true", watch),
	mutation("miss activity at an unchanged ceiling", "line !== previous", "!previous || report.revision !== JSON.parse(previous).revision", watch),
	mutation("double the polling rate", "wait(stopped, 2_000)", "wait(stopped, 1_000)", watch),
	mutation("continue polling a saturated output", "if (!error) done(); });", "if (!error) done(); }); done();", pressure),
	mutation("finish a timed out write as successful", "finish(write !== undefined)", "finish(false)", timeout),
	mutation("shorten the output deadline", "wait(stopped, 5_000", "wait(stopped, 1_000", timeout),
	mutation("keep an output listener after watching", 'output.off("close", stop);', "", watch),
];
