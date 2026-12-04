/**
 * State of a conversation that outlives a session: /new, /resume and /reload each build new
 * instances of the extensions, and the user's mode, the team and (across a reload) the grants
 * must survive them. It is shared by the permission extension, which owns the mode and the
 * grants, and the subagent extension, which hands them to the agents it starts.
 *
 * It is kept per conversation, not per process: a program that embeds pi runs several
 * conversations in one process, and a mode chosen in one must not reach the others. Nothing
 * pi gives an extension names a conversation across /new, so the state is attached to the
 * session manager object, which is the same across a reload and unique to a session, and
 * handed from a session to the one that replaces it through the file the new one names as its
 * predecessor.
 *
 * It lives on globalThis because each extension is loaded as a module of its own, and
 * deliberately not in the environment: an environment variable is set by whoever starts the
 * process and inherited by every command the agent runs.
 */

import type { ProfileState, Selection } from "./session-profile.ts";
import { randomUUID } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { type Mode, stricterMode } from "./modes.ts";

export interface SessionState {
	/** The conversation scope of agent-profile approvals, retained across reload/resume/fork. */
	agentGrantSession?: string;
	/** The effective profile selection of this session; pending choices never judge a running action. */
	profileSelection?: Selection;
	profileState?: ProfileState;
	settleProfile?: () => Promise<void>;
	/** The permission mode the user last chose in this conversation. */
	mode: Mode | undefined;
	/** Allow rules granted "for this session", as written. */
	sessionAllow: string[];
	/** The team directory this conversation created for its subagents. Only its creator publishes to it. */
	teamDir: string | undefined;
}

/** The part of pi's session manager used here: the file the session is saved to, if any. */
export interface SessionIdentity {
	getSessionFile(): string | undefined;
}

/** What sessions that were replaced left under one key. */
interface Handoff {
	states: SessionState[];
	/**
	 * Several sessions left a state under this key at once, and nothing tells which successor
	 * each belongs to. None is handed over: each successor starts in the strictest of the
	 * modes that were left.
	 */
	contested: boolean;
	strictest: Mode | undefined;
}

interface Store {
	/** The state of each session that is running. */
	live: WeakMap<SessionIdentity, SessionState>;
	/** What a session left for the one that replaces it, by the file of the session that left. */
	handoff: Map<string, Handoff>;
	/** The question each conversation is asking, so that the next one waits for it. */
	questions: WeakMap<SessionIdentity, Promise<unknown>>;
}

/** Stands for the file of a session that is not saved to one. */
const NO_FILE = "";
/** Reasons for which one session takes the place of another in the same conversation. */
const REPLACES: ReadonlySet<string> = new Set(["new", "resume", "fork"]);

function store(): Store {
	const holder = globalThis as { [key: symbol]: Store | undefined };
	const key = Symbol.for("sepia.sessions");
	holder[key] ??= { live: new WeakMap(), handoff: new Map(), questions: new WeakMap() };
	return holder[key];
}

/** Something a conversation keeps on pi's terminal above the editor, which can be put away and brought back. */
export interface Shown {
	hide(): void;
	show(): void;
}

function shownLists(): WeakMap<object, Shown> {
	const holder = globalThis as { [key: symbol]: WeakMap<object, Shown> | undefined };
	const key = Symbol.for("sepia.shown");
	holder[key] ??= new WeakMap();
	return holder[key];
}

/**
 * Say what a conversation keeps on screen above the editor, or that it keeps nothing. It is
 * put away while a question is open: with it, a dialog may not fit the screen at all, and
 * what does not fit is the choices.
 */
export function showing(manager: object, shown: Shown | undefined): boolean {
	if (shown) shownLists().set(manager, shown);
	else shownLists().delete(manager);
	// Whoever keeps something there draws it only when no question is open: it may change while one is.
	return (questionsOpen().get(manager) ?? 0) === 0;
}

function questionsOpen(): WeakMap<object, number> {
	const holder = globalThis as { [key: symbol]: WeakMap<object, number> | undefined };
	const key = Symbol.for("sepia.questions");
	holder[key] ??= new WeakMap();
	return holder[key];
}


/** Whether a session has a question on screen. Profile changes wait for its last answer. */
export function hasQuestions(manager: object): boolean { return (questionsOpen().get(manager) ?? 0) > 0; }
function questionListeners(): WeakMap<object, Set<() => void>> {
	const holder = globalThis as { [key: symbol]: WeakMap<object, Set<() => void>> | undefined };
	const key = Symbol.for("sepia.question-listeners");
	return holder[key] ??= new WeakMap();
}
export function onQuestionsClosed(manager: object, listener: () => void): () => void {
	const listeners = questionListeners().get(manager) ?? new Set();
	listeners.add(listener); questionListeners().set(manager, listeners);
	return () => { listeners.delete(listener); };
}

function agentCounts(): WeakMap<object, () => number> {
	const holder = globalThis as { [key: symbol]: WeakMap<object, () => number> | undefined };
	const key = Symbol.for("sepia.agents");
	holder[key] ??= new WeakMap();
	return holder[key];
}

/** Say how many agents a conversation has started that are still there: whoever starts them knows. */
export function countsAgents(manager: object, count: () => number): void {
	agentCounts().set(manager, count);
}

/** The agents a conversation has at work beside itself: other hands on the same files. */
export function agentsAtWork(manager: object): number {
	return agentCounts().get(manager)?.() ?? 0;
}

/** A question of the conversation opens: what it keeps above the editor is put away. */
export function questionOpens(manager: object): void {
	questionsOpen().set(manager, (questionsOpen().get(manager) ?? 0) + 1);
	shownLists().get(manager)?.hide();
}

/** A question of the conversation is answered: what the conversation keeps there now comes back, once no other is open. */
export function questionCloses(manager: object): void {
	const left = (questionsOpen().get(manager) ?? 1) - 1;
	questionsOpen().set(manager, left);
	if (left === 0) {
		shownLists().get(manager)?.show();
		for (const listener of questionListeners().get(manager) ?? []) listener();
	}
}

/**
 * The state of the conversation a session belongs to, for a `session_start` handler: the one
 * this session already has (a reload, or the other extension came first), else the one its
 * predecessor left for it, else a new one.
 */
export function enterSession(event: { reason: string; previousSessionFile?: string }, manager: SessionIdentity): SessionState {
	const { live, handoff } = store();
	let state = live.get(manager);
	if (state) return state;
	if (REPLACES.has(event.reason)) {
		const predecessor = event.previousSessionFile ?? NO_FILE;
		const left = handoff.get(predecessor);
		const taken = left?.states.pop();
		if (left?.states.length === 0) handoff.delete(predecessor);
		// Sessions that are not saved to a file all leave under the same key: when two did,
		// the state taken may be the other conversation's.
		state = left?.contested ? { mode: left.strictest, sessionAllow: [], teamDir: undefined } : taken;
	}
	state ??= { mode: undefined, sessionAllow: [], teamDir: undefined };
	live.set(manager, state);
	return state;
}

/**
 * For a `session_shutdown` handler: a session that is being replaced leaves its state for its
 * successor, one that ends for good takes it with it, and a reload changes nothing.
 */
export function leaveSession(event: { reason: string }, manager: SessionIdentity): void {
	if (event.reason === "reload") return;
	const { live, handoff } = store();
	const state = live.get(manager);
	if (!state) return;
	live.delete(manager);
	if (!REPLACES.has(event.reason)) return;
	const key = manager.getSessionFile() ?? NO_FILE;
	const left = handoff.get(key) ?? { states: [], contested: false, strictest: undefined };
	left.states.push(state);
	left.contested ||= left.states.length > 1;
	left.strictest = left.strictest && state.mode ? stricterMode(left.strictest, state.mode) : (left.strictest ?? state.mode);
	handoff.set(key, left);
}

/**
 * Ask one question at a time in a conversation: `ask` runs when the question before it has
 * been answered. pi's terminal interface puts a new dialog over the one that is open and gives
 * it the keyboard, so a question that arrives meanwhile would take the answer meant for the
 * other. The turn is per conversation: a question nobody looks at in one conversation of a
 * program that embeds pi must not hold the others.
 */
export function inTurn<T>(manager: SessionIdentity, ask: () => Promise<T>): Promise<T> {
	const { questions } = store();
	const answer = (questions.get(manager) ?? Promise.resolve()).then(ask, ask);
	questions.set(
		manager,
		answer.catch(() => undefined),
	);
	return answer;
}

/** Name of the file, in a team directory, that holds the mode of the session the user talks to. */
export const MODE_FILE = "mode";

/**
 * Publish the mode to the agents of a team. The file is replaced in one step, so that a
 * reader never sees it half written. Throws when it cannot be written; the agents then read
 * nothing valid and fall back to read-only.
 */
export function publishMode(teamDir: string, mode: Mode): void {
	const target = path.join(teamDir, MODE_FILE);
	// Every agent of the team may write in that folder: the draft has a name nobody could plant a link under.
	const draft = `${target}.${process.pid}.${randomUUID()}.tmp`;
	writeFileSync(draft, mode, "utf8");
	renameSync(draft, target);
}
