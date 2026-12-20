// Called only in the component worker. No host functions, extensions, module
// loader, event loop or handles to application objects are given to a guest.
// Each render gets a new VM. Only a bounded JSON string comes back out.
const prelude = String.raw`
"use strict";
(({ data, local, event, value = null, state, locale, theme, selection = null }) => {
	const stringify = JSON.stringify;
	function h(kind, props, ...children) {
		const fields = { ...props };
		const items = children.flat(Infinity).filter(c => c != null && typeof c !== "boolean");
		if (typeof kind === "function") return kind({ ...fields, children: items });
		if (["stack","grid","row","tabs","fold"].includes(kind)) {
			if (children.length) fields.children = items.map(c => typeof c === "object" ? c : { kind: "text", text: String(c) });
		} else if (items.length) {
			fields[kind === "button" ? "label" : "text"] = items.join("");
		}
		if (kind === "button" && fields.event !== undefined) {
			fields.action = "event";
			fields.target = fields.event;
			delete fields.event;
		}
		if (kind === "button" && fields.transform !== undefined) {
			fields.action = "transform";
			fields.target = fields.transform;
			delete fields.transform;
		}
		if (kind === "button" && fields.insert !== undefined) {
			fields.action = "insert";
			fields.text = fields.insert;
			delete fields.insert;
		}
		return { ...fields, kind };
	}
	const view = (() => {
`;

export async function evaluate({ QuickJS, Intrinsics }, wasm, script, input) {
	const payload = JSON.stringify(input);
	if (typeof script !== "string" || script.length > 12000 || !payload || payload.length > 65536) return { error: "limit" };
	let vm, handle, interrupted = false, ticks = 0;
	try {
		// EVAL here lets QuickJS parse the source inside Wasm. It grants no
		// evaluation facility to the browser or the page.
		const features = Intrinsics;
		let deadline = Infinity;
		vm = await QuickJS.create({
			wasm,
			intrinsics: features.EVAL | features.JSON | features.MAP_SET | features.REGEXP,
			memoryLimit: 4 * 1024 * 1024,
			maxStackSize: 128 * 1024,
			wasi: () => ({ fd_write: () => 8 }),
			interruptHandler: () => (interrupted ||= ++ticks > 200 || performance.now() >= deadline),
		});
		const source = prelude + script + "\n})();\nreturn stringify(selection === null ? {view,state} : {view});\n})(JSON.parse(" + JSON.stringify(payload) + "));";
		// Compiling and instantiating the fixed engine is outside the guest's budget.
		deadline = performance.now() + 100;
		handle = vm.evalCode(source, "component.js");
		if (interrupted) return { error: "limit" };
		if (!handle.isString) return { error: "output" };
		const json = handle.toString();
		return json.length <= 24576 ? { json } : { error: "limit" };
	} catch (cause) {
		// A thrown value, message or stack can contain user input. Only report
		// the category and position in the user's code.
		const line = Number(/component\.js:(\d+)/.exec(cause?.stack ?? "")?.[1]) - (prelude.split("\n").length - 1);
		const error = interrupted ? "limit" : cause?.name === "SyntaxError" ? "syntax" : "failed";
		cause?.dispose?.();
		return { error, line: line > 0 && line <= script.split("\n").length ? line : undefined };
	} finally {
		handle?.dispose();
		vm?.dispose();
	}
}
