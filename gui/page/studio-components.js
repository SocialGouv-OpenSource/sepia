// An opt-in component sends plain data to a dedicated worker. It never runs
// in the page, gets the API key, or borrows a callback from the GUI.
import { focused, make, rootTheme, set } from "/dom.js";
import { button } from "/controls.js";
import { putText } from "/text.js";
import { t, language } from "/i18n.js";
import { checkedComponentResult, checkedReplacement, contextFlags, initialTimer } from "../../extensions/shared/studio-design.ts";

const box = name => make("div", { class: name });
let worker, engine, epoch = 0, pending, sequence = Promise.resolve();
const mounted = new Set();

function stop() {
	worker?.terminate();
	worker = undefined;
	pending?.();
}
export function disposeComponents() {
	epoch++;
	for (const dispose of mounted) dispose();
	mounted.clear();
	stop();
	sequence = Promise.resolve();
}

async function start() {
	if (engine) return engine;
	const response = await fetch("/studio-js/quickjs.wasm", {
		credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
	});
	if (!response.ok || response.headers.get("content-type") !== "application/wasm") throw new Error();
	const bytes = await response.arrayBuffer();
	if (!bytes.byteLength || bytes.byteLength > 1048576) throw new Error();
	engine = bytes;
	return bytes;
}
// One job per mounted component at most. A slow render or a failed worker
// cannot block the page. A late reply cannot reach a new widget or preview.
function evaluate(script, input, current) {
	const session = epoch;
	async function run() {
		if (!current() || session !== epoch) return;
		try {
			const bytes = worker ? undefined : await start();
			if (!current() || session !== epoch) return;
			worker ??= new Worker("/studio-js/worker.js", { type: "module", credentials: "omit" });
			return await new Promise(resolve => {
				const target = worker;
				const finish = (result, discard) => {
					if (pending !== cancel) return;
					pending = undefined;
					clearTimeout(timeout);
					target.onmessage = target.onerror = target.onmessageerror = null;
					if (discard) stop();
					resolve(result);
				};
				const cancel = () => finish();
				const timeout = setTimeout(() => finish({ error: "limit" }, true), bytes ? 8000 : 1500);
				pending = cancel;
				target.onmessage = e => finish(e.data, e.data?.error === "unavailable");
				target.onerror = target.onmessageerror = e => { e.preventDefault(); finish({ error: "unavailable" }, true); };
				try { target.postMessage({ script, input, engine: bytes }); }
				catch { finish({ error: "unavailable" }, true); }
			});
		} catch { return { error: "unavailable" }; }
	}
	const task = sequence.then(run, run);
	sequence = task.then(() => {}, () => {});
	return task;
}


function diagnostic(b, result, field) {
	const errors = { failed: "studio.jsError.failed", limit: "studio.jsError.limit", syntax: "studio.jsError.syntax", unavailable: "studio.jsError.unavailable" };
	const line = Number.isSafeInteger(result?.line) && result.line >= 1 && result.line <= b.script.split("\n").length ?
		t("studio.jsLine", { line: result.line }) : "";
	// Report a location in the checked output grammar, never the returned
	// data, thrown message, stack, selected text or component state.
	const location = typeof field === "string" && /^result(?:\.[a-zA-Z]+(?:\[\d+\])?){1,12}$/.test(field) ?
		t("studio.jsLocation", { field }) : "";
	return t(Object.hasOwn(errors, result?.error) ? errors[result.error] : "studio.jsError.output") + line + location;
}

// Resolve the next gesture against the last checked view, just as a user
// would. A scenario cannot synthesize a call to a hidden script operation.
function scenarioInput(view, step) {
	if (view.target === step.event && !("value" in step)) {
		if (view.action === "event") return { event: step.event };
		if (view.action === "transform") return { event: step.event, selection: "abc" };
	}
	if (view.key === step.event && "value" in step) {
		const { event, value } = step;
		const allowed = view.kind === "check" ? typeof value === "boolean" && value !== (view.initial ?? false) :
			view.kind === "choice" ? view.items.includes(value) && value !== (view.initial ?? view.items[0]) :
			view.kind === "slider" ? Number.isSafeInteger(value) && value >= view.min && value <= view.max :
			view.kind === "counter" && Number.isSafeInteger(value) && Math.abs(value - (view.initial ?? 0)) === 1;
		if (allowed) return { event, value };
	}
	for (const child of view.children ?? []) {
		const found = scenarioInput(child, step);
		if (found) return found;
	}
}
function containsOutput(view, expected) {
	return (["heading", "text", "badge", "stat", "code"].includes(view.kind) && view.text === expected) ||
		view.children?.some(child => containsOutput(child, expected)) || false;
}
function stepFailure(gesture, problem) {
	return { gesture, problem, reason: t(problem === "event" ? "studio.stepUnavailable" : "studio.stepUnexpected", { gesture }) };
}

// Test an explicit sequence or sample gestures independently in fresh VMs.
// A trial receives no saved input, live facts, selection or host callbacks.
export async function testComponent(b, fields, current) {
	// Keep even the locale and theme independent of the operator's settings.
	const input = { data: {}, local: {}, state: {}, locale: "fr", theme: "light", event: null };
	function sample(field) {
		switch (field?.kind) {
			case "timer": return initialTimer(field);
			case "checklist": return [{ text: "abc", done: false }];
			case "check": return true;
			case "counter": return 2;
			case "slider": return field.min;
			case "split": return field.initial ?? 50;
			case "choice": return field.items[0];
			default: return "abc";
		}
	}
	for (const key of b.inputs ?? []) {
		if (key.startsWith("local.")) input.local[key.slice(6)] = sample(fields.get(key.slice(6))?.control);
		else if (contextFlags.includes(key)) input.data[key] = false;
		else if (key !== "selection") input.data[key] = ["date", "time", "elapsed", "title", "model", "level", "mode", "status", "folder"].includes(key) ? "abc" : 10;
	}
	const cases = [input];
	let view, state = {};
	for (const [gesture, test] of cases.entries()) {
		const result = await evaluate(b.script, test, current);
		if (!current()) return;
		if (!result?.json) {
			const failure = result ?? { error: "unavailable" };
			const line = Number.isSafeInteger(failure.line) && failure.line >= 1 && failure.line <= b.script.split("\n").length ? failure.line : undefined;
			return { gesture, line, problem: failure.error, reason: diagnostic(b, failure) };
		}
		try {
			let replacement;
			if (test.selection) replacement = checkedReplacement(result.json);
			else {
				const parsed = checkedComponentResult(result.json, b.inputs?.includes("selection"), b.actions);
				view = parsed.view;
				// Rendering never commits state. Only a deliberate event does.
				if (test.event !== null) state = parsed.state;
			}
			if (b.scenario) {
				const expected = b.scenario[gesture - 1]?.expect;
				if (expected && (test.selection ? replacement !== expected : !containsOutput(view, expected)))
					return stepFailure(gesture, "expectation");
				const step = b.scenario[gesture];
				if (!step) return;
				const action = scenarioInput(view, step);
				if (!action) return stepFailure(gesture + 1, "event");
				cases.push({ ...input, state, ...action });
				continue;
			}
			if (test !== input) continue;
			function gestures(block) {
				if (cases.length >= 5) return;
				if (block.action === "transform") cases.push({ ...input, event: block.target, selection: "abc" });
				if (block.action === "event") cases.push({ ...input, event: block.target });
				if (block.key) {
					const value = block.kind === "check" ? !block.initial :
						block.kind === "slider" ? (block.initial === block.max ? block.min : block.max) :
						block.kind === "counter" ? (block.initial === 99999 ? 99998 : (block.initial ?? 0) + 1) :
						block.items.find(v => v !== (block.initial ?? block.items[0]));
					if (value !== undefined) cases.push({ ...input, event: block.key, value });
				}
				block.children?.forEach(gestures);
			}
			gestures(view);
		} catch (error) { return { gesture, problem: "output", reason: diagnostic(b, undefined, error?.field) }; }
	}
}

export function codeDetails(b, fields) {
	const details = make("details", { class: "sc-details" });
	const reads = (b.inputs ?? []).map(key => {
		if (key === "selection") return t("studio.selectionRead");
		if (key.startsWith("local.")) {
			const match = fields?.get(key.slice(6));
			if (!match) return key;
			const { control, source } = match;
			return control.label + " (" + key + ") · " + source.id + "." + control.key;
		}
		return t("studio.binding." + key);
	});
	details.append(make("summary", {}, t("studio.jsSource", { label: b.label })),
		make("p", { class: "note" }, t("studio.jsScope")),
		make("p", { class: "note" }, t("studio.jsReads", { keys: reads.join(", ") || t("studio.jsNone") })),
		make("pre", { class: "sc-script" }, b.script));
	if (b.scenario) details.append(make("strong", {}, t("studio.scenario")),
		make("pre", { class: "sc-script" }, JSON.stringify(b.scenario, null, 2)));
	if (b.actions?.length) details.append(make("p", { class: "note" }, t("studio.nativeReads", { actions: b.actions.map(key => t("studio.native." + key)).join(", ") })));
	return details;
}

// Controls may change between renders. Preserve keyboard focus and queued
// gestures only for the same control, including its label and allowed choices.
function identity(control) {
	return JSON.stringify([control.kind, control.key ?? control.target, control.label, control.min, control.max, control.items]);
}

export function component(parent, b, host) {
	const details = codeDetails(b, host.fields);
	if (host.sample) {
		parent.append(details, make("span", { class: "note" }, t("studio.jsSample")));
		return () => {};
	}
	const bar = box("sc-bar"), status = box("sc-status"), output = box("sc-output");
	const toggle = button("", () => change(!active)), reset = button(t("studio.jsReset"), () => change(active, {}));
	let { active, state } = host.value ?? { active: false, state: {} };
	const selectionOwner = {}, gestures = [];
	let controls = new Map(), sections = new Map(), transforming = false, dragging = false;
	let disposed = false, busy = false, failed = false, version = 0, last, timer;
	const refresh = () => {
		putText(toggle, t(active ? "studio.jsPause" : host.preview ? "studio.jsTry" : "studio.jsEnable"));
		set(reset, "hidden", !Object.keys(state).length);
	};
	function change(enabled, memory = state) {
		if (disposed) return;
		version++;
		host.clearSelection(selectionOwner);
		clearTimeout(timer);
		active = enabled;
		state = memory;
		controls = new Map();
		sections = new Map();
		gestures.length = 0;
		transforming = dragging = failed = busy = false;
		last = undefined;
		output.replaceChildren();
		putText(status, "");
		host.save({ active, state });
		refresh();
		if (active) void render(null);
	}
	function inputs() {
		const data = {}, local = {};
		for (const name of b.inputs ?? []) {
			if (name === "selection") continue;
			if (name.startsWith("local.")) local[name.slice(6)] = host.read(name) ?? null;
			else data[name] = host.read(name) ?? null;
		}
		return { data, local, locale: language(), theme: rootTheme() };
	}
	function update() {
		if (disposed || busy || dragging || failed || !active) return;
		const next = JSON.stringify(inputs());
		if (next === last) return;
		clearTimeout(timer);
		if (last === undefined) void render(null);
		else timer = setTimeout(() => void render(null), 90);
	}
	function error(result, field) {
		controls = new Map();
		sections = new Map();
		gestures.length = 0;
		failed = true;
		output.replaceChildren();
		const diagnosis = diagnostic(b, result, field);
		putText(status, diagnosis);
		const retry = button(t("studio.jsRetry"), () => change(true));
		output.append(retry, button(t("studio.modify"), host.edit));
		if (result?.error !== "unavailable") {
			const mine = version;
			const repair = button(t("studio.repair"), () => {
				if (!disposed && failed && version === mine) host.repair(diagnosis);
			});
			set(repair, "title", t("studio.jsShareHint"));
			output.append(repair);
		}
	}
	async function transform(event) {
		if (disposed || !active || busy || failed || !b.inputs?.includes("selection")) return;
		const captured = host.selection(selectionOwner);
		if (!captured) { putText(status, t("studio.selectionMissing")); return; }
		const mine = version;
		const current = () => !disposed && active && version === mine && captured.current();
		busy = transforming = true;
		putText(status, t("studio.jsLoading"));
		const result = await evaluate(b.script, { ...inputs(), event, state, selection: captured.text }, current);
		if (disposed || version !== mine) return;
		busy = transforming = false;
		putText(status, "");
		let message;
		try {
			if (!captured.current()) message = "studio.selectionStale";
			else if (result?.error) { captured.cancel(); error(result); return; }
			else {
				const proposal = checkedReplacement(result?.json);
				if (proposal === captured.text) message = "studio.selectionSame";
				else if (!captured.review(proposal)) message = "studio.selectionInvalid";
				else host.focus();
			}
		} catch { message = "studio.selectionInvalid"; }
		if (message) { captured.cancel(); putText(status, t(message)); }
		update();
	}
	function gesture(owner, control, value, adjusting) {
		if (owner !== controls || disposed || !active || transforming || failed) return;
		clearTimeout(timer);
		dragging = !!adjusting;
		// Dragging a range updates its label locally. Only a committed change
		// invokes the component, even if the drag is cancelled.
		if (dragging) {
			timer = setTimeout(() => { dragging = false; update(); }, 600);
			return;
		}
		const name = control.key ?? control.target;
		if (!busy) { void render(name, value); return; }
		const key = identity(control);
		// Repeated absolute values from a slider or counter supersede one
		// another. Button clicks are distinct and remain in order.
		if (value !== undefined && gestures.at(-1)?.key === key) gestures.pop();
		if (gestures.length < 16) gestures.push({ key, name, value });
	}
	async function render(event, value) {
		if (disposed || !active || busy || failed) return;
		clearTimeout(timer);
		dragging = false;
		const facts = inputs(), snapshot = JSON.stringify(facts);
		if (event === null && snapshot === last) return;
		const mine = ++version;
		const current = () => !disposed && active && version === mine;
		busy = true;
		if (last === undefined) putText(status, t("studio.jsLoading"));
		const input = { ...facts, event, state };
		if (value !== undefined) input.value = value;
		const result = await evaluate(b.script, input, current);
		if (!current()) return;
		busy = false;
		if (!result?.json) { error(result); return; }
		try {
			const parsed = checkedComponentResult(result.json, b.inputs?.includes("selection"), b.actions);
			const next = new Map(), visible = new Map();
			const element = host.draw(parsed.view, {
				// Keep only the current tree. A removed group loses its open state.
				section: (id, read) => {
					visible.set(id, read);
					return sections.get(id)?.();
				},
				track: (control, node, suffix = "") => next.set(identity(control) + suffix, node),
				event: (control, value, adjusting) => gesture(next, control, value, adjusting),
				insert: (...args) => { if (current() && !busy) host.insert(...args); },
				native: key => { if (current() && !busy && b.actions?.includes(key)) host.native(key); },
				transform: name => { if (current()) void transform(name); },
			});
			// A render is read-only. Only a deliberate event may change memory.
			if (event !== null) {
				state = parsed.state;
				host.save({ active, state });
				refresh();
			}
			last = snapshot;
			const focus = focused();
			const restore = [...controls].find(([, node]) => node === focus);
			controls = next;
			sections = visible;
			output.replaceChildren(element);
			if (restore) next.get(restore[0])?.focus({ preventScroll: true });
			putText(status, "");
			while (gestures.length) {
				const item = gestures.shift();
				if (next.has(item.key)) { void render(item.name, item.value); return; }
			}
			update();
		} catch (cause) { error(undefined, cause?.field); }
	}
	host.observe?.(() => disposed || !active ? "paused" : failed ? "failed" : last === undefined ? "loading" : "ready");
	mounted.add(() => { disposed = true; host.clearSelection(selectionOwner); clearTimeout(timer); });
	set(status, "role", "status");
	refresh();
	bar.append(details, toggle);
	details.append(reset);
	parent.append(bar, status, output);
	return update;
}
