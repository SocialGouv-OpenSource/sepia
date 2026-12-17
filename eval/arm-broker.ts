/**
 * Meter one strict session per trial. Only the trusted host knows the private
 * agent directory, chosen outside the trial workspace before the launch.
 * The launch must resolve after the strict controller and its children exit.
 * This adapter neither starts a product itself nor enables a real arm.
 */
import { lstatSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { providerTotals } from "../supervisor/provider-accounting.ts";
import { SessionModelStore } from "../supervisor/session-model-store.ts";
import { type Arm, type ArmRequest, type ArmResult, ArmUnavailable } from "./arms.ts";

type Launch = (request: ArmRequest) => Promise<{ session: string; result: ArmResult }>;
const active = new Set<string>();
const unavailable = (): never => { throw new ArmUnavailable("The strict trial's provider accounting is unavailable"); };

function privateDirectory(path: string) {
	const stat = lstatSync(path);
	if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) return unavailable();
	return stat;
}

function measured(agent: string, id: string): Pick<ArmResult, "usage" | "usageComplete" | "tokenLowerBound"> {
	const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, totalTokens, costSource, costUsd, usageComplete } = providerTotals(agent, id);
	if (costSource === null || costUsd === null) {
		// An unpriced call is not a free call. A known token count can
		// nevertheless establish that the trial exceeded its token budget.
		return { usage: undefined, usageComplete: false, ...(totalTokens > 0 ? { tokenLowerBound: totalTokens } : {}) };
	}
	return {
		usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, totalTokens, costSource, costUsd },
		usageComplete,
	};
}

export function brokerArm(agentFor: (request: ArmRequest) => string, launch: Launch): Arm {
	const started = new Set<string>();
	return {
		async run(request) {
			const { workspace, runId } = request;
			try {
				if (started.has(runId)) return unavailable();
				started.add(runId);
				const agent = agentFor(request);
				if (realpathSync(workspace) !== workspace || realpathSync(agent) !== agent ||
					agent === sep || workspace === sep || workspace.startsWith(agent + sep) ||
					agent === workspace || agent.startsWith(workspace + sep) || active.has(agent)) return unavailable();
				const before = privateDirectory(agent);
				const host = join(agent, "sepia");
				if (lstatSync(host, { throwIfNoEntry: false })) privateDirectory(host);
				const registry = join(host, "session-model-bindings.json");
				if (lstatSync(registry, { throwIfNoEntry: false }) ||
					lstatSync(join(host, "provider-usage-v1"), { throwIfNoEntry: false })) return unavailable();

				active.add(agent);
				try {
					const { session, result } = await launch(request);
					const after = privateDirectory(agent);
					if (before.dev !== after.dev || before.ino !== after.ino) return unavailable();
					privateDirectory(host);
					// The trailer is not an accounting identity. Resolve it through
					// the host registry and refuse a trial spanning several sessions.
					const owner = new SessionModelStore(agent).get(workspace, session);
					if (!owner) return unavailable();
					const data = readRegularBytes(registry, 1 << 20, { follow: false });
					if (!("bytes" in data)) return unavailable();
					const { records } = JSON.parse(data.bytes.toString("utf8"));
					if (!Array.isArray(records) || records.length !== 1 || records[0]?.id !== owner.id) return unavailable();

					const { stop, model, commands, commandsComplete, refusedCalls, interventions } = result;
					return { stop, model, commands, commandsComplete, refusedCalls, interventions, ...measured(agent, owner.id) };
				} finally {
					active.delete(agent);
				}
			} catch {
				// Neither launcher diagnostics nor paths from the host reach the report.
				return unavailable();
			}
		},
	};
}
