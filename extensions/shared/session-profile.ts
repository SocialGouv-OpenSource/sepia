/** A session owns a copy of a profile and its own overrides. No saved profile is consulted again. */
import type { ThinkingLevel } from "./profiles.ts";
import { defaultClassifierOf } from "./classifier-defaults.ts";
import { isModelReference, profileOf, THINKING_LEVELS, type Profile } from "./profiles.ts";

export const PROFILE_ENTRY = "sepia-session-profile";
export const PROFILE_COMMAND = "sepia-profile";
export const PROFILE_STATUS = "sepia-profile";
/** Two bounded selections (effective and pending), their JSON escapes and effective fields fit whole. */
export const PROFILE_STATUS_CHARS = 8192;
export type Overrides = { model?: string; thinking?: ThinkingLevel; classifier?: string };
export interface Selection { profile: Profile | null; overrides: Overrides }
export interface Effective { model: string | null; thinking: ThinkingLevel }
export type ProfileProblem = "unavailable" | "applyFailed" | "rollbackFailed" | "notSaved";
export interface ProfileState {
	version: 1;
	revision: number;
	selection: Selection;
	effective: Effective;
	/** The previous choice stays effective until every part of the next has applied. */
	pending: Selection | null;
	problem: ProfileProblem | null;
	ready: boolean;
}
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const thinking = (value: unknown): value is ThinkingLevel => typeof value === "string" && (THINKING_LEVELS as readonly string[]).includes(value);

/** A bounded, exact selection, safe to accept from a page or a session entry. */
export function selectionOf(value: unknown): Selection | undefined {
	if (!record(value) || Object.keys(value).some((key) => key !== "profile" && key !== "overrides")) return undefined;
	const profile = value.profile === null ? null : profileOf(value.profile);
	if (profile === undefined || !record(value.overrides)) return undefined;
	const overrides: Overrides = {};
	for (const [key, val] of Object.entries(value.overrides)) {
		if (key === "model" || key === "classifier") {
			if (!isModelReference(val)) return undefined;
			overrides[key] = val;
		} else if (key === "thinking" && thinking(val)) overrides.thinking = val;
		else return undefined;
	}
	return { profile, overrides };
}

/** Stored entries are data, never trusted live objects. Malformed entries cannot select a judge. */
export function profileStateOf(value: unknown): ProfileState | undefined {
	if (!record(value) || value.version !== 1 || !Number.isSafeInteger(value.revision) || (value.revision as number) < 0 || typeof value.ready !== "boolean") return undefined;
	const selection = selectionOf(value.selection);
	const pending = value.pending === null ? null : selectionOf(value.pending);
	if (!selection || pending === undefined || !record(value.effective)) return undefined;
	const { model, thinking: level } = value.effective;
	if (!(model === null || isModelReference(model)) || !thinking(level)) return undefined;
	if (value.problem !== null && !["unavailable", "applyFailed", "rollbackFailed", "notSaved"].includes(String(value.problem))) return undefined;
	return { version: 1, revision: value.revision as number, selection, pending, effective: { model, thinking: level }, ready: value.ready, problem: value.problem as ProfileProblem | null };
}

/** A selected judge is the only candidate. Its absence never moves a decision to another provider. */
export function namedClassifier(selection: Selection): string | undefined {
	return selection.overrides.classifier ?? selection.profile?.classifier ?? (selection.profile ? defaultClassifierOf(selection.profile.provider) : undefined);
}
export function classifiersFor(selection: Selection, global: readonly string[]): string[] {
	const named = namedClassifier(selection);
	return named === undefined ? [...global] : [named];
}
export function classifierConfigFor<T extends { models: string[]; useSessionModel: boolean }>(selection: Selection, global: T): T {
	return { ...global, models: classifiersFor(selection, global.models), useSessionModel: namedClassifier(selection) === undefined && global.useSessionModel };
}

export interface ProfileHost {
	current(): Effective;
	available(provider: string, signal: AbortSignal): Promise<string[]>;
	setModel(reference: string, signal?: AbortSignal): Promise<boolean>;
	setThinking(level: ThinkingLevel): void;
	/** Idle means neither a run nor a dialog nor a compaction is active. */
	idle(): boolean;
	save(state: ProfileState): void;
	show(state: ProfileState): void;
}

const copy = <T>(value: T): T => structuredClone(value);

/** Serial transitions, with a durable pending choice and a truthful effective state on failure. */
export class ProfileSession {
	state: ProfileState;
	private serial: Promise<void> = Promise.resolve();
	private host: ProfileHost;
	private restoring?: Effective;
	private switching?: { target: string | null; before: Effective; nativeRevision: number };
	constructor(host: ProfileHost, selection: Selection, restored?: ProfileState) {
		this.host = host;
		this.state = restored ? copy(restored) : { version: 1, revision: 0, selection: copy(selection), effective: host.current(), pending: copy(selection), ready: false, problem: null };
		if (!restored && selection.profile === null && Object.keys(selection.overrides).length === 0) { this.state.ready = true; this.state.pending = null; }
		if (restored) {
			// A previous worker's readiness cannot authorise pi's startup fallback.
			// Input stays blocked until this worker applies the session's own choice.
			this.state.ready = false;
			this.state.effective = host.current();
			if (restored.pending === null) {
				this.state.pending = copy(restored.selection);
				if (restored.ready) this.restoring = copy(restored.effective);
			} else if (restored.ready && this.state.pending) {
				// A queued thinking or classifier change can leave its model implicit.
				// Resolve that inheritance from the previous session, not the new process.
				const { profile, overrides } = this.state.pending;
				const { model, thinking } = restored.effective;
				if (model && !profile?.model && (!profile || model.startsWith(`${profile.provider}/`))) overrides.model ??= model;
				if (!profile?.thinking) overrides.thinking ??= thinking;
			}
		}
	}
	/** Preserve an implicit model across another restart after a failed restore. */
	private failedRestore(): void {
		if (!this.restoring) return;
		const { model, thinking } = this.restoring;
		if (model) this.state.selection.overrides.model = model;
		this.state.selection.overrides.thinking = thinking;
		this.restoring = undefined;
	}
	private publish(): void {
		this.state.revision++;
		try {
			const durable = copy(this.state);
			// A restart during authentication must retry the exact effective model.
			if (this.restoring && durable.pending) {
				if (this.restoring.model) durable.pending.overrides.model = this.restoring.model;
				durable.pending.overrides.thinking = this.restoring.thinking;
			}
			this.host.save(durable);
		}
		catch { this.state.problem = "notSaved"; this.state.ready = false; }
		this.host.show(copy(this.state));
	}
	/** Latest explicit choice replaces a pending one, without changing the running session. */
	choose(selection: Selection): Promise<void> {
		this.state.pending = copy(selection);
		this.restoring = undefined;
		this.state.problem = null;
		this.publish();
		return this.settle();
	}
	/** Called at start, before input, after a run and when the last dialog closes. */
	settle(): Promise<void> {
		const next = this.serial.then(() => this.apply());
		this.serial = next.catch(() => undefined);
		return next;
	}
	private async apply(): Promise<void> {
		if (!this.host.idle() || this.state.pending === null) return;
		const selected = this.state.pending;
		const signal = AbortSignal.timeout(10_000);
		const profile = selected.profile;
		const providerOf = (effective: Effective): string | undefined => {
			const reference = this.restoring?.model ?? selected.overrides.model;
			return reference?.slice(0, reference.indexOf("/")) ?? profile?.provider ?? effective.model?.slice(0, effective.model.indexOf("/"));
		};
		let before: Effective;
		let available: string[];
		for (;;) {
			const provider = providerOf(this.host.current());
			try {
				signal.throwIfAborted();
				available = provider ? await this.host.available(provider, signal) : [];
			} catch { available = []; }
			// Native controls can change the implicit target during authentication.
			if (selected !== this.state.pending || !this.host.idle()) return;
			before = this.host.current();
			if (provider === providerOf(before) || signal.aborted) break;
		}

		const wanted = this.restoring?.model ?? selected.overrides.model ?? (profile?.model ? `${profile.provider}/${profile.model}` : profile ? (before.model?.startsWith(`${profile.provider}/`) ? before.model : available.find((model) => model.startsWith(`${profile.provider}/`))) : before.model);
		if (wanted === undefined || (wanted !== null && !available.includes(wanted))) {
			this.failedRestore();
			this.state.effective = before;
			this.state.pending = null;
			this.state.problem = "unavailable";
			this.publish();
			return;
		}
		// Native controls can also finish while the setter authenticates. Keep
		// their target and rollback state current under the same deadline.
		const transition = { target: wanted, before, nativeRevision: 0 };
		const switchModel = async (signal: AbortSignal, rollingBack = false) => {
			while (transition.target !== this.host.current().model) {
				const wanted = transition.target;
				const revision = transition.nativeRevision;
				if (wanted === null) throw new Error("cannot unset model");
				signal.throwIfAborted();
				try {
					if (!await this.host.setModel(wanted, signal)) throw new Error("model refused");
				} catch (error) {
					// The original request must report failure. During recovery only,
					// a superseded setter's refusal says nothing about the new target.
					if (!rollingBack || transition.nativeRevision === revision) throw error;
				}
				if (transition.target === wanted) break;
			}
		};
		this.switching = transition;
		try {
			if (wanted !== before.model) await switchModel(signal);
			const level = this.restoring?.thinking ?? selected.overrides.thinking ?? profile?.thinking ?? before.thinking;
			this.host.setThinking(level);
			const effective = this.host.current();
			if (effective.model !== transition.target) throw new Error("model not applied");
			this.state.selection = copy(selected);
			this.state.effective = effective;
			this.state.ready = true;
			this.state.problem = null;
		} catch {
			this.failedRestore();
			try {
				transition.target = before.model;
				if (transition.target !== this.host.current().model) await switchModel(AbortSignal.timeout(10_000), true);
				this.host.setThinking(before.thinking);
				const restored = this.host.current();
				if (restored.model !== before.model || restored.thinking !== before.thinking) throw new Error("rollback not applied");
				this.state.problem = "applyFailed";
			} catch { this.state.problem = "rollbackFailed"; this.state.ready = false; }
			this.state.effective = this.host.current();
		} finally { this.switching = undefined; }
		this.restoring = undefined;
		// A choice received while setModel awaited remains queued after this transaction.
		if (this.state.pending === selected) this.state.pending = null;
		this.publish();
		if (this.state.pending !== null) await this.apply();
	}
	/** pi's own quick controls are session overrides as well; internal transitions suppress these callbacks. */
	changed(overrides: Overrides): void {
		this.state.selection.overrides = { ...this.state.selection.overrides, ...overrides };
		if (this.state.pending) this.state.pending.overrides = { ...this.state.pending.overrides, ...overrides };
		if (this.switching) {
			if (overrides.model !== undefined) {
				// The operator may have restored the very same model independently.
				this.switching.nativeRevision++;
				this.switching.target = overrides.model;
				this.switching.before.model = overrides.model;
			}
			if (overrides.thinking !== undefined) this.switching.before.thinking = overrides.thinking;
		}
		if (this.restoring) {
			if (overrides.model !== undefined) this.restoring.model = overrides.model;
			if (overrides.thinking !== undefined) this.restoring.thinking = overrides.thinking;
		}
		this.state.effective = this.host.current();
		this.publish();
	}
	/** A fork/tree keeps the effective selection, even if its branch predates that choice. */
	remember(): void { this.publish(); }
}
