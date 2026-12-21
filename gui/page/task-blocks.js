// Task-file block review. No worker tool opens this picker. A fresh task
// review and a new plan are required after every write, including a lost reply.
import { $, make, set } from "/dom.js";
import { button } from "/controls.js";
import { putText } from "/text.js";
import { t } from "/i18n.js";
import { selectedThread } from "/threads.js";
import { closePicker, keepPicker } from "/settings.js";
import { blockOptions, blockReader, selection } from "/task-block-pages.js";

const projectNotes = new Map([
	["unchanged", "task.blocks.unchanged"], ["compatible", "task.blocks.compatible"],
	["already-present", "task.blocks.present"], ["conflict", "task.blocks.overlap"],
	["unavailable", "task.blocks.unavailable"],
]);
const reasons = new Map([
	["different-base", "task.blocks.base"], ["add-add", "task.blocks.addAdd"],
	["delete-modify", "task.blocks.deleteModify"], ["ambiguous", "task.blocks.ambiguous"],
	["coarse", "task.blocks.coarseMerge"], ["capacity", "task.blocks.capacity"],
	["overlap", "task.blocks.collision"],
]);
const group = name => make("div", { class: name });
const note = text => make("p", { class: "note" }, text);
const primary = node => set(node, "class", "primary");
const sourceOf = (target, source) => source === "both" ? t("task.blocks.shared") : source === "peer" ? target.other : target.task;
const labelOf = target => target.merged ? t("task.blocks.pair", { task: target.task, other: target.other }) :
	t("task.blocks.one", { task: target.task });

/** Offer a comparison with a sibling only as a request. A warning about
 * overlapping paths is not proof of two changes to the same file. */
export function appendBlockActions(item, thread, record, answer, row, action, refresh) {
	const choices = group("block-options");
	for (const target of blockOptions(record, answer, row)) {
		const label = target.merged ? t("task.blocks.combine", { other: target.other }) : t("task.blocks.open");
		const open = button(label, () => {
			if (selectedThread() !== thread || $("picker").hidden || !$("picker").contains(open)) return;
			return reviewBlocks(thread, target, request => action(thread, request), refresh);
		});
		set(open, "aria-label", label + " · " + target.path);
		choices.append(open);
	}
	if (choices.children.length) item.append(choices);
	else if (row.state === "blocks" && row.blockMode === "merge") item.append(note(t("task.blocks.missingPeer")));
}

// Group adjacent lines of one colour. Preserve every newline and the final
// (possibly incomplete) line. A fragment may begin in the middle of a line.
function diffOf(text, lead) {
	const diff = make("pre", { class: "diff literal" });
	let start = 0, colour;
	for (let at = 0; at < text.length;) {
		const sign = at === 0 && lead ? lead : text[at];
		const next = sign === "+" ? "add" : sign === "-" ? "del" : "same";
		if (colour && next !== colour) {
			diff.append(make("span", { class: colour }, text.slice(start, at)));
			start = at;
		}
		colour = next;
		const end = text.indexOf("\n", at);
		at = end < 0 ? text.length : end + 1;
	}
	diff.append(make("span", { class: colour }, text.slice(start)));
	return diff;
}

function card(target, page, block, input) {
	const node = group("block-card");
	const head = make(input ? "label" : "div", { class: "block-head" });
	if (input) head.append(input);
	head.append(make("strong", {}, t("task.blocks.index", { index: String(block.index) })));
	if (block.source) {
		const source = sourceOf(target, block.source);
		head.append(make("span", { class: "block-origin" }, source));
	}
	if (target.active.includes(block.index)) head.append(make("span", { class: "block-installed" }, t("task.blocks.installed")));
	head.append(make("span", { class: "block-counts" }, "−" + block.baseLines + "  +" + block.resultLines));
	node.append(head);
	if (block.offset) node.append(note(t("task.blocks.continued", { offset: block.offset, size: block.bytes })));
	node.append(diffOf(block.text, block.offset ? page.lead : undefined));
	if (block === page.blocks.at(-1) && page.next && page.next.split(".")[2] !== "0")
		node.append(note(t("task.blocks.more")));
	return node;
}

function conflictOf(target, merge) {
	const box = group("block-warning");
	box.append(make("strong", {}, t("task.blocks.mergeFailed")), make("p", {}, t(reasons.get(merge.reason))));
	if (merge.conflicts.length) {
		box.append(note(t("task.blocks.conflicts", { shown: merge.conflicts.length, total: merge.conflictCount })));
		const list = make("ul");
		for (const c of merge.conflicts) {
			const range = c.baseLines ? t("task.blocks.range", { first: c.baseStart + 1, last: c.baseStart + c.baseLines }) :
				t("task.blocks.boundary", { at: c.baseStart });
			list.append(make("li", {}, t("task.blocks.collisionPair", { task: target.task, primary: String(c.primary),
				other: target.other, peer: String(c.peer), range })));
		}
		box.append(list);
	}
	box.append(note(t("task.blocks.individual")));
	return box;
}

function pageHeading(box, target, page) {
	const head = group("block-meta");
	head.append(make("strong", {}, labelOf(target)), make("span", {}, t("task.blocks.total", { count: page.total })));
	if (page.at || page.next) head.append(make("span", {}, t("task.blocks.page", { number: page.at + 1 })));
	box.append(head, make("pre", { class: "block-path literal" }, page.header));
	if (page.coarse) box.append(note(t("task.blocks.coarse")));
}

function navigation(page, move, control) {
	const bar = group("block-tools");
	if (page.at) bar.append(control("task.blocks.previous", () => move(page.at - 1)));
	if (page.next) bar.append(control("task.blocks.next", () => move(page.at + 1)));
	return bar;
}

function reviewBlocks(thread, target, request, refresh) {
	const picker = $("picker");
	let root = picker.children[0];
	const open = () => selectedThread() === thread && !picker.hidden && picker.contains(root);

	// A tab can be closed, translated or reopened on the very same thread
	// while a request is in flight. Only the current screen owns its clicks.
	// Translation redraws the screen from memory and never repeats a request.
	function show(title, draw) {
		const render = () => {
			if (!open()) return;
			const frame = group("task-block-review block-frame");
			const current = () => open() && root === frame;
			const control = (key, run) => button(t(key), () => { if (current()) return run(); });
			const bar = group("block-bar");
			const back = control("task.returnReview", refresh);
			set(back, "disabled", title === "task.blocks.writing");
			const close = control("settings.close", closePicker);
			bar.append(back, make("h3", {}, t(title)), close);
			frame.append(bar);
			draw(frame, control, current);
			// The parent task list also checks this exact screen after an await.
			root = frame;
			picker.replaceChildren(frame);
			picker.scrollTop = 0;
			root.scrollIntoView({ block: "nearest" });
			(title === "task.blocks.writing" ? close : back).focus({ preventScroll: true });
		};
		keepPicker(render);
		render();
	}

	function targetOf(box) {
		box.append(make("strong", {}, labelOf(target)), make("code", { class: "block-path literal" }, target.path),
			make("p", { class: "block-project literal" }, t("task.project", { path: target.project })));
	}

	function message(title, key) {
		show(title, box => {
			targetOf(box);
			box.append(make("div", { role: "status", class: "block-message" }, t(key)));
		});
	}

	async function read(reader, number, plan, display) {
		message("task.blocks.loading", plan ? "task.blocks.checking" : "task.blocks.reading");
		let page;
		try { page = await reader(number); }
		catch {
			if (open()) message("task.blocks.invalid", plan ? "task.blocks.planFailed" :
				target.merged ? "task.blocks.mergeUnavailable" : "task.blocks.readFailed");
			return;
		}
		if (open()) display(page);
	}

	const chosen = new Map();
	const installed = target.active.length;
	let undo = installed > 0;
	const proposal = blockReader(target, request);
	const preview = number => read(proposal, number, false, choose);

	function choose(page) {
		show("task.blocks.title", (box, control, current) => {
			if (page.merge?.status === "conflict") {
				targetOf(box);
				box.append(conflictOf(target, page.merge));
				return;
			}
			pageHeading(box, target, page);
			if (page.at || page.next) box.append(navigation(page, preview, control));
			if (!page.total) { box.append(note(t("task.blocks.empty"))); return; }
			// Compare the entire proposal only as advice. A disjoint block
			// can still pass a separate plan when the full proposal cannot.
			const state = page.projectState;
			const canUndo = undo && state !== "unavailable";
			const canAdd = installed < page.total && installed < 128 && state !== "unavailable" &&
				state !== "already-present" && (state !== "conflict" || target.kind === "modify");
			if (!installed) box.append(note(t(state === "conflict" && !canAdd ? "task.blocks.noSplit" : projectNotes.get(state))));
			else {
				box.append(note(t("task.blocks.active", { blocks: target.active.join(", ") })));
				if (canAdd) {
					const directions = group("block-tools");
					for (const inverse of [false, true]) {
						const option = control(inverse ? "task.blocks.toUndo" : "task.blocks.toApply", () => {
							if (inverse !== undo) { chosen.clear(); undo = inverse; choose(page); }
						});
						directions.append(set(option, "aria-pressed", String(inverse === undo)));
					}
					box.append(directions);
				}
			}
			if (installed && state === "unavailable") box.append(note(t("task.blocks.unavailable")));
			if (canUndo) box.append(note(t("task.blocks.forward")));
			const limit = undo ? installed : 128 - installed;
			const inputs = new Map();
			const tools = group("block-tools");
			if (canUndo || canAdd) box.append(tools);
			const status = make("div", { class: "block-selection", role: "status" });
			const clear = control("task.blocks.clear", () => { chosen.clear(); sync(); });
			const candidates = () => page.blocks.filter(b => inputs.has(b.index) && !chosen.has(b.index));
			const addPage = control("task.blocks.selectPage", () => {
				const remaining = candidates();
				if (remaining.length + chosen.size > limit) return;
				for (const b of remaining) pick(b);
				sync();
			});
			function pick({ index, source, baseLines, resultLines }) {
				chosen.set(index, { source, baseLines, resultLines });
			}
			const inspect = primary(control(undo ? "task.blocks.planUndo" : "task.blocks.planApply", () => {
				if (!chosen.size) return;
				return planSelection(selection(target, page, undo, chosen), page);
			}));
			function sync() {
				for (const [index, input] of inputs) {
					input.checked = chosen.has(index);
					set(input, "disabled", chosen.size >= limit && !input.checked);
				}
				putText(status, t("task.blocks.selected", { count: chosen.size, limit }));
				const remaining = candidates().length;
				set(addPage, "disabled", !remaining || remaining + chosen.size > limit);
				set(clear, "disabled", !chosen.size);
				set(inspect, "disabled", !chosen.size);
			}

			for (const block of page.blocks) {
				let input;
				if ((canUndo || canAdd) && target.active.includes(block.index) === undo) {
					const name = t(undo ? "task.blocks.pickUndo" : "task.blocks.pickApply", { index: String(block.index) });
					input = make("input", { type: "checkbox", "aria-label": name });
					inputs.set(block.index, input);
					input.onchange = () => {
						if (!current()) return;
						if (!input.checked) chosen.delete(block.index);
						else if (chosen.size < limit) pick(block);
						sync();
					};
				}
				box.append(card(target, page, block, input));
			}
			if (canUndo || canAdd) {
				sync();
				tools.append(status);
				if (inputs.size > 1) tools.append(addPage);
				tools.append(clear, inspect);
			}
			if (page.at || page.next) box.append(navigation(page, preview, control));
		});
	}

	function planSelection(plan, original) {
		const reader = blockReader(target, request, plan);
		const move = number => read(reader, number, true, inspect);
		const edit = () => choose(original);
		const selected = () => t(plan.undo ? "task.blocks.undoList" : "task.blocks.applyList", { blocks: plan.ids.join(", ") });
		function inspect(page) {
			show(plan.undo ? "task.blocks.undoPlan" : "task.blocks.applyPlan", (box, control) => {
				pageHeading(box, target, page);
				if (page.at || page.next) box.append(navigation(page, move, control));
				box.append(make("p", { class: "block-project literal" }, t("task.project", { path: target.project })),
					make("strong", {}, selected()), note(t("task.blocks.actual")));
				for (const block of page.blocks) box.append(card(target, page, block));
				const bar = navigation(page, move, control);
				bar.append(control("task.blocks.edit", edit));
				if (page.confirm) bar.append(primary(control("task.blocks.continue", () => confirm(page))));
				box.append(bar);
			});
		}
		function confirm(page) {
			show(plan.undo ? "task.blocks.undoTitle" : "task.blocks.applyTitle", (box, control) => {
				targetOf(box);
				const effect = t(page.kind === "add" ? "task.add" : page.kind === "delete" ? "task.remove" : "task.modify");
				box.append(make("strong", {}, effect + " · " + selected()));
				if (target.merged) {
					const list = make("ul", { class: "block-contributors" });
					for (const source of ["primary", "peer", "both"]) {
						const ids = plan.ids.filter(id => plan.selected.get(id).source === source);
						if (ids.length) list.append(make("li", {}, t("task.blocks.from", { who: sourceOf(target, source), blocks: ids.join(", ") })));
					}
					box.append(list, note(t("task.blocks.keep")));
				} else if (target.other && !plan.undo) {
					box.append(make("p", { class: "note literal" }, t("task.chooseVersion", { path: target.path, task: target.task, other: target.other })));
				}
				box.append(make("p", { class: "block-warning" }, t("task.blocks.writes")));
				const bar = group("block-tools");
				bar.append(control("task.blocks.returnPlan", () => inspect(page)), control("task.blocks.edit", edit),
					primary(control(plan.undo ? "task.blocks.confirmUndo" : "task.blocks.confirmApply", async () => {
						message("task.blocks.writing", "task.blocks.pending");
						let complete;
						try { complete = await page.confirm(); } catch { complete = false; }
						if (open()) message(complete ? "task.applied" : "task.blocks.unconfirmed", complete ? "task.blocks.finished" : "task.reviewAgain");
					})));
				box.append(bar);
			});
		}
		return move(0);
	}

	return preview(0);
}
