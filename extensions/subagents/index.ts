import { runtimeHarness } from "../shared/harness.ts";
import { strictTask } from "../shared/strict-control.ts";
import { randomUUID } from "node:crypto";
import { ultracodeRun } from "../shared/ultracode-run.ts";
import { DURABLE_MESSAGE_TYPE, setMessageResender, setMessageAccess, type MessageRef, type SendReceipt } from "../shared/ultracode-messages.ts";
import { hasManagedTeam, messageLocallyCurrent, sendTeamMessage, receiveTeamMessage, currentTeamMessage, ackTeamMessage } from "../shared/ultracode-team.ts";
import { recipeFor, recoveryPrompt, setRecoveryLauncher, type AgentRecipe, type RecoveryBinding } from "../shared/ultracode-recovery.ts";
import { reserveTeamAgent, installTeamClient, TEAM_ENV, TEAM_SEAL, TEAM_COMMAND, type TeamAdmission } from "../shared/ultracode-team.ts";
import { AGENT_STOPPED_PREFIX } from "../shared/agent-lifecycle.ts";
import { STRICT_LEASE } from "../shared/strict-control.ts";
import { QUESTION_KEY, questionIn, matchesQuestion, type QuestionPresentation } from "../shared/question-presentation.ts";
import { presentationOf } from "../shared/presentation.ts";
import { text as p, joined, textBlock, render, type Value } from "../shared/presentation.ts";
import { processLanguage } from "../shared/words.ts";
/**
	* Subagents and agent-to-agent messaging.
	*
	*   agent         start one or several subagents, each with its own context window
	*   send_message  write to another agent of the team
	*   list_agents   who is on the team and what they are doing
	*   stop_agent    end a background agent
	*
	* A subagent is a `pi --mode rpc` child. It loads the same extensions as this session, so it
	* obeys the same permission mode; what it has to ask travels back here and is put to the
	* user. A background agent stays alive after its turn: a message sent to it starts its next
	* turn, and each result comes back to the caller as a message.
	*
	* Adapted from pi's subagent example (MIT, Mario Zechner).
	*/

import * as fs from "node:fs";
import { AgentGrants } from "./grants.ts";
import { ENV_AGENT_GRANT, GRANTS_COMMAND, GrantError, publishLease, removeLease, type GrantLease } from "../shared/agent-grants.ts";
import { tr } from "../shared/words.ts";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { Message, Usage } from "@earendil-works/pi-ai";
import {
	CONFIG_DIR_NAME,
	getAgentDir,
	type ExtensionAPI,
	type ExtensionContext,
	getMarkdownTheme,
	type RpcExtensionUIRequest,
	type RpcExtensionUIResponse,
	truncateHead,
} from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Spacer, Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import {
	currentAgentName,
	ENV_AGENT_NAME,
	ENV_DEPTH,
	ENV_PERMISSION_MODE,
	ENV_PROJECT_ROOT,
	ENV_SESSION_ALLOW,
	ENV_TEAM_DIR,
	HARNESS_STATE_VARIABLES,
	isSubagent,
	LEAD_AGENT_NAME,
} from "../shared/env.ts";
import { stricterMode } from "../shared/modes.ts";
import { ask, notify } from "../shared/dialogs.ts";
import { MAX_RECORD } from "../shared/record-reader.ts";
import { countsAgents, enterSession, publishMode, type SessionState } from "../shared/state.ts";
import { printable, visible } from "../shared/visible.ts";
import { holdSessionsToTheVerifiedStore } from "../shared/verified-store.ts";
import { physicalPath } from "../permissions/paths.ts";
import { desktopAgentArgs, desktopPlatform, projectRelative } from "../permissions/desktop.ts";
import { desktopStore } from "../shared/regular-file.ts";
import { type AgentDefinition, discoverAgentFiles, discoverAgents, startsAnAgentWithMcp } from "./agents.ts";
import { AgentProcess, DIALOG_METHODS, handedOnByName, loadedPermissions, passedOn, reachableMcpTools, runsAsPi, serversAProjectDefines } from "./runner.ts";
import {
	BROADCAST,
	RecipientsChanged,
	createTeamDir,
	isValidMemberName,
	listMembers,
	type MemberStatus,
	memberNameTaken,
	sendMessage,
	type TeamMessage,
	watchInbox,
	writeMember,
} from "./team.ts";

const PACKAGE_ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const MAX_TASKS = 12;
/** Messages from other agents that may start a turn here; later ones wait for the user. */
const MAX_INBOUND_MESSAGES = 60;
/** What a record of each kind the runner reads held, said when one was passed over; a UI request is said by its method. */
const SKIPPED_MEANS = new Map([
	["agent_start", "the start of the agent's turn was not seen"],
	["message_end", "the result above may lack that message"],
	["response", "the command it answered failed"],
	["agent_settled", "the end of the agent's turn was not seen"],
]);
const IDLE_TIMEOUT_MS = 20 * 60 * 1000;
/** Tools every subagent keeps, whatever its definition lists. */
const TEAM_TOOLS = ["send_message", "list_agents", "todo"];
/** Tools of the session the user talks to that make no sense in a subagent. */
const LEAD_ONLY_TOOLS = new Set(["exit_plan_mode", "session_message"]);

/**
	* What the calling model is told of a record of an agent's that passed the bound of a record and
	* was skipped. A UI request is said by what this session does with it (`relayDialog`): it puts a
	* question to the user and shows a notification; any other request it never shows, and one
	* skipped loses nothing, which is said to nobody (undefined).
	*/
export function skippedNote(agentName: string, skipped: { type?: unknown; method?: unknown; length: number }): string | undefined {
	const kind = typeof skipped.type === "string" ? skipped.type : "unknown";
	let means = SKIPPED_MEANS.get(kind) ?? "what it held is missing";
	if (kind === "extension_ui_request" && typeof skipped.method === "string") {
		if (DIALOG_METHODS.has(skipped.method)) means = "the question it asked was cancelled";
		else if (skipped.method === "notify") means = "a notification of the agent's was not shown";
		else return undefined;
	}
	// The kind is the agent's text, shown on the terminal with the result: spelled out here.
	return `${/^[aeiou]/i.test(kind) ? "An" : "A"} ${printable(kind)} record of agent "${printable(agentName)}" (${skipped.length} characters) passed the ${MAX_RECORD}-character limit of a record and was skipped: ${means}.`;
}

type RunStatus = "running" | "completed" | "failed" | "aborted";

interface UsageTotals {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
	contextTokens: number;
	turns: number;
}

interface AgentRun {
	name: string;
	agent: string;
	task: string;
	status: RunStatus;
	background: boolean;
	model?: string;
	profile?: string;
	output: string;
	error?: string;
	/**
	 * Records of the agent's that passed the bound of a record during its turn: said to the
	 * calling model in English (`notes`) and on the terminal in French (`skipNotice`, the last).
	 * With `output` and `error`, what the run says of its latest turn.
	 */
	notes: string[];
	skipNotice?: Value;
	usage: UsageTotals;
	/** Recent tool calls, for display. */
	activity: string[];
}

interface LiveAgent {
	teamAdmission?: TeamAdmission;
	run: AgentRun;
	process: AgentProcess;
	/** Resolves the wait for the current turn. */
	settle: (() => void) | undefined;
	aborted: boolean;
	/** Set once this process decided to end the agent, so its exit is not reported as a failure. */
	stopping: boolean;
	/** Set when a turn of the agent ends: what the agent does next belongs to its next turn. */
	turnEnded: boolean;
	idleTimer: ReturnType<typeof setTimeout> | undefined;
	startedAt: number;
	/** The mailbox records the launch model; model metadata learned during the run cannot grow the record. */
	configuredModel: string | undefined;
	grantLease: GrantLease;
	grantRevoked: boolean;
}

interface AgentDetails {
	runs: AgentRun[];
}

const noteWords = new WeakMap<AgentRun, Value[]>();

const emptyUsage = (): UsageTotals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 });

function formatTokens(count: number): string {
	if (count < 1000) return String(count);
	if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
	return `${(count / 1_000_000).toFixed(1)}M`;
}

function formatUsage(usage: UsageTotals, model: string | undefined): string {
	const parts: string[] = [];
	if (model) parts.push(model);
	if (usage.turns) parts.push(tr("dialog.agentTurns", { count: usage.turns }));
	if (usage.input) parts.push(`↑${formatTokens(usage.input)}`);
	if (usage.output) parts.push(`↓${formatTokens(usage.output)}`);
	if (usage.cost) parts.push(`$${usage.cost.toFixed(4)}`);
	return parts.join(" · ");
}

function describeToolCall(name: string, args: Record<string, unknown>): string {
	const subject =
		typeof args.command === "string"
			? args.command
			: typeof args.path === "string"
				? args.path
				: typeof args.pattern === "string"
					? args.pattern
					: typeof args.task === "string"
						? args.task
						: "";
	const text = `${name} ${subject}`.replace(/\s+/g, " ").trim();
	return text.length > 100 ? `${text.slice(0, 100)}…` : text;
}

function toUsage(totals: UsageTotals[]): Usage {
	const sum = (pick: (usage: UsageTotals) => number) => totals.reduce((total, usage) => total + pick(usage), 0);
	const input = sum((usage) => usage.input);
	const output = sum((usage) => usage.output);
	const cacheRead = sum((usage) => usage.cacheRead);
	const cacheWrite = sum((usage) => usage.cacheWrite);
	return {
		input,
		output,
		cacheRead,
		cacheWrite,
		totalTokens: input + output + cacheRead + cacheWrite,
		// Only the total is known per child; the split by kind is not carried over.
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: sum((usage) => usage.cost) },
	};
}

function clipOutput(text: string): string {
	const result = truncateHead(text);
	return result.truncated ? `${result.content}\n\n[Output truncated: ${result.totalBytes - result.outputBytes} bytes omitted.]` : text;
}

/** What of the agents' records was skipped, said after their results: a long result never cuts it. */
function notesOf(runs: readonly AgentRun[]): string {
	const notes = runs.flatMap((run) => run.notes);
	return notes.length ? `\n\n${clipOutput(notes.join("\n"))}` : "";
}

/** Clip at the original English boundary. Whole owned segments retain identities; a segment
	* cut in the middle stays a literal excerpt, exactly as the previous result presented it. */
function clippedWords(parts: readonly Value[]): Value {
	const english = parts.map(part => render("en", part));
	const clipped = truncateHead(english.join(""));
	if (!clipped.truncated) return joined(parts);
	let remaining = clipped.content.length;
	const kept: Value[] = [];
	for (let index = 0; index < parts.length && remaining > 0; index++) {
		const raw = english[index];
		kept.push(raw.length <= remaining ? parts[index] : raw.slice(0, remaining)); remaining -= raw.length;
	}
	return joined([...kept, p("dialog.outputTruncated", { count: String(clipped.totalBytes - clipped.outputBytes) })]);
}
function reportWords(run: AgentRun): Value {
	const parts: Value[] = run.status === "failed" ? [p("dialog.agentFailed"), run.error === undefined ? p("dialog.noDetails") : printable(run.error), ...(run.output ? ["\n\n", printable(run.output)] : [])] : [run.output ? printable(run.output) : p("dialog.noOutput")];
	const notes = noteWords.get(run) ?? run.notes;
	return joined([clippedWords(parts), ...(notes.length ? ["\n\n", clippedWords(notes.flatMap((note, index) => index ? ["\n", note] : [note]))] : [])]);
}
function skippedWords(agentName: string, skipped: { type?: unknown; method?: unknown; length: number }): Value | undefined {
	const kind = typeof skipped.type === "string" ? skipped.type : "unknown";
	let means: Value = ({ message_end: p("dialog.skipMessage"), response: p("dialog.skipResponse"), agent_settled: p("dialog.skipSettled") } as Record<string, Value>)[kind] ?? p("dialog.skipUnknown");
	if (kind === "extension_ui_request" && typeof skipped.method === "string") {
		if (DIALOG_METHODS.has(skipped.method)) means = p("dialog.skipQuestion");
		else if (skipped.method === "notify") means = p("dialog.skipNotify");
		else return undefined;
	}
	return p("dialog.skippedRecord", { article: /^[aeiou]/i.test(kind) ? p("dialog.articleAn") : p("dialog.articleA"), kind: printable(kind), name: printable(agentName), length: String(skipped.length), max: String(MAX_RECORD), means });
}

async function mapWithConcurrency<TIn, TOut>(items: TIn[], limit: number, run: (item: TIn, index: number) => Promise<TOut>): Promise<TOut[]> {
	const results: TOut[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		for (let index = next++; index < items.length; index = next++) results[index] = await run(items[index], index);
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}

const TaskItem = Type.Object({
	agent: Type.String({ description: "Agent type to run" }),
	task: Type.String({ description: "Complete, self-contained brief. The agent sees nothing of this conversation." }),
	name: Type.Optional(Type.String({ description: "Short unique name to address the agent with send_message" })),
	model: Type.Optional(Type.String({ description: 'Model override as "provider/id"' })),
	profile: Type.Optional(Type.String({ description: "Saved profile name; requires user approval for agent use" })),
	cwd: Type.Optional(Type.String({ description: "Working directory, when it differs from the current one" })),
});

const AgentParams = Type.Object({
	agent: Type.Optional(Type.String({ description: "Agent type to run (single task)" })),
	task: Type.Optional(Type.String({ description: "Complete, self-contained brief (single task). The agent sees nothing of this conversation." })),
	name: Type.Optional(Type.String({ description: "Short unique name to address the agent with send_message" })),
	model: Type.Optional(Type.String({ description: 'Model override as "provider/id", for example to get a review from another model family' })),
	profile: Type.Optional(Type.String({ description: "Saved profile name; requires user approval for agent use" })),
	cwd: Type.Optional(Type.String({ description: "Working directory, when it differs from the current one" })),
	background: Type.Optional(
		Type.Boolean({ description: "Return at once and keep the agent alive; its result arrives later as a message, and send_message reaches it" }),
	),
	tasks: Type.Optional(Type.Array(TaskItem, { description: `Several agents run in parallel (at most ${MAX_TASKS}); use instead of agent/task` })),
});

const AgentOutput = Type.Object({
	results: Type.Array(
		Type.Object({
			name: Type.String(),
			agent: Type.String(),
			status: Type.String({ description: "completed, failed, aborted, or running for a background agent" }),
			output: Type.String(),
			error: Type.Optional(Type.String()),
			notes: Type.Optional(Type.Array(Type.String(), { description: "Records of the agent's that passed the bound of a record and were skipped: what each lost" })),
		}),
	),
});

export default function (pi: ExtensionAPI) {
	if (isSubagent() && process.env[TEAM_ENV] === "1") installTeamClient(pi);
 if (strictTask()) {
  const available = new Set(["read", "edit", "write"]);
  pi.on("session_start", () => { pi.setActiveTools(pi.getActiveTools().filter(name => available.has(name))); });
  pi.on("tool_call", event => { if (!available.has(event.toolName)) return { block: true, reason: tr("ultra.blocked") }; });
 }
	const store = holdSessionsToTheVerifiedStore(pi);
	const harness = runtimeHarness(getAgentDir());
	const { depth: MAX_DEPTH, active: MAX_LIVE_AGENTS } = harness;
	const MAX_CONCURRENCY = Math.min(harness.concurrency, MAX_LIVE_AGENTS);
	const depth = Number.parseInt(process.env[ENV_DEPTH] ?? "0", 10) || 0;
	const selfName = currentAgentName();
	const live = new Map<string, LiveAgent>();
	// Only a subagent joins the team named in its environment. A session the user starts, even
	// from inside another agent's shell, is the lead of its own team: the one its conversation
	// created, which it finds again when the session starts.
	let teamDir = isSubagent() ? process.env[ENV_TEAM_DIR] || undefined : undefined;
	/** What this conversation keeps across /new, /resume and /reload. Set when the session starts. */
	let state: SessionState = { mode: undefined, sessionAllow: [], teamDir: undefined };
	let latestCtx: ExtensionContext | undefined;
	let stopWatching: (() => void) | undefined;
	let inboundMessages = 0;
	let nameCounter = 0;
	let shuttingDown = false, shutdownUncertain = false;
	let grants: AgentGrants | undefined;
	let grantPoll: ReturnType<typeof setInterval> | undefined;
	let receiving: Promise<void> = Promise.resolve();
 const durableOffers = new Map<string, { ref: MessageRef; session: object; content: string }>();
	const grantError = (): string => tr("grants.unavailable", {}, { SEPIA_LANGUAGE: "en" });
	function refreshGrants(): void {
		if (!grants) return;
		try { grants.publish(); } catch { /* Missing/corrupt state is refused at every use. */ }
		if (!grants.stillGranted()) grants.markRevoked();
		for (const agent of live.values()) {
			if (agent.grantRevoked || grants.stillGranted(agent.grantLease)) continue;
			agent.grantRevoked = true;
			if (latestCtx) notify(latestCtx, p("dialog.grantsRevokedChild", { name: agent.run.name }), "warning");
			if (agent.turnEnded) void stopAgent(agent, "stopped");
		}
	}

	function deliver(messages: TeamMessage[]): void {
		receiving = receiving.then(async () => {
		for (const message of messages) {
			if (!grants || !await grants.valid()) { grants?.markRevoked(); continue; }
   const session = latestCtx?.sessionManager;
   if (message.durable) {
    if (!session || !hasManagedTeam(session)) continue;
    const offered = await receiveTeamMessage(session, message.durable);
    if (!offered || session !== latestCtx?.sessionManager || !await grants.valid() || !await currentTeamMessage(session, message.durable) || !messageLocallyCurrent(session) || session !== latestCtx?.sessionManager) continue;
    for (const [id, prior] of durableOffers) if (prior.ref.runId !== offered.runId || prior.session !== session) durableOffers.delete(id);
    if (durableOffers.size >= 128) continue;
    const content = `Message from agent "${printable(offered.fromName)}":\n\n${offered.body}`;
    durableOffers.set(offered.id, { ref: message.durable, session, content });
    pi.sendMessage({ customType: DURABLE_MESSAGE_TYPE, content, display: true,
     details: { delivery: message.durable, from: offered.fromName, presentation: presentationOf(p("dialog.teamMessage", { from: printable(offered.fromName), body: offered.body })) } }, { deliverAs: "steer", triggerTurn: true });
    continue;
   }
   // Mixing a live untracked mailbox with a managed workflow must not bypass its journal.
   if (session && hasManagedTeam(session)) continue;
			inboundMessages++;
			const overBudget = inboundMessages > MAX_INBOUND_MESSAGES;
			if (overBudget && inboundMessages === MAX_INBOUND_MESSAGES + 1) {
				const notice = p("dialog.messagesFull", { max: MAX_INBOUND_MESSAGES });
				if (latestCtx?.hasUI) notify(latestCtx, notice, "warning");
				else console.error(`sepia subagents: more than ${MAX_INBOUND_MESSAGES} inbound agent messages; later ones no longer start a turn`);
			}
			pi.sendMessage(
				{
					customType: "sepia-team-message",
					content: `Message from agent "${printable(message.from)}":\n\n${printable(message.body)}`,
					display: true,
					details: { from: message.from, presentation: presentationOf(p("dialog.teamMessage", { from: printable(message.from), body: printable(message.body) })) },
				},
				overBudget ? { deliverAs: "nextTurn" } : { deliverAs: "steer", triggerTurn: true },
			);
		}
		}).catch(() => { grants?.markRevoked(); });
	}

	function watchOwnInbox(): void {
		if (!teamDir || stopWatching) return;
		stopWatching = watchInbox(teamDir, selfName, deliver);
	}

	/** The team exists from the first subagent on; the lead creates it. */
	function ensureTeam(): string {
		if (!teamDir) {
			teamDir = createTeamDir();
			desktopStore?.ensurePrivateFolder(teamDir, teamDir);
			// Running agents follow the mode published here, and work read-only when they cannot
			// read it: it is written before the first of them starts, and the permission
			// extension keeps it current.
			publishMode(teamDir, state.mode ?? "default");
			state.teamDir = teamDir;
			const now = Date.now();
			writeMember(teamDir, { name: selfName, agent: LEAD_AGENT_NAME, task: "", status: "running", startedAt: now, updatedAt: now });
		}
		watchOwnInbox();
		return teamDir;
	}

	function recordMember(agent: LiveAgent, status: MemberStatus): void {
		if (!teamDir) return;
		writeMember(teamDir, {
			name: agent.run.name,
			agent: agent.run.agent,
			task: agent.run.task,
			status,
			parent: selfName,
			model: agent.configuredModel,
			profile: agent.run.profile,
			grantLease: agent.grantLease.id,
			startedAt: agent.startedAt,
			updatedAt: Date.now(),
		});
	}

	function updateMember(agent: LiveAgent, status: MemberStatus): boolean {
		try {
			recordMember(agent, status);
			return true;
		} catch (error) {
			// An update to the mailbox must not interrupt result delivery or process cleanup.
			const message = p("dialog.memberWrite", { name: agent.run.name, status, detail: String(error) });
			if (latestCtx?.hasUI) notify(latestCtx, message, "warning");
			else console.error(`sepia subagents: ${printable(render(processLanguage(), message))}`);
			return false;
		}
	}

	/**
	 * Put a child's dialog to whoever is above this process: the user, or this agent's own
	 * parent. What a child sends is text from another agent: its name is put in front here,
	 * where it cannot change it, and control characters are spelled out, so that it can neither
	 * pass for the session's own dialog nor repaint the screen.
	 */
	const relayedPresentations = new Map<string, QuestionPresentation>();
	function relayDialog(agentName: string, request: RpcExtensionUIRequest): Promise<RpcExtensionUIResponse | undefined> {
		if (request.method === "setWidget" && request.widgetKey === QUESTION_KEY) {
			const view = questionIn(request.widgetLines);
			relayedPresentations.delete(agentName);
			if (view !== undefined && live.has(agentName)) relayedPresentations.set(agentName, view);
			return Promise.resolve(undefined);
		}
		const rawView = relayedPresentations.get(agentName);
		relayedPresentations.delete(agentName);
		const view = rawView !== undefined && matchesQuestion(request as unknown as Record<string, unknown>, rawView) ? rawView : undefined;
		const ctx = latestCtx;
		const cancelled: RpcExtensionUIResponse = { type: "extension_ui_response", id: request.id, cancelled: true };
		const titled = (title: string): Value => {
			const value = view?.title ?? printable(title);
			// Keep the literal body separate: the parent's screen may need to page a child
			// question that was sent whole, while translating the header on every page.
			return typeof value === "object" && "block" in value
				? textBlock(joined([`[${agentName}] `, value.block.header]), value.block.body, value.block.footer)
				: joined([`[${agentName}] `, value]);
		};
		if (request.method === "notify") {
			if (ctx?.hasUI) notify(ctx, titled(request.message), request.notifyType ?? "info");
			return Promise.resolve(undefined);
		}
		if (request.method !== "select" && request.method !== "confirm" && request.method !== "input" && request.method !== "editor") {
			return Promise.resolve(undefined);
		}
		if (!ctx?.hasUI) return Promise.resolve(cancelled);
		// One dialog at a time, the session's own included: several agents may ask at the
		// same moment, and a question that opens over another takes the keys meant for it.
		return ask(ctx, async (ui): Promise<RpcExtensionUIResponse> => {
			const options = "timeout" in request && request.timeout ? { timeout: request.timeout } : undefined;
			switch (request.method) {
				case "select": {
					// The child gets back the option it sent, found by its place in the list.
					const place = await ui.choose(titled(request.title), request.options.map((option, index) => view?.options[index]?.text ?? visible(option)), options);
					return place === undefined ? cancelled : { type: "extension_ui_response", id: request.id, value: request.options[place] };
				}
				case "confirm":
					return { type: "extension_ui_response", id: request.id, confirmed: await ui.confirm(titled(request.title), view?.message ?? printable(request.message), options) };
				case "input": {
					const value = await ui.input(titled(request.title), view?.placeholder ?? (request.placeholder === undefined ? undefined : printable(request.placeholder)), options);
					return value === undefined ? cancelled : { type: "extension_ui_response", id: request.id, value };
				}
				case "editor": {
					const value = await ui.editor(titled(request.title), request.prefill === undefined ? undefined : printable(request.prefill));
					return value === undefined ? cancelled : { type: "extension_ui_response", id: request.id, value };
				}
			}
		});
	}

	function uniqueName(requested: string | undefined, agentType: string): string {
		const team = ensureTeam();
		const taken = (name: string) => live.has(name) || memberNameTaken(team, name);
		if (requested) {
			if (!isValidMemberName(requested)) throw new Error(`Invalid agent name "${requested}": use letters, digits, "-" and "_"`);
			if (taken(requested)) throw new Error(`An agent named "${requested}" already exists on this team`);
			return requested;
		}
		const base = isValidMemberName(agentType) ? agentType : "agent";
		for (;;) {
			const candidate = `${base}-${++nameCounter}`;
			if (!taken(candidate)) return candidate;
		}
	}

	function childArgs(definition: AgentDefinition, model: string | undefined, thinking: string | undefined, promptFile: string, asCaller: boolean, callerDir: string, managed = false): string[] {
		// In the caller's own directory, when the caller itself runs with the project's files,
		// pi decides by itself whether the project is trusted, as it did for the caller: this
		// session never vouches for what the directory holds now. In any other case the
		// directory is entered without its project files: another directory, or a caller the
		// user started without them.
		// What the caller itself was started with or without goes to the child as well.
		const inherited = runsAsPi() ? passedOn(process.argv.slice(2), process.cwd()) : [];
		// The child loads this package by name: where the caller has it from (the user's
		// settings, the project's, its command line, a program that embeds pi) may not reach
		// a child in another directory or one that decides again whether to trust the project.
		const args = ["--mode", "rpc", "--no-session", "--extension", PACKAGE_ROOT, ...inherited, ...(asCaller ? [] : ["--no-approve"])];
		if (desktopPlatform) args.push(...desktopAgentArgs());
		if (model) args.push("--model", model);
		if (thinking) args.push("--thinking", thinking);
		// A subagent never has a tool its caller lacks: its definition can only narrow the set.
		// Which tools of MCP servers it reaches is settled below, by name, and by --no-mcp: none
		// of them comes from the caller's active tools.
		const callerTools = handedOnByName(pi.getActiveTools()).filter((name) => !LEAD_ONLY_TOOLS.has(name));
		const allowed = definition.tools ? definition.tools.filter((name) => callerTools.includes(name)) : callerTools;
		// An agent reaches MCP only if its definition says so and its caller was not started
		// without. It then connects the servers itself, from a configuration that may not be
		// its caller's (another directory, a project it does not trust): the tools of them it
		// keeps are the ones its caller can call, by name, less those of a server the caller's
		// project defines, which the child does not connect. pi has connected the caller's
		// servers by now, since the agent tool says it reaches them (`reachesTools`).
		const reachable = definition.mcp && !inherited.includes("--no-mcp") ? reachableMcpTools(pi.getAllTools(), pi.getActiveTools(), serversAProjectDefines(callerDir, CONFIG_DIR_NAME)) : [];
		args.push("--tools", [...new Set([...allowed, ...TEAM_TOOLS, ...(managed ? ["team_tasks", "team_context", "team_messages"] : []), ...reachable])].join(","));
		if (reachable.length === 0 && !inherited.includes("--no-mcp")) args.push("--no-mcp");
		args.push("--append-system-prompt", promptFile);
		return args;
	}

	function notifyCaller(agent: LiveAgent): void {
		const { run } = agent;
		const result = run.status === "failed" ? `It failed: ${run.error ?? "no details"}${run.output ? `\n\n${run.output}` : ""}` : run.output || "(no output)";
		// Shown as well as sent to the model: what the agent wrote must not act on the terminal.
		const body = `${clipOutput(printable(result))}${notesOf([run])}`;
		pi.sendMessage(
			{
				customType: "sepia-agent-result",
				content: `Background agent "${printable(run.name)}" (${printable(run.agent)}) finished a turn.\n\n<result>\n${body}\n</result>\n\n${agent.grantRevoked ? tr("grants.finishedRevoked", {}, { SEPIA_LANGUAGE: "en" }) : "It is still available: send_message continues the conversation with it, stop_agent ends it."}`,
				display: true,
				details: { name: run.name, status: run.status, presentation: presentationOf(p(agent.grantRevoked ? "dialog.agentResultRevoked" : "dialog.agentResult", { name: printable(run.name), agent: printable(run.agent), body: reportWords(run) })) },
			},
			{ deliverAs: "followUp", triggerTurn: true },
		);
	}

	function armIdleTimer(agent: LiveAgent): void {
		if (agent.idleTimer) clearTimeout(agent.idleTimer);
		agent.idleTimer = setTimeout(() => void stopAgent(agent, "stopped"), IDLE_TIMEOUT_MS);
		agent.idleTimer.unref();
	}

	async function stopAgent(agent: LiveAgent, status: MemberStatus): Promise<boolean> {
		if (agent.idleTimer) clearTimeout(agent.idleTimer);
		agent.stopping = true;
		await agent.process.stop();
		if (grants) grants.removeLease(agent.grantLease.id);
		if (!agent.process.exited) { shutdownUncertain = true; return false; }
		const published = updateMember(agent, status);
		if (live.get(agent.run.name) === agent) { live.delete(agent.run.name); relayedPresentations.delete(agent.run.name); }
		if (depth === 0 && agent.process.exited && latestCtx?.hasUI) {
			try { latestCtx.ui.setStatus(`${AGENT_STOPPED_PREFIX}${agent.run.name}`, undefined); }
			catch { /* Optional observation cannot undo confirmed cleanup. */ }
		}
		return published;
	}

	interface StartOptions {
		agent: string;
		task: string;
		name?: string;
		model?: string;
		profile?: string;
		cwd?: string;
		background: boolean;
  resumedFrom?: string;
  recoveryRecipe?: AgentRecipe;
  recoveryBinding?: RecoveryBinding;
	}

	/** Start an agent and send it its task. Resolves when its first turn is over, or at once in the background. */
	async function startAgent(
		options: StartOptions,
		definitions: AgentDefinition[],
		ctx: ExtensionContext,
		signal: AbortSignal | undefined,
		onProgress: (run: AgentRun) => void,
	): Promise<AgentRun> {
		const run: AgentRun = {
			name: options.name ?? options.agent,
			agent: options.agent,
			task: options.task,
			status: "running",
			background: options.background,
			output: "",
			usage: emptyUsage(),
			activity: [],
			notes: [],
		};
		let admission: TeamAdmission | undefined;
		const recoveryCurrent = () => !options.resumedFrom || options.recoveryBinding?.authorized() === true;
		const fail = (error: string): AgentRun => { void admission?.finish("failed"); return { ...run, status: "failed", error }; };

		if (!harness.allowChoice && (options.model !== undefined || options.profile !== undefined)) {
			return fail("Subagent model and profile overrides are disabled by the operator.");
		}
		const definition = definitions.find((candidate) => candidate.name === options.agent);
		if (!definition) {
			return fail(`Unknown agent "${options.agent}". Available: ${definitions.map((candidate) => candidate.name).join(", ") || "none"}`);
		}
		if (signal?.aborted || shuttingDown) return { ...run, status: "aborted", error: "Aborted before starting" };
		if (live.size >= MAX_LIVE_AGENTS) {
			return fail(`${MAX_LIVE_AGENTS} agents are already running; wait for one to finish or stop one with stop_agent`);
		}
		// The agent loads this package again: from a store, only as this process verified it.
		const changed = store?.change();
		if (changed !== undefined) {
			return fail(`The agent was not started: the store sepia runs from is no longer what this process verified when it started (${changed}), and the agent would load it as it is now. \`sepia self verify\` says what changed in the store.`);
		}

		// The agent works inside the caller's project. Its directory may be a subdirectory, never
		// somewhere else: its edits there would otherwise count as edits "inside the workspace".
		const projectRoot = physicalPath(path.resolve((isSubagent() && process.env[ENV_PROJECT_ROOT]) || ctx.cwd)) ?? path.resolve(ctx.cwd);
		const callerDir = physicalPath(path.resolve(ctx.cwd)) ?? path.resolve(ctx.cwd);
		const requested = path.resolve(ctx.cwd, options.cwd ?? ".");
		if (desktopStore) {
			try {
				if (!projectRelative(projectRoot, requested, process.platform === "win32")) throw new Error();
				desktopStore.checkLocalFolder(requested);
			} catch { return fail("The agent requires a local project directory with no links or aliases."); }
		}
		const childDir = physicalPath(requested);
		if (childDir === undefined || !(childDir === projectRoot || childDir.startsWith(`${projectRoot}${path.sep}`))) {
			return fail(`cwd "${options.cwd}" is outside the project (${projectRoot}). Start the agent in a directory inside it.`);
		}
		if (!fs.statSync(childDir, { throwIfNoEntry: false })?.isDirectory()) {
			return fail(`cwd "${options.cwd}" is not an existing directory.`);
		}
  if (!recoveryCurrent() || options.recoveryRecipe && options.recoveryRecipe.cwd !== childDir) return fail(tr("ultra.blocked"));
		admission = await reserveTeamAgent(ctx.sessionManager, run.name, run.task, options.recoveryRecipe ?? recipeFor(options.agent, childDir, options.task), options.resumedFrom, options.recoveryBinding);
		if (!admission || options.resumedFrom && !admission.managed || !recoveryCurrent()) return fail(tr("ultra.blocked"));
		let agentActivity = (_busy: boolean) => {};
  let turnText = "", turnIncomplete = false, settling: Promise<void> = Promise.resolve();
		let prepared;
		try { if (!grants) return fail(grantError()); prepared = await grants.prepare(options, definition, ctx, harness.profile); }
		catch { return fail(grantError()); }
		const abandon = (result: AgentRun): AgentRun => { grants?.removeLease(prepared.lease.id); return result; };
		// Approval may wait while a parallel batch reserves the last slot or this call is cancelled.
		if (signal?.aborted || shuttingDown) { await admission.finish("stopped"); return abandon({ ...run, status: "aborted", error: "Aborted before starting" }); }
		if (live.size >= MAX_LIVE_AGENTS || store?.change() !== undefined) return abandon(fail(grantError()));
		if (admission && !await admission.allowed() || !recoveryCurrent() || physicalPath(childDir) !== childDir) return abandon(fail(tr("ultra.blocked")));
		const team = ensureTeam();
		try {
			run.name = uniqueName(options.name, options.agent);
		} catch (error) {
			return abandon(fail(error instanceof Error ? error.message : String(error)));
		}

		const model = prepared.model;
		const thinking = prepared.thinking;
		run.model = model;
		run.profile = prepared.profile?.name;

		const promptDir = fs.mkdtempSync(path.join(os.tmpdir(), "sepia-agent-"));
		desktopStore?.ensurePrivateFolder(promptDir, promptDir);
		const promptFile = path.join(promptDir, "prompt.md");
		fs.writeFileSync(
			promptFile,
			[
				definition.systemPrompt,
				`You are the agent "${run.name}", started by "${selfName}" to carry out one task. Your final message is returned to "${selfName}" as your result, so make it complete and self-contained: state what you found or did, with file paths, and what remains open.`,
				`Other agents may be working alongside you. list_agents shows them; send_message reaches one of them, or "${selfName}", when you need information or want to hand something over. Do not use send_message for your final result.`,
			]
				.filter(Boolean)
				.join("\n\n"),
			{ encoding: "utf8", mode: 0o600 },
		);

		// The child is handed this session's state as it is now. Nothing is taken from the
		// environment this process was started with.
		const childMode = state.mode && definition.permissionMode ? stricterMode(state.mode, definition.permissionMode) : (state.mode ?? definition.permissionMode);
		const inherited = { ...process.env };
		for (const name of HARNESS_STATE_VARIABLES) delete inherited[name];
		/**
		 * Whether the agent is a foreground one whose turn has ended. Its run is that turn, which the
		 * caller is handed: a turn it starts after it (a message from another agent arrived), which
		 * nobody waits for, changes nothing of the run.
		 */
		const afterItsTurn = (): boolean => !run.background && agent.turnEnded;
		/**
		 * The first thing of a background agent's turn after a reported one clears what the run said
		 * of that turn: its output, error and what of its records was lost. pi's run begins before
		 * the loop it starts (`before_agent_start`, which may ask a question), so what comes after
		 * a report belongs to the next turn, whatever comes first.
		 */
		const nextTurn = (): void => {
			if (!agent.turnEnded) return;
			agent.turnEnded = false;
			run.output = "";
			run.error = undefined;
			run.notes = [];
			noteWords.delete(run);
			run.skipNotice = undefined;
		};
		const agent: LiveAgent = {
			run,
			aborted: false,
			stopping: false,
			turnEnded: false,
			settle: undefined,
			idleTimer: undefined,
			startedAt: Date.now(),
			configuredModel: model,
			grantLease: prepared.lease,
			grantRevoked: false,
			teamAdmission: admission,
			process: new AgentProcess({
				cwd: childDir,
				args: childArgs(definition, model, thinking, promptFile, childDir === callerDir && ctx.isProjectTrusted(), ctx.cwd, admission?.managed),
				env: {
					...inherited,
					...(admission?.managed ? { [TEAM_ENV]: "1" } : {}),
					[ENV_AGENT_NAME]: run.name,
					[ENV_TEAM_DIR]: team,
					[ENV_DEPTH]: String(depth + 1),
					[ENV_PROJECT_ROOT]: projectRoot,
					[ENV_SESSION_ALLOW]: JSON.stringify(state.sessionAllow),
					[ENV_AGENT_GRANT]: JSON.stringify(prepared.lease),
                    ...(grants.strict ? {[STRICT_LEASE]:prepared.lease.id} : {}),
					...(childMode ? { [ENV_PERMISSION_MODE]: childMode } : {}),
				},
				onTurnStart: () => {
					agentActivity(true);
					// The agent is at work from the start of its loop, before any message of it: a
					// background agent's next turn, on a message, or pi's continuing a run.
					if (afterItsTurn()) return;
     turnText = ""; turnIncomplete = false;
					run.status = "running";
					updateMember(agent, "running");
				},
				onMessage: (message: Message) => {
					if (message.role !== "assistant" || afterItsTurn()) return;
					nextTurn();
					run.usage.turns++;
					run.usage.input += message.usage.input;
					run.usage.output += message.usage.output;
					run.usage.cacheRead += message.usage.cacheRead;
					run.usage.cacheWrite += message.usage.cacheWrite;
					run.usage.cost += message.usage.cost.total;
					run.usage.contextTokens = message.usage.totalTokens;
					run.model ??= `${message.provider}/${message.model}`;
					const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
					turnText = text;
					if (text.trim()) run.output = text;
					for (const block of message.content) {
						if (block.type === "toolCall") run.activity.push(describeToolCall(block.name, block.arguments));
					}
					run.activity = run.activity.slice(-8);
					run.error = message.stopReason === "error" || message.stopReason === "aborted" ? (message.errorMessage ?? message.stopReason) : undefined;
					onProgress(run);
				},
				onRecordSkipped: (skipped) => {
					const note = skippedNote(run.name, skipped);
					if (note === undefined || afterItsTurn()) return;
     turnIncomplete = true;
					nextTurn();
					// What was lost goes with the result to the calling model; the status stays the run's.
					run.notes.push(note);
					noteWords.set(run, [...(noteWords.get(run) ?? []), skippedWords(run.name, skipped)!]);
					const kind = typeof skipped.type === "string" ? skipped.type : "unknown";
					run.skipNotice = p("dialog.agentRecord", { name: printable(run.name), kind: printable(kind), length: skipped.length, max: MAX_RECORD });
					if (latestCtx?.hasUI) notify(latestCtx, run.skipNotice, "warning");
					else console.error(`sepia subagents: ${render(processLanguage(), run.skipNotice)}`);
					onProgress(run);
				},
				onUiRequest: async (request) => await admission?.relay(request) ?? relayDialog(run.name, request),
    onSettled: (aborted) => {
     if (agent.stopping || afterItsTurn()) return;
     agent.grantRevoked ||= !grants?.stillGranted(agent.grantLease);
     run.status = agent.aborted || aborted ? "aborted" : run.error ? "failed" : "completed";
     agent.turnEnded = true;
     const output = turnText, incomplete = turnIncomplete;
     const outcome = run.status === "aborted" ? "stopped" : run.status;
     const waiting = agent.settle; agent.settle = undefined;
     const observed = structuredClone(run);
     // Enqueue now, in wire-record order, before a following start or exit record.
     const publication = admission!.turn(output, outcome, !run.background, incomplete).catch(() => false);
     settling = settling.then(async () => {
      let recorded = false;
      try { recorded = await publication; } catch { /* Unknown acknowledgement refuses success. */ }
      if (!recorded) { run.status = "failed"; run.error = tr("ultra.contextRefused"); void stopAgent(agent, "failed"); }
      if (waiting) waiting();
      else if (run.background && !agent.stopping) notifyCaller({ ...agent, run: observed });
      if (!recorded || agent.grantRevoked || !grants?.stillGranted(agent.grantLease)) { void stopAgent(agent, "stopped"); return; }
      if (run.background && !agent.stopping && agent.turnEnded && run.status !== "running") { updateMember(agent, "idle"); armIdleTimer(agent); }
     }).catch(() => {
      run.status = "failed"; run.error = tr("ultra.contextRefused"); waiting?.(); void stopAgent(agent, "failed");
     });
    },
				onExit: (exit) => {
					agentActivity(false);
					queueMicrotask(() => { void admission?.exited(run.status === "completed" ? "completed" : agent.stopping ? "stopped" : "failed", agent.stopping); });
					if (grants) grants.removeLease(agent.grantLease.id);
					if (agent.idleTimer) clearTimeout(agent.idleTimer);
					try {
						// The prompt file and its directory were created above for this agent alone.
						fs.unlinkSync(promptFile);
						fs.rmdirSync(promptDir);
					} catch (error) {
						console.error(`sepia subagents: could not remove ${promptDir}: ${String(error)}`);
					}
					if (live.get(run.name) === agent) live.delete(run.name);
					const waiting = agent.settle;
					agent.settle = undefined;
					if (agent.stopping) {
						// Ended on purpose; a turn cut short counts as aborted.
						if (run.status === "running") run.status = "aborted";
						void settling.then(() => waiting?.());
						return;
					}
					const stderr = agent.process.stderr.trim();
					nextTurn();
					run.status = "failed";
					run.error =
						exit.error?.message ??
						`The agent process ended unexpectedly (${exit.signal ? `signal ${exit.signal}` : `exit code ${exit.code}`})${stderr ? `: ${stderr.slice(-2000)}` : ""}`;
					updateMember(agent, "failed");
					void settling.then(() => { if (waiting) waiting(); else if (run.background) notifyCaller(agent); });
				},
			}),
		};

		try {
			grants.publishLease(agent.grantLease);
			recordMember(agent, "running");
		} catch (error) {
			grants.removeLease(agent.grantLease.id);
			fs.unlinkSync(promptFile);
			fs.rmdirSync(promptDir);
			return fail(`Could not register agent "${run.name}": ${error instanceof Error ? error.message : String(error)}`);
		}
		let startedByRun = false, cancelledByRun = false;
		try { agentActivity = await admission.attach(async () => {
			cancelledByRun = true;
			await stopAgent(agent, "stopped");
			if (startedByRun && !agent.process.exited) throw new Error("Ultracode child shutdown was not confirmed");
		}, run.name, agent.grantLease.id, async () => !!grants && await grants.destination(agent.grantLease.id)); } catch {
			updateMember(agent, "failed"); await admission.exited("failed"); fs.unlinkSync(promptFile); fs.rmdirSync(promptDir); return abandon(fail(tr("ultra.blocked")));
		}
		if (admission && !await admission.allowed() || !recoveryCurrent() || physicalPath(childDir) !== childDir || cancelledByRun || shuttingDown || signal?.aborted || live.size >= MAX_LIVE_AGENTS || store?.change() !== undefined) {
			updateMember(agent, "failed"); await admission.exited("failed");
			fs.unlinkSync(promptFile); fs.rmdirSync(promptDir);
			return abandon(fail(tr("ultra.blocked")));
		}
		live.set(run.name, agent);
		onProgress(run);
		startedByRun = true;
		agent.process.start();

		const turnOver = new Promise<void>((resolve) => {
			agent.settle = resolve;
		});
		const onAbort = () => {
			agent.aborted = true;
			void agent.process.abort().catch(() => undefined);
			void stopAgent(agent, "stopped");
		};
		signal?.addEventListener("abort", onAbort, { once: true });

		try {
			// Nothing is sent to a child that is not under the session's checks.
			const commands = await agent.process.commands();
			if (admission.managed && !commands.some(command => new RegExp(`^${TEAM_COMMAND}(?::\\d+)?$`).test(command.name) && fs.realpathSync(command.path) === fs.realpathSync(path.join(PACKAGE_ROOT, "extensions/subagents/index.ts")))) throw new Error(tr("ultra.blocked"));
			if (!loadedPermissions(commands, PACKAGE_ROOT) || !commands.some((command) => /^sepia-grants(?::\d+)?$/.test(command.name) && fs.realpathSync(command.path) === fs.realpathSync(path.join(PACKAGE_ROOT, "extensions/subagents/index.ts")))) {
				throw new Error("The agent started without sepia's permission extension, so it was stopped before it was given its task.");
			}
			if (await agent.process.model() !== model || !await grants.destination(agent.grantLease.id) || !recoveryCurrent()) throw new Error(grantError());
			// Behind a fixed first line, a task that starts with a slash stays a task: pi would
			// otherwise run it as one of the child's own commands.
			const { started } = await agent.process.prompt(`Task:\n\n${options.task}`);
			if (!started) {
				agent.settle = undefined;
				run.status = "failed";
				run.error = "The agent did not start a run for this task";
			} else if (options.background) {
				// The first result is reported like every later one: through a message.
				agent.settle = undefined;
				return run;
			} else {
				await turnOver;
			}
		} catch (error) {
			if (run.status === "running") {
				run.status = agent.aborted ? "aborted" : "failed";
				run.error ??= error instanceof Error ? error.message : String(error);
			}
		} finally {
			signal?.removeEventListener("abort", onAbort);
		}

		// A foreground agent is done after its turn; a background agent that never started has nothing to wait for.
		if (!agent.process.exited) await stopAgent(agent, run.status === "failed" ? "failed" : "stopped");
		return run;
	}

	function formatRunForModel(run: AgentRun): string {
		if (run.status === "running") {
			return `Agent "${run.name}" (${run.agent}) is running in the background. Its result will arrive as a message. Reach it with send_message, end it with stop_agent.`;
		}
		if (run.status === "completed") return run.output || "(no output)";
		return `Agent "${run.name}" ${run.status}: ${run.error ?? "no details"}${run.output ? `\n\nLast output:\n${run.output}` : ""}`;
	}

	function registerAgentTool(definitions: AgentDefinition[]): void {
		const catalogue = definitions.map((definition) => `- ${definition.name}: ${definition.description}`).join("\n");
		pi.registerTool({
			name: "agent",
			label: "Agent",
			description: `Start a subagent with its own context window and return its result. Use agent/task for one, or tasks for several in parallel.\n\nAgent types:\n${catalogue || "(none defined)"}`,
			promptSnippet: "Delegate a self-contained task to a subagent with its own context window",
			promptGuidelines: [
				"Use agent to delegate work that is self-contained: broad exploration of a codebase, a plan, an independent slice of an implementation, or an independent review. Write the task as a complete brief, because the subagent sees nothing of this conversation.",
				"Issue independent agent calls in one message, or pass them together in tasks, so they run in parallel.",
				"Use agent with background: true for long work you want to keep talking to: its result arrives later as a message, and send_message reaches it meanwhile.",
			],
			parameters: AgentParams,
			outputSchema: AgentOutput,
			// An agent that connects the MCP servers is given the tools of them this session has:
			// pi finishes connecting this session's servers before such a call runs.
			reachesTools: (input) => (startsAnAgentWithMcp(input, definitions) ? "all" : []),
			async execute(_toolCallId, params, signal, onUpdate, ctx) {
				latestCtx = ctx;
				const single = params.agent && params.task ? [{ agent: params.agent, task: params.task, name: params.name, model: params.model, profile: params.profile, cwd: params.cwd }] : [];
				const requested = params.tasks?.length ? params.tasks : single;
				if (requested.length === 0 || (params.tasks?.length && (params.agent || params.task))) {
					throw new Error("Provide either agent and task, or tasks. Not both, and not neither.");
				}
				if (requested.length > MAX_TASKS) throw new Error(`Too many tasks (${requested.length}); at most ${MAX_TASKS} per call.`);

				const background = params.background === true;
				const runs: AgentRun[] = requested.map((task) => ({
					name: task.name ?? task.agent,
					agent: task.agent,
					task: task.task,
					status: "running",
					background,
					output: "",
					usage: emptyUsage(),
					activity: [],
					notes: [],
				}));
				const report = () => {
					const done = runs.filter((run) => run.status !== "running").length;
					onUpdate?.({ content: [{ type: "text", text: `${done}/${runs.length} agents done` }], details: { runs: runs.map((run) => ({ ...run })) } });
				};

				await mapWithConcurrency(requested, MAX_CONCURRENCY, async (task, index) => {
					runs[index] = await startAgent({ ...task, background }, definitions, ctx, signal, (run) => {
						runs[index] = run;
						report();
					});
					report();
				});

				const text =
					runs.length === 1
						? formatRunForModel(runs[0])
						: runs.map((run) => `### ${run.name} (${run.agent}) — ${run.status}\n\n${formatRunForModel(run)}`).join("\n\n---\n\n");
				return {
					content: [{ type: "text", text: `${clipOutput(text)}${notesOf(runs)}` }],
					details: { runs },
					structuredContent: {
						results: runs.map((run) => ({
							name: run.name,
							agent: run.agent,
							status: run.status,
							output: run.output,
							...(run.error ? { error: run.error } : {}),
							...(run.notes.length ? { notes: run.notes } : {}),
						})),
					},
					usage: toUsage(runs.map((run) => run.usage)),
					isError: runs.every((run) => run.status === "failed" || run.status === "aborted"),
				};
			},

			renderCall(args, theme) {
				const tasks = args.tasks?.length ? args.tasks : [{ agent: args.agent ?? "…", task: args.task ?? "…" }];
				const mode = args.background ? tr("ext.background") : "";
				const lines = tasks.slice(0, 4).map((task) => {
					const preview = printable(task.task.replace(/\s+/g, " "));
					return `  ${theme.fg("accent", printable(task.agent))} ${theme.fg("dim", preview.length > 90 ? `${preview.slice(0, 90)}…` : preview)}`;
				});
				if (tasks.length > 4) lines.push(theme.fg("muted", `  … +${tasks.length - 4}`));
				return new Text(`${theme.fg("toolTitle", theme.bold("agent"))}${theme.fg("muted", mode)}\n${lines.join("\n")}`, 0, 0);
			},

			renderResult(result, { expanded }, theme) {
				const details = result.details as AgentDetails | undefined;
				if (!details?.runs.length) {
					const first = result.content[0];
					return new Text(first?.type === "text" ? printable(first.text) : "", 0, 0);
				}
				const icon = (run: AgentRun) =>
					run.status === "running" ? theme.fg("warning", "⏳") : run.status === "completed" ? theme.fg("success", "✓") : theme.fg("error", "✗");
				const container = new Container();
				for (const run of details.runs) {
					const usage = formatUsage(run.usage, run.model);
					container.addChild(
						new Text(`${icon(run)} ${theme.fg("toolTitle", theme.bold(printable(run.name)))} ${theme.fg("muted", `(${printable(run.agent)})`)}${usage ? theme.fg("dim", ` · ${printable(usage)}`) : ""}`, 0, 0),
					);
					// Everything below is the agent's own text: its error output, the arguments of
					// its tool calls, its answer. None of it reaches the terminal as written.
					if (run.error) container.addChild(new Text(theme.fg("error", `  ${printable(run.error)}`), 0, 0));
					if (run.skipNotice) container.addChild(new Text(theme.fg("warning", `  ${printable(render(processLanguage(), run.skipNotice))}`), 0, 0));
					const activity = expanded ? run.activity : run.activity.slice(-3);
					for (const entry of activity) container.addChild(new Text(theme.fg("muted", `  → ${printable(entry)}`), 0, 0));
					if (expanded && run.output) {
						container.addChild(new Spacer(1));
						container.addChild(new Markdown(printable(run.output.trim()), 2, 0, getMarkdownTheme()));
						container.addChild(new Spacer(1));
					} else if (run.output && run.status !== "running") {
						const preview = printable(run.output.trim()).split("\n").slice(0, 3).join("\n  ");
						container.addChild(new Text(theme.fg("toolOutput", `  ${preview}`), 0, 0));
					}
				}
				return container;
			},
		});
	}

 async function publishMessage(toolCallId: string, params: { to: string; message: string }, ctx: ExtensionContext, retryOf?: string, authorize = () => true, signal?: AbortSignal) {
  const session = ctx.sessionManager, owner = ultracodeRun(session), generation = owner?.generation, attempt = owner?.snapshot()?.id;
  const managed = hasManagedTeam(session) || owner?.messageCallWasManaged(toolCallId) === true;
  const current = () => !signal?.aborted && authorize() && session === latestCtx?.sessionManager
   && (managed ? hasManagedTeam(session) && (!owner || owner.active && owner.generation === generation && owner.snapshot()?.id === attempt) : !hasManagedTeam(session));
  if (!current()) throw new Error("Message authorization changed");
			grants?.update(ctx);
			if (!grants || !await grants.valid(ctx) || !current()) throw new Error(grantError());
			if (!teamDir) throw new Error("No other agent has been started in this session yet. Start one with the agent tool.");
			if (params.to === selfName) throw new Error("That is your own name. Address another agent.");
			const addressed = params.to === BROADCAST ? listMembers(teamDir).filter((member) => member.name !== selfName && (member.status === "running" || member.status === "idle")) : listMembers(teamDir).filter((member) => member.name === params.to);
			// Preflight the whole broadcast before writing any mailbox, never deliver only a hidden subset.
			for (const member of addressed) {
				if (member.status !== "running" && member.status !== "idle") throw new Error(`Agent "${member.name}" has ended (${member.status}) and cannot receive messages`);
				if ((member.name === LEAD_AGENT_NAME ? member.grantLease !== undefined || member.agent !== LEAD_AGENT_NAME : !member.grantLease || !await grants.destination(member.grantLease)) || !current()) throw new Error(grantError());
			}
			if (!await grants.valid(ctx)) throw new Error(grantError());
   if (!current()) throw new Error("Message authorization changed");
   if (managed) {
    const receipt = await sendTeamMessage(ctx.sessionManager, toolCallId, addressed.map(({ name, grantLease }) => ({ name, grantLease })), params.message, retryOf);
    if (!receipt) throw new Error("Durable message refused: inspect /ultracode messages; do not blindly retry a lost response.");
    const unpublished: string[] = [];
    for (const delivery of receipt.deliveries) {
     const expected = addressed.filter(m => m.name === delivery.toName).map(({ name, grantLease }) => ({ name, grantLease }));
     try { sendMessage(teamDir, selfName, delivery.toName, "", expected, { runId: receipt.runId, id: delivery.id }); }
     catch { unpublished.push(delivery.id); }
     const target = live.get(delivery.toName); if (target?.idleTimer) armIdleTimer(target);
    }
    return { content: [{ type: "text" as const, text: JSON.stringify({ ...receipt, state: "pending", unpublished, note: "Recorded for delivery. Receipt requires a correlated runtime event; it does not prove processing or completed effects. Inspect team_messages; do not automatically resend." }) }], details: { ...receipt, unpublished } };
   }
   if (retryOf) throw new Error("Resending requires the active managed workflow");
   let sent: TeamMessage[];
			try { sent = sendMessage(teamDir, selfName, params.to, params.message, addressed.map(({ name, grantLease }) => ({ name, grantLease }))); }
			catch (error) { if (error instanceof RecipientsChanged) throw new Error(tr("grants.recipientsChanged", {}, { SEPIA_LANGUAGE: "en" })); throw error; }
			if (sent.length === 0) throw new Error("There is nobody else on the team to receive this message.");
			const recipients = sent.map((message) => message.to);
			for (const name of recipients) {
				const target = live.get(name);
				if (target?.idleTimer) armIdleTimer(target);
			}
			return { content: [{ type: "text" as const, text: `Message queued to ${recipients.join(", ")}.` }], details: { recipients } };
 }

	pi.registerTool({
		name: "send_message",
		label: "Send message",
		description: `Send a message to another agent of the team, by name. "${LEAD_AGENT_NAME}" is the session the user talks to; "${BROADCAST}" reaches everyone. The recipient gets it during its work, or starts a new turn for it when idle.`,
		promptSnippet: "Send a message to another agent of the team",
		promptGuidelines: [
			"Use send_message to ask another agent a question, pass it a finding, or give a background agent its next instruction. Use list_agents to see who is there.",
		],
		parameters: Type.Object({
			to: Type.String({ description: `Name of the recipient, "${LEAD_AGENT_NAME}", or "${BROADCAST}" for everyone` }),
			message: Type.String({ description: "The message. Write it so that it stands on its own." }),
		}),
  async execute(toolCallId, params, signal, _update, ctx) { return publishMessage(toolCallId, params, ctx, undefined, undefined, signal); },
	});

	pi.registerTool({
		name: "list_agents",
		label: "List agents",
		description: "List the agents of this team: name, type, status and task.",
		promptSnippet: "List the agents of the team and their status",
		parameters: Type.Object({}),
		annotations: { readOnlyHint: true, openWorldHint: false },
		async execute() {
			const members = teamDir ? listMembers(teamDir) : [];
			if (members.length === 0) return { content: [{ type: "text", text: "No agents have been started in this session." }], details: { members } };
			const lines = members.map((member) => {
				const self = member.name === selfName ? " (you)" : "";
				const task = member.task ? ` — ${member.task.replace(/\s+/g, " ").slice(0, 120)}` : "";
				return `- ${member.name}${self} [${member.agent}, ${member.status}]${task}`;
			});
			return { content: [{ type: "text", text: lines.join("\n") }], details: { members } };
		},
	});

	if (depth < MAX_DEPTH) {
		registerAgentTool(discoverAgents(PACKAGE_ROOT, process.cwd(), false));

		pi.registerTool({
			name: "stop_agent",
			label: "Stop agent",
			description: "End a background agent that is no longer needed.",
			parameters: Type.Object({ name: Type.String({ description: "Name of the agent to stop" }) }),
			async execute(_toolCallId, params) {
				const agent = live.get(params.name);
				if (!agent) throw new Error(`No running agent named "${params.name}". Running: ${[...live.keys()].join(", ") || "none"}`);
				agent.aborted = true;
				const published = await stopAgent(agent, "stopped");
				if (!agent.process.exited) return { content: [{ type: "text", text: tr("ultra.stopUnconfirmed", { name: params.name }) }], isError: true, details: { name: params.name } };
				const status = published ? "" : " Its mailbox status could not be updated and may still show it as reachable.";
				return { content: [{ type: "text", text: `Agent "${params.name}" stopped.${status}` }], details: { name: params.name } };
			},
		});

		pi.registerCommand("agents", {
			description: tr("ext.agentsDescription"),
			handler: async (_args, ctx) => {
				const { definitions, problems } = discoverAgentFiles(PACKAGE_ROOT, ctx.cwd, ctx.isProjectTrusted());
				const types = definitions.map((definition) => {
					const settings = [definition.model, definition.permissionMode && `mode ${definition.permissionMode}`].filter(Boolean).join(", ");
					return `  ${printable(definition.name)} [${definition.source}${settings ? `, ${printable(settings)}` : ""}] — ${printable(definition.description)}`;
				});
				const known = new Set(pi.getAllTools().map((tool) => tool.name));
				const issues = [
					...problems,
					...definitions.flatMap((definition) => [
						...definition.problems,
						// A name that matches no tool gives the agent nothing: say so rather than leave it without.
						...(definition.tools ?? []).filter((name) => !known.has(name) && !name.startsWith("mcp__")).map((name) => `"tools" names "${name}", which is not a tool of this session`),
					].map((problem) => `${definition.filePath}: ${problem}`)),
				];
				const members = teamDir ? listMembers(teamDir).filter((member) => member.name !== selfName) : [];
				const running = members.map((member) => `  ${member.name} [${member.agent}, ${member.status}]`);
				notify(ctx, 
					joined([
						p("dialog.agentTypes", { count: definitions.length }),
						...types,
						...(issues.length ? ["", p("dialog.agentIssues", { count: issues.length }), ...issues.map((issue) => `  ${printable(issue)}`)] : []),
						"",
						p("dialog.sessionAgents", { count: members.length }),
						...(running.length ? running : [p("dialog.noAgents")]),
					], "\n"),
					"info",
				);
			},
		});
	}

	pi.on("session_start", async (event, ctx) => {
		latestCtx = ctx;
		state = enterSession(event, ctx.sessionManager);
		grants = new AgentGrants(pi, ctx, state);
  setMessageAccess(ctx.sessionManager, async () => latestCtx?.sessionManager === ctx.sessionManager && !!grants && await grants.valid());
		if(grants.strict)await grants.valid(ctx);
		if (grants.own) state.profileSelection = { profile: grants.own.target.profile, overrides: { model: grants.own.target.model } };
		if (grantPoll) clearInterval(grantPoll);
		grantPoll = setInterval(refreshGrants, 500); grantPoll.unref();
		refreshGrants();
		if (!isSubagent()) teamDir = state.teamDir;
		// The permission checks of this conversation are told how many agents it has at work.
		// An agent that has ended its turn and waits for a message touches nothing: only those at work count.
		countsAgents(ctx.sessionManager, () => [...live.values()].filter((agent) => agent.run.status === "running").length);
		if (depth < MAX_DEPTH) registerAgentTool(discoverAgents(PACKAGE_ROOT, ctx.cwd, ctx.isProjectTrusted()));
  if (!isSubagent() && depth < MAX_DEPTH) setRecoveryLauncher(ctx.sessionManager, async (record, current, started, binding) => {
   const task = recoveryPrompt(record);
   if (!binding.authorized() || !task || !record.recipe || current.sessionManager !== latestCtx?.sessionManager || shuttingDown) return false;
   const result = await startAgent({ agent: record.recipe.agent, cwd: record.recipe.cwd, task, background: false, resumedFrom: record.id, recoveryRecipe: record.recipe, recoveryBinding: binding },
    discoverAgents(PACKAGE_ROOT, current.cwd, current.isProjectTrusted()), current, current.signal, () => started());
   return result.status === "completed";
  });
  if (!isSubagent()) setMessageResender(ctx.sessionManager, async (message, to, current, binding) => {
   const run = ultracodeRun(current.sessionManager);
   const authorized = () => binding.authorized() && !!run?.active && run.generation === binding.generation && run.snapshot()?.id === binding.runId
    && run.snapshot()?.messageLedger?.messages.some(m => JSON.stringify(m) === JSON.stringify(message)) === true;
   if (!authorized() || current.sessionManager !== latestCtx?.sessionManager) return;
   const id = `resend-${randomUUID()}`;
   if (!run!.admitTool(id, undefined, "send_message")) return;
   let error = true;
   try {
    const result = await publishMessage(id, { to, message: message.body }, current, message.id, authorized, current.signal);
    error = false; return result.details as SendReceipt;
   } finally { run!.result(id, error); }
  });
		// A subagent joins the team it was started in; the lead creates one on first use.
		if (isSubagent()) watchOwnInbox();
	});

	pi.registerCommand(GRANTS_COMMAND, {
		description: "Manage agent profile approvals through Sepia's interface",
		handler: async (args, ctx) => {
			if (isSubagent() || !grants) throw new GrantError("unavailable");
			grants.update(ctx);
			if (args.trim() !== "") {
				let value: unknown; try { if (args.length > 1024) throw new Error(); value = JSON.parse(args); } catch { throw new GrantError("invalid"); }
				await grants.change(value);
			}
			refreshGrants(); grants.publish();
		},
	});
	pi.on("input", async (_event, ctx) => {
		grants?.update(ctx);
		if (isSubagent() && (!grants || !await grants.valid(ctx))) { grants?.markRevoked(); return { action: "handled" as const }; }
	});
	pi.on("before_agent_start", async (_event, ctx) => {
		grants?.update(ctx);
		if (isSubagent() && (!grants || !await grants.valid(ctx))) { grants?.markRevoked(); await ctx.abort(); }
	});

 const offeredHere = (message: any, ctx: ExtensionContext) => {
  const ref = message?.details?.delivery as MessageRef | undefined;
  const offer = ref && durableOffers.get(ref.id);
  return offer && offer.session === ctx.sessionManager && ref.runId === offer.ref.runId && message.content === offer.content ? offer : undefined;
 };
 pi.on("before_agent_start", async (event, ctx) => {
  if (event.messageType !== "custom" || event.message.customType !== DURABLE_MESSAGE_TYPE) return;
  const offer = offeredHere(event.message, ctx);
  if (!offer || !await currentTeamMessage(ctx.sessionManager, offer.ref)) await ctx.abort();
 });
 pi.on("message_end", async (event, ctx) => {
  if (event.message.role !== "custom" || event.message.customType !== DURABLE_MESSAGE_TYPE) return;
  const offer = offeredHere(event.message, ctx);
  if (offer) await ackTeamMessage(ctx.sessionManager, offer.ref);
 });
 pi.on("context", async (event, ctx) => {
  const messages = [];
  for (const message of event.messages) {
   if (message.role !== "custom" || message.customType !== DURABLE_MESSAGE_TYPE) { messages.push(message); continue; }
   const offer = offeredHere(message, ctx);
   if (offer && grants && await grants.valid() && await currentTeamMessage(ctx.sessionManager, offer.ref) && messageLocallyCurrent(ctx.sessionManager)) messages.push(message);
  }
  return { messages };
 });

	pi.on("agent_start", (_event, ctx) => {
		latestCtx = ctx;
	});

	pi.on("session_shutdown", async (event) => {
		shuttingDown = true;
		if (grantPoll) clearInterval(grantPoll); grantPoll = undefined;
		stopWatching?.();
		stopWatching = undefined;
		// A reload ends this instance of the extension and the agents it holds with it: say so,
		// since the model was last told they were still available.
		const stopped = [...live.keys()];
		if (event.reason === "reload" && stopped.length > 0 && latestCtx?.hasUI) {
			notify(latestCtx, p("dialog.agentsReload", { count: stopped.length, names: stopped.map(name => printable(name)).join(", ") }), "warning");
		}
		const owned = [...live.values()];
		await Promise.all(owned.map((agent) => stopAgent(agent, "stopped")));
		if (isSubagent() && process.env[TEAM_ENV] === "1" && latestCtx) latestCtx.ui.setStatus(TEAM_SEAL, !shutdownUncertain && owned.every(agent => agent.process.exited && agent.teamAdmission?.sealed()) ? "settled" : "unknown");
	});
}
