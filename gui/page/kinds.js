// What the line of each kind of tool call says, and what its fold holds: the French label, the
// icon, the call's key argument and its measure, then its arguments and its result as text.
//
// Everything here reads what the model wrote (the arguments) or what a tool answered (its
// result); every text reaches the page through putText() or putCode(), never as Markdown and
// never as a link. A path, a command, a pattern, an address and code are marked `literal`: they
// are drawn in the order of their text.
import { grouped, headOf, MESSAGE_LIMIT, outputOf } from "/bounds.js";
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
export const deltaText = ({ plus, minus }) => `+${grouped(plus)} −${grouped(minus)}`;
/** A count and the word for it, one or several: `1 commande tourne`, `2 commandes tournent`. */
export const plural = (count, one, several) => `${grouped(count)} ${count > 1 ? several : one}`;

/** A duration in whole minutes, past the first: `3 min`, `1 h 04`; a shorter one in seconds. */
export function minutesOf(ms) {
	if (!Number.isFinite(ms) || ms < 0) return "";
	if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
	const minutes = Math.floor(ms / 60_000);
	return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** A duration in milliseconds as the page says it: `9 s`, `2 min 05`, `1 h 04`. */
export function duration(ms) {
	if (!Number.isFinite(ms) || ms < 0) return "";
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return `${seconds} s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return seconds % 60 === 0 ? `${minutes} min` : `${minutes} min ${String(seconds % 60).padStart(2, "0")}`;
	return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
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
export const KINDS = Object.freeze({
	bash: Object.freeze({ label: "Commande", icon: "command", prefix: "$ ", key: (args) => firstLine(args?.command) }),
	read: Object.freeze({
		label: "Lecture", icon: "read", key: (args) => {
			const from = count(args?.offset);
			const lines = count(args?.limit);
			return `${firstLine(args?.path)}${from !== undefined ? `:${from}${lines !== undefined ? `-${from + lines - 1}` : ""}` : ""}`;
		},
	}),
	write: Object.freeze({ label: "Écriture", icon: "write", key: (args) => firstLine(args?.path) }),
	edit: Object.freeze({ label: "Modification", icon: "edit", key: (args) => firstLine(args?.path) }),
	grep: Object.freeze({ label: "Recherche", icon: "search", key: (args) => `"${firstLine(args?.pattern)}" dans ${firstLine(args?.path) || "."}` }),
	find: Object.freeze({ label: "Fichiers", icon: "files", key: (args) => firstLine(args?.pattern) }),
	ls: Object.freeze({ label: "Dossier", icon: "folder", key: (args) => firstLine(args?.path) || "." }),
	web_search: Object.freeze({ label: "Recherche web", icon: "web", key: (args) => `« ${firstLine(args?.query)} »` }),
	web_fetch: Object.freeze({ label: "Page web", icon: "web", key: (args) => firstLine(args?.url) }),
	todo: Object.freeze({
		label: "Tâches", icon: "tasks", key: (args) => {
			const todos = Array.isArray(args?.todos) ? args.todos : [];
			const current = todos.find((todo) => todo?.status === "in_progress");
			return `${grouped(todos.length)} tâche(s) écrite(s)${current ? ` · en cours : ${firstLine(current.content)}` : ""}`;
		},
	}),
	ask_user: Object.freeze({ label: "Question", icon: "question", key: (args) => firstLine(args?.question) }),
	agent: Object.freeze({
		label: "Agents", icon: "agents", key: (args) => {
			const tasks = Array.isArray(args?.tasks) ? args.tasks : [];
			if (tasks.length > 0) return `${grouped(tasks.length)} agent(s) : ${tasks.map((task) => firstLine(task?.name || task?.agent)).join(", ")}`;
			return `${firstLine(args?.name || args?.agent)}${args?.background === true ? " (arrière-plan)" : ""} : ${firstLine(args?.task)}`;
		},
	}),
	send_message: Object.freeze({ label: "Message", icon: "message", key: (args) => `à ${firstLine(args?.to)} : ${firstLine(args?.message)}` }),
	list_agents: Object.freeze({ label: "Liste d’agents", icon: "agents", key: () => "les agents de l’équipe" }),
	stop_agent: Object.freeze({ label: "Arrêt d’agent", icon: "stopped", key: (args) => firstLine(args?.name) }),
	codemode: Object.freeze({ label: "Script", icon: "script", key: (args) => firstLine(args?.code) }),
});
/** A tool of an MCP server, and a tool the table does not name. */
const MCP_KIND = Object.freeze({ label: "MCP", icon: "plug" });
const OTHER_KIND = Object.freeze({ label: "Outil", icon: "plug" });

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
		if (lines.length > NUMBERED_LINES) block.append(note(`${grouped(lines.length - NUMBERED_LINES)} ligne(s) de plus, non affichée(s).`));
	} else {
		putCode(pre, whole.text);
		block.append(pre);
	}
	if (whole.cut) block.append(note(`Coupé à ${grouped(MESSAGE_LIMIT)} caractères.`));
	return block;
}

/** What a call's arguments open its fold with, by its kind: what the model wrote, as the kind shows it. */
export function argumentsOf(tool, args) {
	if (args === undefined) return [note("Arguments non conservés par cette page.")];
	if (tool === "bash" && typeof args?.command === "string") return [fileBlock("Commande", args.command)];
	if (tool === "write" && typeof args?.content === "string") return [fileBlock(`${firstLine(args.path)} · ${grouped(linesIn(args.content))} ligne(s) à écrire`, args.content, { numbered: true })];
	if (tool === "codemode" && typeof args?.code === "string") return [note("Chaque appel du script passe par les mêmes contrôles de permission qu’une ligne du fil."), fileBlock(`Script (${grouped(linesIn(args.code))} lignes)`, args.code, { numbered: true, copy: true })];
	const shown = JSON.stringify(args, null, 2) ?? "";
	return [note("Arguments tels que le modèle les a écrits :"), fileBlock(firstLine(tool) || "arguments", shown)];
}

/** What the fold says of a result, by the call's kind: the tool's text, numbered for a read. */
export function resultOf(tool, message, args) {
	const output = outputOf(message);
	if (tool === "read" && message.isError !== true) {
		const first = count(args?.offset) ?? 1;
		return [fileBlock(`Lignes ${grouped(first)} à ${grouped(first + Math.max(0, linesIn(output) - 1))}`, output, { numbered: true, first })];
	}
	if (tool === "edit" && typeof message.details?.diff === "string") {
		return [fileBlock(`Différence calculée par pi · ${deltaText(deltaOf(message.details.diff))}`, message.details.diff, { kind: "diff" }), note("pi l’a calculée sur les arguments préparés ; les modifications de la session sont dans l’atelier, panneau « Modifications ».")];
	}
	if (tool === "codemode") return [fileBlock("Sortie du script", output, { kind: "result" })];
	return [fileBlock(message.isError === true ? "Erreur" : "Résultat", output, { kind: "result" })];
}

/** The measure a line says of a call once its result came, by its kind; nothing when there is none. */
export function measureOf(tool, message, args) {
	const output = outputOf(message);
	if (message.isError === true) return "";
	switch (tool) {
		case "read": return `${grouped(linesIn(output))} lignes`;
		case "write": return typeof args?.content === "string" ? `${grouped(linesIn(args.content))} lignes écrites` : "";
		case "edit": { const delta = deltaOf(message.details?.diff); return delta ? deltaText(delta) : ""; }
		case "grep": case "find": case "ls": return `${grouped(linesIn(output))} ${tool === "ls" ? "entrées" : tool === "find" ? "fichiers" : "lignes"}`;
		case "todo": {
			const todos = Array.isArray(args?.todos) ? args.todos : [];
			return `${grouped(todos.filter((todo) => todo?.status === "completed").length)}/${grouped(todos.length)}`;
		}
		default: return "";
	}
}
