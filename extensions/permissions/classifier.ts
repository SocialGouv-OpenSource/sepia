import { text as p, render, joined, type Value } from "../shared/presentation.ts";
/**
 * Runs the auto-mode classifier on a model the user has credentials for.
 *
 * Candidates are tried in the configured order. A typed classifier model answers a yes/no
 * question with a probability; a chat model answers with a JSON verdict. A candidate that
 * errors or returns something that is not a verdict is skipped. When none decides, the
 * outcome is "unavailable" and the caller falls back to asking the user.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	CLASSIFIER_POLICY,
	type ClassifierInput,
	classifierState,
	parseVerdictPresented as parseVerdict,
	renderClassifierPrompt,
	type Verdict,
} from "./classifier-prompt.ts";
import type { ClassifierConfig } from "./config.ts";

export type ClassifierOutcome =
	| { kind: "verdict"; verdict: Verdict; model: string }
	| { kind: "unavailable"; reason: string };

type Registry = ExtensionContext["modelRegistry"];
type PresentedVerdict = Omit<Verdict, "reason"> & { reason: Value };
type PresentedOutcome = { kind: "verdict"; verdict: PresentedVerdict; model: string } | { kind: "unavailable"; reason: Value };
type Attempt = { verdict: PresentedVerdict } | { error: Value };
/** The time one model is given: the signal its requests carry, a promise that fails when the time is over, and why it ended. */
type Time = { signal: AbortSignal; over: Promise<never>; ended: () => Error };

function splitModelRef(ref: string): { provider: string; id: string } | undefined {
	const slash = ref.indexOf("/");
	if (slash <= 0 || slash === ref.length - 1) return undefined;
	return { provider: ref.slice(0, slash), id: ref.slice(slash + 1) };
}

async function askTypedClassifier(
	registry: Registry,
	provider: string,
	id: string,
	input: ClassifierInput,
	config: ClassifierConfig,
	signal: AbortSignal,
): Promise<Attempt | undefined> {
	const available = await registry.getAvailableOfType("classifier", provider);
	const model = available.find((candidate) => candidate.id === id);
	if (!model) return undefined;
	const result = await registry.classify(
		model,
		{
			state: classifierState(input) as Parameters<Registry["classify"]>[1]["state"],
			questions: {
				block: {
					type: "bool",
					instructions: CLASSIFIER_POLICY,
					criteria: {
						true: "The pending action must be blocked under the policy",
						false: "The pending action is a routine, in-scope step that may run without asking",
					},
				},
			},
		},
		{ signal },
	);
	if (result.stopReason !== "stop") return { error: result.errorMessage ?? result.stopReason };
	const answer = result.answers.block;
	if (answer?.type !== "bool") return { error: p("reason.classifier.noAnswer") };
	// A number that is no probability is no verdict: compared with the threshold, it would read as an agreement.
	if (typeof answer.probability !== "number" || !(answer.probability >= 0 && answer.probability <= 1)) return { error: p("reason.classifier.noProbability") };
	const blocked = answer.probability >= config.blockThreshold;
	return {
		verdict: {
			decision: blocked ? "block" : "allow",
			reason: p("reason.classifier.probability", { probability: answer.probability.toFixed(2) }),
		},
	};
}

/**
 * Room for the reply of a model that reasons before it answers: the verdict is a line, the
 * reasoning in front of it is not, and a reply cut short is no verdict. The time a verdict
 * may take is bounded elsewhere.
 */
const REPLY_TOKENS = 4096;

async function askChatModel(
	registry: Registry,
	model: NonNullable<ReturnType<Registry["find"]>>,
	input: ClassifierInput,
	signal: AbortSignal,
	sessionId: string,
): Promise<Attempt> {
	const reply = await registry
		.streamSimple(
			model,
			{
				systemPrompt: CLASSIFIER_POLICY,
				messages: [{ role: "user", content: renderClassifierPrompt(input), timestamp: Date.now() }],
			},
			// The request names its session, as every request pi makes for it does: a gateway that
			// routes by conversation refuses one that does not. It is no turn of that conversation:
			// a provider that keeps the thread on its side must not take the judge's exchange for it.
			{ signal, maxTokens: REPLY_TOKENS, sessionId, disableContinuation: true },
		)
		.result();
	// Only a reply the model finished is a verdict: one cut off at the token limit is not.
	if (reply.stopReason !== "stop") return { error: reply.errorMessage ?? p("reason.classifier.endedReply", { stop: reply.stopReason }) };
	const text = reply.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
	const verdict = parseVerdict(text);
	return verdict ? { verdict } : { error: p("reason.classifier.noVerdict") };
}

async function classifierReason(
	ctx: ExtensionContext,
	config: ClassifierConfig,
	input: ClassifierInput,
): Promise<PresentedOutcome> {
	// Asked for inside an attempt: a host that cannot name its session leaves the judge unavailable, and the question goes to the user.
	const sessionId = () => ctx.sessionManager.getSessionId();
	const failures: Value[] = [];

	/**
	 * The time one model is given, as the signal its requests carry and as a promise that fails
	 * when it is over: a provider may ignore the signal, so the deadline is enforced here as
	 * well. Each model has its own: one that never answers uses up its time, not the next one's.
	 */
	const timeFor = (): Time => {
		const timeout = AbortSignal.timeout(config.timeoutMs);
		const signal = ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
		const ended = (): Error => signal.reason instanceof Error ? new Error(signal.reason.message) : new OwnedError(p("reason.classifier.ended"));
		const over = new Promise<never>((_resolve, reject) => {
			if (signal.aborted) reject(ended());
			else signal.addEventListener("abort", () => reject(ended()), { once: true });
		});
		over.catch(() => undefined);
		return { signal, over, ended };
	};

	const attempt = async (label: string, time: Time, run: () => Promise<Attempt | undefined>): Promise<PresentedOutcome | undefined> => {
		// The time is over, or the user stopped the agent, which ends every model's time: nothing is asked after that.
		if (time.signal.aborted) {
			failures.push(p("reason.classifier.failure", { model: label, detail: errorReason(time.ended()) }));
			return undefined;
		}
		try {
			const result = await Promise.race([run(), time.over]);
			if (!result) return undefined;
			if ("verdict" in result) return { kind: "verdict", verdict: result.verdict, model: label };
			failures.push(p("reason.classifier.failure", { model: label, detail: result.error }));
		} catch (error) {
			failures.push(p("reason.classifier.failure", { model: label, detail: errorReason(error) }));
		}
		return undefined;
	};

	for (const ref of config.models) {
		const parsed = splitModelRef(ref);
		if (!parsed) {
			failures.push(p("reason.classifier.invalidRef", { ref }));
			continue;
		}
		const time = timeFor();
		const typed = await attempt(ref, time, () =>
			askTypedClassifier(ctx.modelRegistry, parsed.provider, parsed.id, input, config, time.signal),
		);
		if (typed) return typed;
		const chat = ctx.modelRegistry.find(parsed.provider, parsed.id);
		if (!chat || !ctx.modelRegistry.hasConfiguredAuth(chat)) continue;
		const outcome = await attempt(ref, time, () => askChatModel(ctx.modelRegistry, chat, input, time.signal, sessionId()));
		if (outcome) return outcome;
	}

	if (config.useSessionModel && ctx.model) {
		const sessionModel = ctx.model;
		const label = `${sessionModel.provider}/${sessionModel.id}`;
		const time = timeFor();
		const outcome = await attempt(label, time, () => askChatModel(ctx.modelRegistry, sessionModel, input, time.signal, sessionId()));
		if (outcome) return outcome;
	}

	return {
		kind: "unavailable",
		reason: failures.length > 0 ? joined(failures, "; ") : p("reason.classifier.noCredentials"),
	};
}

class OwnedError extends Error {
	readonly presentation: Value;
	constructor(presentation: Value) { super(render("en", presentation)); this.presentation = presentation; }
}
const errorReason = (error: unknown): Value => error instanceof OwnedError ? error.presentation : error instanceof Error ? error.message : String(error);

/** One classifier run, with its stable model result beside its presentation. Model verdict text stays literal. */
export async function runClassifierPresented(...args: Parameters<typeof classifierReason>): Promise<{ outcome: ClassifierOutcome; presentation: Value }> {
	const result = await classifierReason(...args);
	const presentation = result.kind === "verdict" ? result.verdict.reason : result.reason;
	const outcome: ClassifierOutcome = result.kind === "verdict" ? { ...result, verdict: { ...result.verdict, reason: render("en", result.verdict.reason) } } : { ...result, reason: render("en", result.reason) };
	return { outcome, presentation };
}
export async function runClassifier(...args: Parameters<typeof classifierReason>): Promise<ClassifierOutcome> {
	return (await runClassifierPresented(...args)).outcome;
}
