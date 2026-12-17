/** Strict host operator commands. No worker or provider is needed to read or
 * tighten an existing session's budget. */
import type { Writable } from "node:stream";
import { SessionPaths } from "../gui/session-paths.ts";
import { budgetChange, type BudgetChange, type BudgetReport } from "./provider-monitor.ts";

export type BudgetCLIAction = { mode: "budget"; session: string } & (
	| { action: "show" | "watch" }
	| { action: "set"; change: BudgetChange }
);

const names = new SessionPaths("/session", "/project");
const refused = (): never => { throw new Error("SEPIA_BUDGET_CLI_REFUSED"); };

export function budgetInvocation(args: string[]): BudgetCLIAction {
	if (!Array.isArray(args) || args.length > 8 || args.some((word) => typeof word !== "string")) return refused();
	const [self, group, flag, session, action, revision, assignments, confirm] = args;
	if (self !== "self" || group !== "budget" || flag !== "--session" || typeof session !== "string" ||
		!names.holds("/session/" + session)) return refused();
	if (args.length === 5 && (action === "show" || action === "watch")) return { mode: "budget", session, action };
	if (action !== "set" || confirm !== "--confirm" || !assignments || assignments.length > 49) return refused();

	const input: Record<string, unknown> = { action, revision, confirm: true };
	for (const item of assignments.split(",")) {
		const match = /^(tokens|microUsd)=(0|[1-9][0-9]{0,15})$/.exec(item);
		if (!match) return refused();
		const name = match[1] === "tokens" ? "maxTokens" : "maxMicroUsd";
		if (Object.hasOwn(input, name)) return refused();
		input[name] = match[2];
	}
	return { mode: "budget", session, action, change: budgetChange(input) };
}

// Await the write callback even below the stream's high water mark. At most
// one line is outstanding. An output error or a signal wakes either wait.
function wait(signal: AbortSignal, ms: number, write?: (done: () => void) => void): Promise<void> {
	return new Promise((resolve, reject) => {
		const finish = (failed: boolean) => {
			clearTimeout(timer);
			signal.removeEventListener("abort", stop);
			if (failed) reject(new Error("SEPIA_BUDGET_CLI_REFUSED"));
			else resolve();
		};
		const stop = () => finish(false);
		const timer = setTimeout(() => finish(write !== undefined), ms);
		signal.addEventListener("abort", stop, { once: true });
		try { write?.(stop); }
		catch { finish(true); }
	});
}

export async function runBudgetCLI(
	action: BudgetCLIAction,
	read: (change?: BudgetChange) => BudgetReport,
	output: Writable,
	signal: AbortSignal,
): Promise<number> {
	if (!output.writable) return refused();
	const failure = new AbortController();
	const stop = () => failure.abort();
	const stopped = AbortSignal.any([signal, failure.signal]);
	let applied = false;
	output.on("error", stop);
	output.on("close", stop);
	try {
		let previous = "";
		while (!stopped.aborted) {
			const report = action.action === "set" ? read(action.change) : read();
			applied = action.action === "set";
			if (stopped.aborted) break;
			const line = JSON.stringify(report) + "\n";
			if (line !== previous) {
				await wait(stopped, 5_000, (done) => {
					// A failed write emits error after its callback.
					output.write(line, (error) => { if (!error) done(); });
				});
				previous = line;
			}
			if (action.action !== "watch" || stopped.aborted) break;
			await wait(stopped, 2_000);
		}
		if (failure.signal.aborted || (signal.aborted && action.action !== "watch")) return refused();
		return 0;
	} catch (error) {
		// Once the host has written the ceiling, a broken output is no proof
		// of a refusal. Ask the operator to read it back without retrying.
		if (applied) throw new Error("SEPIA_BUDGET_UNCONFIRMED");
		throw error;
	} finally {
		output.off("error", stop);
		output.off("close", stop);
	}
}
