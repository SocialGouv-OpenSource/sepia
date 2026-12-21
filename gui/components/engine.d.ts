export function evaluate(engine: typeof import("quickjs-wasi"), wasm: import("quickjs-wasi").QuickJSOptions["wasm"], script: string, input: unknown):
	Promise<{ json?: string; error?: string; line?: number }>;
