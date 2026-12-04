/** Shared by the extension loader and the pinned native ESM adapter. */
import { AsyncLocalStorage } from "node:async_hooks";

// pi may load extensions through a separate TS loader. The symbol makes both
// module instances share context; the native setter still has its own hard cap.
const key = Symbol.for("sepia.model-operation-deadline.v1");
const globals = globalThis as unknown as Record<symbol, AsyncLocalStorage<AbortSignal> | undefined>;
const deadlines = globals[key] ??= new AsyncLocalStorage<AbortSignal>();

export function withModelDeadline<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
	signal.throwIfAborted();
	return deadlines.run(signal, operation);
}

/** Used by the pinned setter immediately before its auth check and model mutation. */
export function modelSignal(): AbortSignal {
	const outer = deadlines.getStore();
	const limit = AbortSignal.timeout(10_000);
	const signal = outer ? AbortSignal.any([outer, limit]) : limit;
	signal.throwIfAborted();
	return signal;
}

/** Only scoped profile transitions may bypass pi's compatibility snapshot guard. */
export function hasModelDeadline(): boolean { return deadlines.getStore() !== undefined; }
