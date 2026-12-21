// A custom layout moves the real controls. The message field, native form
// submission, attachments, shortcuts, focus and disabled states stay owned
// by the composer. Widget inputs never become controls of the submit form.
import { $, focused, make, set } from "/dom.js";
import { button } from "/controls.js";
import { t } from "/i18n.js";
import { composerParts, widgetParents } from "../../extensions/shared/studio-design.ts";

const partIds = {
	editor: "composer", hints: "keys", create: "studio-compose", queue: "queue-send",
	send: "send", abort: "abort", model: "model", level: "level", usage: "usage", context: "context",
	attachments: "images", profile: "profile", classifier: "classifier",
};
let mounted;
export function unmountDeck() {
	mounted?.restore();
	mounted = undefined;
}
export function revealEditor() {
	if (mounted?.replaced()) mounted.switchTo(false);
}

export function mountDeck(recipe, widgets, edit) {
	if (!recipe) return;
	const home = $("studio-standard"), deck = $("studio-deck"), tools = $("studio-switch");
	const nodes = new Map(Object.entries(partIds).map(([name, id]) => [name, $(id)]));
	for (const [id, element] of widgets) nodes.set("@" + id, element);
	const keys = recipe.rows.flat().filter(name => nodes.has(name));
	const form = !keys.includes("editor");
	if (form && !keys.some(key => key.startsWith("@"))) return;
	const hosts = [home, $("studio-tools"), $("settings"), $("studio-composer"), $("studio-actions")];
	if (keys.includes("attachments")) hosts.push($("studio-entry"));
	const original = hosts.map(host => [host, [...host.children]]);
	let custom = false;
	function restore() {
		if (custom) for (const [host, children] of original) host.replaceChildren(...children);
		custom = false;
		set(home, "class", "sd-home");
		deck.replaceChildren();
		tools.replaceChildren();
	}
	function switchTo(active) {
		const previous = focused();
		restore();
		custom = active;
		const flip = button(t(!custom ? "studio.customEditor" : form ? "studio.standardEditor" : "studio.deckReset"), () => {
			if (!flip.isConnected) return;
			switchTo(!custom);
			if (custom && form) tools.children[0]?.focus(); else $("message").focus();
		});
		const change = button(t("studio.editDeck"), () => { if (change.isConnected) edit(); });
		set(change, "class", "sd-edit");
		tools.append(flip, change);
		if (custom) {
			set(home, "class", form ? "sd-home sd-taken" : "sd-home");
			for (const parts of recipe.rows) {
				const row = make("div", { class: "sd-row" });
				deck.append(row);
				for (const key of parts) {
					const node = nodes.get(key);
					if (node) row.append(node);
				}
			}
			// A layout may omit the button, never the ability to interrupt.
			if (!keys.includes("abort")) tools.append(nodes.get("abort"));
			if (form && $("message").value) tools.append(make("span", { class: "note" }, t("studio.draftKept")));
		}
		if (previous && previous.isConnected && (!form || previous !== $("message"))) previous.focus?.({ preventScroll: true });
	}
	mounted = { restore, switchTo, replaced: () => custom && form };
	switchTo(true);
}

// Moving a widget out of the editor also releases its reserved place.
// Removing the last control of a form restores the built-in editor.
export function releasePart(design, id) {
	for (const owner of [design, ...(design.plugins ?? [])]) {
		if (!owner.composer?.rows.some(row => row.includes("@" + id))) continue;
		const rows = owner.composer.rows.map(row => row.filter(part => part !== "@" + id)).filter(row => row.length);
		if (rows.some(row => row.some(key => key === "editor" || key.startsWith("@")))) owner.composer = { rows };
		else delete owner.composer;
	}
}

// The diagram is also the move surface. Keep controls in the modal's focus
// order and transfer focus to the same part after the panel is redrawn.
function arrangement(rows, title, ui) {
	const { group, click, chips } = ui;
	const diagram = group("sd-outline");
	set(diagram, "role", "group");
	set(diagram, "aria-label", t("studio.deckReview"));
	const items = [];
	let drag, drop;
	function reset() {
		if (drop) set(drop.node, "class", drop.baseClass);
		if (drag) set(drag.item.node, "class", drag.item.baseClass);
		drag = drop = undefined;
	}
	function move(item, row, index) {
		const { key, parts, at } = item;
		if (!diagram.isConnected || !row || index < 0 || !Number.isInteger(index)) return;
		if (row === parts ? index === at || index >= parts.length : row.length >= 10) return;
		parts.splice(at, 1);
		row.splice(Math.min(index, row.length), 0, key);
		if (!parts.length) rows.splice(rows.indexOf(parts), 1);
		ui.draw();
		chips.get(key)?.focus();
	}
	rows.forEach((parts, n) => {
		const strip = group("sd-strip");
		diagram.append(strip);
		parts.forEach((key, at) => {
			const baseClass = key.startsWith("@") ? "sd-custom" : "sd-part";
			const node = click(title(key), () => node.focus());
			set(node, "class", baseClass);
			set(node, "aria-label", t("studio.deckMove", { name: title(key), row: n + 1, index: at + 1 }));
			set(node, "title", t("studio.deckDrag"));
			chips.set(key, node);
			strip.append(node);
			const item = { node, key, parts, at, baseClass };
			items.push(item);
			node.onkeydown = event => {
				if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
				if (drag && event.key === "Escape") reset();
				else if (!drag && event.key === "ArrowLeft") move(item, parts, at - 1);
				else if (!drag && event.key === "ArrowRight") move(item, parts, at + 1);
				else if (!drag && event.key === "ArrowUp") move(item, rows[n - 1], at);
				else if (!drag && event.key === "ArrowDown") move(item, rows[n + 1], at);
				else return;
				event.stopPropagation();
				event.preventDefault();
			};
			node.onpointerdown = event => {
				if (event.button !== 0 || drag || !node.isConnected) return;
				node.setPointerCapture(event.pointerId);
				drag = { item, id: event.pointerId };
				set(node, "class", baseClass + " sd-moving");
				node.focus({ preventScroll: true });
				event.preventDefault();
			};
			const target = event => items.find(entry => {
				if (entry === item || (entry.parts !== parts && entry.parts.length >= 10)) return false;
				const r = entry.node.getBoundingClientRect();
				return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
			});
			node.onpointermove = event => {
				if (drag?.id !== event.pointerId || drag.item !== item) return;
				const next = target(event);
				if (next === drop) return;
				if (drop) set(drop.node, "class", drop.baseClass);
				drop = next;
				if (drop) set(drop.node, "class", drop.baseClass + " sd-drop");
			};
			node.onpointerup = event => {
				if (drag?.id !== event.pointerId || drag.item !== item) return;
				const end = target(event);
				reset();
				if (end) move(item, end.parts, end.at);
			};
			node.onlostpointercapture = node.onpointercancel = event => {
				if (drag?.id === event.pointerId && drag.item === item) reset();
			};
		});
	});
	return diagram;
}

export function deckEditor(draft, ui) {
	const { group, row, hint, click, select, draw, ask, plugin } = ui;
	const owner = plugin ?? draft;
	const extra = new Set((draft.plugins ?? []).flatMap(p => p.widgets));
	const embedded = widgetParents(draft.widgets);
	const eligible = draft.widgets.filter(w => !embedded.has(w.id) && (plugin ? plugin.widgets.includes(w.id) : !extra.has(w.id)) && ["composer", "actions"].includes(w.slot));
	const title = key => key.startsWith("@") ? eligible.find(w => "@" + w.id === key)?.title ?? key : t("studio.part." + key);
	const choose = rows => {
		if (rows) owner.composer = { rows };
		else if (plugin?.widgets.length === 0) owner.composer = { rows: [["editor"], ["create", "send", "abort"]] };
		else delete owner.composer;
		draw();
	};
	const controls = [make("h3", {}, t("studio.composeTab")), hint(t("studio.deckHint"))];
	controls.push(row(click(t("studio.deckCompact"), () => choose([["editor"], ["create", "model", "level", "queue", "send", "abort"]])),
		click(t("studio.deckWriting"), () => choose([["model", "level", "usage"], ["editor"], ["create", "hints", "send", "abort"]])),
		click(t("studio.deckForm"), () => {
			let id = "brief", index = 1;
			while (draft.widgets.some(w => w.id === id)) id = "brief-" + ++index;
			draft.widgets.push({
				id, slot: "composer", title: t("studio.briefTitle"), chrome: "quiet", scope: "thread",
				body: { kind: "stack", children: [
					{ kind: "field", key: "subject", label: t("studio.briefSubject") },
					{ kind: "choice", key: "tone", label: t("studio.briefTone"), items: [t("studio.briefShort"), t("studio.briefDetailed")] },
					{ kind: "button", action: "insert", label: t("studio.briefDraft"), text: t("studio.briefPrompt") + " {{local.subject}} · {{local.tone}}" },
				] },
			});
			plugin?.widgets.push(id);
			choose([["@" + id], ["create", "model", "abort"]]);
		}), click(t("studio.deckReset"), () => choose()), click(t("studio.deckAsk"), ask)));
	const rows = owner.composer?.rows;
	if (!rows) return [...controls, hint(t("studio.deckDefault"))];
	controls.push(hint(t("studio.deckDrag")), arrangement(rows, title, ui));
	const flat = rows.flat();
	const choices = [...composerParts, ...eligible.map(w => "@" + w.id)].filter(key => !flat.includes(key));
	const move = (list, i, step) => { list.splice(i + step, 0, list.splice(i, 1)[0]); draw(); };
	function addTo(parts) {
		let choice = choices[0];
		return row(select(t("studio.partAdd"), choices, choice, value => { choice = value; }, title),
			click(t("studio.add"), () => {
				if (parts) parts.push(choice); else rows.push([choice]);
				draw();
			}));
	}
	rows.forEach((parts, index) => {
		const card = group("se-card sd-line");
		const heading = row(make("strong", {}, t("studio.deckRow", { n: index + 1 })));
		if (index) heading.append(click(t("studio.up"), () => move(rows, index, -1)));
		if (index + 1 < rows.length) heading.append(click(t("studio.down"), () => move(rows, index, 1)));
		card.append(heading);
		parts.forEach((key, i) => {
			const controls = row(make("span", { class: "sd-name" }, title(key)));
			if (i) controls.append(click(t("studio.left"), () => move(parts, i, -1)));
			if (i + 1 < parts.length) controls.append(click(t("studio.right"), () => move(parts, i, 1)));
			const take = () => {
				parts.splice(i, 1);
				if (!parts.length) rows.splice(index, 1);
				if (!rows.length) {
					if (plugin?.widgets.length === 0) rows.push(["editor"]);
					else delete owner.composer;
				}
			};
			if (rows.length > 1) controls.append(select(t("studio.partTo"), rows.map((_, n) => String(n)), String(index), value => {
				const to = rows[Number(value)];
				if (!to || to === parts || to.length >= 10) return;
				to.push(key);
				take();
				draw();
			}, n => t("studio.deckRow", { n: Number(n) + 1 })));
			controls.append(click(t("studio.remove"), () => { take(); draw(); }));
			card.append(controls);
		});
		if (choices.length && parts.length < 10) card.append(addTo(parts));
		controls.push(card);
	});
	if (choices.length && rows.length < 8) controls.push(make("strong", {}, t("studio.newRow")), addTo());
	if (!flat.includes("editor")) controls.push(hint(t("studio.formHint")));
	return controls;
}
