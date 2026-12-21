// A custom layout moves the real controls. The message field, native form
// submission, attachments, shortcuts, focus and disabled states stay owned
// by the composer. Widget inputs never become controls of the submit form.
import { $, focused, make, set } from "/dom.js";
import { button } from "/controls.js";
import { t } from "/i18n.js";
import { facts, narrowScreen } from "/studio-data.js";
import { composerParts, deckKeys, widgetParents, composerContexts } from "../../extensions/shared/studio-design.ts";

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
	// An insertion may have filled an empty draft. Let the next matching
	// composer take over before forcing a manual return to the native field.
	mounted?.update();
	if (mounted?.replaced()) mounted.switchTo(false);
}

export function updateDeck() { mounted?.update(); }
export function usingDeck(id) { return !!mounted?.customFor(id); }

// A context change may move the native field. Let an input method finish
// its composition first. These listeners live as long as the native field.
let composing = false;
addEventListener("compositionstart", event => {
	if (event.target === $("message")) composing = true;
}, true);
addEventListener("compositionend", event => {
	if (event.target !== $("message")) return;
	composing = false;
	queueMicrotask(updateDeck);
}, true);

export function mountDeck(decks, widgets, edit) {
	if (!decks.length) return;
	const home = $("studio-standard"), deck = $("studio-deck"), tools = $("studio-switch");
	const nodes = new Map(Object.entries(partIds).map(([name, id]) => [name, $(id)]));
	for (const [id, element] of widgets) nodes.set("@" + id, element);
	const hosts = [home, $("studio-tools"), $("settings"), $("studio-composer"), $("studio-actions")];
	const all = [...new Set(decks.flatMap(item => deckKeys(item.composer)))];
	const adaptive = decks.some(item => item.when || item.composer.variants?.length);
	const reserved = adaptive ? all.filter(key => key.startsWith("@") && nodes.has(key)) : [];
	const inactive = make("section", { hidden: true });
	if (all.includes("attachments")) hosts.push($("studio-entry"));
	const original = hosts.map(host => [host, [...host.children]]);
	const field = $("message");
	// Match an operator-selected owner first, then that owner's variants.
	// Unsupported forms fall through to the next owner or the native field.
	const contexts = decks.flatMap(({ id, name, when: gate, composer }) =>
		[...(composer.variants ?? []), composer].map(part => {
			const keys = part.rows.flat().filter(key => nodes.has(key));
			return { ...part, id, name, gate, form: !keys.includes("editor"), keys };
		})).filter(part => !part.form || part.keys.some(key => key.startsWith("@")));
	let custom = false, standard = false, initialized = false, selected;
	function restore() {
		if (custom || inactive.children.length) for (const [host, children] of original) host.replaceChildren(...children);
		custom = false;
		set(home, "class", "sd-home");
		deck.replaceChildren();
		tools.replaceChildren();
	}
	function switchTo(active) {
		const previous = focused();
		const selection = previous === field ? [field.selectionStart, field.selectionEnd, field.selectionDirection] : undefined;
		const scroll = field.scrollTop;
		function refocus(taken) {
			if (previous?.isConnected && (!taken || previous !== field)) previous.focus?.({ preventScroll: true });
			if (selection && !taken) {
				field.setSelectionRange(...selection);
				field.scrollTop = scroll;
			}
		}
		restore();
		if (!selected) {
			inactive.replaceChildren(...reserved.map(key => nodes.get(key)));
			refocus(false);
			return;
		}
		const { form, keys, rows, when, gate, id, name } = selected;
		standard = !active;
		custom = active;
		const flip = button(t(!custom ? "studio.customEditor" : form ? "studio.standardEditor" : "studio.deckReset"), () => {
			if (!flip.isConnected) return;
			switchTo(!custom);
			if (custom && form) tools.children[0]?.focus(); else field.focus();
		});
		const change = button(t("studio.editDeck"), () => { if (change.isConnected) edit({ deck: id, context: when }); });
		set(change, "class", "sd-edit");
		tools.append(flip, change);
		// Inactive context widgets are kept intact outside the live tree.
		// They must not leak into their original slot or register a shortcut.
		inactive.replaceChildren(...reserved.filter(key => !custom || !keys.includes(key)).map(key => nodes.get(key)));
		if (custom) {
			if (gate) tools.append(make("span", { class: "note sd-context" }, name + " · " + t("studio.deckWhen." + gate)));
			if (when && when !== gate) tools.append(make("span", { class: "note sd-context" }, t("studio.deckWhen." + when)));
			set(home, "class", form ? "sd-home sd-taken" : "sd-home");
			for (const parts of rows) {
				const row = make("div", { class: "sd-row" });
				for (const key of parts) {
					const node = nodes.get(key);
					if (node) row.append(node);
				}
				if (row.children.length) deck.append(row);
			}
			// A layout may omit the button, never the ability to interrupt.
			if (!keys.includes("abort")) tools.append(nodes.get("abort"));
			if (form && (field.value || facts.attachments)) tools.append(make("span", { class: "note" }, t("studio.draftKept")));
		}
		refocus(custom && form);
	}
	function update() {
		if (composing || mounted?.update !== update) return;
		const matches = {
			narrow: narrowScreen(), attachments: facts.attachments > 0, questions: facts.questions > 0,
			running: facts.since != null, empty: !field.value && !facts.attachments,
		};
		const next = contexts.find(part => (!part.gate || matches[part.gate]) && (!part.when || matches[part.when]));
		if (initialized && next === selected) return;
		// Never hide the editor while someone is writing in it. Their explicit
		// return to the standard editor also wins over later context changes.
		if (initialized && !selected?.form && next?.form && focused() === field) standard = true;
		initialized = true;
		selected = next;
		switchTo(!standard);
	}
	mounted = { restore, switchTo, update, customFor: id => custom && selected?.id === id, replaced: () => custom && selected?.form };
	update();
}

function baseRows() { return [["editor"], ["create", "send", "abort"]]; }

// Release every reservation, including inactive variants. A form without
// a remaining field falls back to the native editor.
export function releasePart(design, id) {
	for (const owner of [design, ...(design.plugins ?? [])]) {
		const recipe = owner.composer;
		if (!deckKeys(recipe).includes("@" + id)) continue;
		for (const part of [recipe, ...(recipe.variants ?? [])]) {
			const rows = part.rows.map(row => row.filter(key => key !== "@" + id)).filter(row => row.length);
			if (rows.some(row => row.some(key => key === "editor" || key.startsWith("@")))) part.rows = rows;
			else if (part !== recipe || recipe.variants?.length) part.rows = baseRows();
			else delete owner.composer;
		}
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

function initialRows(context) {
	if (context === "attachments") return [["attachments"], ["editor"], ["create", "model", "send", "abort"]];
	if (context === "running") return [["editor"], ["create", "context", "queue", "abort"]];
	if (context === "empty") return [["model", "level", "create"], ["editor"], ["send", "abort"]];
	return baseRows();
}

function variantEditor(owner, selected, ui) {
	const { group, row, click, select, draw, hint, chooseContext } = ui;
	const variants = owner.composer?.variants ?? [];
	const available = composerContexts.filter(when => !variants.some(item => item.when === when));
	const name = when => when ? t("studio.deckWhen." + when) : t("studio.default");
	const panel = group("se-card");
	panel.append(make("strong", {}, t("studio.deckAuto")), hint(t("studio.autoHint")));
	if (variants.length) {
		const edit = row(select(t("studio.editContext"), ["", ...variants.map(item => item.when)], selected?.when ?? "", chooseContext, name));
		if (selected) {
			const index = variants.indexOf(selected);
			const shift = by => { variants.splice(index, 1); variants.splice(index + by, 0, selected); draw(); };
			if (index > 0) edit.append(click(t("studio.earlier"), () => shift(-1)));
			if (index + 1 < variants.length) edit.append(click(t("studio.later"), () => shift(1)));
			edit.append(click(t("studio.copyDefault"), () => { selected.rows = structuredClone(owner.composer.rows); draw(); }));
		}
		panel.append(edit, hint(variants.map((item, index) => (index + 1) + ". " + name(item.when)).join(" · ")));
	}
	if (available.length) {
		let choice = available[0];
		panel.append(row(select(t("studio.contextChoice"), available, choice, value => { choice = value; }, name),
			click(t("studio.addContext"), () => {
				owner.composer ??= { rows: baseRows() };
				variants.push({ when: choice, rows: initialRows(choice) });
				owner.composer.variants = variants;
				chooseContext(choice);
			})));
	}
	return panel;
}

export function deckEditor(draft, ui) {
	const { group, row, hint, click, select, draw, ask, plugin } = ui;
	const owner = plugin ?? draft;
	const extra = new Set((draft.plugins ?? []).flatMap(p => p.widgets));
	const embedded = widgetParents(draft.widgets);
	const eligible = draft.widgets.filter(w => !w.mount && !embedded.has(w.id) && (plugin ? plugin.widgets.includes(w.id) : !extra.has(w.id)) && ["composer", "actions"].includes(w.slot));
	const title = key => key.startsWith("@") ? eligible.find(w => "@" + w.id === key)?.title ?? key : t("studio.part." + key);
	const variant = owner.composer?.variants?.find(item => item.when === ui.context);
	const clear = () => {
		if (variant) {
			owner.composer.variants = owner.composer.variants.filter(item => item !== variant);
			if (!owner.composer.variants.length) delete owner.composer.variants;
		} else if (plugin?.widgets.length === 0 || owner.composer?.variants?.length) owner.composer.rows = baseRows();
		else delete owner.composer;
	};
	const choose = rows => {
		if (!rows) { clear(); ui.chooseContext(""); return; }
		if (variant) variant.rows = rows;
		else owner.composer = { ...owner.composer, rows };
		draw();
	};
	const controls = [make("h3", {}, t("studio.composeTab")), hint(t("studio.deckHint"))];
	controls.push(variantEditor(owner, variant, ui));
	controls.push(make("strong", {}, variant ? t("studio.adapted", { context: t("studio.deckWhen." + variant.when) }) : t("studio.baseDeck")));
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
		}), click(t(variant ? "studio.removeContext" : "studio.deckReset"), () => choose()), click(t("studio.deckAsk"), ask)));
	const rows = (variant ?? owner.composer)?.rows;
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
				if (!rows.length) clear();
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
