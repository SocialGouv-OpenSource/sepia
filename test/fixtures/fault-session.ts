/** The real RPC transport shared by provider-fault tests and the launcher census. */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { piStart } from "../pi-under-test.ts";
import type { Sandbox } from "../e2e/harness.ts";
const SETTLE_MS = Number(process.env.SEPIA_E2E_TIMEOUT_MS) || 60_000;

type ProtocolRecord = { type?: string; id?: string; [key: string]: unknown };
interface AssistantSeen {
	stopReason: string;
	errorMessage: string | undefined;
	text: string;
	toolCalls: string[];
}

export function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.flatMap((block) => (block?.type === "text" ? [String(block.text)] : [])).join("\n");
}

/**
 * A pi in RPC mode with the test as its user, keeping every byte it writes: the harness's Session
 * keeps the tail of the error output alone, and a leak may come early.
 */
export class RpcSession {
	stdout = "";
	stderr = "";
	readonly records: ProtocolRecord[] = [];
	private readonly child: ChildProcessWithoutNullStreams;
	private settles = 0;
	private requests = 0;
	private exited: string | undefined;
	private closed: Promise<void>;
	private readonly pending = new Map<string, { resolve: (data: unknown) => void; reject: (error: Error) => void }>();
	private readonly wakers = new Set<() => void>();

	constructor(box: Sandbox, args: string[]) {
		const start = piStart(["--mode", "rpc", ...args]);
		this.child = spawn(start.program, start.args, { cwd: box.project, env: box.env, stdio: ["pipe", "pipe", "pipe"] });
		let buffer = "";
		this.child.stdout.setEncoding("utf8");
		this.child.stderr.setEncoding("utf8");
		this.child.stdout.on("data", (chunk: string) => {
			this.stdout += chunk;
			buffer += chunk;
			let end = buffer.indexOf("\n");
			while (end >= 0) {
				this.handle(buffer.slice(0, end));
				buffer = buffer.slice(end + 1);
				end = buffer.indexOf("\n");
			}
		});
		this.child.stderr.on("data", (chunk: string) => {
			this.stderr += chunk;
		});
		this.child.stdin.on("error", () => {});
		this.closed = new Promise((resolve) => {
			this.child.on("close", (code, signal) => {
				this.exited = `pi exited (code ${code}, signal ${signal})\n${this.stderr.slice(-2000)}`;
				for (const waiter of this.pending.values()) waiter.reject(new Error(this.exited));
				this.pending.clear();
				this.wake();
				resolve();
			});
		});
	}

	private wake(): void {
		for (const waker of this.wakers) waker();
	}

	private handle(line: string): void {
		if (!line.trim()) return;
		let record: ProtocolRecord;
		try {
			record = JSON.parse(line) as ProtocolRecord;
		} catch {
			return;
		}
		this.records.push(record);
		if (record.type === "response" && typeof record.id === "string") {
			const waiter = this.pending.get(record.id);
			if (waiter) {
				this.pending.delete(record.id);
				if (record.success) waiter.resolve(record.data);
				else waiter.reject(new Error(`RPC ${String(record.command)} failed: ${String(record.error)}`));
			}
		} else if (record.type === "extension_ui_request" && ["select", "confirm", "input", "editor"].includes(String(record.method))) {
			// No question is expected in bypass mode: one that comes is cancelled, and stays in the records.
			this.write({ type: "extension_ui_response", id: record.id, cancelled: true });
		} else if (record.type === "agent_settled") {
			this.settles++;
		}
		this.wake();
	}

	private write(record: unknown): void {
		if (this.exited || this.child.stdin.destroyed) return;
		this.child.stdin.write(`${JSON.stringify(record)}\n`);
	}

	request(command: Record<string, unknown>): Promise<unknown> {
		if (this.exited) return Promise.reject(new Error(this.exited));
		const id = `fault-${++this.requests}`;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.write({ ...command, id });
		});
	}

	/** Wait until `holds`, or fail after `timeoutMs` with what was seen. */
	until(holds: () => boolean, what: string, timeoutMs = SETTLE_MS): Promise<void> {
		return new Promise((resolve, reject) => {
			const check = () => {
				if (holds()) {
					clearTimeout(timer);
					this.wakers.delete(check);
					resolve();
				} else if (this.exited) {
					clearTimeout(timer);
					this.wakers.delete(check);
					reject(new Error(`${what}: ${this.exited}`));
				}
			};
			const timer = setTimeout(() => {
				this.wakers.delete(check);
				reject(new Error(`Timed out after ${timeoutMs} ms waiting for ${what}.\n${JSON.stringify(this.assistants(), null, 1)}\n${this.stderr.slice(-2000)}`));
			}, timeoutMs);
			this.wakers.add(check);
			check();
		});
	}

	/** Send a prompt and wait for the run it starts to settle. A fast run can settle before the acknowledgement: settles are counted from before the send. */
	async prompt(text: string): Promise<void> {
		const target = this.settles + 1;
		const sent = this.request({ type: "prompt", message: text });
		const data = (await sent) as { disposition?: string } | undefined;
		if (data?.disposition === "handled") return;
		await this.until(() => this.settles >= target, `the run of ${JSON.stringify(text)} to settle`);
	}

	/** Send a prompt without waiting for its run; resolves with the number of settles to wait for. */
	async startPrompt(text: string): Promise<number> {
		const target = this.settles + 1;
		await this.request({ type: "prompt", message: text });
		return target;
	}

	waitForSettles(target: number, timeoutMs = SETTLE_MS): Promise<void> {
		return this.until(() => this.settles >= target, `${target} settled runs`, timeoutMs);
	}

	/** Every assistant message pi finished, in order. */
	assistants(): AssistantSeen[] {
		return this.records.flatMap((record) => {
			if (record.type !== "message_end") return [];
			const message = record.message as { role?: string; content?: unknown; stopReason?: string; errorMessage?: string } | undefined;
			if (message?.role !== "assistant") return [];
			const content = Array.isArray(message.content) ? message.content : [];
			return [{ stopReason: String(message.stopReason), errorMessage: message.errorMessage, text: textOf(message.content), toolCalls: content.flatMap((block: { type?: string; name?: string }) => (block?.type === "toolCall" ? [String(block.name)] : [])) }];
		});
	}

	toolResults(): { toolName: string; isError: boolean; text: string }[] {
		return this.records.flatMap((record) => {
			if (record.type !== "message_end") return [];
			const message = record.message as { role?: string; content?: unknown; toolName?: string; isError?: boolean } | undefined;
			return message?.role === "toolResult" ? [{ toolName: String(message.toolName), isError: message.isError === true, text: textOf(message.content) }] : [];
		});
	}

	ofType(type: string): ProtocolRecord[] {
		return this.records.filter((record) => record.type === type);
	}

	/** Close the input, then end the process if it lingers. Resolves once its outputs are closed. */
	async close(): Promise<void> {
		if (!this.exited) {
			this.child.stdin.end();
			const timer = setTimeout(() => this.child.kill("SIGTERM"), 5_000);
			const hard = setTimeout(() => this.child.kill("SIGKILL"), 10_000);
			await this.closed;
			clearTimeout(timer);
			clearTimeout(hard);
		}
	}
}
