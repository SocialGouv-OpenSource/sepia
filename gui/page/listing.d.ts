import type { Entry, Folders, FolderOfRow, State, Triage } from "./triage.js";
export type Kind = "question" | "running" | "done" | "stopped";
/** A saved session (`LISTED` of the contract). */
export type Listed = { handle: string; title: string; named: boolean; modified: number; created: string | null; folder: string; pinned: boolean; thread?: { id: string; name: string } };
/** The `/api/sessions` answer (`SESSIONS` of the contract). */
export type Sessions = { groups: readonly { folder: string; sessions: readonly Listed[]; more: number; unread: number; ignored: number; unlooked: number; unsure: number }[]; skipped: readonly string[]; searched: { query: string; titles: number; notSearched: number; folderNames: boolean } | null };
export type Row = { key: string; live: boolean; thread: string | null; name: string | null; session: string | null; title: string; folder: FolderOfRow; state: State | null; words: string | null; exitSeen: boolean; when: number | null; pinned: boolean; current: boolean; saved: Listed | null; listed: boolean; match: [number, number] | null };
export type PanelGroup = { id: string; label: string; path: string | null; where: string | null; pathShown: boolean; private: boolean; pinned: boolean; order: number | null; folded: boolean; exists: boolean | null; lastActivity: number | null; lastUsed: number | null; unknown: boolean; rows: Row[]; summary: { kind: Kind; count: number; text: string }[]; count: number; more: number; moreText: string; pinnedAbove: number; pinnedText: string; skipped: boolean; skippedText: string; empty: boolean; emptyText: string; notes: string[] };
export type Draft = { choice: { folder: string } | { path: string } | { private: true }; label: string; where: string | null; works: string };
export type Panel = {
	view: "folders" | "chrono";
	triage: Triage;
	pinned: Row[];
	groups: PanelGroup[];
	days: { day: string; rows: Row[] }[];
	chips: { kind: Kind; words: string; count: number; on: boolean }[];
	filter: { kinds: string[]; hidden: number; hiddenLabels: string[]; hiddenText: string } | null;
	search: { query: string; found: number; folders: number; text: string; counted: string } | null;
	firstRun: boolean;
	draft: Draft;
	proposals: { id: string; path: string; label: string; where: string | null }[];
	migration: { folders: { id: string; path: string; label: string; sessions: number; where: string | null }[]; more: number } | null;
	notice: string | null;
};
export type Followed = { threads: Map<string, Entry>; folders: Folders };
export const DAYS: readonly string[];
export const PER_GROUP: number;
export const FILTERS: readonly (readonly [Kind, string])[];
export const EMPTY_GROUP: string;
export const SKIPPED_GROUP: string;
export const UNKNOWN_DRAFT: string;
export function dayOf(when: Date | undefined, now?: Date): string;
export function whenText(when: number | null | undefined, now?: Date | number): string;
export function whereOf(path: string, home: string | null | undefined): string;
export function whereOf(path: unknown, home: string | null | undefined): string | null;
export function follow(state: Followed, record: unknown): Followed;
export function withActivity(folders: Folders, id: string, lastActivity: number): Folders;
export function panel(input: { folders: Folders | null | undefined; threads?: ReadonlyMap<string, Entry> | Iterable<Entry>; sessions?: Sessions | null; view?: "folders" | "chrono"; filter?: readonly string[]; current?: string | null; shown?: Readonly<Record<string, number>>; now?: number }): Panel;
export function draftOf(folders: Folders | null | undefined, folder: string | null): Draft;
