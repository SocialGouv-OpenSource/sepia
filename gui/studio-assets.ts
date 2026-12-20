/** The page and the component worker have separate execution policies.
 * No request path is resolved as a filename. QuickJS is the same pinned copy
 * shipped by the Pi runtime, also in the standalone package's dependency tree. */
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readRegularBytes } from "../extensions/shared/regular-file.ts";
import { CSP } from "./security.ts";

const ENTRY = "/studio-js/worker.js";
const WASM = "/studio-js/quickjs.wasm";
export const COMPONENT_ROUTES = Object.freeze([ENTRY, WASM]);
const WORKER_POLICY = "default-src 'none'; script-src 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; base-uri 'none'; frame-ancestors 'none'";

function asset(file: string, limit: number) {
	const url = file.startsWith("./") ? new URL(file, import.meta.url) :
		new URL(file, pathToFileURL(createRequire(import.meta.resolve("@earendil-works/pi-coding-agent")).resolve("quickjs-wasi/package.json")));
	const read = readRegularBytes(fileURLToPath(url), limit, { follow: false });
	if ("bytes" in read) return read.bytes;
	throw new Error("Component asset unavailable");
}

// WebKit under wails:// accepts a module worker, but cannot load that
// worker's submodules. Serve one ES module on both platforms. This fixed
// graph has unique exports and five named, unaliased imports. Keep exports
// and remove only those exact imports. No widget source enters this step.
const PARTS = ["dist/version.js", "dist/wasi-shim.js", "dist/extensions.js", "dist/index.js",
	"./components/engine.js", "./components/worker.js"];
function workerModule() {
	const imports = new Set([
		"import { createWasiShim } from './wasi-shim.js';",
		"import { loadExtension, initExtension, restoreExtensions, } from './extensions.js';",
		"import { VERSION } from './version.js';",
		'import { QuickJS, Intrinsics } from "./index.js";',
		'import { evaluate } from "./engine.js";',
	]);
	const sections = PARTS.map(file => asset(file, 256 * 1024).toString("utf8").replace(/^import .*$/gm, line => {
		if (!imports.delete(line)) throw new Error("Unexpected component import");
		return "";
	}).replace(/^\/\/# sourceMappingURL=.*$/gm, ""));
	if (imports.size) throw new Error("Missing component import");
	return Buffer.from(sections.join("\n"));
}

export function componentAsset(route: string) {
	try {
		if (route === ENTRY) return { bytes: workerModule(), type: "text/javascript; charset=utf-8", policy: WORKER_POLICY };
		if (route === WASM) return { bytes: asset("quickjs.wasm", 1024 * 1024), type: "application/wasm", policy: CSP };
	} catch { /* Missing an optional asset leaves the page and ordinary widgets usable. */ }
}
