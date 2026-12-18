/** Explicit strict CLI task operations share the GUI's proven command adapter. */
import { randomInt } from "node:crypto";
import { join } from "node:path";
import { readRegularBytes, withNoLeaseWait } from "../extensions/shared/regular-file.ts";
import { HEAD_BYTES } from "../gui/sessions.ts";
import type { Readable, Writable } from "node:stream";
import { isatty } from "node:tty";
import { markOf } from "../extensions/shared/change.ts";
import { printable, showsAsItself } from "../extensions/shared/visible.ts";
import { tr } from "../extensions/shared/words.ts";
import type { RecordData } from "../gui/dialogs.ts";
import { GuiError, object } from "../gui/protocol.ts";
import { SessionFailure, sessionDiagnostic } from "./native-session.ts";
import { ThreadChild } from "../gui/child.ts";
import type { SessionController } from "./session-controller.ts";
export interface TaskCLIAction {mode:"tasks";session:string;action:"list"|"launch"|"inspect"|"release"|"delete-archive";id?:string;revision?:string}
export async function startTaskCLI(options:{controller:SessionController;project:string;action:TaskCLIAction;language:"en"|"fr";output:Writable;signal:AbortSignal}):Promise<number>{
 const {controller,project,action}=options,paths=controller.paths(project),file=join(paths.sessions,action.session);
 const invocation=await controller.open(project,["--mode","rpc","--no-mcp"],["--session-dir",paths.sessions,"--session",file],options.language);
 let child:ThreadChild;
 child=new ThreadChild({launch:()=>invocation,cwd:"/",env:{SEPIA_LANGUAGE:options.language},file,emit:record=>{
  // Headless mode cannot answer a new permission question. Refuse it instead of
  // accepting a wider mode or leaving an unattended worker waiting forever.
  if(record.type==="dialogs"&&Array.isArray(record.dialogs))for(const dialog of record.dialogs)if(dialog&&typeof dialog.id==="string")child.dialogs.answer({type:"extension_ui_response",id:dialog.id,cancelled:true});
 }});
 const stop=()=>{void child.stop();};options.signal.addEventListener("abort",stop,{once:true});
 try{
  if(options.signal.aborted)throw new Error("SEPIA_TASK_REFUSED");await child.trust("/opt/sepia/pkg");
  const tasks=controller.tasks(project,file);
  if(action.action==="launch"){
   const launched=await child.taskWorkspace(action.id!,tasks);const result=await launched.finished;
   options.output.write(JSON.stringify(result)+"\n");
   const records=Array.isArray(result.records)?result.records:[result.record];
   return records.length===action.id!.split(",").length&&records.every(record=>record?.outcome==="completed"&&record.phase==="settled"&&record.publication==="confirmed")?0:3;
  }
  if(action.action==="list"){options.output.write(JSON.stringify({version:1,attempts:tasks.list()})+"\n");return 0;}
  const record=tasks.list().find(r=>r.native===action.id);if(!record)throw new Error("SEPIA_TASK_REFUSED");
  const binding={run:record.run,task:record.task,claim:record.claim,actor:record.actor};
  options.output.write(JSON.stringify(await tasks.manage(binding,action.action,action.revision))+"\n");return 0;
 }finally{options.signal.removeEventListener("abort",stop);await child.stop();}
}

export interface MemoryCLIAction { mode: "memory"; session: string }
type MemoryOptions = { language: "en" | "fr"; output: Writable; signal: AbortSignal };
type MemoryChild = Pick<ThreadChild, "trust" | "command" | "stop" | "exitCode" | "exitSignal"> & { dialogs: Pick<ThreadChild["dialogs"], "answer"> };
type Question = { id: string; options?: string[]; confirmation?: string };
const memoryRefused = (): never => { throw new Error("SEPIA_MEMORY_CLI_REFUSED"); };

export function requireMemoryTTY(output: Writable): void {
	if (output !== process.stdout || !isatty(0) || !isatty(1)) throw new Error("SEPIA_MEMORY_TTY_REQUIRED");
}

// A v3 header alone does not mean opening is passive. The SDK backfills
// missing thinking settings and initializes a branch without a conversation.
// Follow just the final chain, scanning backward without retaining message data.
function initializedBranch(bytes: Buffer, first: number): boolean {
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
	let expected: string | null | undefined;
	let conversation = false, thinking = false;
	for (let end = bytes.length; end > first && expected !== null;) {
		const start = bytes.lastIndexOf(10, end - 1) + 1;
		if (start < first) return false;
		const line = decoder.decode(bytes.subarray(start, end));
		end = start - 1;
		if (!line.trim()) continue;
		const entry: unknown = JSON.parse(line);
		if (!object(entry) || typeof entry.id !== "string") return false;
		if (expected !== undefined && entry.id !== expected) continue;
		if (entry.parentId !== null && typeof entry.parentId !== "string") return false;
		expected = entry.parentId;
		if (entry.type === "thinking_level_change") thinking = true;
		if (entry.type === "message" && object(entry.message) && (entry.message.role === "user" || entry.message.role === "assistant")) conversation = true;
		if (conversation && thinking) return true;
	}
	return false;
}

/** Existing current-format sessions only. Opening an empty file can initialize
 * it, and Pi rewrites an old transcript before it handles the command. */
export function memorySession(file: string): boolean {
	const head = withNoLeaseWait(() => readRegularBytes(file, 64 << 20, { follow: false }));
	if (!("bytes" in head)) return false;
	const end = head.bytes.indexOf(10);
	if (end <= 0 || end >= HEAD_BYTES) return false;
	try {
		const line = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(head.bytes.subarray(0, end));
		const header: unknown = JSON.parse(line);
		return object(header) && header.type === "session" && header.version === 3 && header.cwd === "/project"
			&& typeof header.id === "string" && header.id.length <= 256 && /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(header.id)
			&& typeof header.timestamp === "string" && header.timestamp.length <= 64 && Number.isFinite(Date.parse(header.timestamp))
			&& initializedBranch(head.bytes, end + 1);
	} catch { return false; }
}

export async function startMemoryCLI(options: MemoryOptions & { controller: SessionController; project: string; action: MemoryCLIAction }): Promise<number> {
	const { controller, project, action, signal, output, language } = options;
	requireMemoryTTY(output);
	if (signal.aborted) return memoryRefused();
	const paths = controller.paths(project), file = join(paths.sessions, action.session);
	if (!paths.holds(file) || !memorySession(file)) return memoryRefused();
	const invocation = await controller.open(project, ["--mode", "rpc", "--no-mcp"], ["--session-dir", paths.sessions, "--session", file], language);
	if (signal.aborted) { invocation.models?.revoke(); return memoryRefused(); }
	return runMemoryUI({ input: process.stdin, output, language, signal }, emit =>
		new ThreadChild({ launch: () => invocation, cwd: "/", env: { SEPIA_LANGUAGE: language }, file, emit }));
}

/** Strip only the presentation mark already checked by DialogQueue. Literal text,
 * including a lookalike mark, remains visible. Prefix every continuation line. */
function memoryText(record: RecordData, text: unknown): string {
	if (typeof text !== "string" || !text.length || text.length > 200_128) return memoryRefused();
	const mark = markOf(text);
	const value = mark && object(record.sepiaPresentation) && mark.id === record.sepiaPresentation.id ? mark.title : text;
	return "│ " + printable(value).replaceAll("\n", "\n│ ") + "\n";
}

/** The worker and terminal can use different languages. Match the complete
 * final wire menu in either catalog, never words inside a source or title. */
function isMemoryApproval(options: readonly unknown[]): boolean {
	return options.length === 2 && ["en", "fr"].some(SEPIA_LANGUAGE => {
		const env = { SEPIA_LANGUAGE };
		return options[0] === tr("dialog.cancel", {}, env)
			&& (options[1] === tr("dialog.memorySave", {}, env) || options[1] === tr("dialog.memoryRemove", {}, env));
	});
}

function memoryQuestion(record: RecordData, write: (text: string) => void, language: "en" | "fr"): Question {
	const { id, method, options, placeholder } = record;
	if (typeof id !== "string" || !id || id.length > 256) return memoryRefused();
	let body = memoryText(record, record.title);
	const env = { SEPIA_LANGUAGE: language };
	const question: Question = { id };
	if (method === "select") {
		if (!Array.isArray(options) || !options.length || options.length > 8 || new Set(options).size !== options.length) return memoryRefused();
		question.options = options.map((option, i) => {
			if (typeof option !== "string" || !option || option.length > 8192) return memoryRefused();
			if (i === 1 && isMemoryApproval(options)) {
				// Canonical TTY reads may split a single paste into many lines.
				// Require this preview's one-use code instead of a menu number.
				question.confirmation = String(randomInt(100_000, 1_000_000));
				body += "  " + tr("console.memoryConfirm", { code: question.confirmation, label: option }, env) + "\n";
			} else body += "  " + (i + 1) + ") " + printable(option).replaceAll("\n", "\n     │ ") + "\n";
			return option;
		});
	} else if (method === "input") {
		if (placeholder !== undefined) body += memoryText({}, placeholder);
	} else return memoryRefused();
	write("\n" + body + "  ↵ " + tr("dialogs.cancel", {}, env) + "\n" + tr("dialogs.yourAnswer", {}, env) + " > ");
	return question;
}

/** One proven command, with the terminal in its ordinary line mode. The terminal
 * never reaches the worker. No queued answers, default choice or automatic retry. */
export async function runMemoryUI(options: MemoryOptions & { input: Readable }, launch: (emit: (record: RecordData) => void) => MemoryChild): Promise<number> {
	const { input, output, signal, language } = options;
	let child: MemoryChild;
	let active = false, ended = false, cancelled = false, warning = false;
	let approved = false, answered = false;
	const deferred: string[] = [];
	let pending: Question | undefined, bytes = Buffer.alloc(0);
	let questions = 0, notices = 0, remaining = 2 << 20;
	const stop = () => {
		if (ended) return;
		ended = true;
		void child.stop().catch(() => {});
	};
	const write = (text: string, defer = false) => {
		remaining -= Buffer.byteLength(text);
		if (remaining < 0 || !output.writable) return memoryRefused();
		if (defer) deferred.push(text);
		else output.write(text);
	};
	const emit = (record: RecordData) => {
		if (ended) return;
		try {
			if (record.type === "dialogs") {
				// An answer synchronously removes its question. Any other change
				// while reading (expiry included) invalidates the partial line.
				const list = record.dialogs;
				if (pending || !Array.isArray(list)) return stop();
				if (!list.length) return;
				if (!active || cancelled || approved || list.length !== 1 || !object(list[0]) || ++questions > 128) return stop();
				pending = memoryQuestion(list[0], write, language);
			} else if (record.type === "extension_error" || record.type === "record_skipped") {
				stop();
			} else if (active && record.type === "extension_ui_request" && record.method === "notify") {
				if (++notices > 16) return stop();
				const failed = record.notifyType === "warning" || record.notifyType === "error";
				warning ||= failed;
				// A successful RPC reply precedes native publication and cleanup.
				write(memoryText(record, record.message), !failed);
			}
		} catch { stop(); }
	};
	const read = (chunk: unknown) => {
		if (ended) return;
		try {
			if (!pending || !Buffer.isBuffer(chunk) || bytes.length + chunk.length > 1025) return stop();
			bytes = Buffer.concat([bytes, chunk]);
			const end = bytes.indexOf(10);
			if (end === -1) return;
			if (end !== bytes.length - 1) return stop();
			const line = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, end));
			if (!showsAsItself(line)) return stop();
			const { id, options, confirmation } = pending;
			pending = undefined;
			bytes = Buffer.alloc(0);
			const value = confirmation && options
				? (line === confirmation ? options[1] : undefined)
				: options ? (/^[1-8]$/.test(line) ? options[Number(line) - 1] : undefined) : line;
			cancelled = !value;
			approved = !!confirmation && !!value;
			child.dialogs.answer({ type: "extension_ui_response", id, ...(cancelled ? { cancelled: true } : { value }) });
		} catch { stop(); }
	};
	child = launch(emit);
	const timer = setTimeout(stop, 300_000);
	signal.addEventListener("abort", stop, { once: true });
	input.on("error", stop).on("end", stop).on("close", stop).on("data", read);
	output.on("error", stop).on("close", stop);
	try {
		if (signal.aborted || !input.readable || !output.writable) return memoryRefused();
		await child.trust("/opt/sepia/pkg");
		if (ended) return memoryRefused();
		active = true;
		const result = await child.command({ type: "prompt", message: "/memory" });
		if (ended || pending || !questions && !notices || !object(result) || result.disposition !== "handled") return memoryRefused();
		answered = true;
	} catch (error) {
		// During trust, ThreadChild maps the native admission pipe to GUI
		// codes. Preserve those statuses without reading any worker message.
		if (!active && error instanceof GuiError) {
			for (const kind of ["BUSY", "CAPACITY", "RECOVERY", "CHANGED"] as const) {
				const failure = new SessionFailure(kind);
				if (sessionDiagnostic(failure)?.code === error.said.code) throw failure;
			}
		}
		throw error;
	} finally {
		ended = true;
		clearTimeout(timer);
		signal.removeEventListener("abort", stop);
		input.pause().off("data", read).off("error", stop).off("end", stop).off("close", stop);
		let clean = false;
		try {
			// EOF lets Pi finish normally. A forced teardown may leave the
			// session needing recovery even after a successful command.
			await child.stop(answered ? 15_000 : 300);
			clean = child.exitCode === 0 && child.exitSignal === null;
		} catch { /* Publication is unconfirmed. */ }
		output.off("error", stop).off("close", stop);
		if ((answered || approved) && (!answered || !clean || signal.aborted)) {
			warning = true;
			if (output.writable) output.write(memoryText({}, tr("dialog.memoryUncertain", {}, { SEPIA_LANGUAGE: language })));
		}
	}
	if (!warning) for (const notice of deferred) output.write(notice);
	return warning ? 3 : 0;
}
