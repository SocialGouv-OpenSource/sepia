/**
 * One supervisor-issued model capability, shared by its connected worker channels.
 * No listener, credential loading, provider lookup or worker identity comes from a request.
 * The supervisor must provide private connected sockets and revoke the previous owner.
 * This component is not wired into production launchers yet.
 */
import type { Socket } from "node:net";

export interface ModelRequest {
	readonly model: string;
	readonly messages: readonly unknown[];
	readonly maxTokens: number;
	readonly context?: {systemPrompt?:string;tools?:readonly unknown[]};
}

/** A trusted adapter normalizes messages and supplies credentials outside the worker. */
export interface ModelOperation {
	readonly events: AsyncIterable<unknown>;
	/** Resolves/rejects only when all underlying provider work has stopped, not just its iterator. */
	readonly settled: Promise<void>;
}
/** The optional host guard survives synchronous work that delays abort timers.
 * It must never enter the wire request or provider process. */
export type ModelAdapter = (request: ModelRequest, signal: AbortSignal, current?: () => boolean) => ModelOperation;

export interface ModelScope {
	readonly models: ReadonlyMap<string, ModelAdapter>;
	/** Host-owned dispatcher for bounded live authority; never supplied by a worker. */
	readonly resolveModel?: (name: string) => ModelAdapter | undefined;
	readonly maxConnections: number;
	readonly maxActive: number;
	readonly requestBytes: number;
	readonly responseBytes: number;
	readonly frameBytes: number;
	readonly maxTokens: number;
	readonly requestMs: number;
	readonly leaseMs: number;
}

type Code = "request" | "model" | "deadline" | "response" | "provider";

export interface ModelLease {
	/** Called only by the trusted lifecycle owner, never from a worker protocol message. */
	attach(socket: Socket): void;
	revoke(): void;
}

const integer = (value: number, maximum: number): boolean => Number.isSafeInteger(value) && value > 0 && value <= maximum;
const modelName = (name: string): boolean => typeof name === "string" && name.length > 0 && name.length <= 256 && !/[\x00-\x20\x7f]/.test(name);

// A connected socket can carry only the first capability assigned by the supervisor.
const ownedSockets = new WeakSet<Socket>();
const terminal = { type: "end" };
const terminalBytes = Buffer.byteLength(`${JSON.stringify(terminal)}\n`);

export function modelLease(scope: ModelScope): ModelLease {
	// Snapshot once, then validate the exact authority that will be used.
	const { models: givenModels, resolveModel, maxConnections, maxActive, requestBytes, responseBytes, frameBytes, maxTokens, requestMs, leaseMs } = scope;
	if (!integer(maxConnections, 10_000) || !integer(maxActive, 32) || maxActive > maxConnections ||
		!integer(requestBytes, 4 << 20) || !integer(responseBytes, 64 << 20) || !integer(frameBytes, 4 << 20) || frameBytes > responseBytes || frameBytes < terminalBytes ||
		!integer(maxTokens, 1_000_000) || !integer(requestMs, 300_000) || !integer(leaseMs, 3_600_000)) {
		throw new Error("SEPIA_MODEL_SCOPE_INVALID");
	}
	const models = new Map<string, ModelAdapter>();
	let entries = 0;
	for (const [name, adapter] of givenModels) {
		if (++entries > 64 || !modelName(name) || typeof adapter !== "function") throw new Error("SEPIA_MODEL_SCOPE_INVALID");
		models.set(name, adapter);
	}
	if (models.size === 0) throw new Error("SEPIA_MODEL_SCOPE_INVALID");
	let revoked = false;
	let attached = 0;
	const active = new Set<{ socket: Socket; abort: AbortController }>();
	const expiresAt = performance.now() + leaseMs;
	const expiry = setTimeout(revoke, leaseMs);
	expiry.unref();
	function revoke(): void {
		revoked = true;
		clearTimeout(expiry);
		for (const channel of active) {
			channel.abort.abort();
			channel.socket.destroy();
		}
	}

	function attach(socket: Socket): void {
		if (ownedSockets.has(socket)) return;
		ownedSockets.add(socket);
		// Both accepted and malformed connections consume the finite lifetime budget.
		if (socket.destroyed || socket.remoteAddress !== undefined || revoked || attached >= maxConnections || active.size >= maxActive) {
			socket.destroy();
			return;
		}
		attached++;
		const abort = new AbortController();
		const channel = { socket, abort };
		active.add(channel);
		let started = false;
		let ended = false;
		let closed = false;
		let finished = true;
		let pending = Buffer.alloc(requestBytes);
		let received = 0;
		let sent = 0;
		const dispatchBy = Math.min(expiresAt, performance.now() + requestMs);
		const deadline = setTimeout(() => fail("deadline"), requestMs);
		deadline.unref();
		function release(): void {
			if (!closed || !finished) return;
			clearTimeout(deadline);
			active.delete(channel);
		}
		function fail(code: Code): void {
			if (ended) return;
			ended = true;
			pending = Buffer.alloc(0);
			clearTimeout(deadline);
			abort.abort();
			// Diagnostics are fixed codes. Provider exceptions and request bytes never enter them.
			if (!socket.destroyed) {
				socket.end(`${JSON.stringify({ type: "error", code })}\n`);
				const close = setTimeout(() => socket.destroy(), 100);
				close.unref();
				socket.once("close", () => clearTimeout(close));
			}
		}
		socket.on("error", () => { abort.abort(); });
		// v1 requires the client to keep its write side open until the terminal record.
		// An EOF is cancellation regardless of the accepting server's allowHalfOpen.
		socket.once("end", () => { abort.abort(); socket.destroy(); });
		socket.once("close", () => {
			ended = true;
			closed = true;
			pending = Buffer.alloc(0);
			abort.abort();
			// Release requires actual provider settlement as well as a closed transport.
			release();
		});
		socket.on("data", (bytes: Buffer) => {
			if (ended) return;
			if (started) { fail("request"); return; }
			if (received + bytes.length > requestBytes) { fail("request"); return; }
			bytes.copy(pending, received);
			received += bytes.length;
			const end = bytes.indexOf(10);
			if (end < 0) return;
			if (end !== bytes.length - 1) { fail("request"); return; }
			let request: ModelRequest;
			try {
				const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(pending.subarray(0, received - 1)));
				if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
				const data = input as Record<string, unknown>;
				if (Object.keys(data).filter(k=>k!=="context").sort().join(",") !== "maxTokens,messages,model,version" || data.version !== 1 ||
					typeof data.model !== "string" || !modelName(data.model) || !Array.isArray(data.messages) || data.messages.length === 0 || data.messages.length > 1024 ||
					typeof data.maxTokens !== "number" || !integer(data.maxTokens, maxTokens)) throw new Error();
				let context:ModelRequest["context"];
    if(data.context!==undefined){
     const c=data.context as Record<string,unknown>;
     if(!c||typeof c!=="object"||Array.isArray(c)||Object.keys(c).some(k=>k!=="systemPrompt"&&k!=="tools")||c.systemPrompt!==undefined&&(typeof c.systemPrompt!=="string"||c.systemPrompt.length>1<<20)||c.tools!==undefined&&(!Array.isArray(c.tools)||c.tools.length>256))throw new Error();
     if(Array.isArray(c.tools)&&c.tools.some((t:any)=>!t||typeof t!=="object"||Array.isArray(t)||Object.keys(t).some(k=>!['name','description','parameters'].includes(k))||typeof t.name!=="string"||t.name.length>256||!t.name||typeof t.description!=="string"||t.description.length>65536||!t.parameters||typeof t.parameters!=="object"||Array.isArray(t.parameters)))throw new Error();
     context={...(c.systemPrompt!==undefined?{systemPrompt:c.systemPrompt as string}:{}),...(c.tools!==undefined?{tools:c.tools as unknown[]}: {})};
    }
    // Messages and tool schemas are data, never provider transport options.
				request = { model: data.model, messages: data.messages, maxTokens: data.maxTokens, ...(context?{context}:{}) };
			} catch { fail("request"); return; }
			pending = Buffer.alloc(0);
			let adapter: ModelAdapter | undefined;
			try { adapter = resolveModel ? resolveModel(request.model) : models.get(request.model); } catch { fail("model"); return; }
			if (!adapter) { fail("model"); return; }
			started = true;
			finished = false;
			void stream(adapter, request);
		});

		async function write(value: unknown): Promise<void> {
			if (ended || abort.signal.aborted) throw new Error();
			const line = `${JSON.stringify(value)}\n`;
			const size = Buffer.byteLength(line);
			if (size > frameBytes || sent + size > responseBytes) { fail("response"); throw new Error(); }
			sent += size;
			await new Promise<void>((resolve, reject) => {
				const cancelled = (): void => reject(new Error());
				abort.signal.addEventListener("abort", cancelled, { once: true });
				socket.write(line, (error) => {
					abort.signal.removeEventListener("abort", cancelled);
					if (error) reject(error); else resolve();
				});
			});
		}
		async function stream(adapter: ModelAdapter, request: ModelRequest): Promise<void> {
			let settled: Promise<boolean> | undefined;
			try {
				const operation = adapter(request, abort.signal, () => {
					if (ended || revoked) return false;
					if (performance.now() < dispatchBy) return true;
					if (dispatchBy === expiresAt) revoke();
					else fail("deadline");
					return false;
				});
				// Observe rejection immediately, even while the iterator is stalled.
				settled = operation.settled.then(() => true, () => { fail("provider"); return false; });
				for await (const event of operation.events) await write({ type: "event", event });
				if (!await settled) throw new Error();
				await write(terminal);
				ended = true;
				socket.end(() => socket.destroy());
			} catch { fail("provider"); }
			finally {
				// Iterator return() is not evidence that an independent producer stopped.
				await settled;
				finished = true;
				release();
			}
		}
	}
	return { attach, revoke };
}
