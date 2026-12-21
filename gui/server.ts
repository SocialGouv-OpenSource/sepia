import { taskSelection } from "../extensions/shared/task-workspace-protocol.ts";
import { GRANTS_STATUS, GrantError } from "../extensions/shared/agent-grants.ts";
import { reviewAction } from "../supervisor/task-service.ts";
import { sessionDiagnostic } from "../supervisor/native-session.ts";
import { budgetChange } from "../supervisor/provider-monitor.ts";
import { checkpointAction } from "../supervisor/checkpoints.ts";
import { SessionController } from "../supervisor/session-controller.ts";
import { sandboxAdmission } from "./sandbox.ts";
import { StudioSession, studioRequest } from "./studio.ts";
import { componentAsset } from "./studio-assets.ts";
import { harnessView, saveHarness } from "../extensions/shared/harness.ts";
import { Profiles } from "./profiles.ts";
import { PROFILE_STATUS } from "../extensions/shared/session-profile.ts";
import { SessionLinks, type LinkEndpoint } from "./session-links.ts";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, join, resolve } from "node:path";
import { ENV_GUI_HOST, ENV_GUI_NEW_SESSION, ENV_GUI_PROJECT } from "../extensions/shared/env.ts";
import { isDeepStrictEqual } from "node:util";
import { readRegularBytes, readRegularFile } from "../extensions/shared/regular-file.ts";
import { AssistantPreview } from "./assistant-preview.ts";
import { stageOf, ThreadChild, type Delivery, type Launch, type Stage } from "./child.ts";
import { type RecordData } from "./dialogs.ts";
import { IMAGES_BASE64, MAX_IMAGES } from "./page/bounds.js";
import { GuiError, object } from "./protocol.ts";
import { detailOf, type Said, said } from "./said.ts";
import { allowedRequest, CSP, sameSecret } from "./security.ts";
import { launchOptions, readLauncherLines } from "./launch.ts";
import { ERRORS, Folders, PRIVATE } from "./folders.ts";
import { budget, Handles, historyOf, holdServer, holdSession, listAcross, makeSessionFolder, MAX_LISTED, MAX_QUERY, MAX_SEARCHED, MAX_TOTAL_SEARCHED, NOT_FOUND, type Opened, SessionFolder, sessionFolderOf, textOf, titled } from "./sessions.ts";
import { untilShutdown } from "./shutdown.ts";
import { ThreadState } from "./thread-state.ts";
import { Providers } from "./providers.ts";
import { ProviderLogins, type LoginEngine } from "./provider-login.ts";
import { ProviderImports } from "./provider-import.ts";
import type { Resolver } from "../extensions/shared/destination.ts";
import { processLanguage, tr } from "../extensions/shared/words.ts";
import type { Language } from "../extensions/shared/language.ts";

/** A page keeps its own language even while another page follows the same thread. */
const pageLanguages = new WeakMap<ServerResponse, Language>();

const PACKAGE_ROOT = fileURLToPath(new URL("../", import.meta.url));
const SCRIPT = "text/javascript; charset=utf-8";
const STOPPING = "server.stopping";
/** Why a session is not opened while a thread forks: pi writes the fork's file before the server knows it. */
export const OPEN_DURING_A_FORK = "session.openDuringFork";
/** Why a session is not opened while another server of the user's holds it. */
export const HELD_BY_ANOTHER_SERVER = "session.heldElsewhere";
/** Why a session « Sans dossier » is not deleted while a thread holds it. */
export const DELETE_WHILE_OPEN = "session.deleteWhileOpen";
/** Why a session is not opened, measured or deleted while this server deletes it. */
export const BEING_DELETED = "session.beingDeleted";
/**
 * The files the page is made of, by the path the page asks for them at; `strip` is a TypeScript
 * module served as JavaScript. The page's modules import each other by these paths (`/dom.js`),
 * and `test/gui-page.test.ts` walks that graph against this map.
 */
export const PAGE: ReadonlyMap<string, { file: URL; type: string; strip?: true }> = new Map<string, { file: URL; type: string; strip?: true }>([
	["/", { file: new URL("./page/index.html", import.meta.url), type: "text/html; charset=utf-8" }],
	["/conversation-tabs.js", { file: new URL("./page/conversation-tabs.js", import.meta.url), type: SCRIPT }],
	["/session-links.js", { file: new URL("./page/session-links.js", import.meta.url), type: SCRIPT }],
	["/app.js", { file: new URL("./page/app.js", import.meta.url), type: SCRIPT }],
	["/api.js", { file: new URL("./page/api.js", import.meta.url), type: SCRIPT }],
	["/atelier.js", { file: new URL("./page/atelier.js", import.meta.url), type: SCRIPT }],
	["/attention.js", { file: new URL("./page/attention.js", import.meta.url), type: SCRIPT }],
	["/bounds.js", { file: new URL("./page/bounds.js", import.meta.url), type: SCRIPT }],
	["/cards.js", { file: new URL("./page/cards.js", import.meta.url), type: SCRIPT }],
	["/composer.js", { file: new URL("./page/composer.js", import.meta.url), type: SCRIPT }],
	["/draft-profile.js", { file: new URL("./page/draft-profile.js", import.meta.url), type: SCRIPT }],
	["/grants-panel.js", { file: new URL("./page/grants-panel.js", import.meta.url), type: SCRIPT }],
	["/controls.js", { file: new URL("./page/controls.js", import.meta.url), type: SCRIPT }],
	["/desktop.js", { file: new URL("./page/desktop.js", import.meta.url), type: SCRIPT }],
	["/dialogs.js", { file: new URL("./page/dialogs.js", import.meta.url), type: SCRIPT }],
	["/dom.js", { file: new URL("./page/dom.js", import.meta.url), type: SCRIPT }],
	["/en.js", { file: new URL("./page/en.js", import.meta.url), type: SCRIPT }],
	["/fold.js", { file: new URL("./page/fold.js", import.meta.url), type: SCRIPT }],
	["/i18n.js", { file: new URL("./page/i18n.js", import.meta.url), type: SCRIPT }],
	["/folders.js", { file: new URL("./page/folders.js", import.meta.url), type: SCRIPT }],
	["/fr.js", { file: new URL("./page/fr.js", import.meta.url), type: SCRIPT }],
	["/images.js", { file: new URL("./page/images.js", import.meta.url), type: SCRIPT }],
	["/keys.js", { file: new URL("./page/keys.js", import.meta.url), type: SCRIPT }],
	["/kinds.js", { file: new URL("./page/kinds.js", import.meta.url), type: SCRIPT }],
	["/language.js", { file: new URL("./page/language.js", import.meta.url), type: SCRIPT }],
	["/listing.js", { file: new URL("./page/listing.js", import.meta.url), type: SCRIPT }],
	["/markdown.js", { file: new URL("./page/markdown.js", import.meta.url), type: SCRIPT }],
	["/mentions.js", { file: new URL("./page/mentions.js", import.meta.url), type: SCRIPT }],
	["/panel.js", { file: new URL("./page/panel.js", import.meta.url), type: SCRIPT }],
	["/prose.js", { file: new URL("./page/prose.js", import.meta.url), type: SCRIPT }],
	["/provider-import.js", { file: new URL("./page/provider-import.js", import.meta.url), type: SCRIPT }],
	["/sessions.js", { file: new URL("./page/sessions.js", import.meta.url), type: SCRIPT }],
	["/review.js", { file: new URL("./page/review.js", import.meta.url), type: SCRIPT }],
	["/question-presentation.js", { file: new URL("./page/question-presentation.js", import.meta.url), type: SCRIPT }],
	["/said.js", { file: new URL("./page/said.js", import.meta.url), type: SCRIPT }],
 ["/budget-panel.js", { file: new URL("page/budget-panel.js", import.meta.url), type: SCRIPT }],
 ["/checkpoints.js", { file: new URL("page/checkpoints.js", import.meta.url), type: SCRIPT }],
 ["/task-workspaces.js", { file: new URL("page/task-workspaces.js", import.meta.url), type: SCRIPT }],
 ["/task-blocks.js", { file: new URL("page/task-blocks.js", import.meta.url), type: SCRIPT }],
 ["/task-block-pages.js", { file: new URL("page/task-block-pages.js", import.meta.url), type: SCRIPT }],
	["/profiles-panel.js", { file: new URL("page/profiles-panel.js", import.meta.url), type: SCRIPT }],
	["/settings.js", { file: new URL("./page/settings.js", import.meta.url), type: SCRIPT }],
	["/harness-panel.js", { file: new URL("./page/harness-panel.js", import.meta.url), type: SCRIPT }],
	["/studio.js", { file: new URL("./page/studio.js", import.meta.url), type: SCRIPT }],
	["/studio-data.js", { file: new URL("./page/studio-data.js", import.meta.url), type: SCRIPT }],
	["/studio-shortcuts.js", { file: new URL("./page/studio-shortcuts.js", import.meta.url), type: SCRIPT }],
	["/studio-colors.js", { file: new URL("./page/studio-colors.js", import.meta.url), type: SCRIPT }],
	["/studio-catalog.js", { file: new URL("./page/studio-catalog.js", import.meta.url), type: SCRIPT }],
	["/studio-editor.js", { file: new URL("./page/studio-editor.js", import.meta.url), type: SCRIPT }],
	["/studio-components.js", { file: new URL("./page/studio-components.js", import.meta.url), type: SCRIPT }],
	["/studio-nav.js", { file: new URL("./page/studio-nav.js", import.meta.url), type: SCRIPT }],
	["/studio-plugins.js", { file: new URL("./page/studio-plugins.js", import.meta.url), type: SCRIPT }],
	["/studio-versions.js", { file: new URL("./page/studio-versions.js", import.meta.url), type: SCRIPT }],
	["/studio-deck.js", { file: new URL("./page/studio-deck.js", import.meta.url), type: SCRIPT }],
	["/studio-floating.js", { file: new URL("./page/studio-floating.js", import.meta.url), type: SCRIPT }],
	["/studio-sizing.js", { file: new URL("./page/studio-sizing.js", import.meta.url), type: SCRIPT }],
	["/studio-arrange.js", { file: new URL("./page/studio-arrange.js", import.meta.url), type: SCRIPT }],
	["/studio-targets.js", { file: new URL("./page/studio-targets.js", import.meta.url), type: SCRIPT }],
	["/studio-widgets.js", { file: new URL("./page/studio-widgets.js", import.meta.url), type: SCRIPT }],
	["/studio-panel.js", { file: new URL("./page/studio-panel.js", import.meta.url), type: SCRIPT }],
	["/settings-modal.js", { file: new URL("./page/settings-modal.js", import.meta.url), type: SCRIPT }],
	["/providers-panel.js", { file: new URL("./page/providers-panel.js", import.meta.url), type: SCRIPT }],
	["/threads.js", { file: new URL("./page/threads.js", import.meta.url), type: SCRIPT }],
	["/transcript.js", { file: new URL("./page/transcript.js", import.meta.url), type: SCRIPT }],
	["/text.js", { file: new URL("./page/text.js", import.meta.url), type: SCRIPT }],
	["/theme.js", { file: new URL("./page/theme.js", import.meta.url), type: SCRIPT }],
	["/triage.js", { file: new URL("./page/triage.js", import.meta.url), type: SCRIPT }],
	["/words.js", { file: new URL("./page/words.js", import.meta.url), type: SCRIPT }],
	["/style.css", { file: new URL("./page/style.css", import.meta.url), type: "text/css; charset=utf-8" }],
	// The package's definition of what acts on a screen, which text.js imports: the very file,
	// at the URL its specifier resolves to from /text.js, so that the page and the dialogs of the
	// package spell out the same characters.
	["/extensions/shared/studio-examples.ts", { file: new URL("../extensions/shared/studio-examples.ts", import.meta.url), type: SCRIPT, strip: true }],
	["/extensions/shared/studio-design.ts", { file: new URL("../extensions/shared/studio-design.ts", import.meta.url), type: SCRIPT, strip: true }],
	["/extensions/shared/classifier-defaults.ts", { file: new URL("../extensions/shared/classifier-defaults.ts", import.meta.url), type: SCRIPT, strip: true }],
	["/extensions/shared/visible.ts", { file: new URL("../extensions/shared/visible.ts", import.meta.url), type: SCRIPT, strip: true }],
	// The one definition of the change a permission question publishes beside it, which review.js
	// imports the same way: the extension, the server and the page read one shape.
	["/extensions/shared/change.ts", { file: new URL("../extensions/shared/change.ts", import.meta.url), type: SCRIPT, strip: true }],
	["/extensions/shared/presentation.ts", { file: new URL("../extensions/shared/presentation.ts", import.meta.url), type: SCRIPT, strip: true }],
	["/extensions/shared/question-presentation.ts", { file: new URL("../extensions/shared/question-presentation.ts", import.meta.url), type: SCRIPT, strip: true }],
	// The shared presentation resolves these relative imports identically in Node and in a page.
	["/gui/page/words.js", { file: new URL("./page/words.js", import.meta.url), type: SCRIPT }],
	["/gui/page/en.js", { file: new URL("./page/en.js", import.meta.url), type: SCRIPT }],
	["/gui/page/fr.js", { file: new URL("./page/fr.js", import.meta.url), type: SCRIPT }],
]);

/**
 * The routes of the API, each matched whole: an address that is none of them is answered 404 before
 * its body is read, whatever a branch below may test. `test/gui-server.test.ts` holds every test of
 * the address to this list.
 */
export const ROUTES: ReadonlySet<string> = new Set([
	"/api/key", "/api/threads", "/api/about", "/api/folders", "/api/folders/check", "/api/folders/change", "/api/folders/forget", "/api/folders/proposal", "/api/folders/migration",
	"/api/sessions", "/api/sessions/pin", "/api/sessions/measure", "/api/sessions/delete", "/api/new", "/api/open", "/api/attention", "/api/events", "/api/command", "/api/answer", "/api/end",
	"/api/session-links", "/api/grants/list", "/api/grants/change", "/api/tasks", "/api/tasks/action", "/api/checkpoints", "/api/budget",
	"/api/studio", "/api/harness", "/api/harness/save",
	"/api/profiles", "/api/profiles/save", "/api/profiles/remove", "/api/profiles/default", "/api/profile",
	"/api/providers", "/api/providers/credential", "/api/providers/discover", "/api/providers/save", "/api/providers/remove",
	"/api/providers/catalog", "/api/providers/login/start", "/api/providers/login/state", "/api/providers/login/answer", "/api/providers/login/cancel",
	"/api/providers/import/preview", "/api/providers/import/save",
]);

/** The largest manifest the About tab reads a version from. */
const LARGEST_MANIFEST = 256 * 1024;
/** pi's npm package, whose manifest says the version of the pi a thread runs. */
const PI_PACKAGE = "@earendil-works/pi-coding-agent";

/**
 * A text field of a manifest as it says it, or null where the manifest cannot be read or says none.
 * The manifest is the regular file that stands under its name, never one a link there leads to: an
 * install writes no link in the place of a manifest. The folders on the way are followed, as node
 * follows them to find a package (a linked `node_modules`, a store of linked packages).
 */
function manifestField(file: string, field: string): string | null {
	const read = readRegularBytes(file, LARGEST_MANIFEST, { follow: false });
	if (!("bytes" in read)) return null;
	const text = read.bytes.toString("utf8");
	let manifest: unknown;
	try { manifest = JSON.parse(text); } catch { return null; }
	const value = object(manifest) ? manifest[field] : undefined;
	return typeof value === "string" && value !== "" && value.length <= 200 ? value : null;
}

/**
 * What the About tab of the settings says (`/api/about`): the version and the licence this
 * package's manifest gives, and the version of the pi its threads run, read from pi's own
 * manifest where node finds it from the package; null where one cannot be read, or is a link.
 */
export function aboutThePackage(root: string): { sepia: string | null; pi: string | null; license: string | null } {
	return {
		sepia: manifestField(join(root, "package.json"), "version"),
		pi: manifestField(join(root, "node_modules", PI_PACKAGE, "package.json"), "version"),
		license: manifestField(join(root, "package.json"), "license"),
	};
}

/** The checkout's launcher is absolute, and Node is the current runtime, never a PATH name. */
export const checkoutLaunch: Launch = (args) => ({ program: process.execPath, args: [resolve(PACKAGE_ROOT, "bin/pi"), "-e", PACKAGE_ROOT, ...args] });

/** The folder a thread works in: an added folder (its id, once added), or a private folder of « Sans dossier »; and the folder of its sessions. */
type ThreadFolder = { key: string | undefined; path: string; private: boolean; sessions: SessionFolder };

interface Thread {
	studio: StudioSession;
	id: string;
	/** The thread's name on the server's console (`Fil N`). */
	name: string;
	/** The number of its name, which the page draws. */
	number: number;
	/** Public routing label for the current conversation, renewed on a successful fork. */
	address: string;
	/** The folder the thread works in, which its child is started in and told, and the folder of its sessions. */
	folder: ThreadFolder;
	/** The thread's child, once the thread holds its session file. */
	child: ThreadChild;
	/** The session file the thread was made for, until its child says its own. */
	file: string;
	/** The session file held for the other servers of the user's (holdSession), until the child ends. */
	lock: { release(): void };
	/** The records a fork under way kept, which the history of the fork's file is followed by: what the new session said at its start. */
	forkKept?: RecordData[];
	/** The records kept for a snapshot, each with its bytes of JSON. */
	events: { record: RecordData; bytes: number }[];
	bytes: number;
	truncated: boolean;
	state: ThreadState;
	preview: AssistantPreview;
	previewTimer?: ReturnType<typeof setTimeout>;
	clients: Set<ServerResponse>;
	/** The asking of pi's state under way, and whether another was asked for meanwhile. */
	refreshing?: Promise<void>;
	again?: boolean;
	/** Whether a run ended while no page showed the thread, since a page last opened it, and when it ended. */
	unseen: boolean;
	endedAt: number | null;
	/** Whether a page showed the thread once its child had ended. */
	exitSeen: boolean;
	/** When something last happened that the user may look at: a message, a run, a question, the end of its child, its session's state. */
	lastActivity: number | null;
	/** The session's title, the server's: the name pi says, else the first message of the user's, else the title the listing gave it. */
	named?: string;
	firstMessage?: string;
	listedTitle?: string;
	/** What the attention streams were last sent of the thread, as JSON. */
	attention?: string;
	/**
	 * The sends the pages named (`send` of `/api/command`), the latest MAX_SENDS, each with its answer:
	 * a send named again is answered from here, never written to pi a second time.
	 */
	sends: Map<string, Promise<Commanded>>;
}

/** What a page's command was answered: its status and its body, and whether a send named so may be written again. */
type Commanded = { status: number; body: Record<string, unknown>; again: boolean };
/** The name a page gives a send: 16 to 64 characters of base64url. */
const SEND_ID = /^[A-Za-z0-9_-]{16,64}$/;
/** How many named sends a thread keeps the answer of: a send named again past them is written again. */
export const MAX_SENDS = 64;

function clearPreview(thread: Thread): void {
	clearTimeout(thread.previewTimer);
	thread.previewTimer = undefined;
	thread.preview.clear();
}

function publishPreview(thread: Thread): void {
	if (thread.previewTimer !== undefined || thread.clients.size === 0) return;
	thread.previewTimer = setTimeout(() => {
		thread.previewTimer = undefined;
		const preview = thread.preview.snapshot() ?? { type: "assistant_preview", blocks: [] };
		for (const client of thread.clients) stream(client, preview);
	}, 50);
}

/** The characters of a request's JSON. */
export const BODY_LIMIT = 256_000;
/**
 * The characters of a command's JSON when it carries images: the base64 of a message's images,
 * the other fields of MAX_IMAGES of them, and what any request may hold. Only a command that
 * carries images takes that room (`/api/command`).
 */
export const COMMAND_BODY_LIMIT = BODY_LIMIT + IMAGES_BASE64 + 64 * MAX_IMAGES;

/** A request's JSON, read to `limit` characters at most, and how many it had. */
async function body(request: IncomingMessage, limit: number): Promise<{ data: unknown; length: number }> {
	let text = "";
	request.setEncoding("utf8");
	for await (const chunk of request) {
		text += chunk;
		if (text.length > limit) throw new GuiError(413, "request.tooLarge");
	}
	try { return { data: JSON.parse(text), length: text.length }; } catch { throw new GuiError(400, "request.json"); }
}

/**
 * The records a snapshot keeps: what the page shows of a conversation once it is over, and what
 * the server says of the history it read from a resumed session's file.
 */
const KEPT = new Set(["message_end", "extension_ui_request", "session_history", "history_summary", "history_nested"]);
/** The UI requests whose latest value per key the thread state holds: they are kept no other way. */
const HELD = new Set(["setStatus", "setWidget"]);
/**
 * The records of a child the page is sent, and no other: what it draws, and the steps of a run
 * and of its tool calls. A message's start and its updates reach it as the server's own
 * preview, and what pi answers of its session as the server's own `session_state` (refresh);
 * `agent_end`, `turn_end` and `entry_appended`, which repeat every message, are the server's alone.
 */
const FORWARDED = new Set([
	"message_end", "tool_execution_start", "tool_execution_update", "tool_execution_end", "extension_ui_request", "queue_update",
	"agent_start", "agent_settled", "compaction_start", "compaction_end", "auto_retry_start", "auto_retry_end",
	"child_exit", "record_skipped", "dialogs", "session_history", "history_summary", "history_nested",
]);
/**
 * The bytes of JSON a snapshot holds at most. It is written at once, and a page that leaves
 * 16 MB of the server's writes unread is cut (`stream`) and reconnects to a snapshot: one past
 * the cut would reconnect for good. What the state, the questions and the preview leave is
 * filled with the kept records, the most recent first.
 */
export const SNAPSHOT_LIMIT = 12_000_000;
/** The records a fork under way keeps at most, to follow the fork's history with. */
const MAX_FORK_KEPT = 64;
/** The pages a thread streams to at most, and the pages that follow the attention of the threads at most. */
export const MAX_PAGES = 8;

/** A secret of the server's, for the URL of the page or for its requests. */
function secret(): string { return randomBytes(32).toString("base64url"); }

function json(response: ServerResponse, status: number, value: unknown): void {
	response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
	response.end(JSON.stringify(value));
}

/** A refusal, as the page reads it: its status, its code and the code's parameters (`ERROR` of the contract), which the page draws. */
/** A refusal; `stage`, for a command or a new thread, how far what was asked went (`Stage` of child.ts). */
function refuse(response: ServerResponse, error: GuiError, stage?: Stage): void {
	json(response, error.status, { error: error.said.code, params: error.said.params, ...(stage === undefined ? {} : { delivery: stage }) });
}

/**
 * The history a resumed thread starts with, read from its session file by the server (historyOf):
 * what the server says of it, then its messages as pi's own records.
 */
function historyRecords(file: string): RecordData[] {
	const { records, hidden, earlier } = historyOf(file);
	return [{ type: "session_history", shown: records.length, hidden, earlier }, ...records];
}

/** A thread as a page that joins it is sent it first. */
function snapshotOf(thread: Thread, folder: FolderShown, language: Language = processLanguage()): RecordData {
	const snapshot = { type: "snapshot", studio: thread.studio.proposal, studioTest: thread.studio.trial, execution: thread.studio.execution.suggestion, folder, session: sessionOf(thread), title: titleOf(thread), events: [] as RecordData[], active: thread.preview.snapshot(), dialogs: thread.child.dialogs.replay(), state: thread.state.snapshot(language), exited: thread.child.exited, code: thread.child.exitCode, signal: thread.child.exitSignal, permissionCommand: thread.child.permissionCommand, truncated: false };
	// Each record kept takes its bytes and a comma; `false` is the longer value `truncated` may take.
	let room = SNAPSHOT_LIMIT - Buffer.byteLength(JSON.stringify(snapshot));
	let first = thread.events.length;
	while (first > 0 && thread.events[first - 1].bytes + 1 <= room) room -= thread.events[--first].bytes + 1;
	snapshot.events = thread.events.slice(first).map((kept) => kept.record);
	snapshot.truncated = thread.truncated || first > 0;
	return snapshot;
}

/**
 * Asks pi again for its state and for the stats of its session, held in the thread's state and
 * sent to its pages (`session_state`): pi says no change of its model over RPC. One asking at a
 * time; one asked for meanwhile follows it once. What pi does not answer is said on the server's
 * console, unless the thread is ending, and the state keeps what it held of that part. The name pi
 * says the session has titles the thread; `after` is told once each answer is held.
 */
function refresh(thread: Thread, after?: () => void): void {
	if (thread.refreshing) { thread.again = true; return; }
	thread.refreshing = (async () => {
		do {
			thread.again = false;
			if (thread.child.closing) return;
			const [state, stats] = await Promise.allSettled([thread.child.command({ type: "get_state" }), thread.child.command({ type: "get_session_stats" })]);
			if (thread.child.closing) return;
			thread.state.takeSession(state.status === "fulfilled" ? state.value : undefined, stats.status === "fulfilled" ? stats.value : undefined);
			for (const answer of [state, stats]) if (answer.status === "rejected") console.error(tr("console.stateMissing", { thread: thread.name, detail: answer.reason instanceof Error ? answer.reason.message : String(answer.reason) }));
			const record = { type: "session_state", session: thread.state.snapshot().session };
			// The name pi says the session has titles it, a blank one none.
			if (state.status === "fulfilled") thread.named = object(state.value) && typeof state.value.sessionName === "string" && state.value.sessionName.trim() !== "" ? state.value.sessionName : undefined;
			for (const client of thread.clients) stream(client, record);
			after?.();
		} while (thread.again);
	})().finally(() => { thread.refreshing = undefined; });
}

function stream(response: ServerResponse, record: RecordData): void {
	if (response.destroyed || response.writableEnded) return;
	// A slow tab reconnects to a snapshot instead of growing the server's write queue.
	if (response.writableLength > 16_000_000) { response.destroy(); return; }
	response.write(`${JSON.stringify(record)}\n`);
}

/** The title a thread is shown by, the server's own: never longer than MAX_TITLE; null while its session has neither a name nor a message of the user's, which the page draws as a new session. */
function titleOf(thread: Thread): string | null {
	return titled(thread.named ?? thread.firstMessage ?? thread.listedTitle ?? "") || null;
}

/** The name a page is shown of a thread: the server's own, by its number. */
const nameOf = (thread: Thread): Said => said("thread.name", { number: thread.number });

/** A thread's folder as its page is shown it: « Sans dossier » by its id alone, which the page names. */
type FolderShown = { id: string; label?: string; path: string; private: boolean };

/** The handle of the session file a live thread holds, which joins it to its saved row; none once its child ended. */
function sessionOf(thread: Thread): string | null {
	const file = thread.child === undefined ? thread.file : thread.child.exited ? undefined : thread.child.file;
	return file === undefined ? null : thread.folder.sessions.handleOf(file);
}

/**
 * What a thread asks of the user's attention, from the server's own state of it and never from
 * what a model writes: a question or a Studio test awaits the user (`input`),
 * a run goes (`working`), a run ended while no
 * page showed the thread (`done`, and when), its process ended (`exited`, with its status or its
 * signal, and whether a page showed it since). Its name is the server's own (`Fil N`), its title
 * the server's (MAX_TITLE characters at most), its folder an id and its session a handle: no path.
 */
function attentionOf(thread: Thread): RecordData {
	const entry = { id: thread.id, name: nameOf(thread), folder: thread.folder.key ?? PRIVATE, session: sessionOf(thread), title: titleOf(thread), lastActivity: thread.lastActivity, input: thread.child.dialogs.waiting > 0, working: thread.state.runs(), done: thread.unseen, endedAt: thread.unseen ? thread.endedAt : null, exited: thread.child.exited, exitSeen: thread.exitSeen, code: thread.child.exitCode, signal: thread.child.exitSignal };
	// Other pages need the pending decision, never the manifest or its code.
	if (thread.studio.trial) entry.input = true;
	return entry;
}

/**
 * How many threads work or wait for an answer, from the server's own state of them: each thread
 * being opened (`pending`, until its handshake ends), and each live one that runs, compacts, has
 * agents that may be at work in the background, awaits a Studio decision or a session message,
 * has a question waiting, or has a prompt pi has
 * not answered yet. A child's exit clears all of these (`fail` of child.ts, `child_exit` of the
 * thread's state): an ended thread counts for nothing. The desktop asks before its window closes
 * when it is above 0: closing ends every thread.
 */
function atWorkOf(threads: Iterable<Thread>, pending: ReadonlySet<Thread>): number {
	let count = pending.size;
	for (const thread of threads) {
		if (thread.state.runs() || thread.state.compacts() || thread.state.agentsAtWork().length > 0 || thread.child.dialogs.waiting > 0 || thread.child.promptUnanswered) count += 1;
		else if (thread.child.mailPending || thread.studio.trial) count += 1;
	}
	return count;
}

/** The records after which a thread has something new to look at: its `lastActivity`. */
const ACTIVE = new Set(["message_end", "agent_start", "agent_settled", "child_exit", "dialogs"]);
/** The milliseconds between two `folder_activity` records of one folder at least. */
export const FOLDER_ACTIVITY_MS = 1000;
/** The threads the server keeps at most, every folder together. */
export const MAX_THREADS = 16;

/**
 * `announce` is told each new one-time address, once the one before has opened a page: the
 * address a page that lost its key (a reload) is opened at again. `cwd` is the starting folder,
 * the draft's default until its first session makes it a group; with `start: false` (the
 * desktop's server) it decides the agent directory alone, and there is no starting folder. `secondServer` starts a server
 * beside the one an agent directory has, for the tests that prove a session open in one live
 * thread of two servers; nothing else sets it. `resolve` resolves the names of the addresses typed for a provider
 * (the system's resolver by default) and `refreshMs` bounds a thread's answer to a refresh of its models
 * (REFRESH_MS by default): both for the tests.
 */
export async function startGui(options: { port?: number; cwd?: string; env?: NodeJS.ProcessEnv; launch?: Launch; packageRoot?: string; commandMs?: number; announce?: (url: string) => void; secondServer?: true; start?: false; resolve?: Resolver; refreshMs?: number; loginEngine?: () => LoginEngine; controller?: SessionController } = {}) {
	sandboxAdmission(process.env, options.env);
 if (options.controller && (!(options.controller instanceof SessionController) || !options.controller.owns() || options.launch)) throw new GuiError(503, "sandbox.controller");
	// The key never leaves the server but in the answer that trades a one-time code for it: the
	// browser writes the address it opens, fragment included, to its history and its sessions,
	// and a code written there has opened its page already.
	const key = secret();
	let code = secret();
	const threads = new Map<string, Thread>();
	/** The pages that follow the attention of every thread, each on one stream. */
	const attention = new Set<ServerResponse>();
	const cwd = options.cwd ?? process.cwd();
	const env: NodeJS.ProcessEnv = { ...(options.env ?? process.env), PI_OFFLINE: "1" };
	// A GUI launched inside an agent's shell is a new lead, not a member of its team.
	for (const name of Object.keys(env)) if (options.env === undefined && name.startsWith("SEPIA_") && name !== "SEPIA_LANGUAGE") delete env[name];
	// The page scrolls: each thread's pi sends it its questions whole.
	env[ENV_GUI_HOST] = "1";
	// The agent directory, resolved once from the starting folder and made, by its real path: a
	// relative one would be another for each folder, and every path to it is one server's.
	const located = sessionFolderOf(cwd, env);
	makeSessionFolder(located.agent, join(located.agent, "sepia", "gui-sessions"));
	const agent = realpathSync.native(located.agent);
	const hold = options.secondServer ? undefined : await holdServer(agent);
	if (!options.secondServer && hold === undefined) throw new Error(tr("console.alreadyRunning", { agent, project: located.project }));
	let folders: Folders;
	try {
		folders = await Folders.open({ agent, env, ...(options.start === false ? {} : { start: located.project }) });
  for (const project of options.controller?.projects() ?? []) await folders.addReal(project, { confirmed: true });
	} catch (error) { hold?.release(); throw error; }
	const handles = new Handles(randomBytes(32));
	/** The providers of the agent directory, and the keys held for a moment (gui/providers.ts). */
	const providers = new Providers({ agent, resolve: options.resolve });
	const logins = new ProviderLogins({ agent, engine: options.loginEngine, refresh: () => refreshThreads() });
	const imports = new ProviderImports({ providers, env, cwd: located.project });
	const profiles = new Profiles(agent);
	/** The folders of sessions made, by their folder: one SessionFolder each, made at its first use. */
	const made = new Map<string, SessionFolder>();
	/** The folder of a group's sessions, made the user's alone at its first use; `key` undefined for a folder not added yet. */
	const sessionsOf = (dir: string, key: string | undefined, accepts: (cwd: string) => boolean, project?: string): SessionFolder => {
  const paths = options.controller ? (project && options.controller.has(project) ? options.controller.paths(project) : undefined) : undefined;
  if (options.controller && !paths) throw new GuiError(409, "sandbox.project");
  if (paths) dir = paths.sessions;
		let sessions = made.get(dir);
		if (sessions === undefined) {
			try { if (!paths) makeSessionFolder(agent, dir); } catch (error) { throw error instanceof GuiError ? error : new GuiError(500, "sessions.notMade", { detail: detailOf(error) }); }
			sessions = new SessionFolder(dir, key ?? "", accepts, handles, paths);
			made.set(dir, sessions);
		}
		if (key !== undefined) sessions.group = key;
		return sessions;
	};
	const privateSessions = (): SessionFolder => sessionsOf(folders.privateSessions, PRIVATE, (where) => folders.isPrivateFolder(where));
	const groupSessions = (id: string): SessionFolder => {
		if (id === PRIVATE) return privateSessions();
		const group = folders.sessionFolderFor(id);
		return sessionsOf(group.dir, id, group.accepts, group.path ?? undefined);
	};
	/** The group a folder of sessions is of, by the folder: an added folder's id, `private`, or undefined for one no longer in the list. */
	const groupOfDir = (dir: string): string | undefined => {
		if (dir === folders.privateSessions) return PRIVATE;
		return folders.view().folders.find((folder) => (options.controller ? (options.controller.has(folder.path) ? options.controller.paths(folder.path).sessions : undefined) : folders.sessionFolderFor(folder.id).dir) === dir)?.id;
	};
	/** The label and the path a page is shown of a thread's folder. */
	const folderOf = (thread: Thread): FolderShown => {
		if (thread.folder.private) return { id: PRIVATE, path: thread.folder.path, private: true };
		const shown = folders.view().folders.find((folder) => folder.id === thread.folder.key);
		return { id: thread.folder.key ?? "", label: shown?.label ?? (basename(thread.folder.path) || thread.folder.path), path: thread.folder.path, private: false };
	};
	/** Sends every attention stream a record. */
	const toAttention = (record: RecordData): void => { for (const page of attention) stream(page, record); };
	const studioUpdated = (revision: number) => {
		for (const item of threads.values()) item.studio.expireDecision(revision);
		toAttention({ type: "studio_revision", revision });
	};
	/** Sends the attention streams the folders: on a change of their structure alone. */
	const folderView = () => {
  const view = folders.view();
  const controller = options.controller;
  if (!controller) return view;
  return { ...view, checkpoints: view.folders.filter(folder => controller.has(folder.path)).map(folder => folder.id) };
 };
 const foldersChanged = (): void => toAttention({ type: "folders", folders: folderView() });
	/** Looks at the folders without blocking, and sends them when an `exists` changed. */
	const lookAtFolders = (): void => { void folders.look().then((changed) => { if (changed) foldersChanged(); }, () => {}); };
	/** When each folder last had its activity sent, and the activity that waits for its second. */
	const activitySent = new Map<string, number>();
	const activityLater = new Map<string, ReturnType<typeof setTimeout>>();
	/** A group's last activity: kept, and sent at most once every FOLDER_ACTIVITY_MS a folder. */
	const folderActive = (id: string, at: number): void => {
		if (!folders.activity(id, at) || activityLater.has(id)) return;
		const send = () => {
			activityLater.delete(id);
			activitySent.set(id, Date.now());
			const last = id === PRIVATE ? folders.view().private.lastActivity : folders.view().folders.find((folder) => folder.id === id)?.lastActivity;
			if (typeof last === "number") toAttention({ type: "folder_activity", id, lastActivity: last });
		};
		const wait = (activitySent.get(id) ?? -Infinity) + FOLDER_ACTIVITY_MS - Date.now();
		if (wait <= 0) send();
		else { const timer = setTimeout(send, wait); timer.unref(); activityLater.set(id, timer); }
	};
	/**
	 * Sends the attention streams what a thread of the list now asks of the user, once it changed:
	 * a change of its state, not each record of its child.
	 */
	const noticed = (thread: Thread): void => {
		if (threads.get(thread.id) !== thread) return;
		const entry = attentionWithLinks(thread);
		const text = JSON.stringify(entry);
		if (text === thread.attention) return;
		thread.attention = text;
		toAttention({ type: "thread", thread: entry });
	};
	/** Something the user may look at happened in a thread: its time, and its folder's. */
	const active = (thread: Thread): void => {
		thread.lastActivity = Date.now();
		if (thread.folder.key !== undefined) folderActive(thread.folder.key, thread.lastActivity);
	};
	/** The threads made and not yet accepted or refused, which hold their session file already. */
	const pending = new Set<Thread>();
	/** The threads whose child was sent a fork, until the server knows the file pi then holds. */
	const forking = new Set<Thread>();
	// Links are symmetric. A change can affect several tabs, including in other
	// pages. The ordinary attention comparison only publishes changed entries.
	const links = new SessionLinks(() => { for (const thread of threads.values()) noticed(thread); });
	// Restored model context can contain addresses from another server. Start each
	// instance in a fresh range and never reuse a label, even after a thread ends.
	let nextAddress = randomInt(1_000_000_000_000, 2 ** 48);
	const newAddress = () => `session-${nextAddress++}`;
	const attentionWithLinks = (thread: Thread): RecordData => {
		const entry = attentionOf(thread);
		if (links.active(thread.id)) entry.linked = true;
		return entry;
	};
	const endpoint = (thread: Thread): LinkEndpoint | undefined => {
		if (options.controller || ending || threads.get(thread.id) !== thread || forking.has(thread) || !thread.child.messaging) return;
		const state = thread.state.profile();
		if (!state?.ready || state.pending || state.problem || !state.effective.model) return;
		return { id: thread.id, address: thread.address, model: state.effective.model, title: titleOf(thread), folder: thread.folder.path };
	};
	const endpoints = () => [...threads.values()].flatMap(thread => endpoint(thread) ?? []);
	const exchange = async (thread: Thread, request: unknown) => {
		const source = endpoint(thread);
		if (!source) return { error: "unavailable" };
		return links.exchange(source, endpoints(), request, (id, mail, allowed) => {
			const peer = threads.get(id);
			if (!peer) throw new GuiError(409, "links.unavailable");
			return peer.child.receive(mail, () => allowed() && !!endpoint(thread) && !!endpoint(peer));
		});
	};
	/** The session files this server deletes now (`/api/sessions/delete`). */
	const deleting = new Set<string>();
	/** The threads whose folder is being chosen, which count as threads already. */
	let choosing = 0;
	/** Whether a thread, accepted or not, whose child has not ended works in a private folder, holding another session file than `file`. */
	const workedIn = (cwd: string, file: string): boolean => [...pending, ...threads.values()].some((thread) => !thread.child?.exited && thread.folder.private && thread.folder.path === cwd && fileOf(thread) !== file);
	/** The session file a thread holds: the one it was made for, then the one its child says, none once its child ended. */
	const fileOf = (thread: Thread): string | undefined => (thread.child === undefined ? thread.file : thread.child.exited ? undefined : thread.child.file);
	/** The live thread that holds a session file, accepted or not, of every folder: a file is open in one live thread at a time. */
	const holder = (file: string): { id: string; name: Said } | undefined => {
		for (const thread of [...pending, ...threads.values()]) if (fileOf(thread) === file) return { id: thread.id, name: nameOf(thread) };
		return undefined;
	};
	/** Whether a thread, accepted or not, works in an added folder: by its id, or by its path while it is added. */
	const liveIn = (id: string): boolean => {
		const path = folders.view().folders.find((folder) => folder.id === id)?.path;
		return [...pending, ...threads.values()].some((thread) => !thread.child?.exited && (thread.folder.key === id || (!thread.folder.private && thread.folder.path === path)));
	};
	/**
	 * Whether a resumed thread's child holds the session the server opened, as pi says it: the
	 * file, with the id its header gave; and whether that file is still the one the server looked
	 * at, of the thread's own folder (pi read it by its name meanwhile, and runs the session in the
	 * folder its header names). Otherwise the thread is refused, which stops its child. The thread
	 * is then given its file's history.
	 */
	const heldSession = async (thread: Thread, opened: Opened): Promise<void> => {
		const held = await thread.child.sessionOf().catch(() => undefined);
		if (held === undefined || held.id !== opened.id || held.file !== opened.file || !thread.folder.sessions.stillOpened(opened, thread.folder.path)) throw new GuiError(502, "pi.sessionNotHeld");
		thread.child.replay(historyRecords(opened.file));
	};
	/**
	 * After a fork the server sent, whatever pi answered: pi may have replaced the session, in the
	 * same child, by a new file of the thread's folder of sessions that holds the conversation up to
	 * the message forked from, and it may answer that late, or not at all. The server asks which
	 * file pi holds. A child that does not say is stopped: no file would be known to be its own. The
	 * same file: nothing changed. Another one: pi read the session's header again to fork it, and
	 * runs the new session in the folder that header named, which it writes in the new file; a file
	 * outside the thread's folder of sessions, or either header naming another folder than the
	 * thread's own, stops the thread. Otherwise the thread holds the new file from now on, for the
	 * other servers too; the one before stays saved; its records are the new file's history, then
	 * what the new session said as it started, and its pages draw it anew from a snapshot.
	 */
	const followFork = async (thread: Thread): Promise<void> => {
		const held = await thread.child.sessionOf().catch(() => undefined);
		if (held === undefined) {
			await thread.child.stop();
			throw new GuiError(502, "pi.forkUnsaid");
		}
		const before = thread.child.file;
		if (held.file === before) return;
		links.forget(thread.id);
		thread.address = newAddress();
		const { sessions, path: folderPath } = thread.folder;
		if (held.file === undefined || !sessions.holds(held.file) || !sessions.ofTheFolder(held.file, folderPath) || (before !== undefined && !sessions.ofTheFolder(before, folderPath))) {
			await thread.child.stop();
			throw new GuiError(502, "pi.forkOtherFolder");
		}
		const lock = await holdSession(agent, held.file, options.controller?.paths(folderPath));
		if (lock === undefined) {
			await thread.child.stop();
			throw new GuiError(502, "session.heldElsewhereStopped");
		}
		thread.lock?.release();
		thread.lock = lock;
		thread.child.file = held.file;
		const said = thread.forkKept ?? [];
		thread.forkKept = undefined;
		thread.events = [];
		thread.bytes = 0;
		thread.truncated = false;
		clearPreview(thread);
		thread.state.forked();
		// The history reaches the pages in the snapshot that follows, not one record at a time before it.
		const pages = [...thread.clients];
		thread.clients.clear();
		try { thread.child.replay([...historyRecords(held.file), ...said]); } finally { for (const page of pages) thread.clients.add(page); }
		for (const client of thread.clients) stream(client, snapshotOf(thread, folderOf(thread), pageLanguages.get(client)));
		noticed(thread);
		refresh(thread, () => noticed(thread));
	};
	/**
	 * After a provider changed: every live thread's pi is told to read models.json and auth.json
	 * again (`refreshModels`), and the state of each that did is asked again, its models with it.
	 * What a thread that did not say so is said, with why: the page offers it a restart.
	 */
	const refreshThreads = async (): Promise<{ refreshed: number; unrefreshed: { id: string; name: Said; why: Said }[] }> => {
		const live = [...threads.values()].filter((thread) => !thread.child.closing);
		for (const thread of live) links.forget(thread.id);
  if(options.controller)return {refreshed:0,unrefreshed:live.map(thread=>({id:thread.id,name:nameOf(thread),why:said("sandbox.operation")}))};
		const answers = await Promise.all(live.map(async (thread) => ({ thread, why: await thread.child.refreshModels(options.refreshMs) })));
		for (const { thread, why } of answers) if (why === undefined) refresh(thread, () => noticed(thread));
		const unrefreshed = answers.flatMap(({ thread, why }) => (why === undefined ? [] : [{ id: thread.id, name: nameOf(thread), why: said(why) }]));
		return { refreshed: answers.length - unrefreshed.length, unrefreshed };
	};
	/** A body that holds exactly these keys, and no other: refused with `ERRORS.badRequest` otherwise. */
	const exactly = (data: Record<string, unknown>, ...names: string[]): void => {
		const keys = Object.keys(data);
		if (keys.length !== names.length || !keys.every((name) => names.includes(name))) throw new GuiError(400, ERRORS.badRequest);
	};
	/** The folder of sessions and the file a handle of the page names: 400 for no handle, 404 for one the server does not keep or whose folder left the list. */
	const handled = (handle: unknown): { sessions: SessionFolder; name: Buffer; title?: string } => {
		const found = handles.find(handle);
		const group = found === undefined ? undefined : groupOfDir(found.dir);
		if (found === undefined || group === undefined) throw new GuiError(404, NOT_FOUND);
		const sessions = groupSessions(group);
		return { sessions, name: sessions.named(handle), title: found.title };
	};
	/** The groups in the page's order: pinned first, by their order, then the most recently active, « Sans dossier » last. */
	const ordered = (): string[] => {
		const shown = folders.view().folders.filter(folder => !options.controller || options.controller.has(folder.path));
		const rank = (folder: (typeof shown)[number]) => [folder.pinned ? 0 : 1, folder.order ?? Number.MAX_SAFE_INTEGER, -(folder.lastActivity ?? -1)];
		return [...shown].sort((a, b) => { const x = rank(a); const y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }).map((folder) => folder.id).concat(options.controller ? [] : PRIVATE);
	};
	let origin = "";
	let ending = false;
	let count = 0;
	/** The requests read whole that act on the threads, until they are answered: a server that stops answers each before it closes the connections. */
	const acting = new Set<Promise<void>>();
	/**
	 * A page's command, answered with how far it went (`delivery`, `Stage` of child.ts): `refused`
	 * before pi's input was written, `answered` once pi's response was read, `unknown` written and
	 * not answered. Never throws: every way it fails is an answer.
	 */
	const commanded = async (thread: Thread, command: unknown): Promise<Commanded> => {
		const delivery: Delivery = { written: false, answered: false };
		try {
			if (object(command) && command.type === "prompt" && thread.state.profile()?.ready === false) throw new GuiError(409, "profiles.unavailable");
			const fork = object(command) && command.type === "fork";
			if (fork && forking.has(thread)) throw new GuiError(409, "fork.already");
			if (fork) { forking.add(thread); thread.forkKept = []; }
			try {
				const sent = thread.child.forksSent;
				let answer: unknown;
				try { answer = await thread.child.command(command, delivery); } finally { if (thread.child.forksSent !== sent) await followFork(thread); }
				if (object(command) && command.type === "prompt" && object(answer) && answer.disposition === "handled" && thread.state.profile()?.ready === false) throw new GuiError(409, "profiles.unavailable");
				// pi says no change of its model, of its thinking level, nor of the session's name over RPC: the state asks again.
				if (object(command) && ["set_model", "set_thinking_level", "set_session_name"].includes(String(command.type))) refresh(thread, () => { active(thread); noticed(thread); });
				// pi's response was read: an answer is always one.
				return { status: 200, body: { data: answer, delivery: "answered" }, again: false };
			} finally { if (fork) { forking.delete(thread); thread.forkKept = undefined; } }
		} catch (error) {
			const stage = stageOf(delivery);
			// What fails while the server stops fails because it stops: the children it waited for are the ones it ended.
			const refusal = ending ? new GuiError(503, STOPPING) : error instanceof GuiError ? error : new GuiError(500, "server.error");
			// Refused before pi read it, or refused by pi: nothing was taken, and the same send may be written again.
			return { status: refusal.status, body: { error: refusal.said.code, params: refusal.said.params, delivery: stage }, again: stage !== "unknown" };
		}
	};
	// Node looks for requests past their time once in this many milliseconds: 30 000 unless told.
	const server = createServer({ connectionsCheckingInterval: 1_000 }, async (request, response) => {
		let answered: (() => void) | undefined;
		const route = request.url ?? "";
		response.setHeader("Content-Security-Policy", CSP);
		response.setHeader("X-Content-Type-Options", "nosniff");
		response.setHeader("Referrer-Policy", "no-referrer");
		response.setHeader("Cache-Control", "no-store");
		response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		response.setHeader("X-Frame-Options", "DENY");
		try {
			const api = route.startsWith("/api/");
			if (!allowedRequest(request, origin, route === "/api/key" ? undefined : key, api)) throw new GuiError(403, "request.denied");
			if (ending) throw new GuiError(503, STOPPING);
			if (!api) {
				const asset = PAGE.get(route);
				if (request.method !== "GET") throw new GuiError(404, "page.notFound");
				if (!asset) {
					const component = componentAsset(route);
					if (!component) throw new GuiError(404, "page.notFound");
					response.writeHead(200, { "Content-Type": component.type, "Content-Security-Policy": component.policy });
					response.end(component.bytes);
					return;
				}
				const read = readRegularFile(fileURLToPath(asset.file), 512_000);
				if (!("text" in read)) throw new GuiError(500, "page.unavailable");
				response.writeHead(200, { "Content-Type": asset.type }); response.end(asset.strip ? stripTypeScriptTypes(read.text) : read.text); return;
			}
			if (!ROUTES.has(route)) throw new GuiError(404, "address.notFound");
			// POST makes browsers send Origin even for the event stream. EventSource cannot
			// carry our header; fetch reads these newline-delimited JSON records instead.
			if (request.method !== "POST") throw new GuiError(405, "request.post");
			if (request.headers["content-type"] !== "application/json") throw new GuiError(415, "request.jsonRequired");
			const { data, length } = await body(request, route === "/api/command" ? COMMAND_BODY_LIMIT : BODY_LIMIT);
			// Nothing begins once the server stops: a body that arrives meanwhile starts no thread.
			if (ending) throw new GuiError(503, STOPPING);
			let settle!: () => void;
			const answering = new Promise<void>((resolve) => { settle = resolve; });
			acting.add(answering);
			answered = () => { acting.delete(answering); settle(); };
			if (!object(data)) throw new GuiError(400, "request.object");
   if (options.controller && (route === "/api/sessions/measure" || route === "/api/sessions/delete")) throw new GuiError(409,"sandbox.operation");
			// Only a command that carries images takes their room: body() gave it to /api/command alone.
			if (length > BODY_LIMIT && !(object(data.command) && Object.hasOwn(data.command, "images"))) throw new GuiError(413, "request.tooLarge");
			if (route === "/api/key") {
				if (Object.keys(data).join(",") !== "code") throw new GuiError(400, "key.codeRequired");
				if (!sameSecret(data.code, code)) throw new GuiError(403, "key.spent");
				code = secret();
				options.announce?.(`${origin}/#${code}`);
				json(response, 200, { key }); return;
			}
			if (route === "/api/about") {
				exactly(data);
				json(response, 200, aboutThePackage(options.packageRoot ?? PACKAGE_ROOT)); return;
			}
			if (route === "/api/studio") {
				if (data.action === "plugin_decision") {
					exactly(data, "action", "thread", "sequence", "revision", "decision");
					const thread = typeof data.thread === "string" && threads.get(data.thread);
					if (!thread || thread.child.exited) throw new GuiError(409, "studio.conflict");
					const before = thread.studio.proposal;
					const result = await thread.studio.decide(agent, data.sequence, data.revision, data.decision);
					if (before && !thread.studio.proposal) {
						for (const client of thread.clients) stream(client, { type: "studio" });
					}
					json(response, 200, result ?? {});
					if (result) studioUpdated(result.revision);
					return;
				}
				if (data.action === "test_result") {
					exactly(data, "action", "thread", "sequence", "report");
					const thread = typeof data.thread === "string" && threads.get(data.thread);
					if (!thread || thread.child.exited) throw new GuiError(409, "studio.conflict");
					thread.studio.answerTest(data.sequence, data.report);
					json(response, 200, {}); return;
				}
				if (data.action === "stage") {
					exactly(data, "action", "thread", "sequence", "revision", "design");
					const thread = typeof data.thread === "string" && threads.get(data.thread);
					if (!thread || thread.child.exited) throw new GuiError(409, "studio.conflict");
					const proposal = thread.studio.stage(agent, data.revision, data.sequence, data.design);
					for (const client of thread.clients) stream(client, { type: "studio", proposal });
					json(response, 200, { sequence: proposal.sequence }); return;
				}
				if (data.action === "discard") {
					exactly(data, "action", "thread", "sequence");
					const thread = typeof data.thread === "string" && threads.get(data.thread);
					if (!thread) throw new GuiError(409, "studio.conflict");
					thread.studio.discard(data.sequence);
					for (const client of thread.clients) stream(client, { type: "studio" });
					json(response, 200, {}); return;
				}
				// Applying a reviewed design only retires the proposal that was on screen.
				// A later proposal and the drafts of every other thread remain recoverable.
				const applying = data.action === "apply";
				const owner = applying && typeof data.thread === "string" ? threads.get(data.thread) : undefined;
				const proposal = owner?.studio.proposal;
				if (applying) {
					exactly(data, "action", "revision", "design", "thread", "sequence");
					if (!proposal || proposal.sequence !== data.sequence || proposal.revision !== data.revision) throw new GuiError(409, "studio.conflict");
				}
				const result = await studioRequest(agent, applying ? { action: "save", revision: data.revision, design: data.design } : data,
					owner ? () => threads.get(owner.id) === owner && owner.studio.proposal === proposal : undefined);
				if (owner && owner.studio.proposal?.sequence === data.sequence) {
					owner.studio.discard(data.sequence);
					for (const client of owner.clients) stream(client, { type: "studio" });
				}
				json(response, 200, data.action === "value" ? { revision: result.revision } : result);
				if (["save", "apply", "undo", "redo", "bookmark", "forget", "grant", "switch_widget", "configure"].includes(String(data.action))) studioUpdated(result.revision);
				return;
			}
			if (route === "/api/harness") {
				if (data.action === "review" || data.action === "dismiss") {
					exactly(data, "action", "thread", "sequence");
					const thread = typeof data.thread === "string" && threads.get(data.thread);
					if (!thread) throw new GuiError(409, "harness.conflict");
					const execution = thread.studio.execution;
					if (data.action === "dismiss") {
						execution.discard(data.sequence);
						for (const client of thread.clients) stream(client, { type: "studio_execution" });
						json(response, 200, {}); return;
					}
					const view = harnessView(agent);
					const suggestion = execution.current(agent, data.sequence);
					json(response, 200, { ...view, suggestion }); return;
				}
				exactly(data); json(response, 200, harnessView(agent)); return;
			}
			if (route === "/api/harness/save") {
				const reviewing = "thread" in data || "sequence" in data;
				exactly(data, "expected", "values", ...(reviewing ? ["thread", "sequence"] : []));
				const owner = reviewing && typeof data.thread === "string" ? threads.get(data.thread) : undefined;
				if (reviewing && !owner) throw new GuiError(409, "harness.conflict");
				const suggestion = owner?.studio.execution.current(agent, data.sequence);
				const result = await saveHarness(agent, data.expected, data.values,
					owner ? () => threads.get(owner.id) === owner && owner.studio.execution.suggestion === suggestion : undefined);
				if (result === "conflict") throw new GuiError(409, "harness.conflict");
				if (result === "invalid") throw new GuiError(400, "harness.invalid");
				if (result !== "saved") throw new GuiError(409, "harness.unavailable");
				if (owner && owner.studio.execution.suggestion === suggestion) {
					owner.studio.execution.discard(data.sequence);
					for (const client of owner.clients) stream(client, { type: "studio_execution" });
				}
				json(response, 200, { saved: true });
				return;
			}
			if (route === "/api/profiles") { exactly(data); json(response, 200, profiles.list()); return; }
			if (route === "/api/profiles/save") { json(response, 200, await profiles.save(data)); return; }
			if (route === "/api/profiles/remove") { json(response, 200, await profiles.remove(data)); return; }
			if (route === "/api/profiles/default") { json(response, 200, await profiles.setDefault(data)); return; }

			// Providers: no thread needed, a first one is set up before any session (gui/providers.ts).
			if (route === "/api/providers/catalog") { exactly(data); json(response, 200, { providers: logins.catalog() }); return; }
			if (route === "/api/providers/login/start") { json(response, 200, logins.start(data)); return; }
			if (route === "/api/providers/login/state") { json(response, 200, logins.state(data)); return; }
			if (route === "/api/providers/login/answer") { json(response, 200, logins.answer(data)); return; }
			if (route === "/api/providers/login/cancel") { json(response, 200, logins.cancel(data)); return; }
			if (route === "/api/providers") {
				exactly(data);
				json(response, 200, providers.list()); return;
			}
			if (route === "/api/providers/import/preview") {
				json(response, 200, await imports.preview(data)); return;
			}
			if (route === "/api/providers/import/save") {
				const imported = await imports.save(data);
				json(response, 200, { ...imported, threads: await refreshThreads() }); return;
			}
			if (route === "/api/providers/credential") {
				json(response, 200, providers.credential(data)); return;
			}
			if (route === "/api/providers/discover") {
				json(response, 200, await providers.discover(data)); return;
			}
			if (route === "/api/providers/save") {
				const saved = await providers.save(data);
				json(response, 200, { ...saved, threads: await refreshThreads() }); return;
			}
			if (route === "/api/providers/remove") {
				const removed = await providers.remove(data);
				json(response, 200, { ...removed, threads: await refreshThreads() }); return;
			}
			if (route === "/api/threads") {
				json(response, 200, { threads: [...threads.values()].map((thread) => ({ id: thread.id, name: nameOf(thread), exited: thread.child.exited, questions: thread.child.dialogs.replay().length })) }); return;
			}
			if (route === "/api/folders") {
				exactly(data);
				// Each folder is looked at without blocking, within a bound of time.
				if (await folders.look()) foldersChanged();
				json(response, 200, folderView()); return;
			}
			if (route === "/api/checkpoints") {
     const {folder,...input}=data;
     const project=folders.view().folders.find(item=>item.id===folder)?.path;
     if(!project || !options.controller?.has(project))throw new GuiError(409,"sandbox.project");
     let op;
     try{op=checkpointAction(input);}catch{throw new GuiError(400,ERRORS.badRequest);}
     if(liveIn(folder as string)){json(response,200,{status:"busy"});return;}
     const stop=new AbortController();
     const close=()=>stop.abort();
     response.once("close",close);
     try{json(response,200,await options.controller.checkpoints(project,op,stop.signal));}
     finally{response.off("close",close);}
     return;
    }
				if (route === "/api/folders/check") {
				exactly(data, "path");
				json(response, 200, await folders.check(data.path)); return;
			}
			if (route === "/api/folders/change") {
				const changed = folders.change(data);
				foldersChanged();
				json(response, 200, changed); return;
			}
			if (route === "/api/folders/forget") {
				exactly(data, "id");
				const dir = typeof data.id === "string" && data.id !== PRIVATE && folders.view().folders.some((folder) => folder.id === data.id) ? folders.sessionFolderFor(data.id).dir : undefined;
				json(response, 200, folders.forget(data, liveIn));
				// The handles of its sessions open nothing from now on.
				if (dir !== undefined) {
      const actual = [...made.values()].find(session => session.group === data.id)?.folder ?? dir;
      handles.forget(actual); made.delete(actual);
     }
				foldersChanged(); return;
			}
			if (route === "/api/folders/proposal") {
				const accepted = await folders.acceptProposal(data);
				foldersChanged();
				json(response, 200, accepted); return;
			}
			if (route === "/api/folders/migration") {
				const view = await folders.answerMigration(data);
				foldersChanged();
				json(response, 200, view); return;
			}
			if (route === "/api/sessions") {
				const query = data.query ?? "";
				const limit = data.limit ?? MAX_LISTED;
				// The page names « Sans dossier » in its own language: a search finds that group by the page's word for it.
				const privateLabel = data.privateLabel ?? "";
				if (Object.keys(data).some((name) => !["query", "folder", "limit", "privateLabel"].includes(name)) || typeof query !== "string" || query.length > MAX_QUERY || typeof privateLabel !== "string" || privateLabel.length > MAX_QUERY) throw new GuiError(400, "search.invalid");
				if (data.folder === undefined ? data.limit !== undefined : typeof data.folder !== "string" || !Number.isSafeInteger(limit) || (limit as number) < 1 || (limit as number) > MAX_LISTED) throw new GuiError(400, "search.invalid");
				const wanted = query.trim();
				let listing: Awaited<ReturnType<typeof listAcross>>;
				if (typeof data.folder === "string") {
					const sessions = groupSessions(data.folder);
					// One folder is read alone: its own bounds, none of the budget of every folder's heads.
					const shared = { ...budget(), reads: Infinity };
					const one = await sessions.list({ query: wanted, reads: wanted === "" ? limit as number : MAX_SEARCHED, pinned: new Set(folders.pinnedOf(data.folder)) }, holder, () => ending, shared);
					listing = one === undefined ? undefined : { groups: [{ folder: data.folder, ...one }], skipped: [], searched: wanted === "" ? null : { query: wanted, titles: MAX_TOTAL_SEARCHED - shared.searched, notSearched: one.unread, folderNames: false } };
				} else {
					const lower = wanted.toLowerCase();
					const view = folders.view();
					const groups = ordered().map((id) => {
						const label = id === PRIVATE ? privateLabel : view.folders.find((folder) => folder.id === id)!.label;
						const folded = id === PRIVATE ? view.private.folded : view.folders.find((folder) => folder.id === id)!.folded;
						return { sessions: groupSessions(id), heads: !folded, pinned: new Set(folders.pinnedOf(id)), label: lower !== "" && label !== "" && label.toLowerCase().includes(lower) };
					});
					listing = await listAcross(groups, wanted, holder, () => ending);
				}
				if (listing === undefined) throw new GuiError(503, STOPPING);
				json(response, 200, listing); return;
			}
			if (route === "/api/sessions/pin") {
				exactly(data, "handle", "pinned");
				const { sessions, name } = handled(data.handle);
				const before = folders.pinnedOf(sessions.group).length;
				json(response, 200, folders.pinSession(sessions.group, name.toString("utf8"), data.pinned));
				// The other pages read their listing again on a change of the folders, and see the pin there.
				if (folders.pinnedOf(sessions.group).length !== before) foldersChanged();
				return;
			}
			if (route === "/api/sessions/measure" || route === "/api/sessions/delete") {
				// A deletion says what its confirmation drew of the private folder (`kept`), which it must still be.
				if (route === "/api/sessions/measure") exactly(data, "handle");
				else {
					exactly(data, "handle", "kept");
					if (typeof data.kept !== "boolean") throw new GuiError(400, ERRORS.badRequest);
				}
				// Only a session « Sans dossier » is measured or deleted: its file in the folder of their
				// sessions, its header naming a private folder by its shape (`measurePrivate`, `deletePrivate`).
				const { sessions, name } = handled(data.handle);
				const file = join(sessions.folder, name.toString("utf8"));
				if (deleting.has(file)) throw new GuiError(409, BEING_DELETED);
				// The private folder goes with the last session that names it, and never while a thread works in it.
				if (route === "/api/sessions/measure") {
					const cwd = sessions.located(name).opened.cwd;
					json(response, 200, await folders.measurePrivate(cwd, file, { inUse: () => workedIn(cwd, file) })); return;
				}
				if (holder(file) !== undefined || forking.size > 0) throw new GuiError(409, DELETE_WHILE_OPEN);
				// The file is being deleted from here to the end: this server opens, measures and deletes
				// it no more meanwhile, and says why.
				deleting.add(file);
				try {
					// The deletion holds the session for the other servers of the user's, and for this one (a
					// thread that opens it meanwhile is refused its hold), to its end.
					const lock = await holdSession(agent, file);
					if (lock === undefined) throw new GuiError(409, HELD_BY_ANOTHER_SERVER);
					try {
						// The header is read under the hold: the folder taken is the one it names then.
						const cwd = sessions.located(name).opened.cwd;
						const removed = await folders.deletePrivate(cwd, file, { inUse: () => workedIn(cwd, file), ending: () => ending, drawn: data.kept as boolean });
						handles.forgetFile(sessions.folder, name);
						// The other pages read their listing again, and see what a failed write of the pin said.
						foldersChanged();
						json(response, 200, removed); return;
					} finally { lock.release(); }
				} finally { deleting.delete(file); }
			}
			if (route === "/api/new" || route === "/api/open") {
				// A page's language is handed only to the next child, never to an already-running one.
				const language = data.language;
				if (language !== undefined && language !== "en" && language !== "fr") throw new GuiError(400, ERRORS.badRequest);
				delete data.language;
				// A thread counts from its making until it is accepted or refused, its session's check included.
				if (threads.size + pending.size + choosing >= MAX_THREADS) throw new GuiError(429, "threads.tooMany", { max: MAX_THREADS });
				if (route === "/api/open" && forking.size > 0) throw new GuiError(409, OPEN_DURING_A_FORK);
				// Capture the complete choice before looking up the folder or waiting on a lock.
				// Reopening a transcript always uses its own stored selection.
				const { profileId, override } = data;
				if (route === "/api/open" && (profileId !== undefined || override !== undefined)) throw new GuiError(400, "profiles.invalid");
				const selectedProfile = route === "/api/new" ? profiles.draft(profileId, override) : undefined;
				delete data.profileId;
				delete data.override;
				choosing++;
				// The folder a thread works in, and the folder of its sessions: an added folder's, a
				// typed path's (added once the thread is accepted), a private folder made for it, or
				// the folder a saved session's handle leads to.

				let folder: ThreadFolder;
				let opened: Opened | undefined;
				let listedTitle: string | undefined;
				/** What a refused thread gives back: the private folder made for it. */
				let madePrivate: string | undefined;
				/** The typed path to add once the thread is accepted. */
				let adding: { path: string; confirmed: boolean } | undefined;
				try {
					if (route === "/api/open") {
						exactly(data, "handle");
						const found = handled(data.handle);
						if (deleting.has(join(found.sessions.folder, found.name.toString("utf8")))) throw new GuiError(409, BEING_DELETED);
						// The folder is looked at first: from the session's check on, nothing waits until the thread counts.
						const usable = found.sessions.group === PRIVATE ? undefined : await folders.usable(found.sessions.group);
						opened = found.sessions.toOpen(found.name, holder);
						listedTitle = found.title;
						if (usable === undefined) folder = { key: PRIVATE, path: folders.privateFolderAgain(opened.cwd), private: true, sessions: found.sessions };
						else folder = { key: usable.id, path: usable.path, private: false, sessions: found.sessions };
					} else if (data.private !== undefined) {
						exactly(data, "private");
						if (data.private !== true) throw new GuiError(400, ERRORS.badRequest);
						if (options.controller) throw new GuiError(409, "sandbox.project");
						madePrivate = folders.privateFolder();
						folder = { key: PRIVATE, path: madePrivate, private: true, sessions: privateSessions() };
					} else if (data.folder !== undefined) {
						exactly(data, "folder");
						const usable = await folders.usable(data.folder);
						folder = { key: usable.id, path: usable.path, private: false, sessions: groupSessions(usable.id) };
					} else {
						if (Object.keys(data).some((name) => name !== "path" && name !== "confirmed") || !Object.hasOwn(data, "path") || (data.confirmed !== undefined && typeof data.confirmed !== "boolean")) throw new GuiError(400, ERRORS.badRequest);
						const checked = await folders.check(data.path);
						if (checked.confirm !== null && data.confirmed !== true) throw GuiError.saying(428, checked.confirm);
						if (checked.known !== null) {
							const usable = await folders.usable(checked.known);
							folder = { key: usable.id, path: usable.path, private: false, sessions: groupSessions(usable.id) };
						} else {
							const group = folders.sessionsOfPath(checked.path);
							folder = { key: undefined, path: checked.path, private: false, sessions: sessionsOf(group.dir, undefined, group.accepts, checked.path) };
							adding = { path: checked.path, confirmed: data.confirmed === true };
						}
					}
				} finally { choosing--; }
				// A saved session opens by the handle the server gave it, in one live thread at a time; a new
				// thread's session is a new file of its folder of sessions, which the thread holds from the start.
				const file = opened?.file ?? folder.sessions.newFile();
				const thread = { studio: new StudioSession(), id: randomUUID(), number: ++count, address: newAddress(), name: tr("console.thread", { count }), folder, file, events: [], bytes: 0, truncated: false, state: new ThreadState(), preview: new AssistantPreview(), clients: new Set<ServerResponse>(), sends: new Map(), unseen: false, endedAt: null, exitSeen: false, lastActivity: Date.now(), listedTitle } as unknown as Thread;
				pending.add(thread);
				const refused = (): void => { if (madePrivate !== undefined) folders.dropPrivateFolder(madePrivate); };
				// The file is the thread's for the other servers of the user's too, before a child may write it.
				thread.lock = await holdSession(agent, file, options.controller?.paths(folder.path)).then((lock) => {
					if (lock === undefined) throw new GuiError(409, HELD_BY_ANOTHER_SERVER);
					if (ending) { lock.release(); throw new GuiError(503, STOPPING); }
					return lock;
				}).catch((error: unknown) => { pending.delete(thread); refused(); throw error; });
				// Each child works in its thread's folder and is told it: a session of another folder runs
				// nothing there (the permission extension). Its agent directory is the server's, by its path.
				const childEnv: NodeJS.ProcessEnv = { ...env, [ENV_GUI_PROJECT]: folder.path, PI_CODING_AGENT_DIR: agent };
				if (selectedProfile && !options.controller) childEnv[ENV_GUI_NEW_SESSION] = "1";
				else delete childEnv[ENV_GUI_NEW_SESSION];
				if (language !== undefined) childEnv.SEPIA_LANGUAGE = language;
				// A child's error output is the server's own: its console, under the name of the thread.
    let preparedLaunch:ReturnType<Launch>|undefined;
    try {
     if(options.controller)preparedLaunch=await options.controller.open(folder.path,["--mode","rpc","--no-mcp"],folder.sessions.argsFor(file),language??processLanguage(env),selectedProfile);
     if(ending)throw new GuiError(503,STOPPING);
     let used=false;
     thread.child = new ThreadChild({
				exchange: request => exchange(thread, request),
				studio: request => {
					const previous = thread.studio.proposal;
					const before = thread.studio.execution.suggestion;
					const result = thread.studio.exchange(agent, request, () => {
						for (const client of thread.clients) stream(client, { type: "studio_test", trial: thread.studio.trial });
						noticed(thread);
					});
					if (before !== thread.studio.execution.suggestion) {
						for (const client of thread.clients) stream(client, { type: "studio_execution", suggestion: thread.studio.execution.suggestion });
					}
					if (previous !== thread.studio.proposal) {
						for (const client of thread.clients) stream(client, { type: "studio", proposal: thread.studio.proposal });
					}
					return result;
				},
				launch: preparedLaunch ? ()=>{if(used)throw new GuiError(409,"sandbox.operation");used=true;return preparedLaunch!;} : options.launch ?? checkoutLaunch, cwd: folder.path, env: childEnv, commandMs: options.commandMs, session: folder.sessions.argsFor(file), file, agents: () => thread.state.agentsAtWork(), running: () => thread.state.runs(), compacting: () => thread.state.compacts(), log: (line) => console.error(`[${thread.name}] ${line}`), emit(record) {
     if(options.controller&&record.type==="extension_ui_request"&&record.method==="setStatus"&&record.statusKey===GRANTS_STATUS)return;
					if (record.type === "child_exit" || (record.type === "extension_ui_request" && record.method === "setStatus" && record.statusKey === PROFILE_STATUS)) {
						links.forget(thread.id);
					}
					thread.state.take(record);
					if (record.type === "child_exit" || record.type === "agent_settled") thread.studio.cancelTrial();
					// A child that ended writes its session no more: another thread, of this server or another, may open it.
					if (record.type === "child_exit") {
						thread.lock?.release();
						// A page that shows the thread sees it end.
						thread.exitSeen = thread.clients.size > 0;
					}
					// A run that ends while no page shows the thread is one nobody has seen end.
					if (record.type === "agent_settled" && thread.clients.size === 0) { thread.unseen = true; thread.endedAt = Date.now(); }
					// The first message of the user's titles a session that has no name.
					if (record.type === "message_end" && thread.firstMessage === undefined && object(record.message) && record.message.role === "user") thread.firstMessage = textOf(record.message.content) || undefined;
					if (ACTIVE.has(String(record.type))) active(thread);
					noticed(thread);
					// A run that settled or a compaction that ended changed the context, the tokens, the cost.
					if (record.type === "agent_settled" || record.type === "compaction_end") refresh(thread, () => noticed(thread));
					// A record passed over that the page would not have kept is said on the console alone.
					const passedOver = record.type === "record_skipped";
					if (record.type === "message_start") {
						clearPreview(thread);
						if (ending) return;
						thread.preview.start(record.message);
						for (const client of thread.clients) stream(client, thread.preview.snapshot() ?? { type: "assistant_preview", blocks: [] });
						return;
					}
					if (passedOver && record.recordType === "message_start") {
						clearPreview(thread);
						if (!ending) {
							thread.preview.start({ role: "assistant" });
							publishPreview(thread);
						}
						return;
					}
					if (record.type === "message_update" || (passedOver && record.recordType === "message_update")) {
						if (!ending && (passedOver ? thread.preview.miss() : thread.preview.update(record.assistantMessageEvent))) publishPreview(thread);
						return;
					}
					if (passedOver && !KEPT.has(String(record.recordType))) return;
					if (!FORWARDED.has(String(record.type))) return;
					if (record.type === "message_end" || record.type === "child_exit" || record.type === "agent_settled" || (passedOver && record.recordType === "message_end")) clearPreview(thread);
					if (passedOver || (KEPT.has(String(record.type)) && !HELD.has(String(record.method)))) {
						const bytes = Buffer.byteLength(JSON.stringify(record));
						thread.events.push({ record, bytes }); thread.bytes += bytes;
						if (thread.forkKept !== undefined && thread.forkKept.length < MAX_FORK_KEPT) thread.forkKept.push(record);
						while (thread.bytes > 8_000_000 || thread.events.length > 1000) { thread.bytes -= thread.events.shift()!.bytes; thread.truncated = true; }
					}
					for (const client of thread.clients) stream(client, record);
				} }); } catch (error) { preparedLaunch?.models?.revoke();pending.delete(thread); thread.lock.release(); refused();const detail=sessionDiagnostic(error);if(detail)throw new GuiError(detail.status,detail.code);throw error; }
				try {
					await thread.child.trust(options.controller ? "/opt/sepia/pkg" : options.packageRoot ?? PACKAGE_ROOT);
     if(options.controller)options.controller.live(thread.folder.path,thread.file).consent(thread.child.consent);
					if (!options.controller && selectedProfile && (selectedProfile.profile || Object.keys(selectedProfile.overrides).length > 0)) {
						await thread.child.applyProfile(() => selectedProfile);
						const state = thread.state.profile();
						if (!state?.ready || state.problem || state.pending || !isDeepStrictEqual(state.selection, selectedProfile)) throw new GuiError(409, "profiles.unavailable");
					}
					// A server that stopped meanwhile stopped the child: what asks it its session fails, and is answered as the stop.
					if (opened !== undefined) await heldSession(thread, opened);
					if (ending) throw new GuiError(503, STOPPING);
					// A typed path becomes a group once its first thread is accepted, once whatever adds it at the same time.
					if (adding !== undefined) {
						// By the real path that was checked and that the child works in, never resolved again.
					const added = await folders.addReal(adding.path, { confirmed: adding.confirmed });
						folder.key = added.id;
						folder.sessions = sessionsOf(folder.sessions.folder, added.id, folder.sessions.accepts, folder.path);
						foldersChanged();
					}
				} catch (error) {
					// Whatever refuses the thread ends its child, which writes its session no more, and lets the file go.
					await thread.child.stop();
					thread.lock.release();
					refused();
					throw error;
				} finally { pending.delete(thread); }
				threads.set(thread.id, thread);
				if (folder.key !== undefined) folders.used(folder.key);
				noticed(thread);
				json(response, 201, { id: thread.id, name: nameOf(thread), permissionCommand: thread.child.permissionCommand, folder: folder.key ?? PRIVATE, session: sessionOf(thread) }); return;
			}
			// A page's one stream carries every thread: a stream for each thread would take the
			// browser's six connections to the server, and its requests would wait behind them.
			if (route === "/api/attention") {
				if (attention.size >= MAX_PAGES) throw new GuiError(429, "pages.tooMany");
				response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8" });
				attention.add(response);
				stream(response, { type: "snapshot", threads: [...threads.values()].map(attentionWithLinks), folders: folderView(), atWork: atWorkOf(threads.values(), pending) });
				lookAtFolders();
				const heartbeat = setInterval(() => stream(response, { type: "heartbeat" }), 15_000);
				response.on("close", () => { clearInterval(heartbeat); attention.delete(response); });
				return;
			}
			const thread = typeof data.thread === "string" ? threads.get(data.thread) : undefined;
			if (!thread) throw new GuiError(404, "thread.notFound");

   if (route === "/api/budget") {
    if (!options.controller || forking.has(thread) || fileOf(thread) !== thread.file || thread.child.exited)
     throw new GuiError(409, "budget.refused");
    const { thread: ignored, ...input } = data;
    let change;
    try { change = Object.keys(input).length ? budgetChange(input) : undefined; }
    catch { throw new GuiError(400, "budget.refused"); }
    try {
     const live = options.controller.live(thread.folder.path, thread.file);
     json(response, 200, live.budget(change));
    } catch (error) {
     if (error instanceof Error && error.message === "SEPIA_BUDGET_UNCONFIRMED") throw new GuiError(503, "budget.unconfirmed");
     throw new GuiError(409, error instanceof Error && error.message === "SEPIA_BUDGET_STALE" ? "budget.stale" : "budget.refused");
    }
    return;
   }
   if(route === "/api/tasks"||route === "/api/tasks/action"){
    if(!options.controller)throw new GuiError(409,"task.unavailable");
    if(forking.has(thread)||fileOf(thread)!==thread.file)throw new GuiError(409,"task.reopen");
    const tasks=options.controller.tasks(thread.folder.path,thread.file);
    if(route === "/api/tasks"){exactly(data,"thread");json(response,200,{version:1,attempts:tasks.list()});return;}
    if(data.action==="review"||data.action==="apply"||data.action==="undo"){
     const {thread:ignored,...request}=data;
     let action;
     try{action=reviewAction(request);}catch{throw new GuiError(400,"task.unavailable");}
     try{json(response,200,await tasks.review(action));}
     catch{throw new GuiError(409,"task.unavailable");}
     return;
    }
    if(data.action==="launch"){
     exactly(data,"thread","action","task");if(typeof data.task!=="string"||!taskSelection(data.task))throw new GuiError(400,"task.unavailable");
     if(forking.has(thread))throw new GuiError(409,"task.unavailable");
     const job=await thread.child.taskWorkspace(data.task,tasks);
     void job.finished.then(()=>refresh(thread,()=>noticed(thread)),()=>{noticed(thread);});json(response,202,{accepted:true});return;
    }
    if(!["inspect","stop","release","delete-archive"].includes(String(data.action)))throw new GuiError(400,"task.unavailable");
    if(data.action==="inspect"||data.action==="stop")exactly(data,"thread","action","id");
    else{exactly(data,"thread","action","id","revision","confirm");if(data.confirm!==true||typeof data.revision!=="string"||!(/^[a-f0-9]{64}$/).test(data.revision))throw new GuiError(400,"task.unavailable");}
    const record=tasks.list().find(r=>r.native===data.id);if(!record)throw new GuiError(404,"task.unavailable");
    const binding={run:record.run,task:record.task,claim:record.claim,actor:record.actor};
    json(response,200,await tasks.manage(binding,data.action as "inspect"|"stop"|"release"|"delete-archive",data.revision as string|undefined));return;
   }

			if (route === "/api/session-links") {
				if (options.controller) throw new GuiError(409, "sandbox.operation");
				const current = endpoint(thread);
				if (!current) throw new GuiError(409, "links.unavailable");
				json(response, 200, links.view(current, endpoints(), data));
				return;
			}
			if (route === "/api/grants/list" || route === "/api/grants/change") {
				if (route === "/api/grants/list") exactly(data, "thread");
				else {
					exactly(data, "thread", "id", "active", "revision");
					if (typeof data.id !== "string" || !/^[a-f0-9-]{36}$/.test(data.id) || typeof data.active !== "boolean" || !Number.isSafeInteger(data.revision) || Number(data.revision) < 0) throw new GuiError(400, "grants.invalid");
				}
    if(options.controller){
     try{const view=await options.controller.grants(thread.folder.path,thread.file,route === "/api/grants/change" ? {id:data.id as string,active:data.active as boolean,revision:Number(data.revision)}:undefined);
      thread.state.take({type:"extension_ui_request",method:"setStatus",statusKey:GRANTS_STATUS,statusText:JSON.stringify(view)});
      noticed(thread);json(response,200,view);return;
     }catch(error){if(error instanceof GrantError)throw new GuiError(409,error.code==="conflict"?"grants.conflict":error.code==="invalid"?"grants.invalid":"grants.unavailable");throw error;}
    }
				await thread.child.manageGrants(route === "/api/grants/change" ? { id: data.id as string, active: data.active as boolean, revision: Number(data.revision) } : undefined);
				const view = thread.state.grants(); if (!view) throw new GuiError(409, "grants.unavailable");
				json(response, 200, view); return;
			}
			if (route === "/api/profile") {
				if (Object.keys(data).some((key) => !["thread", "profileId", "override"].includes(key)) || (Object.hasOwn(data, "profileId") === Object.hasOwn(data, "override"))) throw new GuiError(400, "profiles.invalid");
				const selection = Object.hasOwn(data, "profileId") ? profiles.selection(data.profileId) : undefined;
				const chosen = () => {
					if (selection) return selection;
					const state = thread.state.profile();
					if (!state) throw new GuiError(409, "profiles.unavailable");
					return profiles.override(data.override, state.pending ?? state.selection);
				};
    if(options.controller){
     const live=options.controller.live(thread.folder.path,thread.file);
     try{await thread.child.strictProfile(apply=>live.change(selection ?? profiles.override(data.override, live.selection),apply));}
     catch(error){if(live.closed)await thread.child.stop();if(!(error instanceof GuiError))throw new GuiError(409,"profiles.unavailable");throw error;}
    }else await thread.child.applyProfile(chosen);
				refresh(thread, () => noticed(thread));
				json(response, 200, { profile: thread.state.profile() ?? null }); return;
			}

			if (route === "/api/events") {
				if (data.language !== undefined && data.language !== "en" && data.language !== "fr") throw new GuiError(400, ERRORS.badRequest);
				const language = data.language ?? processLanguage(env);
				if (thread.clients.size >= MAX_PAGES) throw new GuiError(429, "thread.tooManyPages");
				response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8" });
				pageLanguages.set(response, language);
				thread.clients.add(response);
				// A page that opens the thread shows it: a run that ended unseen is seen now, and so is the end of its child.
				thread.unseen = false;
				if (thread.child.exited) thread.exitSeen = true;
				noticed(thread);
				stream(response, snapshotOf(thread, folderOf(thread), language));
				refresh(thread, () => noticed(thread));
				const heartbeat = setInterval(() => stream(response, { type: "heartbeat" }), 15_000);
				response.on("close", () => { clearInterval(heartbeat); thread.clients.delete(response); });
				return;
			}
			if (route === "/api/command") {
				// A send the page names is answered once: named again, it gets the answer of the first,
				// awaited while that one is under way, and is never written to pi a second time.
				const named = data.send;
				if (named !== undefined && (typeof named !== "string" || !SEND_ID.test(named))) throw new GuiError(400, ERRORS.badRequest);
				const before = named === undefined ? undefined : thread.sends.get(named);
				const answer = before ?? commanded(thread, data.command);
				if (named !== undefined && before === undefined) {
					thread.sends.set(named, answer);
					while (thread.sends.size > MAX_SENDS) thread.sends.delete(thread.sends.keys().next().value!);
					void answer.then((done) => { if (done.again && thread.sends.get(named) === answer) thread.sends.delete(named); });
				}
				const { status, body } = await answer;
				json(response, status, body); return;
			}
			if (route === "/api/answer") { thread.child.dialogs.answer(data.response); active(thread); noticed(thread); json(response, 200, {}); return; }
			if (route === "/api/end") {
				await thread.child.stop();
				// A deferred folder write changes the directory witnessing the user
				// policy. Finish it before the operator can review this checkpoint.
				if (options.controller) {
					try { folders.flush(); } catch {
						console.error(tr("said.notice.activityNotWritten", { detail: "GUI_ACTIVITY_WRITE" }));
					}
				}
				for (const client of thread.clients) client.end();
				threads.delete(thread.id);
				toAttention({ type: "gone", id: thread.id });
				json(response, 200, {}); return;
			}
			throw new GuiError(404, "address.notFound");
		} catch (error) {
			if (response.headersSent || response.destroyed) { response.destroy(); return; }
			// What fails while the server stops fails because it stops: the children it waited for are the ones it ended.
			// A command or a thread refused here went nowhere: nothing of it was written to a pi.
			const stage = route === "/api/command" || route === "/api/new" ? "refused" : undefined;
			if (ending && answered !== undefined) { refuse(response, new GuiError(503, STOPPING), stage); return; }
			refuse(response, error instanceof GuiError ? error : new GuiError(500, "server.error"), stage);
		} finally { answered?.(); }
	});
	server.requestTimeout = 30_000;
	server.headersTimeout = 10_000;
	try {
		await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.port ?? 0, "127.0.0.1", () => { server.removeListener("error", reject); resolve(); }); });
	} catch (error) { hold?.release(); throw error; }
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("No TCP address");
	origin = `http://127.0.0.1:${address.port}`;
	let closing: Promise<void> | undefined;
	return {
		origin, key,
		/** Native close confirmation uses the same accounting as the attention stream. */
		get atWork(): number { return atWorkOf(threads.values(), pending); },
		/** The one-time address that opens a page now. */
		get url(): string { return `${origin}/#${code}`; },
		/** The folders the server serves (`/api/folders`). */
		folders,
		/** How many keys typed for a provider the server holds now: none once it stopped. */
		get heldKeys(): number { return providers.credentials.size; },
		/** A folder a program of the user's account proposes (the launcher's line): kept until the page's click, and sent to the pages. */
		async propose(typed: string) {
			const before = new Set(folders.view().proposals.map((proposal) => proposal.id));
			const proposal = await folders.propose(typed);
			// A proposal made anew changes what the pages draw; a folder proposed again, added or the starting folder, nothing.
			if (proposal !== undefined && !before.has(proposal.id)) foldersChanged();
			return proposal;
		},
		close(): Promise<void> {
			if (closing) return closing;
			ending = true;
			closing = (async () => {
				// The keys held for a moment go first.
				providers.close();
				logins.close();
				imports.close();
				// The threads not yet accepted are stopped too: one may wait on pi's word on its session.
				await Promise.all([...threads.values(), ...pending].map((thread) => thread.child?.stop()));
				// Each request that acts on a thread answers before the connections are cut: once the
				// children are stopped, nothing it waits for is left.
				if (acting.size > 0) await Promise.all(acting);
				for (const thread of threads.values()) {
					clearPreview(thread);
					for (const client of thread.clients) client.end();
				}
				for (const page of attention) page.end();
				for (const timer of activityLater.values()) clearTimeout(timer);
				threads.clear();
				try { folders.flush(); } catch (error) { console.error(tr("console.foldersAtExit", { detail: error instanceof Error ? error.message : String(error) })); }
				const stopped = new Promise<void>((resolve) => server.close(() => resolve()));
				server.closeAllConnections(); await stopped;
				hold?.release();
			})();
			return closing;
		},
	};
}

// node runs the file a link leads to, and keeps the link in the script it hands this one: the
// script is this server when it reaches this very file (a data root reached through a link).
if (process.argv[1] !== undefined && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	let stopReading: (() => void) | undefined;
	try {
		sandboxAdmission(process.env);
		const { launched, ...configuration } = launchOptions(process.argv.slice(2), PACKAGE_ROOT, checkoutLaunch);
		process.exitCode = await untilShutdown(async () => {
			const gui = await startGui({ ...configuration, announce: (url) => console.log(tr("console.addressUsed", { url })) });
			console.log(tr("console.address", { url: gui.url }));
			// Started by the launcher or the desktop, the server reads the folders of later starts on
			// its input: each a proposal the page shows, added at the user's click alone.
			if (launched) stopReading = readLauncherLines(process.stdin, (path) => gui.propose(path), (text) => console.error(text));
			return gui;
		});
	} catch (error) { console.error(tr("console.startFailed", { detail: error instanceof Error ? error.message : "" })); process.exitCode = 1; } finally { stopReading?.(); }
}
