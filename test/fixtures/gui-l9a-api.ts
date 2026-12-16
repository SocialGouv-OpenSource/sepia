/**
 * The contract of the GUI across folders (wave L9-A, `/home/jo/.claude/plans/sepia-l9a.md`): the
 * exact shape of every answer and stream record the server gives the page once one server serves
 * every folder, as data. The server's tests check its answers with `check()` against these shapes;
 * the page's tests are fed the examples. A lot that needs another field changes this file first,
 * with its example, and `test/gui-l9a-api.test.ts` holds the two together.
 *
 * Every route is POST with a JSON body, on the raw path; no id and no path ever stands in an
 * address. An error is `{ error: <code>, params }` with its status (`ERROR`), and every text the
 * server makes is a said text (`SAID`: `{ code, params }`): a code of `gui/said.ts` the page draws
 * in its own words (`gui/page/said.js`). What someone else wrote (a path, a folder's name, a
 * session's title) comes as it was written.
 */

/** A shape: a type name, a literal, a union of shapes, an array of one shape, or an object with exactly its keys; `any`, a value another check holds (pi's answer to a command, which `answerOf` shapes). */
export type Shape =
	| "any"
	| "string"
	| "number"
	| "boolean"
	| "null"
	| "said"
	| "params"
	| { literal: string | number | boolean }
	| { oneOf: Shape[] }
	| { array: Shape }
	| { object: Record<string, Shape>; optional?: string[] };

/** A value as a difference names it: JSON, but a number JSON cannot spell (NaN, an infinity) as itself. */
const said = (value: unknown): string => (typeof value === "number" && !Number.isFinite(value) ? String(value) : JSON.stringify(value));

/**
 * What does not match the parameters of a said text: an object whose every value is text, a finite
 * number, another said text, or a list of texts and said texts.
 */
function checkParams(value: unknown, at: string): string[] {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return [`${at}: not an object`];
	return Object.entries(value).flatMap(([name, param]) => {
		if (typeof param === "string" || (typeof param === "number" && Number.isFinite(param))) return [];
		if (Array.isArray(param)) return param.flatMap((item, index) => (typeof item === "string" ? [] : check("said", item, `${at}.${name}[${index}]`)));
		return check("said", param, `${at}.${name}`);
	});
}

/** What does not match a shape, each difference with its place; nothing when it matches. */
export function check(shape: Shape, value: unknown, at = "$"): string[] {
	if (shape === "any") return [];
	if (shape === "params") return checkParams(value, at);
	if (shape === "said") return check({ object: { code: "string", params: "params" } }, value, at);
	if (typeof shape === "string") {
		const kind = value === null ? "null" : typeof value;
		if (kind !== shape) return [`${at}: ${kind} where ${shape} is expected`];
		if (shape === "number" && !Number.isFinite(value)) return [`${at}: a number that is not finite`];
		return [];
	}
	if ("literal" in shape) return value === shape.literal ? [] : [`${at}: ${said(value)} where ${said(shape.literal)} is expected`];
	if ("oneOf" in shape) return shape.oneOf.some((each) => check(each, value, at).length === 0) ? [] : [`${at}: ${said(value)} matches none of its shapes`];
	if ("array" in shape) {
		if (!Array.isArray(value)) return [`${at}: not an array`];
		return value.flatMap((item, index) => check(shape.array, item, `${at}[${index}]`));
	}
	if (value === null || typeof value !== "object" || Array.isArray(value)) return [`${at}: not an object`];
	const record = value as Record<string, unknown>;
	const optional = new Set(shape.optional ?? []);
	const found: string[] = [];
	for (const key of Object.keys(record)) if (!Object.hasOwn(shape.object, key)) found.push(`${at}.${key}: a key the contract does not have`);
	for (const [key, inner] of Object.entries(shape.object)) {
		if (!Object.hasOwn(record, key)) {
			if (!optional.has(key)) found.push(`${at}.${key}: missing`);
			continue;
		}
		found.push(...check(inner, record[key], `${at}.${key}`));
	}
	return found;
}

const maybe = (shape: Shape): Shape => ({ oneOf: [shape, "null"] });
/** A folder's id: `f_` and 22 base64url characters, made by the server; « Sans dossier » is `private`. */
const FOLDER_ID: Shape = "string";
const GROUP_ID: Shape = "string";

/** A folder the user added. `exists` is null until the server has looked, without blocking (F6). */
export const FOLDER: Shape = { object: { id: FOLDER_ID, path: "string", name: maybe("string"), label: "string", pinned: "boolean", order: maybe("number"), folded: "boolean", exists: maybe("boolean"), lastActivity: maybe("number"), lastUsed: maybe("number"), private: { literal: false } } };
/** « Sans dossier »: the sessions in private folders, one group, which the page names (`folder.private`). */
export const PRIVATE_GROUP: Shape = { object: { id: { literal: "private" }, pinned: "boolean", order: maybe("number"), folded: "boolean", lastActivity: maybe("number"), lastUsed: maybe("number"), private: { literal: true } } };
/** A folder a program of the user's account proposes (the launcher's second click): added only by the user's click. */
export const PROPOSAL: Shape = { object: { id: "string", path: "string", label: "string" } };
/** The old per-project folders the one-time scan found (F8): a card of its own until « Tout ajouter » or « Ignorer ». */
export const MIGRATION: Shape = maybe({ object: { folders: { array: { object: { id: "string", path: "string", label: "string", sessions: "number" } } }, more: "number" } });
/** The folder the server started in, while it is no group yet (F3): the draft's default folder. */
export const START: Shape = maybe({ object: { path: "string", label: "string" } });

/** `/api/folders` `{}`, and the body of the stream's `folders` record. */
export const FOLDERS: Shape = { object: { folders: { array: FOLDER }, private: PRIVATE_GROUP, home: "string", start: START, proposals: { array: PROPOSAL }, migration: MIGRATION, notice: maybe({ array: "said" }), checkpoints: { array: FOLDER_ID } }, optional: ["checkpoints"] };
/** `/api/folders/check` `{ path }`: one path, real, checked; `confirm` is the question to put before using it (the home folder, F12). */
export const CHECKED: Shape = { object: { path: "string", label: "string", known: maybe(FOLDER_ID), confirm: maybe("said") } };
/** `/api/folders/change` `{ id, name }` | `{ id, pinned }` | `{ id, order }` | `{ id, folded }` (exactly one besides the id). */
export const CHANGED: Shape = { object: { folder: { oneOf: [FOLDER, PRIVATE_GROUP] } } };
/** `/api/folders/forget` `{ id }`, `/api/sessions/pin` `{ handle, pinned }`. */
export const NOTHING: Shape = { object: {} };
/** `/api/folders/proposal` `{ id, accept }`. */
export const PROPOSAL_ANSWERED: Shape = { object: { folder: maybe(FOLDER) } };
/** `/api/folders/migration` `{ add: [id…] }` | `{ all: true }` | `{ ignore: true }`: the folders as they are then. */
export const MIGRATED: Shape = FOLDERS;

/** A saved session of a group: today's `Listed` (`gui/sessions.ts:68`) with its group and its pin. */
export const LISTED: Shape = { object: { handle: "string", title: "string", named: "boolean", modified: "number", created: maybe("string"), folder: GROUP_ID, pinned: "boolean", thread: { object: { id: "string", name: "said" } } }, optional: ["thread"] };
/** The saved sessions of one group and what was not read there (`gui/sessions.ts:74`). */
export const GROUP: Shape = { object: { folder: GROUP_ID, sessions: { array: LISTED }, more: "number", unread: "number", ignored: "number", unlooked: "number", unsure: "number" } };
/** `/api/sessions` `{ query?, folder?, limit?, privateLabel? }` (the page's word for « Sans dossier », which a search across folders matches): the groups read, the groups past the budget, and what a search searched. */
export const SESSIONS: Shape = { object: { groups: { array: GROUP }, skipped: { array: GROUP_ID }, searched: maybe({ object: { query: "string", titles: "number", notSearched: "number", folderNames: "boolean" } }) } };
/**
 * `/api/sessions/measure` `{ handle }` (a session « Sans dossier »): what deleting it takes away,
 * counted within a bound; `kept` when its private folder stays (a thread or another session works
 * in it: a fork works in the folder of the session it forked from), its files and bytes then 0.
 */
export const MEASURED: Shape = { object: { files: "number", bytes: "number", bounded: "boolean", kept: "boolean" } };
/**
 * `/api/sessions/delete` `{ handle, kept }` (a session « Sans dossier », `kept` what its confirmation said of its
 * private folder, 409 when it is no longer so): what went; `kept` when the private folder stayed, the session file alone gone.
 */
export const DELETED: Shape = { object: { files: "number", bytes: "number", kept: "boolean" } };

/** `/api/new` `{ folder }` | `{ private: true }` | `{ path, confirmed? }` and `/api/open` `{ handle }` (201).
 * Both accept optional `language: "en" | "fr"` for the new child; omission inherits the server choice.
 * `/api/events` accepts its own optional `language` for snapshot markers, without changing that child.
 */
export const MADE: Shape = { object: { id: "string", name: "said", permissionCommand: "string", folder: GROUP_ID, session: maybe("string") } };

/** A thread as the attention stream says it: no path in it (F5 of the plan's security table). Its name is the server's (`thread.name`), its title null while its session has none. */
export const ENTRY: Shape = { object: { id: "string", name: "said", folder: GROUP_ID, session: maybe("string"), title: maybe("string"), lastActivity: maybe("number"), input: "boolean", working: "boolean", done: "boolean", endedAt: maybe("number"), exited: "boolean", exitSeen: "boolean", code: maybe("number"), signal: maybe("string") } };
/**
 * The records of `/api/attention`, one JSON object a line. `folders` comes on a change of structure alone, `folder_activity` at most once a second a folder (F7).
 * The snapshot's `atWork` (wave L9-B) is how many threads work or wait for an answer, as the server counts them: the desktop reads it before its window closes, and the page ignores it.
 */
export const ATTENTION_RECORD: Shape = {
	oneOf: [
		{ object: { type: { literal: "snapshot" }, threads: { array: ENTRY }, folders: FOLDERS, atWork: "number" } },
		{ object: { type: { literal: "thread" }, thread: ENTRY } },
		{ object: { type: { literal: "gone" }, id: "string" } },
		{ object: { type: { literal: "folders" }, folders: FOLDERS } },
		{ object: { type: { literal: "folder_activity" }, id: GROUP_ID, lastActivity: "number" } },
		{ object: { type: { literal: "heartbeat" } } },
	],
};
/** What the snapshot of `/api/events` gains: the thread's folder (« Sans dossier » without a label), its session handle and its title. */
export const EVENTS_SNAPSHOT_GAINS: Shape = { object: { folder: { object: { id: GROUP_ID, label: "string", path: "string", private: "boolean" }, optional: ["label"] }, session: maybe("string"), title: maybe("string") } };
/** What `/api/about` answers, for the About tab of the settings: the versions of sepia and of its pi, and sepia's licence, each null where it cannot be read. */
export const ABOUT: Shape = { object: { sepia: maybe("string"), pi: maybe("string"), license: maybe("string") } };
/**
 * The management of providers (lot U3-0b, `gui/providers.ts`): no route but `/api/providers/credential`
 * takes a key, and no answer holds one. A provider of models.json is listed with where its key comes
 * from (a variable by its name at most) and whether auth.json holds one (`stored`, null where auth.json
 * cannot be read); a model with what the file states of it, null where it states nothing, its cost too
 * (unknown, never zero). `revision` is models.json's, which a save or a removal hands back.
 */
const LISTED_MODEL: Shape = { object: { id: "string", contextWindow: maybe("number"), reasoning: maybe("boolean"), images: maybe("boolean"), cost: maybe({ object: { input: maybe("number"), output: maybe("number"), cacheRead: maybe("number"), cacheWrite: maybe("number") } }) } };
const CUSTOM_PROVIDER: Shape = { object: { id: "string", name: "string", baseUrl: maybe("string"), api: maybe("string"), key: { oneOf: [{ literal: "env" }, { literal: "stored" }, { literal: "none" }, { literal: "other" }] }, variable: maybe("string"), stored: maybe("boolean"), models: { array: LISTED_MODEL }, hidden: "number" } };
/** `/api/providers` `{}`. */
export const PROVIDERS: Shape = { object: { revision: maybe("string"), readable: "boolean", comments: "boolean", custom: { array: CUSTOM_PROVIDER }, hidden: "number", builtin: { array: { object: { id: "string", stored: maybe("boolean"), custom: "boolean" } } }, defaults: { object: { contextWindow: "number", reasoning: "boolean", images: "boolean" } } } };
/** `/api/providers/credential` `{ key }`: an opaque handle, when it is forgotten, and the uses it serves. */
export const CREDENTIAL_HELD: Shape = { object: { handle: "string", expires: "number", uses: "number" } };
/** Explicit local import: source values remain in the server's expiring snapshot. */
export const IMPORT_PREVIEW: Shape = { object: { scan:"string", expires:"number", revision:maybe("string"), sources:{array:{object:{tool:"string",path:maybe("string"),state:"string"}}}, entries:{array:{object:{handle:"string",tool:"string",path:maybe("string"),credentialPath:maybe("string"),id:"string",name:"string",state:"string",login:maybe("string"),baseUrl:maybe("string"),models:{array:"string"},headers:{array:"string"},needsModel:"boolean",replaces:"boolean"}}} } };
/** `/api/providers/discover` `{ baseUrl, api, handle?, keyInClear? }`: the models listed, null where the endpoint says nothing, and what was not given. */
export const DISCOVERED: Shape = { object: { models: { array: { object: { id: "string", contextWindow: maybe("number"), reasoning: maybe("boolean"), images: maybe("boolean") } } }, hidden: "number", withheld: "number", tooLong: "number" } };
/** What a save or a removal says of the live threads: how many read their models again, and each that did not, with why. */
export const THREADS_REFRESHED: Shape = { object: { refreshed: "number", unrefreshed: { array: { object: { id: "string", name: "said", why: "said" } } } } };
/** `/api/providers/save` `{ id, revision, definition?, handle?, keyInClear? }`. */
export const PROVIDER_SAVED: Shape = { object: { revision: "string", replaced: "boolean", warnings: { array: "said" }, threads: THREADS_REFRESHED } };
/** `/api/providers/remove` `{ id, revision, credential? }`. */
export const PROVIDER_REMOVED: Shape = { object: { revision: "string", threads: THREADS_REFRESHED } };
/** Builtin metadata, read without credential resolution or network discovery. */
export const PROVIDER_CATALOG: Shape = { object: { providers: { array: { object: { id: "string", name: "string", oauth: "boolean", models: { array: LISTED_MODEL } } } } } };
/** One bounded login state. Credentials and supplied responses are never fields of it. */
export const LOGIN_STATE: Shape = { object: {
	id: "string", provider: "string", status: { oneOf: ["pending", "complete", "failed", "cancelled"].map((literal) => ({ literal })) }, expires: "number",
	event: maybe({ object: { type: "string", url: "string", code: "string" }, optional: ["code"] }),
	prompt: maybe({ object: { id: "number", type: "string", message: "said", options: { array: { object: { id: "string", label: "said" } } } }, optional: ["options"] }),
	threads: maybe(THREADS_REFRESHED),
	warning: maybe("said"),
} };
/**
 * How far a command (`/api/command`) or a new thread (`/api/new`) went, as the server says it:
 * `refused` before pi's input was written (no thread kept), `answered` once pi's response was read,
 * `unknown` written to pi with no response read. Said by every answer of `/api/command` and every
 * refusal of both (lot u2a-send, F1).
 */
export const STAGE: Shape = { oneOf: [{ literal: "refused" }, { literal: "answered" }, { literal: "unknown" }] };
/**
 * A refusal of any route, with its status: the code of what it says and the code's parameters;
 * `delivery`, of a command or a new thread, how far it went.
 */
export const ERROR: Shape = { object: { error: "string", params: "params", delivery: STAGE }, optional: ["delivery"] };
/**
 * `/api/command` `{ thread, command, send? }`: pi's answer as `answerOf` keeps it (none for a
 * prompt) and how far the command went. `send`, 16 to 64 characters of base64url the page made,
 * names a send: named again, it is answered as the first was and never written to pi twice.
 */
export const COMMANDED: Shape = { object: { data: "any", delivery: STAGE }, optional: ["data"] };

const minute = 60_000;
const at = Date.UTC(2026, 10, 25, 14, 0, 0);

/** Three folders, « Sans dossier », a proposal and the old folders found: what the panel of design B draws. */
export const folders = {
	folders: [
		{ id: "f_AAAAAAAAAAAAAAAAAAAAAA", path: "/home/jo/lab/ai/pi-claw", name: "sepia", label: "sepia", pinned: true, order: 0, folded: false, exists: true, lastActivity: at - 2 * minute, lastUsed: at - 2 * minute, private: false },
		{ id: "f_BBBBBBBBBBBBBBBBBBBBBB", path: "/home/jo/lab/ai/iterion", name: null, label: "iterion", pinned: false, order: null, folded: true, exists: true, lastActivity: at - 9 * minute, lastUsed: at - 60 * minute, private: false },
		{ id: "f_CCCCCCCCCCCCCCCCCCCCCC", path: "/home/jo/notes", name: "Notes", label: "Notes", pinned: false, order: null, folded: false, exists: null, lastActivity: at - 3 * 24 * 60 * minute, lastUsed: null, private: false },
	],
	private: { id: "private", pinned: false, order: null, folded: false, lastActivity: at - minute, lastUsed: at - minute, private: true },
	home: "/home/jo",
	start: null,
	proposals: [{ id: "p_DDDDDDDDDDDDDDDDDDDDDD", path: "/home/jo/lab/ai/docs", label: "docs" }],
	migration: { folders: [{ id: "m_EEEEEEEEEEEEEEEEEEEEEE", path: "/home/jo/lab/old", label: "old", sessions: 4 }], more: 0 },
	notice: null,
} as const;

/** A notice of the folders: what the server says of the file that keeps them, one said text each. */
export const notices = [
	{ code: "notice.dropped", params: { count: 2 } },
	{ code: "notice.migrationLeft", params: { left: [{ code: "notice.migrationItem", params: { path: "/home/jo/lab/old", why: { code: "folder.missing", params: {} } } }] } },
] as const;

/** The saved sessions of each group, the first page of each. */
export const sessions = {
	groups: [
		{ folder: "f_AAAAAAAAAAAAAAAAAAAAAA", sessions: [
			{ handle: "h1", title: "Paquet Debian et lanceur", named: true, modified: at - 26 * 60 * minute, created: "2026-11-24T09:00:00.000Z", folder: "f_AAAAAAAAAAAAAAAAAAAAAA", pinned: false },
			{ handle: "h2", title: "Passation du renommage", named: true, modified: at - 3 * 24 * 60 * minute, created: "2026-11-22T10:00:00.000Z", folder: "f_AAAAAAAAAAAAAAAAAAAAAA", pinned: false },
		], more: 12, unread: 12, ignored: 0, unlooked: 0, unsure: 0 },
		{ folder: "f_BBBBBBBBBBBBBBBBBBBBBB", sessions: [
			{ handle: "h3", title: "Revue du moteur de workflow", named: true, modified: at - 60 * minute, created: "2026-11-25T12:00:00.000Z", folder: "f_BBBBBBBBBBBBBBBBBBBBBB", pinned: true },
		], more: 0, unread: 0, ignored: 1, unlooked: 0, unsure: 0 },
		{ folder: "private", sessions: [
			{ handle: "h4", title: "Une question sur jq", named: false, modified: at - 24 * 60 * minute, created: "2026-11-24T14:00:00.000Z", folder: "private", pinned: false },
		], more: 0, unread: 0, ignored: 0, unlooked: 0, unsure: 0 },
	],
	skipped: ["f_CCCCCCCCCCCCCCCCCCCCCC"],
	searched: null,
} as const;

/** One thread of each kind « À traiter » orders, and two that run. */
export const threads = [
	{ id: "t1", name: { code: "thread.name", params: { number: 1 } }, folder: "f_AAAAAAAAAAAAAAAAAAAAAA", session: "h5", title: "Cartes par type d’outil", lastActivity: at - 2 * minute, input: true, working: true, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null },
	{ id: "t2", name: { code: "thread.name", params: { number: 2 } }, folder: "private", session: "h6", title: "Question rapide sur jq", lastActivity: at - minute, input: true, working: false, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null },
	{ id: "t3", name: { code: "thread.name", params: { number: 3 } }, folder: "f_BBBBBBBBBBBBBBBBBBBBBB", session: "h7", title: "Migration des clés LiteLLM", lastActivity: at - 9 * minute, input: false, working: false, done: false, endedAt: null, exited: true, exitSeen: false, code: 1, signal: null },
	{ id: "t4", name: { code: "thread.name", params: { number: 4 } }, folder: "f_AAAAAAAAAAAAAAAAAAAAAA", session: "h8", title: "Contraste des jetons du thème", lastActivity: at - 6 * minute, input: false, working: false, done: true, endedAt: at - 6 * minute, exited: false, exitSeen: false, code: null, signal: null },
	{ id: "t5", name: { code: "thread.name", params: { number: 5 } }, folder: "f_AAAAAAAAAAAAAAAAAAAAAA", session: "h9", title: "Relecture de la vague L9", lastActivity: at - 14 * minute, input: false, working: true, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null },
	{ id: "t6", name: { code: "thread.name", params: { number: 6 } }, folder: "f_BBBBBBBBBBBBBBBBBBBBBB", session: null, title: null, lastActivity: at - 3 * minute, input: false, working: true, done: false, endedAt: null, exited: false, exitSeen: false, code: null, signal: null },
] as const;

/** The records of the attention stream, in the order a page may see them. */
export const attention = [
	{ type: "snapshot", threads, folders, atWork: 5 },
	{ type: "thread", thread: { ...threads[3], done: false } },
	{ type: "folder_activity", id: "f_AAAAAAAAAAAAAAAAAAAAAA", lastActivity: at },
	{ type: "folders", folders: { ...folders, proposals: [] } },
	{ type: "gone", id: "t3" },
	{ type: "heartbeat" },
] as const;

/** The other answers, one example each. */
export const answers = {
	checked: { path: "/home/jo/lab/ai/docs", label: "docs", known: null, confirm: null },
	checkedHome: { path: "/home/jo", label: "jo", known: null, confirm: { code: "folder.home", params: { home: "/home/jo" } } },
	changed: { folder: { ...folders.folders[1], folded: false } },
	nothing: {},
	proposal: { folder: { ...folders.folders[0], id: "f_DDDDDDDDDDDDDDDDDDDDDD", path: "/home/jo/lab/ai/docs", name: null, label: "docs", pinned: false, order: null } },
	measured: { files: 3, bytes: 18_432, bounded: false, kept: false },
	measuredKept: { files: 0, bytes: 0, bounded: false, kept: true },
	deleted: { files: 3, bytes: 18_432, kept: false },
	error: { error: "removal.stopped", params: { reason: { code: "removal.whyEnding", params: {} }, left: { code: "removal.leftPartial", params: { name: "notes", where: "/home/jo/.local/share/sepia/gui-private/AAAAAAAAAAAAAAAAAAAAAA" } } } },
	commanded: { delivery: "answered" },
	refusedCommand: { error: "pi.late", params: {}, delivery: "unknown" },
	made: { id: "t7", name: { code: "thread.name", params: { number: 7 } }, permissionCommand: "permissions", folder: "private", session: null },
	about: { sepia: "0.1.0", pi: "1.5.2", license: "MIT" },
	providers: {
		revision: "sha256:0f3a",
		readable: true,
		comments: false,
		custom: [{ id: "litellm", name: "LiteLLM du labo", baseUrl: "http://192.168.1.20:4000/v1", api: "openai-completions", key: "stored", variable: null, stored: true, models: [{ id: "claude-sonnet", contextWindow: 200_000, reasoning: true, images: true, cost: null }], hidden: 0 }],
		hidden: 0,
		builtin: [{ id: "anthropic", stored: false, custom: false }, { id: "zai", stored: true, custom: false }],
		defaults: { contextWindow: 128_000, reasoning: false, images: false },
	},
	credential: { handle: "nJq3w2zjYb5h0g5o8yJdC5mZ1A2s7Kq4", expires: at + 10 * minute, uses: 8 },
	discovered: { models: [{ id: "claude-sonnet", contextWindow: 200_000, reasoning: null, images: null }, { id: "gpt-6-luna", contextWindow: null, reasoning: true, images: true }], hidden: 0, withheld: 1, tooLong: 0 },
	providerSaved: { revision: "sha256:9c1e", replaced: false, warnings: [], threads: { refreshed: 1, unrefreshed: [{ id: "t3", name: { code: "thread.name", params: { number: 3 } }, why: { code: "models.refreshLate", params: {} } }] } },
	providerRemoved: { revision: "sha256:77aa", threads: { refreshed: 2, unrefreshed: [] } },
	providerCatalog: { providers: [{ id: "anthropic", name: "Anthropic", oauth: true, models: [{ id: "claude-sonnet", contextWindow: 200000, reasoning: true, images: true, cost: null }] }] },
	login: { id: "login-test-handle", provider: "anthropic", status: "pending", expires: at + 10 * minute, event: { type: "auth_url", url: "https://example.test/authorize" }, prompt: { id: 1, type: "manual_code", message: { code: "login.code", params: {} } }, threads: null, warning: null },
	eventsSnapshot: { folder: { id: "private", path: "/home/jo/.local/share/sepia/gui-private/AAAAAAAAAAAAAAAAAAAAAA", private: true }, session: "h6", title: "Question rapide sur jq" },
} as const;
