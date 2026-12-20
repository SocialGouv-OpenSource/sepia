// Pin choices in a window are scoped to this exact design. Comparing a
// preview with the saved design never changes the other's choices or values.
import { $, icon, make, set } from "/dom.js";
import { t } from "/i18n.js";
import { button } from "/controls.js";

const overrides = new WeakMap();
const box = name => make("div", { class: name });
export function widgetTitle(node, w) {
	if (w.icon) node.prepend(icon(w.icon));
	return node;
}

export function navigation(design, all, active, callbacks) {
	const entries = all.filter(w => w.slot === "page" || w.slot === "view");
	const pages = entries.filter(w => w.slot === "page");
	if (!overrides.has(design)) overrides.set(design, new Map());
	const choices = overrides.get(design);
	const pinned = w => choices.get(w.id) ?? (w.pinned !== false);
	let opened;
	const choose = id => {
		callbacks.closeSheet();
		callbacks.view(id);
	};
	function launch(w) {
		const tab = widgetTitle(button(w.title, () => choose(w.id)), w);
		set(tab, "aria-pressed", String(w.id === active));
		return tab;
	}
	function draw(scope) {
		const side = scope === "page", items = side ? pages : entries;
		const root = $(side ? "studio-page" : "studio-tabs");
		root.replaceChildren();
		root.onkeydown = null;
		if (!items.length) return;
		if (!side) {
			const chat = button(t("studio.conversation"), () => choose());
			set(chat, "aria-pressed", String(active === undefined));
			root.append(chat);
		}
		for (const w of items) {
			if (!pinned(w) && (side || w.id !== active)) continue;
			root.append(launch(w));
		}
		if (!side) {
			const add = button(t("studio.viewShortcut"), () => callbacks.create("view"));
			set(add, "aria-label", t("studio.createView"));
			set(add, "title", t("studio.createView"));
			root.append(add);
		}
		const caption = t(side ? "studio.pagesMenu" : "studio.viewsMenu");
		const more = button(caption, () => {
			opened = opened === scope ? undefined : scope;
			draw(side ? "view" : "page");
			draw(scope).focus();
		});
		set(more, "class", "sn-more");
		set(more, "aria-expanded", String(opened === scope));
		more.prepend(icon("more"));
		root.append(more);
		if (opened !== scope) return more;
		const list = box("sn-list");
		set(list, "role", "group");
		set(list, "aria-label", caption);
		list.append(make("span", { class: "note" }, t("studio.pinHint")));
		for (const w of items) {
			const entry = box("sn-item");
			const tab = launch(w);
			const label = t(pinned(w) ? "studio.unpinEntry" : "studio.pinEntry", { title: w.title });
			const pin = button("", () => {
				choices.set(w.id, !pinned(w));
				opened = undefined;
				draw(side ? "view" : "page");
				draw(scope).focus();
			});
			set(pin, "class", "sn-pin");
			set(pin, "aria-label", label);
			set(pin, "title", label);
			set(pin, "aria-pressed", String(pinned(w)));
			pin.append(icon("pin"));
			entry.append(tab, pin);
			list.append(entry);
		}
		const tools = box("sn-tools");
		const close = () => { opened = undefined; draw(scope); callbacks.closeSheet(); };
		tools.append(button(t("studio.browse"), () => { close(); callbacks.edit(); }),
			button(t("studio.ask"), () => { close(); callbacks.create(scope); }),
			button(t("studio.createCode"), () => { close(); callbacks.create(scope, "component"); }));
		list.append(tools);
		root.append(list);
		root.onkeydown = e => {
			if (e.key === "Escape" && opened === scope) {
				e.preventDefault();
				e.stopPropagation();
				opened = undefined;
				draw(scope).focus();
			}
		};
		return more;
	}
	draw("page");
	draw("view");
}
