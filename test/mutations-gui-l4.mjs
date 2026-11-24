/** Guards of GUI lot L4, each paired with the test that observes its removal: this file is the lot's own, so lots written apart do not meet in one list. */
const sessions = "gui/sessions.ts";
const server = "gui/server.ts";
const unit = ["test/gui-sessions.test.ts"];
const page = ["test/gui-page.test.ts"];
const e2e = ["test/e2e/gui.e2e.ts"];
const FORGED = "lists no link, no FIFO, no folder, no name that is no text, no file of another project or that is no session, and reads a file of 2 GB no further than its head and its tail";
const BOUNDS = "lists MAX_LISTED sessions at most, the others counted as not read, and searches the titles of MAX_SEARCHED files at most whatever their case, the others counted, at several counts";
const HANDLES = "is the file the server gave that handle, with the id its header gives; a handle of another server, of no file, or a name or an id opens nothing";
const REFUSED = "is refused while a live thread holds it, past MAX_SESSION_BYTES, when it is no session, and when its header names another folder than the project by the time it opens";
const BRANCH = "is the messages of the branch the file ends on, as pi's records, a custom message pi displays as its own, no image's data, and nothing of the other entries, the system prompt included";
const HISTORY = "shows the last MAX_HISTORY messages and counts the others, at several counts, and says when the branch goes on before what it reads";
const STARTS = "starts each thread's child with the server's folder of sessions and a file of it, whatever the environment says: a new thread a new file, a saved session the file its handle names, with its history";
const ONE = "opens a session in one live thread at a time: two pages that open it at once, a page that opens it while its thread lives, a new thread's file; the list says which thread holds each, and once it ends it opens again";
const LIES = "stops a child that says it holds another session than the one opened, or says nothing of it, and refuses its thread";
const FORK = "refuses a fork during a run, while a question waits and while a background agent may be at work; after one, the thread holds the new file, its pages draw the fork's history anew, and the session before stays listed";
const AGENTS = "names the agents an agent call left at work in the background until a stop_agent call that names each ends without an error, the list of the agents says it ended, a fork or the child's end, and never fewer past MAX_BACKGROUND";
const COMMANDS = "refuses each field of the commands of a saved session that is not as pi takes it, and gives a page of pi's answers to them what it draws, bounded";
const LISTED = "lists them once the page has its key, opens one in a thread of its own by its handle alone, selects the thread that holds one, and says what the server did not read";
const FORKED_PAGE = "starts the selected thread's session again from one of the user's messages, the last first, the message's text back in the composer, and says why pi refused";
const FOLDER = "is the agent directory's sepia/gui-sessions/<digest of the project's real path>, whatever path leads to the project, for the agent directory pi reads in the child's environment";
const MADE = "is made by the server, each folder of the way with mode 0700, and a link or a file in the place of one refuses the server's start, as a link in its place refuses a listing";
const TITLES = "lists the sessions of the project the most recently changed first, each by the name it was last given or its first message of the user's, on one line and cut";
const STOPS = "gives up between two files once the server stops, which it hears between them";
const CLOCK = "reads files for LISTING_MS at most, the others counted as not read";
const ENTRIES = "looks at MAX_ENTRIES entries of the folder at most, the others counted as not looked at, at several counts";
const SAME_TIME = "lists files changed at the same time in the order of their names, whatever order they were made in and the folder gives";
const NAMES = "finds the name given last however far from both ends of the file, within NAME_BYTES of its end, and counts the files whose name may lie where it read nothing";
const OPEN_LEASED = "waits for no lease another process holds on its file: it is refused at once, and said held";
const PIS = "is the branch pi resumes, as pi reads the file, on generated files: entries of any type and any id, a leaf whose id names none, parents of any type, lines that are no entry";
const HIDDEN_TURN = "shows a turn pi resumes behind an entry whose id is no text, as pi does, and the summary of an abandoned branch, which the model reads";
const COMPACTION = "draws the line of the last compaction where pi draws it, with its summary, above what pi keeps, and keeps it at the top when older messages are left out";
const NESTED = "says a message nested deeper than MAX_NESTING levels, which no record of the server could hold, and shows the others";
const HISTORY_LEASED = "waits for no lease another process holds on its file: nothing is read, and the branch said to go on";
const SWAPPED = "stops a resumed thread whose session file pi read is no longer the one the server looked at: its header rewritten for another folder, or another file put in its place";
const SERVERS = "opens a session in one live thread of all the servers of the user's: another server's thread holds it until its child ends, and the file of a new thread too";
const COUNTED = "counts a thread from its making until it is accepted, the check of its session included, and stops it when the server stops meanwhile";
const DEEP = "shows a resumed history whose message nests 100 000 levels deep, that message said, and leaves no child behind";
const ELSEWHERE = "stops a thread whose fork runs the new session in another folder than the project: the new file's header, or the header of the session before, which pi read again to fork it, names that folder";
const REFUSED_FORK = "leaves a thread as it was after a fork pi refused, and stops one whose pi says nothing of its session after a fork";
const SLOW_FORK = "opens no session while a thread forks, whose file pi writes before it answers past the limit of a request, nor forks it again meanwhile, and the thread then holds it";
const FOLLOWED = "follows a fork pi carried out whatever it answered, and keeps what the new session said as it started after its history";
const COMPACTING = "refuses a fork while pi compacts the conversation, and while pi says it streams though no run was seen to start";
const RESET = "resets what the thread held of the session before a fork: its running calls, the answer being written, and the mark of records let go";
const RENAMED = "tells the thread's pages the name pi says the session has once it is renamed";
const LEFT = "stops a thread whose fork leaves the server's folder, or is no session file of it";
const GUI_PROJECT = "runs nothing in a session that works in another folder than the project its server started it for, and says why";
const GUI_PROJECT_TAKEN = "checks calls as usual in the project its server named, and leaves the name to none of the commands and agents it starts";
const ORDERED = "draws a listing no more once a newer one was asked for, whatever order the answers come in";
const FORK_GUARDS = "leaves a fork's choice and its text to the thread it was asked for when another is selected meanwhile, and says a fork pi did not carry out";
const SUMMARIES = "draws the summaries a resumed history holds, as text, with what the model reads of them, and a message too nested to be shown";
const startup = ["test/startup.test.ts"];
const FORK_E2E = "forks in place from a user's message, in the server's folder whatever the project's settings say: refused while a relayed question waits, then the thread holds a new file that holds the conversation up to that message, its text back, and the session before stays listed";

export const mutations = [
	// The folder of sessions and its listing.
	{ name: "L4 a listing takes a file of any name for a session", file: sessions, find: "entry.spelled && entry.text.endsWith(\".jsonl\")", replace: "entry.spelled", expect: FORGED, tests: unit },
	{ name: "L4 a listing takes a first entry of any type for a session's header", file: sessions, find: "if (!object(entry) || entry.type !== \"session\" || ", replace: "if (!object(entry) || ", expect: FORGED, tests: unit },
	{ name: "L4 a listing takes another project's session for one of this project", file: sessions, find: "if (header === undefined || header.cwd !== this.project) return undefined;", replace: "if (header === undefined) return undefined;", expect: FORGED, tests: unit },
	{ name: "L4 a listing reads past the files it is bounded to", file: sessions, find: "if (index >= reads || ", replace: "if (", expect: BOUNDS, tests: unit },
	{ name: "L4 a listing keeps more sessions than it is bounded to", file: sessions, find: "sessions.length >= MAX_LISTED || ", replace: "", expect: BOUNDS, tests: unit },
	{ name: "L4 a listing goes on once the server stops", file: sessions, find: "if (ending()) return undefined;", replace: "", expect: STOPS, tests: unit },
	{ name: "L4 a listing waits for a lease another process holds", file: sessions, find: "return withNoLeaseWait(() => {", replace: "return ((run) => run())(() => {", expect: "waits for no lease another process holds on a session: that file is left out, and the listing goes on", tests: unit },
	{ name: "L4 a listing says no thread holds a session", file: sessions, find: "\t\t\tconst thread = holder(candidate.file);\n\t\t\tsessions.push(", replace: "\t\t\tconst thread = undefined;\n\t\t\tsessions.push(", expect: ONE, tests: unit },
	// A session opened by its handle.
	{ name: "L4 any handle opens the first session of the folder", file: sessions, find: "[...this.handles].find(([given]) => sameSecret(handle, given))", replace: "[...this.handles].find(() => true)", expect: HANDLES, tests: unit },
	{ name: "L4 a handle of any shape is looked for", file: sessions, find: "if (typeof handle !== \"string\" || !HANDLE.test(handle)) throw", replace: "if (typeof handle !== \"string\") throw", expect: HANDLES, tests: unit },
	{ name: "L4 a session opens in a second live thread", file: sessions, find: "if (thread !== undefined) throw new GuiError(409,", replace: "if (false) throw new GuiError(409,", expect: REFUSED, tests: unit },
	{ name: "L4 a session past its bound opens", file: sessions, find: "if (stats.size > MAX_SESSION_BYTES) throw", replace: "if (false) throw", expect: REFUSED, tests: unit },
	{ name: "L4 a session of another project's folder opens", file: sessions, find: "if (header.cwd !== this.project) throw new GuiError(409,", replace: "if (false) throw new GuiError(409,", expect: REFUSED, tests: unit },
	// The history of a resumed session.
	{ name: "L4 the history follows a link", file: sessions, find: "readRegularBytes(file, HISTORY_BYTES, { follow: false, tail: true })", replace: "readRegularBytes(file, HISTORY_BYTES, { follow: true, tail: true })", expect: HISTORY, tests: unit },
	{ name: "L4 the history shows the system prompt", file: sessions, find: "HISTORY_ROLES.has(entry.message.role)", replace: "typeof entry.message.role === \"string\"", expect: BRANCH, tests: unit },
	{ name: "L4 the history shows a custom message pi hides", file: sessions, find: "entry.type === \"custom_message\" && entry.display === true &&", replace: "entry.type === \"custom_message\" &&", expect: BRANCH, tests: unit },
	{ name: "L4 the history keeps the data of an image", file: sessions, find: "records: shown.map((record) => withoutImageData(record)),", replace: "records: shown,", expect: BRANCH, tests: unit },
	{ name: "L4 the history shows every message read", file: sessions, find: "const shown = items.slice(-MAX_HISTORY);", replace: "const shown = items;", expect: HISTORY, tests: unit },
	{ name: "L4 the history does not say that the branch goes on before what was read", file: sessions, find: "const earlier = looped || (!rooted && cutBefore);", replace: "const earlier = looped;", expect: HISTORY, tests: unit },
	{ name: "L4 the history does not say that a branch loops", file: sessions, find: "if (seen.has(at)) { looped = true; break; }", replace: "if (seen.has(at)) { break; }", expect: HISTORY, tests: unit },
	// The one reader of a file.
	{ name: "L4 the reader reads the head of a file asked for its tail", file: "extensions/shared/regular-file.ts", find: "\t\tif (tail) return lastBytes(opened, stats.size, limit);\n", replace: "", expect: "reads the last bytes of a regular file and says where they start, at several sizes, looking at what stands there as for the whole: a link not followed, a pipe not opened", tests: ["test/named-code.test.ts"] },
	{ name: "L4 the reader's tail starts at the start of the file", file: "extensions/shared/regular-file.ts", find: "const from = Math.max(0, size - limit);", replace: "const from = 0;", expect: "reads the last bytes of a regular file and says where they start, at several sizes, looking at what stands there as for the whole: a link not followed, a pipe not opened", tests: ["test/named-code.test.ts"] },
	{ name: "L4 a scope that waits for no lease waits for one", file: "extensions/shared/regular-file.ts", find: "\tleaseWaitsLeft = 0;\n", replace: "\tleaseWaitsLeft = 1;\n", expect: "waits for no lease inside a scope that waits for none, nor inside a scope that waits for one opened within it: the file is held at once", tests: ["test/named-code.test.ts"] },
	// The commands of a saved session.
	{ name: "L4 a session's name of any length is sent", file: "gui/protocol.ts", find: " || value.name.length > MAX_SESSION_NAME) throw", replace: ") throw", expect: COMMANDS, tests: ["test/gui-protocol.test.ts"] },
	{ name: "L4 a session's name of blanks is sent", file: "gui/protocol.ts", find: "typeof value.name !== \"string\" || !value.name.trim() ||", replace: "typeof value.name !== \"string\" ||", expect: COMMANDS, tests: ["test/gui-protocol.test.ts"] },
	{ name: "L4 a fork from an entry id of any length is sent", file: "gui/protocol.ts", find: " || value.entryId.length > MAX_ENTRY_ID) throw", replace: ") throw", expect: COMMANDS, tests: ["test/gui-protocol.test.ts"] },
	{ name: "L4 a fork takes another field of pi's", file: "gui/protocol.ts", find: "\tfork: [\"type\", \"entryId\"],\n", replace: "\tfork: [\"type\", \"entryId\", \"position\"],\n", expect: COMMANDS, tests: ["test/gui-protocol.test.ts"] },
	{ name: "L4 a page is given every message a fork may start from", file: "gui/protocol.ts", find: "const messages = listed.slice(-MAX_FORK_MESSAGES).flatMap(", replace: "const messages = listed.flatMap(", expect: COMMANDS, tests: ["test/gui-protocol.test.ts"] },
	{ name: "L4 a page is given a fork's text whole", file: "gui/protocol.ts", find: "given.text.slice(0, MAX_FORK_TEXT)", replace: "given.text", expect: COMMANDS, tests: ["test/gui-protocol.test.ts"] },
	// The child of a thread and its fork.
	{ name: "L4 a child is not given its session", file: "gui/child.ts", find: "options.launch([...THREAD_ARGS, ...(options.session ?? [])])", replace: "options.launch(THREAD_ARGS)", expect: STARTS, tests: unit },
	{ name: "L4 a fork is sent during a run", file: "gui/child.ts", find: "if (command.type === \"fork\" && this.running()) throw", replace: "if (false) throw", expect: FORK, tests: unit },
	{ name: "L4 a fork is sent while a question waits", file: "gui/child.ts", find: "if (command.type === \"fork\" && this.dialogs.replay().length > 0) throw", replace: "if (false) throw", expect: FORK, tests: unit },
	{ name: "L4 a fork is sent while a background agent may be at work", file: "gui/child.ts", find: "if (command.type === \"fork\" && this.agents().length > 0) throw", replace: "if (false) throw", expect: FORK, tests: unit },
	{ name: "L4 a foreground agent or one that ended counts as at work", file: "gui/thread-state.ts", find: "if (object(run) && run.background === true && run.status === \"running\") this.atWork(run.name);", replace: "if (object(run)) this.atWork(run.name);", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 an agent a stop_agent call names stays at work", file: "gui/thread-state.ts", find: "\t\t\tif (record.isError !== true) this.background.delete(stopped);\n", replace: "", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 the agents at work have no bound", file: "gui/thread-state.ts", find: " && this.background.size >= MAX_BACKGROUND)) this.moreAgents = true;", replace: " && false)) this.moreAgents = true;", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 a fork leaves the agents at work", file: "gui/thread-state.ts", find: "\tforked(): void {\n\t\tthis.background.clear();\n", replace: "\tforked(): void {\n", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 the child's end leaves the agents at work", file: "gui/thread-state.ts", find: "\t\t\tcase \"child_exit\":\n\t\t\t\tthis.background.clear();\n", replace: "\t\t\tcase \"child_exit\":\n", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	// The server's threads and their sessions.
	{ name: "L4 a child is not given the server's folder of sessions", file: sessions, find: "return [\"--session-dir\", this.folder, \"--session\", file];", replace: "return [\"--session\", file];", expect: FORK_E2E, tests: e2e },
	{ name: "L4 a new thread holds no file", file: server, find: "session: sessions.argsFor(file), file, ", replace: "session: sessions.argsFor(file), ", expect: ONE, tests: unit },
	{ name: "L4 a thread whose process ended still holds its file", file: server, find: "thread.child.exited ? undefined : thread.child.file", replace: "thread.child.file", expect: ONE, tests: unit },
	{ name: "L4 a child that holds another session id is kept", file: server, find: "held === undefined || held.id !== opened.id || ", replace: "held === undefined || ", expect: LIES, tests: unit },
	{ name: "L4 a child that holds another session file is kept", file: server, find: " || held.file !== opened.file || ", replace: " || ", expect: LIES, tests: unit },
	{ name: "L4 a resumed thread is given no history", file: server, find: "\t\tthread.child.replay(historyRecords(opened.file));\n", replace: "", expect: STARTS, tests: unit },
	{ name: "L4 the server's word on a history is not kept", file: server, find: "const KEPT = new Set([\"message_end\", \"extension_ui_request\", \"session_history\", ", replace: "const KEPT = new Set([\"message_end\", \"extension_ui_request\", ", expect: STARTS, tests: unit },
	{ name: "L4 a search of any length is taken", file: server, find: " || query.length > MAX_QUERY) throw", replace: ") throw", expect: "takes a search of MAX_QUERY characters at most, and no other field", tests: unit },
	{ name: "L4 a fork is not followed by the server", file: server, find: "finally { if (thread.child.forksSent !== sent) await followFork(thread); }", replace: "finally { if (false) await followFork(thread); }", expect: FORK, tests: unit },
	{ name: "L4 a fork may leave the server's folder", file: server, find: "if (held.file === undefined || !sessions.holds(held.file) || ", replace: "if (held.file === undefined || ", expect: LEFT, tests: unit },
	{ name: "L4 a fork's history reaches the pages before its snapshot", file: server, find: "\t\tthread.clients.clear();\n", replace: "", expect: FORK, tests: unit },
	{ name: "L4 a fork keeps the records of the session before", file: server, find: "\t\tthread.events = [];\n", replace: "", expect: FORK_E2E, tests: e2e },
	// The page.
	{ name: "L4 the page opens a session a live thread holds", file: "gui/page/sessions.js", find: "if (typeof session.thread?.id === \"string\") {", replace: "if (false) {", expect: LISTED, tests: page },
	{ name: "L4 the page lists no session once it has its key", file: "gui/page/app.js", find: "set($(\"refresh\"), \"disabled\", false); void refreshSessions().catch(error);", replace: "set($(\"refresh\"), \"disabled\", false);", expect: LISTED, tests: page },
	{ name: "L4 the page searches at each key", file: "gui/page/sessions.js", find: "\tclearTimeout(searching);\n", replace: "", expect: "searches the titles once the typing pauses, and says when no session holds the search, or that there is none", tests: page },
	{ name: "L4 the page lists the messages a fork may start from the first first", file: "gui/page/sessions.js", find: "[...messages].reverse().map(", replace: "[...messages].map(", expect: FORKED_PAGE, tests: page },
	{ name: "L4 the page drops a fork's text", file: "gui/page/sessions.js", find: "if (typeof forked?.text === \"string\") putDraft(forked.text);", replace: "", expect: FORKED_PAGE, tests: page },
	{ name: "L4 the page says nothing of a resumed history", file: "gui/page/threads.js", find: "\tif (record.type === \"session_history\") drawHistory(record);\n", replace: "", expect: "draws what the server says of a resumed session's history before its messages", tests: page },
	{ name: "L4 the page does not say that a history goes on before what was read", file: "gui/page/transcript.js", find: "const said = record.earlier === true", replace: "const said = false", expect: "draws what the server says of a resumed session's history before its messages", tests: page },
	// The review's fixes: the folder, the listing, the history.
	{ name: "L4 a file URL of the agent directory is a folder of the project", file: sessions, find: " : /^file:\\/\\//.test(named) ? fileURLToPath(named) : named;", replace: " : named;", expect: FOLDER, tests: unit },
	{ name: "L4 the folder of sessions is made with the user's mode", file: sessions, find: "try { mkdirSync(at, { mode: 0o700 }); }", replace: "try { mkdirSync(at); }", expect: MADE, tests: unit },
	{ name: "L4 a link in the place of a folder of sessions is taken", file: sessions, find: "if (!stats.isDirectory()) throw new Error(", replace: "if (false) throw new Error(", expect: MADE, tests: unit },
	{ name: "L4 the server makes no folder of sessions", file: server, find: "\tmakeSessionFolder(located.agent, located.folder);\n", replace: "", expect: MADE, tests: unit },
	{ name: "L4 a listing reads the folder a link leads to", file: sessions, find: "if (stats !== undefined && !stats.isDirectory()) throw new GuiError(500,", replace: "if (false) throw new GuiError(500,", expect: MADE, tests: unit },
	{ name: "L4 a name that is no text is looked up by its text", file: sessions, find: "stats = entry.spelled && entry.text.endsWith(\".jsonl\") ?", replace: "stats = entry.text.endsWith(\".jsonl\") ?", expect: FORGED, tests: unit },
	{ name: "L4 a header's id of any length is a session's", file: sessions, find: " || entry.id.length > MAX_ID || ", replace: " || ", expect: FORGED, tests: unit },
	{ name: "L4 a title splits a pair of surrogates", file: sessions, find: "line.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_TITLE - 1 : MAX_TITLE)", replace: "line.slice(0, MAX_TITLE)", expect: TITLES, tests: unit },
	{ name: "L4 a listing reads a head past its bound", file: sessions, find: "readRegularBytes(candidate.file, HEAD_BYTES, { follow: false, cut: true })", replace: "readRegularBytes(candidate.file, HEAD_BYTES * 4096, { follow: false, cut: true })", expect: FORGED, tests: unit },
	{ name: "L4 a listing reads no end of a file for a later name", file: sessions, find: "\t\t\tif (cut) {\n\t\t\t\tconst end = ", replace: "\t\t\tif (false) {\n\t\t\t\tconst end = ", expect: NAMES, tests: unit },
	{ name: "L4 a listing takes the first name of the end of a file", file: sessions, find: "for (let index = lines.length - 1; index >= 0 && !found; index--)", replace: "for (let index = 0; index < lines.length && !found; index++)", expect: NAMES, tests: unit },
	{ name: "L4 a listing reads NAME_BYTES of every end", file: sessions, find: "const tail = budget >= NAME_BYTES ? NAME_BYTES : TAIL_BYTES;", replace: "const tail = NAME_BYTES;", expect: NAMES, tests: unit },
	{ name: "L4 a listing is sure of every name", file: sessions, find: "unsure = !found && from >= whole;", replace: "unsure = false;", expect: FORGED, tests: unit },
	{ name: "L4 a listing looks at every entry of the folder", file: sessions, find: "for (const entry of entries.slice(0, MAX_ENTRIES)) {", replace: "for (const entry of entries) {", expect: ENTRIES, tests: unit },
	{ name: "L4 files changed at the same time stand in the folder's order", file: sessions, find: "b.modified - a.modified || Buffer.compare(b.name, a.name)", replace: "b.modified - a.modified", expect: SAME_TIME, tests: unit },
	{ name: "L4 a listing never yields to the server", file: sessions, find: "\t\t\t\tawait new Promise((resolve) => setImmediate(resolve));\n", replace: "", expect: STOPS, tests: unit },
	{ name: "L4 a listing reads for any time", file: sessions, find: " || performance.now() - began > LISTING_MS) {", replace: ") {", expect: CLOCK, tests: unit },
	{ name: "L4 a listing gives no handle to open", file: sessions, find: "\t\t\tthis.handles.set(handle, candidate.name);\n", replace: "", expect: HANDLES, tests: unit },
	{ name: "L4 a session gone since its listing is opened", file: sessions, find: "if (file === undefined || stats === undefined || !stats.isFile()) throw new GuiError(404,", replace: "if (file === undefined) throw new GuiError(404,", expect: REFUSED, tests: unit },
	{ name: "L4 a held session is said to be no session", file: sessions, find: "if (\"problem\" in head && head.problem === \"held\") throw", replace: "if (false) throw", expect: OPEN_LEASED, tests: unit },
	{ name: "L4 a session opened waits for a lease", file: sessions, find: "elle n’est pas reprise ici.`);\n\t\tconst head = withNoLeaseWait(() => readRegularBytes(", replace: "elle n’est pas reprise ici.`);\n\t\tconst head = ((run) => run())(() => readRegularBytes(", expect: OPEN_LEASED, tests: unit },
	{ name: "L4 a file that is no session opens", file: sessions, find: "if (header === undefined) throw new GuiError(422,", replace: "if (false) throw new GuiError(422,", expect: REFUSED, tests: unit },
	{ name: "L4 a history waits for a lease", file: sessions, find: "const read = withNoLeaseWait(() => readRegularBytes(file, HISTORY_BYTES,", replace: "const read = ((run) => run())(() => readRegularBytes(file, HISTORY_BYTES,", expect: HISTORY_LEASED, tests: unit },
	{ name: "L4 a history keeps a line that is no entry of pi's", file: sessions, find: "\t\tif (!value) continue;\n", replace: "\t\tif (value === undefined) continue;\n", expect: PIS, tests: unit },
	{ name: "L4 a history takes a header for an entry", file: sessions, find: "\t\tif (entry.type === \"session\") continue;\n\t\tentries.push(entry);", replace: "\t\tentries.push(entry);", expect: PIS, tests: unit },
	{ name: "L4 a history walks from a leaf whose id is null", file: sessions, find: "for (let at = leafId === null ? undefined : entries.at(-1);", replace: "for (let at = entries.at(-1);", expect: PIS, tests: unit },
	{ name: "L4 a history follows a parent pi does not follow", file: sessions, find: "if (!at.parentId) { rooted = true; break; }", replace: "if (at.parentId === null || at.parentId === undefined) { rooted = true; break; }", expect: PIS, tests: unit },
	{ name: "L4 a history says the branch goes on before a file read whole", file: sessions, find: "const earlier = looped || (!rooted && cutBefore);", replace: "const earlier = looped || !rooted;", expect: HISTORY, tests: unit },
	{ name: "L4 a history shows no summary of an abandoned branch", file: sessions, find: "\telse if (entry.type === \"branch_summary\" && typeof entry.summary === \"string\" && entry.summary) records.push(summaryRecord(\"branch\", entry.summary));\n", replace: "", expect: HIDDEN_TURN, tests: unit },
	{ name: "L4 a history draws the line of a compaction where it stands", file: sessions, find: "const line = compaction === undefined ? -1 : kept >= 0 ? kept :", replace: "const line = compaction === undefined ? -1 : false ? kept :", expect: COMPACTION, tests: unit },
	{ name: "L4 a history draws the line of the first compaction", file: sessions, find: "const compaction = branch.findLast((entry) => entry.type === \"compaction\");", replace: "const compaction = branch.find((entry) => entry.type === \"compaction\");", expect: COMPACTION, tests: unit },
	{ name: "L4 a history leaves out the line of a compaction with older messages", file: sessions, find: "if (summary !== undefined && !shown.includes(summary)) shown.unshift(summary);", replace: "", expect: COMPACTION, tests: unit },
	{ name: "L4 a history sends a summary whole", file: sessions, find: "if (text.length <= MAX_SUMMARY) return", replace: "if (true) return", expect: COMPACTION, tests: unit },
	{ name: "L4 a history sends a message of any nesting", file: sessions, find: "return records.map((record) => (nestedPast(record, MAX_NESTING) ? { type: \"history_nested\" } : record));", replace: "return records;", expect: NESTED, tests: unit },
	{ name: "L4 a lock is taken however another holds it", file: sessions, find: "if (error.code === \"EADDRINUSE\") resolve(undefined);", replace: "if (error.code === \"EADDRINUSE\") resolve({ release: () => {} });", expect: SERVERS, tests: unit },
	// The review's fixes: the threads and their forks.
	{ name: "L4 a session another server holds opens", file: server, find: "if (lock === undefined) throw new GuiError(409, HELD_BY_ANOTHER_SERVER);", replace: "if (lock === undefined) return { release: () => {} };", expect: SERVERS, tests: unit },
	{ name: "L4 a child that ended keeps its file from the other servers", file: server, find: "\t\t\t\t\tif (record.type === \"child_exit\") thread.lock?.release();\n", replace: "", expect: SERVERS, tests: unit },
	{ name: "L4 a thread refused leaves its child behind", file: server, find: "\t\t\t\t\tawait thread.child.stop();\n\t\t\t\t\tthread.lock.release();\n", replace: "\t\t\t\t\tthread.lock.release();\n", expect: LIES, tests: unit },
	{ name: "L4 a stopping server leaves the threads not yet accepted", file: server, find: "await Promise.all([...threads.values(), ...pending].map(", replace: "await Promise.all([...threads.values()].map(", expect: COUNTED, tests: unit },
	{ name: "L4 a thread under its session's check is counted in none", file: server, find: "if (threads.size + pending.size >= 16) throw", replace: "if (threads.size >= 16) throw", expect: COUNTED, tests: unit },
	{ name: "L4 a resumed file pi read is taken for the one looked at", file: server, find: " || !sessions.stillOpened(opened)) throw", replace: ") throw", expect: SWAPPED, tests: unit },
	{ name: "L4 another file put in a session's place is taken for it", file: sessions, find: " && stats.dev === opened.dev && stats.ino === opened.ino && ", replace: " && ", expect: SWAPPED, tests: unit },
	{ name: "L4 a session's header rewritten for another folder is taken", file: sessions, find: "stats.ino === opened.ino && this.ofTheProject(opened.file, opened.id);", replace: "stats.ino === opened.ino;", expect: SWAPPED, tests: unit },
	{ name: "L4 a child that says nothing of its session is kept", file: server, find: "const held = await thread.child.sessionOf().catch(() => undefined);\n\t\tif (held === undefined || held.id", replace: "const held = await thread.child.sessionOf();\n\t\tif (held === undefined || held.id", expect: LIES, tests: unit },
	{ name: "L4 a child is not told its project", file: server, find: "\tenv[ENV_GUI_PROJECT] = located.project;\n", replace: "", expect: STARTS, tests: unit },
	{ name: "L4 a session opens while a thread forks", file: server, find: "if (route === \"/api/open\" && forking.size > 0) throw", replace: "if (false) throw", expect: SLOW_FORK, tests: unit },
	{ name: "L4 a thread forks again while it forks", file: server, find: "if (fork && forking.has(thread)) throw", replace: "if (false) throw", expect: SLOW_FORK, tests: unit },
	{ name: "L4 a fork has the limit of any command", file: "gui/child.ts", find: ", fork: 3 * 60_000 })", replace: " })", expect: SLOW_FORK, tests: unit },
	{ name: "L4 a fork pi answered with an error is not followed", file: server, find: "try { answer = await thread.child.command(data.command); } finally { if (thread.child.forksSent !== sent) await followFork(thread); }", replace: "answer = await thread.child.command(data.command); if (thread.child.forksSent !== sent) await followFork(thread);", expect: FOLLOWED, tests: unit },
	{ name: "L4 no fork is counted as sent", file: "gui/child.ts", find: "\t\t\tif (command.type === \"fork\") this.forksSent++;\n", replace: "", expect: FORK, tests: unit },
	{ name: "L4 a child silent after a fork is kept", file: server, find: "\t\tif (held === undefined) {\n\t\t\tawait thread.child.stop();\n\t\t\tthrow new GuiError(502, \"Pi n’a pas dit", replace: "\t\tif (false) {\n\t\t\tawait thread.child.stop();\n\t\t\tthrow new GuiError(502, \"Pi n’a pas dit", expect: REFUSED_FORK, tests: unit },
	{ name: "L4 a fork pi refused resets the thread", file: server, find: "\t\tif (held.file === before) return;\n", replace: "", expect: REFUSED_FORK, tests: unit },
	{ name: "L4 a fork's new file is not read for its folder", file: server, find: " || !sessions.ofTheProject(held.file) || ", replace: " || ", expect: ELSEWHERE, tests: unit },
	{ name: "L4 a fork's file before is not read for its folder", file: server, find: " || (before !== undefined && !sessions.ofTheProject(before))) {", replace: ") {", expect: ELSEWHERE, tests: unit },
	{ name: "L4 a fork's file another server holds is taken", file: server, find: "\t\tif (lock === undefined) {\n\t\t\tawait thread.child.stop();", replace: "\t\tif (false) {\n\t\t\tawait thread.child.stop();", expect: ELSEWHERE, tests: unit },
	{ name: "L4 a fork keeps the file before from the other servers", file: server, find: "\t\tthread.lock?.release();\n\t\tthread.lock = lock;\n", replace: "\t\tthread.lock = lock;\n", expect: FORK, tests: unit },
	{ name: "L4 a fork's thread holds the file before", file: server, find: "\t\tthread.child.file = held.file;\n", replace: "", expect: FORK, tests: unit },
	{ name: "L4 what a fork's new session said is not kept", file: server, find: "if (thread.forkKept !== undefined && thread.forkKept.length < MAX_FORK_KEPT) thread.forkKept.push(record);", replace: "", expect: FOLLOWED, tests: unit },
	{ name: "L4 what a fork's new session said is not drawn after its history", file: server, find: "thread.child.replay([...historyRecords(held.file), ...said]);", replace: "thread.child.replay(historyRecords(held.file));", expect: FOLLOWED, tests: unit },
	{ name: "L4 a fork keeps the mark of records let go", file: server, find: "\t\tthread.truncated = false;\n\t\tclearPreview(thread);\n", replace: "\t\tclearPreview(thread);\n", expect: RESET, tests: unit },
	{ name: "L4 a fork keeps the answer being written", file: server, find: "\t\tclearPreview(thread);\n\t\tthread.state.forked();\n", replace: "\t\tthread.state.forked();\n", expect: RESET, tests: unit },
	{ name: "L4 a fork keeps the running calls", file: server, find: "\t\tthread.state.forked();\n\t\t// The history reaches", replace: "\t\t// The history reaches", expect: RESET, tests: unit },
	{ name: "L4 a rename is not said to the pages", file: server, find: "if (object(data.command) && data.command.type === \"set_session_name\") refresh(thread);", replace: "", expect: RENAMED, tests: unit },
	{ name: "L4 a fork is sent while pi compacts", file: "gui/child.ts", find: "if (command.type === \"fork\" && this.compacting()) throw", replace: "if (false) throw", expect: COMPACTING, tests: unit },
	{ name: "L4 a fork is sent while pi says it compacts", file: "gui/child.ts", find: "if (object(state) && state.isCompacting === true) throw", replace: "if (false) throw", expect: COMPACTING, tests: unit },
	{ name: "L4 a fork is sent while pi says it streams", file: "gui/child.ts", find: "if (object(state) && state.isStreaming === true) throw", replace: "if (false) throw", expect: COMPACTING, tests: unit },
	{ name: "L4 the state never says pi compacts", file: "gui/thread-state.ts", find: "compacts(): boolean { return this.compacting; }", replace: "compacts(): boolean { return false; }", expect: COMPACTING, tests: unit },
	// The review's fixes: the agents a fork would stop.
	{ name: "L4 a stop_agent call that failed ends the agent", file: "gui/thread-state.ts", find: "if (record.isError !== true) this.background.delete(stopped);", replace: "this.background.delete(stopped);", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 the list of the agents ends none", file: "gui/thread-state.ts", find: "if (member.status === \"stopped\" || member.status === \"failed\") { if (name(member.name)) this.background.delete(member.name); }", replace: "if (member.status === \"stopped\" || member.status === \"failed\") { }", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 the list of the agents names none at work", file: "gui/thread-state.ts", find: "else if (member.status === \"running\" || member.status === \"idle\") this.atWork(member.name);", replace: "", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 the lead counts as an agent at work", file: "gui/thread-state.ts", find: "if (!object(member) || member.agent === LEAD_AGENT_NAME) continue;", replace: "if (!object(member)) continue;", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 a list of the agents that failed is read", file: "gui/thread-state.ts", find: "record.toolName === \"list_agents\" && record.isError !== true && ", replace: "record.toolName === \"list_agents\" && ", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	{ name: "L4 an agent call's updates name no agent", file: "gui/thread-state.ts", find: "const result = record.type === \"tool_execution_update\" ? record.partialResult : record.type === \"tool_execution_end\" ? record.result : undefined;", replace: "const result = record.type === \"tool_execution_end\" ? record.result : undefined;", expect: AGENTS, tests: ["test/gui-state.test.ts"] },
	// The review's fixes: the permission checks of a thread of the GUI.
	{ name: "L4 a thread of the GUI runs in another folder than its project", file: "extensions/permissions/index.ts", find: "if (project !== undefined && !isSubagent() && realOrSelf(ctx.cwd) !== project) throw", replace: "if (false) throw", expect: GUI_PROJECT, tests: startup },
	{ name: "L4 the project of a GUI thread stays in the environment", file: "extensions/shared/env.ts", find: "\t\tdelete process.env[ENV_GUI_PROJECT];\n", replace: "", expect: GUI_PROJECT_TAKEN, tests: startup },
	{ name: "L4 the project of a GUI thread leaves the environment only at the session's start", file: "extensions/permissions/index.ts", find: "\tguiProject();\n\tlet mode: Mode", replace: "\tlet mode: Mode", expect: GUI_PROJECT_TAKEN, tests: startup },
	// The review's fixes: the page.
	{ name: "L4 the page draws a listing an older request answered last", file: "gui/page/sessions.js", find: "if (mine === asked) drawSessions(listing, query);", replace: "drawSessions(listing, query);", expect: ORDERED, tests: page },
	{ name: "L4 the page opens a fork's choice for another thread", file: "gui/page/sessions.js", find: "\tif (rowThread() !== id) return;\n\tconst messages", replace: "\tconst messages", expect: FORK_GUARDS, tests: page },
	{ name: "L4 the page puts a fork's text in another thread's composer", file: "gui/page/sessions.js", find: "\t\t\tif (rowThread() !== id) return;\n\t\t\tclosePicker();", replace: "\t\t\tclosePicker();", expect: FORK_GUARDS, tests: page },
	{ name: "L4 the page says nothing of a fork pi did not carry out", file: "gui/page/sessions.js", find: "if (forked?.cancelled === true) throw", replace: "if (false) throw", expect: FORK_GUARDS, tests: page },
	{ name: "L4 the page says nothing of the entries not looked at", file: "gui/page/sessions.js", find: "\tif (isCount(listing?.unlooked)) list.append(", replace: "\tif (false) list.append(", expect: LISTED, tests: page },
	{ name: "L4 the page says nothing of the titles it is not sure of", file: "gui/page/sessions.js", find: "\tif (isCount(listing?.unsure)) list.append(", replace: "\tif (false) list.append(", expect: LISTED, tests: page },
	{ name: "L4 the page says every summary is a compaction's", file: "gui/page/transcript.js", find: "record.kind === \"branch\" ? SUMMARY_NOTES.branch : SUMMARY_NOTES.compaction", replace: "SUMMARY_NOTES.compaction", expect: SUMMARIES, tests: page },
	{ name: "L4 the page says nothing of a summary cut", file: "gui/page/transcript.js", find: "if (Number.isSafeInteger(record.cut) && record.cut > 0) article.append(", replace: "if (false) article.append(", expect: SUMMARIES, tests: page },
	{ name: "L4 the page draws no summary of a history", file: "gui/page/threads.js", find: "\tif (record.type === \"history_summary\") drawSummary(record);\n", replace: "", expect: SUMMARIES, tests: page },
	{ name: "L4 the page says nothing of a message too nested", file: "gui/page/threads.js", find: "\tif (record.type === \"history_nested\") drawNested();\n", replace: "", expect: SUMMARIES, tests: page },
	{ name: "L4 the server keeps no summary of a history", file: server, find: "\"session_history\", \"history_summary\", \"history_nested\"]);\n/** The UI requests", replace: "\"session_history\"]);\n/** The UI requests", expect: DEEP, tests: unit },
	// The search field of the sessions keeps the edge every field of the page has: 3:1 on its grounds.
	{ name: "L4 the search field of the sessions is edged below a field's contrast", file: "gui/page/style.css", find: ".search input { padding: 6px 10px; font-size: 13px; }", replace: ".search input { padding: 6px 10px; font-size: 13px; border-color: var(--line); }", expect: "draws every part of the page — the ledger, the turns, the atelier, the bar, the chips, the question, the queue, the dock — at AA in Clair and in Sombre, at 1440, 900 and 420 pixels, with no element outside the page's table and nothing wider than its column", tests: ["test/e2e/gui-browser.e2e.ts"] },
	{ name: "L4 the row never says the session's name", file: "gui/page/settings.js", find: "named = typeof state?.sessionName === \"string\" && state.sessionName ? state.sessionName : undefined;", replace: "named = undefined;", expect: "renames the selected thread's session from the name pi says it has, and says the name in the row", tests: page },
];
