export type State = "question" | "running" | "done" | "stopped" | "open";
export type TriageKind = "question" | "stopped" | "done";
/** An entry of the attention stream (`ENTRY` of test/fixtures/gui-l9a-api.ts). */
export type Entry = { id: string; name: { code: string; params: Record<string, unknown> }; folder: string; session: string | null; title: string | null; lastActivity: number | null; input: boolean; working: boolean; done: boolean; endedAt: number | null; exited: boolean; exitSeen: boolean; code: number | null; signal: string | null };
export type Group = { id: string; label?: string; private: boolean; pinned: boolean; order: number | null; folded: boolean; lastActivity: number | null; lastUsed: number | null; path?: string; name?: string | null; exists?: boolean | null };
/** The `folders` answer or record (`FOLDERS` of the contract). */
export type Folders = { folders: readonly Group[]; private: Group; home: string; start: { path: string; label: string } | null; proposals: readonly { id: string; path: string; label: string }[]; migration: { folders: readonly { id: string; path: string; label: string; sessions: number }[]; more: number } | null; notice: readonly { code: string; params: Record<string, unknown> }[] | null };
export type FolderOfRow = { id: string; label: string; private: boolean };
export type TriageRow = { id: string; name: string; title: string; session: string | null; kind: TriageKind; words: string; since: number | null; folder: FolderOfRow; current: boolean };
export type Triage = { rows: TriageRow[]; running: { count: number; labels: string[]; text: string; filter: ["running"] } };
export const STATES: Readonly<Record<State, string>>;
export const TRIAGE: readonly TriageKind[];
export const UNKNOWN_FOLDER: string;
export const NEW_SESSION: string;
export function privateLabel(): string;
export function nameOf(entry: { name?: unknown }): string;
export function titleOf(entry: { title?: unknown }): string;
export function stateOf(entry: Entry): State;
export function wordsOf(entry: Entry): string;
export function triageKindOf(entry: Entry): TriageKind | undefined;
export function compareGroups(a: Group, b: Group): number;
export function groupsOf(folders: Folders | null | undefined): Group[];
export function folderOf(groups: readonly Group[], id: string): FolderOfRow;
export function entriesOf(threads: ReadonlyMap<string, Entry> | Iterable<Entry> | null | undefined): Entry[];
export function triage(threads: ReadonlyMap<string, Entry> | Iterable<Entry>, folders: Folders | null | undefined, current?: string | null): Triage;
export function nextOf(rows: readonly { id: string }[], current: string | null | undefined, step: 1 | -1): string | undefined;
