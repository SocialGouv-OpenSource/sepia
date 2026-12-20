export function evaluate(engine: typeof import("quickjs-wasi"), wasm: Uint8Array, script: string, input: unknown):
	Promise<{ json?: string; error?: string; line?: number }>;
