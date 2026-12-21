// What the line of each kind of tool call says, and what its fold holds: its label, the
// icon, the call's key argument and its measure, then its arguments and its result as text.
//
// Everything here reads what the model wrote (the arguments) or what a tool answered (its
// result); every text reaches the page through putText() or putCode(), never as Markdown and
// never as a link. A path, a command, a pattern, an address and code are marked `literal`: they
// are drawn in the order of their text.
import { count as counted, onLanguage, t } from "/i18n.js";
import { headOf, MESSAGE_LIMIT, outputOf } from "/bounds.js";
import { copyButton } from "/controls.js";
import { make } from "/dom.js";
import { putCode } from "/text.js";

/** The lines of a file, a script or a content a block numbers at most: past them, a note says how many are not shown. */
export const NUMBERED_LINES = 400;
/** The characters of a key a line shows: the line ellipsises what does not fit, and the fold holds the whole. */
const KEY = 240;
/** The prefix of the tools of an MCP server, as pi names them. */
const MCP = "mcp__";

const text = (value) => (typeof value === "string" ? value : "");
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : undefined);
/** The first line of a text, cut to KEY characters. */
function firstLine(value) {
	const line = text(value).split("\n", 1)[0];
	const { text: head, cut } = headOf(line, KEY);
	return cut || text(value).includes("\n") ? `${head}…` : head;
}
/** The lines of a text, as an editor counts them. */
export function linesIn(value) {
	const whole = text(value);
	if (whole === "") return 0;
	let lines = 1;
	for (let at = whole.indexOf("\n"); at !== -1; at = whole.indexOf("\n", at + 1)) lines++;
	return whole.endsWith("\n") ? lines - 1 : lines;
}
/** The lines a diff of pi's adds and takes out, by the sign of each line, its headers aside. */
export function deltaOf(diff) {
	if (typeof diff !== "string") return undefined;
	let plus = 0;
	let minus = 0;
	for (const line of diff.split("\n")) {
		if (line.startsWith("+++") || line.startsWith("---")) continue;
		if (line.startsWith("+")) plus++;
		else if (line.startsWith("-")) minus++;
	}
	return { plus, minus };
}
/** A delta as the line says it: `+9 −1`. */
export const deltaText = ({ plus, minus }) => `+${counted(plus)} −${counted(minus)}`;

/** A duration in whole minutes, past the first: `3 min`, `1 h 04`; a shorter one in seconds. */
export function minutesOf(ms) {
	if (!Number.isFinite(ms) || ms < 0) return "";
	if (ms < 60_000) return t("duration.seconds", { s: String(Math.round(ms / 1000)) });
	const minutes = Math.floor(ms / 60_000);
	return minutes < 60 ? t("duration.minutes", { m: String(minutes) }) : t("duration.hours", { h: String(Math.floor(minutes / 60)), mm: String(minutes % 60).padStart(2, "0") });
}

/** A duration in milliseconds as the page says it: `9 s`, `2 min 05`, `1 h 04`. */
export function duration(ms) {
	if (!Number.isFinite(ms) || ms < 0) return "";
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return t("duration.seconds", { s: String(seconds) });
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return seconds % 60 === 0 ? t("duration.minutes", { m: String(minutes) }) : t("duration.minutesSeconds", { m: String(minutes), ss: String(seconds % 60).padStart(2, "0") });
	return t("duration.hours", { h: String(Math.floor(minutes / 60)), mm: String(minutes % 60).padStart(2, "0") });
}

/** The server and the tool of an MCP tool's name, as pi writes it: `mcp__server__tool`. */
function mcpParts(tool) {
	const rest = tool.slice(MCP.length);
	const at = rest.indexOf("__");
	return at === -1 ? { server: rest, name: "" } : { server: rest.slice(0, at), name: rest.slice(at + 2) };
}
/** The first argument of a call that is a text, for a tool this table does not describe. */
function firstText(args) {
	if (args === null || typeof args !== "object") return "";
	for (const value of Object.values(args)) if (typeof value === "string") return value;
	return "";
}

/**
 * The kinds of tool call the page draws, each with its label, its icon and its key argument
 * (`key(args)`): pi's own tools, then the package's. A tool of an MCP server, and a tool no
 * entry names, are drawn by kindOf() from the generic ones.
 */
export let KINDS;
onLanguage(() => { KINDS = Object.freeze({
	bash: Object.freeze({ label: t("kinds.bash"), icon: "command", prefix: "$ ", key: (args) => firstLine(args?.command) }),
	read: Object.freeze({
		label: t("kinds.read"), icon: "read", key: (args) => {
			const from = count(args?.offset);
			const lines = count(args?.limit);
			return `${firstLine(args?.path)}${from !== undefined ? `:${from}${lines !== undefined ? `-${from + lines - 1}` : ""}` : ""}`;
		},
	}),
	write: Object.freeze({ label: t("kinds.write"), icon: "write", key: (args) => firstLine(args?.path) }),
	edit: Object.freeze({ label: t("kinds.edit"), icon: "edit", key: (args) => firstLine(args?.path) }),
	grep: Object.freeze({ label: t("kinds.grep"), icon: "search", key: (args) => t("kinds.grepKey", { pattern: firstLine(args?.pattern), path: firstLine(args?.path) || "." }) }),
	find: Object.freeze({ label: t("kinds.find"), icon: "files", key: (args) => firstLine(args?.pattern) }),
	ls: Object.freeze({ label: t("kinds.ls"), icon: "folder", key: (args) => firstLine(args?.path) || "." }),
	web_search: Object.freeze({ label: t("kinds.webSearch"), icon: "web", key: (args) => t("kinds.quoted", { text: firstLine(args?.query) }) }),
	web_fetch: Object.freeze({ label: t("kinds.webFetch"), icon: "web", key: (args) => firstLine(args?.url) }),
	todo: Object.freeze({
		label: t("kinds.todo"), icon: "tasks", key: (args) => {
			const todos = Array.isArray(args?.todos) ? args.todos : [];
			const current = todos.find((todo) => todo?.status === "in_progress");
			return current ? t("kinds.todoKeyCurrent", { count: todos.length, current: firstLine(current.content) }) : t("kinds.todoKey", { count: todos.length });
		},
	}),
	ask_user: Object.freeze({ label: t("kinds.askUser"), icon: "question", key: (args) => firstLine(args?.question) }),
	agent: Object.freeze({
		label: t("kinds.agent"), icon: "agents", key: (args) => {
			const tasks = Array.isArray(args?.tasks) ? args.tasks : [];
			if (tasks.length > 0) return t("kinds.agentTasks", { count: tasks.length, names: tasks.map((task) => firstLine(task?.name || task?.agent)).join(t("join.names")) });
			return t(args?.background === true ? "kinds.agentKeyBackground" : "kinds.agentKey", { name: firstLine(args?.name || args?.agent), task: firstLine(args?.task) });
		},
	}),
	session_message: Object.freeze({ label: t("links.tool"), icon: "message", key: (args) => args?.to ? t("kinds.sendMessageKey", { to: firstLine(args.to), message: firstLine(args.message) }) : t("links.title") }),
	send_message: Object.freeze({ label: t("kinds.sendMessage"), icon: "message", key: (args) => t("kinds.sendMessageKey", { to: firstLine(args?.to), message: firstLine(args?.message) }) }),
	list_agents: Object.freeze({ label: t("kinds.listAgents"), icon: "agents", key: () => t("kinds.listAgentsKey") }),
	stop_agent: Object.freeze({ label: t("kinds.stopAgent"), icon: "stopped", key: (args) => firstLine(args?.name) }),
	codemode: Object.freeze({ label: t("kinds.codemode"), icon: "script", key: (args) => firstLine(args?.code) }),
}); });
/** A tool of an MCP server, and a tool the table does not name. */
const MCP_KIND = Object.freeze({ label: "MCP", icon: "plug" });
let OTHER_KIND;
onLanguage(() => { OTHER_KIND = Object.freeze({ label: t("kinds.other"), icon: "plug" }); });

/**
 * The kind of a call by its tool's name, as pi names it: its label, its icon, the prefix of its
 * key and its key. A tool of an MCP server says its server and its tool; any other tool says
 * its name, then the first text of its arguments.
 */
export function kindOf(tool, args) {
	const name = typeof tool === "string" ? tool : "?";
	if (Object.hasOwn(KINDS, name)) {
		const kind = KINDS[name];
		return { label: kind.label, icon: kind.icon, prefix: kind.prefix ?? "", key: args === undefined ? "" : kind.key(args) };
	}
	if (name.startsWith(MCP)) {
		const { server, name: called } = mcpParts(name);
		return { ...MCP_KIND, prefix: "", key: `${server} › ${called}${args === undefined ? "" : ` ${firstLine(firstText(args))}`}` };
	}
	return { ...OTHER_KIND, prefix: "", key: `${name}${args === undefined ? "" : ` ${firstLine(firstText(args))}`}` };
}

/** A note of a card's fold. */
export const note = (said) => make("p", { class: "note" }, said);

/**
 * A block of text as a file is shown: a head (its name and how much of it is shown), then its
 * lines, numbered from `first` when `numbered`, NUMBERED_LINES at most, and a note for the rest.
 * The text is code: its tabs are kept, every other control spelled out.
 */
export function fileBlock(head, value, { numbered = false, first = 1, copy = false, kind = "" } = {}) {
	const block = make("div", { class: "file" });
	const header = make("div", { class: "fh" });
	header.append(make("span", {}, head));
	const whole = headOf(text(value));
	if (copy) header.append(copyButton(whole.text));
	block.append(header);
	const pre = make("pre", { class: `literal${kind ? ` ${kind}` : ""}` });
	if (numbered) {
		const lines = whole.text.split("\n");
		if (lines.length > 1 && lines.at(-1) === "") lines.pop();
		const shown = lines.slice(0, NUMBERED_LINES);
		const width = String(first + shown.length - 1).length;
		shown.forEach((line, index) => {
			pre.append(make("span", { class: "ln" }, `${String(first + index).padStart(width, " ")} `), putCode(make("span"), index === shown.length - 1 ? line : `${line}\n`));
		});
		block.append(pre);
		if (lines.length > NUMBERED_LINES) block.append(note(t("kinds.moreLines", { count: lines.length - NUMBERED_LINES })));
	} else {
		putCode(pre, whole.text);
		block.append(pre);
	}
	if (whole.cut) block.append(note(t("kinds.cut", { count: MESSAGE_LIMIT })));
	return block;
}

/** What a call's arguments open its fold with, by its kind: what the model wrote, as the kind shows it. */
export function argumentsOf(tool, args) {
	if (args === undefined) return [note(t("kinds.argumentsNotKept"))];
	if (tool === "bash" && typeof args?.command === "string") return [fileBlock(t("kinds.bash"), args.command)];
	if (tool === "write" && typeof args?.content === "string") return [fileBlock(t("kinds.linesToWrite", { path: firstLine(args.path), count: linesIn(args.content) }), args.content, { numbered: true })];
	if (tool === "codemode" && typeof args?.code === "string") return [note(t("kinds.scriptNote")), fileBlock(t("kinds.scriptHead", { count: linesIn(args.code) }), args.code, { numbered: true, copy: true })];
	const shown = JSON.stringify(args, null, 2) ?? "";
	return [note(t("kinds.argumentsAsWritten")), fileBlock(firstLine(tool) || t("kinds.arguments"), shown)];
}

/** What the fold says of a result, by the call's kind: the tool's text, numbered for a read. */
export function resultOf(tool, message, args) {
	const output = outputOf(message);
	if (tool === "read" && message.isError !== true) {
		const first = count(args?.offset) ?? 1;
		return [fileBlock(t("kinds.linesFromTo", { first, last: first + Math.max(0, linesIn(output) - 1) }), output, { numbered: true, first })];
	}
	if (tool === "edit" && typeof message.details?.diff === "string") {
		return [fileBlock(t("kinds.diffHead", { delta: deltaText(deltaOf(message.details.diff)) }), message.details.diff, { kind: "diff" }), note(t("kinds.diffNote"))];
	}
	if (tool === "codemode") return [fileBlock(t("kinds.scriptOutput"), output, { kind: "result" })];
	return [fileBlock(t(message.isError === true ? "kinds.error" : "kinds.result"), output, { kind: "result" })];
}

/** The measure a line says of a call once its result came, by its kind; nothing when there is none. */
export function measureOf(tool, message, args) {
	const output = outputOf(message);
	if (message.isError === true) return "";
	switch (tool) {
		case "read": return t("kinds.lines", { count: linesIn(output) });
		case "write": return typeof args?.content === "string" ? t("kinds.linesWritten", { count: linesIn(args.content) }) : "";
		case "edit": { const delta = deltaOf(message.details?.diff); return delta ? deltaText(delta) : ""; }
		case "grep": case "find": case "ls": return t(tool === "ls" ? "kinds.entries" : tool === "find" ? "kinds.files" : "kinds.lines", { count: linesIn(output) });
		case "todo": {
			const todos = Array.isArray(args?.todos) ? args.todos : [];
			return `${counted(todos.filter((todo) => todo?.status === "completed").length)}/${counted(todos.length)}`;
		}
		default: return "";
	}
}
