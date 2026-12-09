import { stoppedAgent } from "../extensions/shared/agent-lifecycle.ts";
import { GRANTS_STATUS, GRANTS_STATUS_CHARS, grantViewOf, type GrantView } from "../extensions/shared/agent-grants.ts";
import { PROFILE_STATUS, PROFILE_STATUS_CHARS, profileStateOf, type ProfileState } from "../extensions/shared/session-profile.ts";
import { LEAD_AGENT_NAME } from "../extensions/shared/env.ts";
import { CHANGE_KEY, changeIn } from "../extensions/shared/change.ts";
import type { RecordData } from "./dialogs.ts";
import { agentRowsOf, type AgentRow, outputOf, queueOf, tailOf } from "./page/bounds.js";
import { answerOf, object } from "./protocol.ts";
import { processLanguage } from "../extensions/shared/words.ts";
import type { Language } from "../extensions/shared/language.ts";

/** The keys of each kind of entry an extension sets, past which the one set longest ago goes. */
export const MAX_KEYS = 16;
/** The characters of a key, of a tool call's id or of its name: a longer one is not held. */
export const MAX_NAME = 256;
/** The characters of a status kept, past which it is cut and marked. */
export const MAX_STATUS = 4096;
/** The lines of a widget kept, and their characters together, past which it is cut and marked. */
export const MAX_WIDGET_LINES = 256;
export const MAX_WIDGET = 16_384;
/** The tool calls held running, past which the one started longest ago goes. */
export const MAX_CALLS = 64;
/**
 * The running calls that hold the end of their output (TAIL_BYTES of bounds.js each, as a card
 * shows it) and the rows of the agents they started, the ones updated last: past it, the one
 * updated longest ago lets them go.
 */
export const MAX_TAILS = 4;
/**
 * The agents left at work in the background the state names at most: past them it says that
 * more may be (`MORE_AGENTS`), never that there are fewer.
 */
export const MAX_BACKGROUND = 64;
export const MORE_AGENTS = "…";
/** What marks a text the state cut. */
export const CUT = "…";

/**
 * A running call: its tool's name, its state, the call that made it (`parent`, a script's for a
 * call the script made), when it started and when its output last changed by the server's clock
 * (ms since the epoch), the end of its output and the rows of its agents.
 */
type Call = { name: string; state: "started" | "running"; parent?: string; startedAt: number; outputAt?: number; tail?: string; hidden?: number; localized?: Record<Language, { text: string; hidden: number }>; agents?: { rows: AgentRow[]; hidden: number } };

/** A text cut to `length` characters, a pair of surrogates never split, with the mark after it. */
function cut(text: string, length: number): string {
	if (text.length <= length) return text;
	const last = text.charCodeAt(length - 1);
	return `${text.slice(0, last >= 0xd800 && last <= 0xdbff ? length - 1 : length)}${CUT}`;
}

/** A key, an id or a name the state holds: a string of at most MAX_NAME characters. */
const name = (value: unknown): value is string => typeof value === "string" && value.length <= MAX_NAME;

/** Sets `key` last in `map`, the entry set longest ago leaving once more than `bound` are held. */
function setLast<V>(map: Map<string, V>, key: string, value: V, bound: number): void {
	map.delete(key);
	map.set(key, value);
	if (map.size > bound) map.delete(map.keys().next().value as string);
}

/**
 * What a thread is at, whatever records the server still keeps: the latest status and widget
 * of each key, whether a run goes and whether pi compacts the conversation, the tool calls
 * running and how far, the messages pi holds in its queue, what pi last said of its session (its
 * model, its thinking level, the context used, tokens and cost), how its child ended. Each part
 * is bounded; a snapshot carries it whole. A running call holds the end of its output, and an
 * `agent` call the rows of its agents, for a page that joins later, until it ends, the run
 * settles or the child ends. The queue is pi's last `queue_update`, which an interrupted run
 * leaves as it is: pi delivers it in the next run. It goes with the child. The change the
 * permission extension publishes beside its question (CHANGE_KEY) is held apart from the other
 * widgets, whole or not at all: a page draws it only as it was published.
 */
export class ThreadState {
	private statuses = new Map<string, string>();
	private widgets = new Map<string, string[]>();
	/** The one line of the change published beside the question that waits, as changeIn reads it; none once it is taken away. */
	private change: string[] | null = null;
	private running = false;
	private compacting = false;
	private calls = new Map<string, Call>();
	/**
	 * The calls that hold an output, the one updated last at the end. A call that ends leaves it;
	 * the ones a settled run or an ended child leaves behind stand first and go first.
	 */
	private tails: string[] = [];
	private queue = queueOf(undefined);
	private exit: { code: unknown; signal: unknown } | null = null;
	/**
	 * The agents an `agent` call left at work in the background, by their names, and the
	 * `stop_agent` calls under way, by their ids, with the name each stops.
	 */
	private background = new Map<string, true>();
	private moreAgents = false;
	private stops = new Map<string, string>();
	/** What pi last answered of its state (`get_state`) and of its session (`get_session_stats`), as a page is given it. */
	private session: { state: unknown; stats: unknown } = { state: null, stats: null };

	/** The clock the state reads the time of a call from: the server's, or a test's. */
	private readonly now: () => number;
	constructor(now: () => number = Date.now) { this.now = now; }

	/** Whether a run goes, from its `agent_start` to its `agent_settled` or the child's end. */
	runs(): boolean { return this.running; }

	/** Whether pi compacts the conversation, from its `compaction_start` to its `compaction_end` or the child's end. */
	compacts(): boolean { return this.compacting; }

	/**
	 * Takes what pi answered of its state and of its session, each as answerOf gives it to a
	 * page: a part pi did not answer (undefined) keeps what was held. pi says no change of its
	 * model over RPC: the server asks again when one may have come.
	 */
	takeSession(state: unknown, stats: unknown): void {
		if (state !== undefined) this.session.state = answerOf("get_state", state);
		if (stats !== undefined) this.session.stats = answerOf("get_session_stats", stats);
	}

	/**
	 * The agents of the thread that may be at work in the background, which a fork would stop:
	 * each from the update or the result of the `agent` call that says it runs in the background,
	 * or a `list_agents` result that says it runs or waits, until a `stop_agent` call that names it
	 * ends without an error, a `list_agents` result says it ended, a fork, or the child's end. A
	 * `stop_agent` call that ends in an error (refused, cut, interrupted, or naming an agent that
	 * no longer runs) stops nothing seen: these are the ones that may be at work, never fewer.
	 */
	agentsAtWork(): string[] {
		return [...this.background.keys(), ...(this.moreAgents ? [MORE_AGENTS] : [])];
	}

	/** An agent that may be at work, by its name: past MAX_BACKGROUND, or with a name the state does not hold, that more may be. */
	private atWork(agent: unknown): void {
		if (!name(agent) || (!this.background.has(agent) && this.background.size >= MAX_BACKGROUND)) this.moreAgents = true;
		else this.background.set(agent, true);
	}

	/** Follows the agents left in the background, from the `agent`, `stop_agent` and `list_agents` calls of the thread. */
	private followAgents(record: RecordData): void {
		if (record.type === "extension_ui_request" && record.method === "setStatus") {
			const stopped = stoppedAgent(record.statusKey, record.statusText);
			if (stopped !== undefined) this.background.delete(stopped);
			return;
		}
		if (record.type === "tool_execution_start" && record.toolName === "stop_agent" && name(record.toolCallId) && object(record.args) && name(record.args.name)) {
			setLast(this.stops, record.toolCallId, record.args.name, MAX_CALLS);
			return;
		}
		// The package says each agent of an `agent` call as it starts, in the call's updates: one started before a call fails is seen.
		const result = record.type === "tool_execution_update" ? record.partialResult : record.type === "tool_execution_end" ? record.result : undefined;
		const runs = record.toolName === "agent" && object(result) && object(result.details) ? result.details.runs : undefined;
		for (const run of Array.isArray(runs) ? runs : []) {
			if (object(run) && run.background === true && run.status === "running") this.atWork(run.name);
		}
		if (record.type !== "tool_execution_end" || typeof record.toolCallId !== "string") return;
		const stopped = this.stops.get(record.toolCallId);
		if (stopped !== undefined) {
			this.stops.delete(record.toolCallId);
			if (record.isError !== true) this.background.delete(stopped);
		}
		// The members of the team as the package lists them: one that ended is at work no more, one that runs or waits may be.
		const members = record.toolName === "list_agents" && record.isError !== true && object(record.result) && object(record.result.details) ? record.result.details.members : undefined;
		for (const member of Array.isArray(members) ? members : []) {
			if (!object(member) || member.agent === LEAD_AGENT_NAME) continue;
			if (member.status === "stopped" || member.status === "failed") { if (name(member.name)) this.background.delete(member.name); }
			else if (member.status === "running" || member.status === "idle") this.atWork(member.name);
		}
	}

	/**
	 * pi replaced the thread's session by a fork, in the same child: what went on in the session
	 * before is over, its agents stopped, its queue and its running calls gone.
	 */
	forked(): void {
		this.background.clear();
		this.stops.clear();
		this.moreAgents = false;
		this.calls.clear();
		this.tails = [];
		this.queue = queueOf(undefined);
		this.running = false;
	}

	/** The profile's last effective state, not a reconstruction from an HTTP request. */
	profile(): ProfileState | undefined {
		try { return profileStateOf(JSON.parse(this.statuses.get(PROFILE_STATUS) ?? "null")); } catch { return undefined; }
	}

	grants(): GrantView | undefined { try { return grantViewOf(JSON.parse(this.statuses.get(GRANTS_STATUS) ?? "null")); } catch { return undefined; } }

	/** Takes what a record of the thread says of it; a record that says nothing of it changes nothing. */
	take(record: RecordData): void {
		this.followAgents(record);
		switch (record.type) {
			case "extension_ui_request":
				if (record.method === "setStatus" && name(record.statusKey)) {
					// The profile is session state needed for the next command, not a transient status:
					// keep its slot when other extensions cycle through more than MAX_KEYS statuses.
					const profile = this.statuses.get(PROFILE_STATUS);
					if (profile !== undefined) { this.statuses.delete(PROFILE_STATUS); this.statuses.set(PROFILE_STATUS, profile); }

					const grants = this.statuses.get(GRANTS_STATUS);
					if (grants !== undefined) { this.statuses.delete(GRANTS_STATUS); this.statuses.set(GRANTS_STATUS, grants); }

					if (typeof record.statusText === "string") setLast(this.statuses, record.statusKey, cut(record.statusText, record.statusKey === PROFILE_STATUS ? PROFILE_STATUS_CHARS : record.statusKey === GRANTS_STATUS ? GRANTS_STATUS_CHARS : MAX_STATUS), MAX_KEYS);
					else this.statuses.delete(record.statusKey);
				} else if (record.method === "setWidget" && record.widgetKey === CHANGE_KEY) {
					this.change = changeIn(record.widgetLines) === undefined ? null : (record.widgetLines as string[]).slice();
				} else if (record.method === "setWidget" && name(record.widgetKey)) {
     const ultracode = this.widgets.get("sepia-ultracode-run");
     if (ultracode !== undefined) { this.widgets.delete("sepia-ultracode-run"); this.widgets.set("sepia-ultracode-run", ultracode); }
					if (Array.isArray(record.widgetLines)) setLast(this.widgets, record.widgetKey, this.lines(record.widgetLines), MAX_KEYS);
					else this.widgets.delete(record.widgetKey);
				}
				return;
			case "agent_start":
				this.running = true;
				return;
			case "compaction_start":
				this.compacting = true;
				return;
			case "compaction_end":
				this.compacting = false;
				return;
			case "queue_update":
				this.queue = queueOf(record);
				return;
			case "tool_execution_start":
			case "tool_execution_update": {
				if (!name(record.toolCallId)) return;
				const before = this.calls.get(record.toolCallId);
				const call: Call = { name: name(record.toolName) ? record.toolName : "", state: record.type === "tool_execution_start" ? "started" : "running", startedAt: before?.startedAt ?? this.now() };
				// A call a tool made keeps its parent's id, which the page files it under.
				const parent = name(record.parentToolCallId) ? record.parentToolCallId : before?.parent;
				if (parent !== undefined) call.parent = parent;
				if (record.type === "tool_execution_update") call.outputAt = this.now();
				// An update carries the whole output so far: the call holds its end, as its card shows
				// it, and an `agent` call the rows of its agents its details give.
				if (record.type === "tool_execution_update" && object(record.partialResult)) {
					const output = tailOf(outputOf(record.partialResult));
					call.tail = output.text;
					call.hidden = output.hidden;
					// Hold bounded variants only when this output contains a marker made by sepia.
					// A snapshot selects its page's variant; text from the tool is never translated.
					if (Array.isArray(record.partialResult.content) && record.partialResult.content.some((block: unknown) => !object(block) || block.type !== "text")) {
						call.localized = { en: tailOf(outputOf(record.partialResult, "en")), fr: tailOf(outputOf(record.partialResult, "fr")) };
					}
					if (call.name === "agent") call.agents = agentRowsOf(record.partialResult.details);
					this.tails = this.tails.filter((id) => id !== record.toolCallId);
					this.tails.push(record.toolCallId);
					while (this.tails.length > MAX_TAILS) {
						const gone = this.calls.get(this.tails.shift() as string);
						if (gone) { delete gone.tail; delete gone.hidden; delete gone.localized; delete gone.agents; }
					}
				}
				// A call keeps its place among the others: they stand in the order they started.
				if (this.calls.has(record.toolCallId)) this.calls.set(record.toolCallId, call);
				else setLast(this.calls, record.toolCallId, call, MAX_CALLS);
				return;
			}
			case "tool_execution_end":
				if (typeof record.toolCallId === "string") {
					this.calls.delete(record.toolCallId);
					this.tails = this.tails.filter((id) => id !== record.toolCallId);
				}
				return;
			case "agent_settled":
				this.running = false;
				this.calls.clear();
				return;
			case "child_exit":
				this.background.clear();
				this.stops.clear();
				this.moreAgents = false;
				this.running = false;
				this.compacting = false;
				this.calls.clear();
				this.queue = queueOf(undefined);
				this.exit = { code: record.code, signal: record.signal };
				this.change = null;
				return;
		}
	}

	/** The lines of a widget, each a text, cut to MAX_WIDGET_LINES and MAX_WIDGET characters together. */
	private lines(given: unknown[]): string[] {
		const lines: string[] = [];
		let length = 0;
		for (const line of given) {
			const text = typeof line === "string" ? line : String(line);
			if (lines.length === MAX_WIDGET_LINES || length + text.length > MAX_WIDGET) {
				// What room is left takes the start of the line, and the mark says the rest is gone.
				lines.push(lines.length < MAX_WIDGET_LINES && length < MAX_WIDGET ? cut(text, MAX_WIDGET - length) : CUT);
				break;
			}
			lines.push(text);
			length += text.length;
		}
		return lines;
	}

	/** The state as the page is sent it: each kind in the order its entries were last set. */
	snapshot(language: Language = processLanguage()): RecordData {
		return {
			statuses: [...this.statuses].map(([key, text]) => ({ key, text })),
			widgets: [...this.widgets].map(([key, lines]) => ({ key, lines })),
			change: this.change,
			running: this.running,
			compacting: this.compacting,
			calls: [...this.calls].map(([id, call]) => {
				const { localized, ...shown } = call;
				return { id, ...shown, ...(localized === undefined ? {} : { tail: localized[language].text, hidden: localized[language].hidden }) };
			}),
			queue: this.queue,
			session: { ...this.session },
			exit: this.exit,
		};
	}
}
