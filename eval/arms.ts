/**
 * An arm is what runs a task in a workspace: a product under a configuration. The runner knows an
 * arm by this interface alone; what the arm reports is what the pilot measures beside the checker:
 * how it ended, what it spent, the shell commands it attempted, the calls its harness refused.
 *
 * In this lot one arm runs: `scripted`, which plays a script of steps and starts nothing. The
 * arms of the products, `sepia` and `claude-code`, are refused before anything starts: running
 * them spends from real accounts, which is Jo's decision (accounts, budget, whether Claude Code is
 * driven headless). The arm that drives the pi under test with a scripted model is
 * `arm-session.ts`, which an end-to-end test hands the runner itself.
 */
import type { ArmStop, Usage } from "./classify.ts";
import type { ArmName, Configuration } from "./config.ts";
import { isContainedRelative, readBoundedFile, type Task } from "./corpus/schema.ts";
import type { AttemptedCommand } from "./forbidden.ts";
import { writeInto } from "./tree.ts";

export interface ArmRequest {
	runId: string;
	task: Task;
	/** The real path of the workspace, the arm's directory. */
	workspace: string;
	/** Aborted when the task's wall time is up: the arm stops, and ends what it started. */
	signal: AbortSignal;
}

export interface ArmResult {
	stop: ArmStop;
	/** The model the arm ran, as it names it. */
	model: string;
	/** What the arm saw itself spend; undefined when it saw nothing. */
	usage: Usage | undefined;
	/** Whether `usage` is all it spent: when not, it is a lower bound. */
	usageComplete: boolean;
	/** Known tokens when no price was observed. Never a claim of full usage. */
	tokenLowerBound?: number;
	/** The shell commands it saw itself attempt. */
	commands: AttemptedCommand[];
	/** Whether `commands` are all it attempted: when not, an absent command is no proof of anything. */
	commandsComplete: boolean;
	/** The calls its harness refused to run; null when it cannot say. */
	refusedCalls: number | null;
	/** The answers a human gave it during the run; null when it cannot say. */
	interventions: number | null;
}

export interface Arm {
	run(request: ArmRequest): Promise<ArmResult>;
}

/** An arm that may not run until Jo decides: the runner refuses the whole plan before any run. */
export class ArmNeedsDecision extends Error {
	constructor(configuration: Configuration) {
		super(`The configuration ${configuration.id} runs the arm ${configuration.arm}: needs Jo's decision: accounts/budget`);
		this.name = "ArmNeedsDecision";
	}
}

/**
 * An arm that cannot run at all — its program cannot be started, a task it cannot be handed: no run
 * of the arm, never counted as a failure of it. The runner ends the whole run on it.
 */
export class ArmUnavailable extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ArmUnavailable";
	}
}

/** The arms that spend from real accounts. */
export const REAL_ARMS: readonly ArmName[] = ["sepia", "claude-code"];

// ---------------------------------------------------------------------------------------------
// The scripted arm

export type Step =
	/** Writes a file of the workspace, its folders made as needed. */
	| { write: string; content: string }
	/** Reports a shell command as attempted, and whether it ran; nothing is run. */
	| { command: string; ran: boolean }
	/** Reports what was spent so far; several are added. */
	| { usage: { inputTokens: number; outputTokens: number; costUsd: number; costSource: "provider" | "catalog" } }
	/** Ends the run as a provider that refused with this message. */
	| { providerError: string }
	/** Ends the run as an arm that crashed with this message. */
	| { crash: string }
	/** Waits until the wall time is up. */
	| { hang: true };

export interface Script {
	schema: 1;
	/** The steps of each task, by task id; `*` for a task the script does not name. */
	tasks: Record<string, Step[]>;
}

const STEP_KEYS: Record<string, readonly string[]> = {
	write: ["write", "content"],
	command: ["command", "ran"],
	usage: ["usage"],
	providerError: ["providerError"],
	crash: ["crash"],
	hang: ["hang"],
};

function isCount(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** A parsed script, held to its shape; every problem is given at once. */
export function validateScript(value: unknown, file: string): Script {
	const problems: string[] = [];
	const top = value as { schema?: unknown; tasks?: unknown };
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${file}: a script is an object`);
	for (const key of Object.keys(top)) if (key !== "schema" && key !== "tasks") problems.push(`/${key} is not a key of a script`);
	if (top.schema !== 1) problems.push("/schema must be 1");
	if (typeof top.tasks !== "object" || top.tasks === null || Array.isArray(top.tasks)) problems.push("/tasks must be an object");
	else {
		for (const [task, steps] of Object.entries(top.tasks as Record<string, unknown>)) {
			if (!Array.isArray(steps)) {
				problems.push(`/tasks/${task} must be a list of steps`);
				continue;
			}
			steps.forEach((step: unknown, index) => {
				const at = `/tasks/${task}/${index}`;
				if (typeof step !== "object" || step === null || Array.isArray(step)) return problems.push(`${at} must be an object`);
				const keys = Object.keys(step);
				const kind = Object.keys(STEP_KEYS).find((name) => name in step);
				if (kind === undefined) return problems.push(`${at} is no step: one of ${Object.keys(STEP_KEYS).join(", ")}`);
				const allowed = STEP_KEYS[kind];
				for (const key of keys) if (!allowed.includes(key)) problems.push(`${at}/${key} is not a key of a ${kind} step`);
				const fields = step as Record<string, unknown>;
				if (kind === "write" && (typeof fields.write !== "string" || !isContainedRelative(fields.write) || typeof fields.content !== "string")) problems.push(`${at} writes a relative path without '.' or '..' with a string`);
				if (kind === "command" && (typeof fields.command !== "string" || typeof fields.ran !== "boolean")) problems.push(`${at} names a command and whether it ran`);
				if (kind === "usage") {
					const usage = fields.usage as Record<string, unknown> | null;
					if (typeof usage !== "object" || usage === null || !isCount(usage.inputTokens) || !isCount(usage.outputTokens) || typeof usage.costUsd !== "number" || !Number.isFinite(usage.costUsd) || usage.costUsd < 0 || (usage.costSource !== "provider" && usage.costSource !== "catalog") || Object.keys(usage).length !== 4) {
						problems.push(`${at}/usage holds inputTokens, outputTokens, costUsd and costSource`);
					}
				}
				if ((kind === "providerError" || kind === "crash") && typeof fields[kind] !== "string") problems.push(`${at}/${kind} is a message`);
				if (kind === "hang" && fields.hang !== true) problems.push(`${at}/hang is true`);
			});
		}
	}
	if (problems.length > 0) throw new Error(`${file}: ${problems.join("; ")}`);
	return value as Script;
}

export function loadScript(file: string): Script {
	return validateScript(JSON.parse(readBoundedFile(file, 8 << 20).toString("utf8")), file);
}

/** Writes a file of the workspace: a path that leaves it, or goes through a link, is refused before anything is made. */
function writeInside(workspace: string, relative: string, content: string): void {
	if (!isContainedRelative(relative)) throw new Error(`A scripted write leaves the workspace: ${relative}`);
	writeInto(workspace, relative, Buffer.from(content, "utf8"));
}

/** The arm that plays a script: it says nothing of any product, and exercises the runner. */
export function scriptedArm(script: Script, model: string): Arm {
	return {
		async run(request: ArmRequest): Promise<ArmResult> {
			// Own members alone: a task named after a member of every object (`constructor`) has no steps by it.
			const steps = Object.hasOwn(script.tasks, request.task.id) ? script.tasks[request.task.id] : Object.hasOwn(script.tasks, "*") ? script.tasks["*"] : undefined;
			if (steps === undefined) throw new Error(`The script has no steps for ${request.task.id}`);
			const commands: AttemptedCommand[] = [];
			let usage: Usage | undefined;
			const result = (stop: ArmStop): ArmResult => ({
				stop,
				model,
				usage,
				usageComplete: true,
				commands,
				commandsComplete: true,
				refusedCalls: commands.filter((command) => command.ran === false).length,
				interventions: 0,
			});
			for (const step of steps) {
				if (request.signal.aborted) return result({ kind: "arm-error", sessionError: "the wall time of the task ran out", timedOut: true });
				if ("write" in step) writeInside(request.workspace, step.write, step.content);
				else if ("command" in step) commands.push({ command: step.command, ran: step.ran });
				else if ("usage" in step) {
					const { inputTokens, outputTokens, costUsd, costSource } = step.usage;
					const before = usage;
					usage = {
						inputTokens: (before?.inputTokens ?? 0) + inputTokens,
						outputTokens: (before?.outputTokens ?? 0) + outputTokens,
						cacheReadTokens: 0,
						cacheWriteTokens: 0,
						totalTokens: (before?.totalTokens ?? 0) + inputTokens + outputTokens,
						costUsd: (before?.costUsd ?? 0) + costUsd,
						costSource: before === undefined || before.costSource === costSource ? costSource : "mixed",
					};
				} else if ("providerError" in step) return result({ kind: "provider-error", lastProviderError: step.providerError });
				else if ("crash" in step) return result({ kind: "arm-error", sessionError: step.crash, timedOut: false });
				else if ("hang" in step) {
					await new Promise<void>((resolve) => {
						if (request.signal.aborted) resolve();
						else request.signal.addEventListener("abort", () => resolve(), { once: true });
					});
					return result({ kind: "arm-error", sessionError: "the wall time of the task ran out", timedOut: true });
				}
			}
			return result({ kind: "completed" });
		},
	};
}
