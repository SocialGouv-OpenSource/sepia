/** The component worker has its own import graph, separate from the page.
 * No request path is resolved as a filename. QuickJS is the same pinned copy
 * shipped by the Pi runtime, also in the standalone package's dependency tree. */
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { CSP } from "./security.ts";

const ENTRY = "/studio-js/worker.js";
const WASM = "/studio-js/quickjs.wasm";
const FILES = new Map([
	[ENTRY, "./components/worker.js"], ["/studio-js/engine.js", "./components/engine.js"],
	["/studio-js/index.js", "dist/index.js"], ["/studio-js/wasi-shim.js", "dist/wasi-shim.js"],
	["/studio-js/version.js", "dist/version.js"], ["/studio-js/extensions.js", "dist/extensions.js"],
	[WASM, "quickjs.wasm"],
]);
export const COMPONENT_ROUTES = Object.freeze([...FILES.keys()]);
// For the worker entry only. Its parent page retains the ordinary policy.
// This worker gets its engine as bytes, not through a network connection.
const WORKER_POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export function componentAsset(route: string) {
	const file = FILES.get(route);
	if (!file) return;
	try {
		const url = file.startsWith("./") ? new URL(file, import.meta.url) :
			new URL(file, pathToFileURL(createRequire(import.meta.resolve("@earendil-works/pi-coding-agent")).resolve("quickjs-wasi/package.json")));
		const read = readRegularBytes(fileURLToPath(url), route === WASM ? 1024 * 1024 : 256 * 1024, { follow: false });
		if ("bytes" in read) return {
			bytes: read.bytes, type: route === WASM ? "application/wasm" : "text/javascript; charset=utf-8",
			policy: route === ENTRY ? WORKER_POLICY : CSP,
		};
	} catch { /* Missing an optional asset leaves the page and ordinary widgets usable. */ }
}
