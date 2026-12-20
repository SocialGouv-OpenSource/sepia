// The only entry point allowed to compile Wasm. The page supplies the engine
// bytes separately so this worker needs no network or other data connections.
import { QuickJS, Intrinsics } from "./index.js";
import { evaluate } from "./engine.js";

let module;
self.onmessage = async ({ data }) => {
	try {
		if (!module) module = await WebAssembly.compile(data.engine);
		const result = await evaluate({ QuickJS, Intrinsics }, module, data.script, data.input);
		self.postMessage(result);
	} catch {
		self.postMessage({ error: "unavailable" });
	}
};
