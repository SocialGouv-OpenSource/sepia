// A checkpoint belongs to a strict project's private workspace. Its operator
// can inspect it between sessions, without starting a thread or a worker.
import { api } from "/api.js";
import { button } from "/controls.js";
import { $, make, set } from "/dom.js";
import { t } from "/i18n.js";
import { closePicker, keepPicker } from "/settings.js";
import { putText } from "/text.js";

const failures = new Map([
	["busy", "checkpoint.busy"],
	["capacity", "checkpoint.capacity"],
	["conflict", "checkpoint.conflict"],
	["recovery", "checkpoint.recovery"],
	["refused", "checkpoint.refused"],
]);
const note = (text) => make("p", { class: "note" }, text);
const octal = (mode) => mode === 0 ? "—" : mode.toString(8).padStart(4, "0");

// Keep the operation, literal path, mode transition and any missing ancestors
// together in both the review and the final confirmation.
function fileCard(row, input) {
	const card = make("div", { class: "task-change" });
	const kind = t(row.kind === "delete" ? "checkpoint.delete" : row.kind === "add" ? "checkpoint.add" : "checkpoint.modify");
	const name = make("span", { class: "diff" });
	name.append(make("span", {}, row.path));
	const modes = make("span", { class: "note" }, `${octal(row.currentMode)} → ${octal(row.previousMode)}`);
	const label = make(input ? "label" : "div", { class: "task-select" });
	if (input) label.append(input);
	label.append(make("span", {}, kind), name, modes);
	card.append(label);
	for (const path of row.createParents ?? []) card.append(make("pre", { class: "note" }, t("checkpoint.parent", { path })));
	if (input && row.diff) {
		const diff = make("pre", { class: "diff" });
		const lines = row.diff.split(/(?<=\n)/);
		const colour = (i) => i < 2 ? "same" : lines[i].startsWith("+") ? "add" : lines[i].startsWith("-") ? "del" : "same";
		// Adjacent lines of one kind can share a span, even in a long diff.
		for (let start = 0; start < lines.length;) {
			const styleName = colour(start);
			let end = start + 1;
			while (end < lines.length && colour(end) === styleName) end++;
			diff.append(make("span", { class: styleName }, lines.slice(start, end).join("")));
			start = end;
		}
		card.append(diff);
	}
	return card;
}

export async function showCheckpoints(folder, project, available) {
	if (!available()) return;
	const request = async (data) => (await api("checkpoints", { folder, ...data })).json();

	// Every transition replaces the old view synchronously. A double click,
	// a delayed response or an old button cannot act on a different picker.
	function screen(title, render) {
		const picker = $("picker");
		const view = make("div");
		const current = () => !picker.hidden && picker.contains(view);
		const choice = (key, run) => {
			const node = button(t(key), () => {
				if (!current() || !view.contains(node)) return;
				if (!available()) return closePicker();
				return run();
			});
			return node;
		};
		const draw = () => {
			view.replaceChildren(make("h3", {}, t(title)), make("pre", { class: "literal" }, project));
			render(view, choice);
			view.append(choice("settings.close", closePicker));
		};
		draw();
		picker.replaceChildren(view);
		set(picker, "hidden", false);
		picker.scrollTop = 0;
		keepPicker(draw);
		return current;
	}

	function result(title, reason) {
		screen(title, (view, choice) => {
			if (reason) view.append(note(t(reason)));
			view.append(choice("checkpoint.refresh", review));
		});
	}

	async function submit(data, success) {
		const current = screen("checkpoint.saving", () => {});
		let reply;
		try { reply = await request(data); } catch { /* Publication may already have completed. */ }
		if (!current()) return;
		if (failures.has(reply?.status)) return result("checkpoint.incomplete", failures.get(reply.status));
		if (reply?.status !== success || (data.action === "restore" && JSON.stringify(reply.restored) !== JSON.stringify(data.files))) {
			return result("checkpoint.incomplete", "checkpoint.unknown");
		}
		result(success === "enabled" ? "checkpoint.enabled" : success === "disabled" ? "checkpoint.disabled" : "checkpoint.restored");
	}

	function confirmMode(answer) {
		const disabling = answer.enabled;
		screen(disabling ? "checkpoint.disableTitle" : "checkpoint.enableTitle", (view, choice) => {
			view.append(note(t("checkpoint.scope")), note(t(disabling ? "checkpoint.discard" : "checkpoint.capture")));
			const actions = make("div", { class: "actions" });
			actions.append(choice("checkpoint.back", review), disabling
				? choice("checkpoint.confirmDisable", () => submit({ action: "disable", revision: answer.pair, confirm: true }, "disabled"))
				: choice("checkpoint.confirmEnable", () => submit({ action: "enable", confirm: true }, "enabled")));
			view.append(actions);
		});
	}

	function confirmRestore(revision, rows) {
		if (rows.length === 0 || rows.length > 24) return;
		const files = rows.map((row) => row.id);
		screen("checkpoint.confirmTitle", (view, choice) => {
			const summary = make("div", { class: "task-review literal" });
			for (const row of rows) summary.append(fileCard(row));
			const actions = make("div", { class: "actions" });
			actions.append(choice("checkpoint.back", review), choice("checkpoint.confirmRestore", () =>
				submit({ action: "restore", revision, files, confirm: true }, "restored")));
			view.append(note(t("checkpoint.scope")), summary, actions);
		});
	}

	async function review() {
		const current = screen("checkpoint.loading", () => {});
		let answer;
		try { answer = await request({ action: "review" }); } catch { /* Do not forward server details. */ }
		if (!current()) return;
		if (!available()) return closePicker();
		if (answer?.status !== "review" || answer.project !== project) {
			return result("checkpoint.unavailable", failures.get(answer?.status) ?? "checkpoint.refused");
		}
		const checked = new Set();
		screen("checkpoint.title", (view, choice) => {
			view.append(note(t("checkpoint.scope")));
			if (!answer.enabled) view.append(note(t("checkpoint.off")));
			else if (answer.limited === true) view.append(note(t("checkpoint.limited")));
			else if (!answer.pair) view.append(note(t("checkpoint.noPair")));
			else if (!answer.changes.length && !answer.blocked) view.append(note(t("checkpoint.noChanges")));
			if (answer.blocked) view.append(note(t("checkpoint.blocked", { count: answer.blocked })));
			const actions = make("div", { class: "actions" });
			if (answer.enabled && !answer.limited && answer.pair && answer.revision && answer.changes.length) {
				const files = make("div", { class: "task-review literal" });
				const selected = note("");
				const next = choice("checkpoint.restore", () =>
					confirmRestore(answer.revision, answer.changes.filter((row) => checked.has(row.id))));
				const update = () => {
					putText(selected, t("checkpoint.selected", { count: checked.size }));
					set(next, "disabled", checked.size < 1 || checked.size > 24);
				};
				for (const row of answer.changes) {
					const input = make("input", { type: "checkbox", "aria-label": row.path, autocomplete: "off" });
					input.checked = checked.has(row.id);
					input.onchange = () => {
						if (!view.contains(input)) return;
						if (input.checked) checked.add(row.id);
						else checked.delete(row.id);
						update();
					};
					files.append(fileCard(row, input));
				}
				update();
				view.append(note(t("checkpoint.direction")), files, selected);
				actions.append(next);
			}
			actions.append(choice("checkpoint.refresh", review), choice(answer.enabled ? "checkpoint.disable" : "checkpoint.enable", () => confirmMode(answer)));
			view.append(actions);
		});
	}

	await review();
}
