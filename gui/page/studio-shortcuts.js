// Double slash belongs to local draft snippets. A single slash still belongs
// to the host. Only declarative insert buttons on enabled widgets register.
// Widget callbacks receive neither the draft nor the search string.
import { $, make, set } from "/dom.js";
import { button, error } from "/controls.js";
import { t } from "/i18n.js";

let menu, consumed;
const entries = [];
export function shortcut(entry) { entries.push(entry); }
export function closeShortcuts() {
	if (!menu) return;
	menu = undefined;
	const region = $("studio-shortcuts");
	set(region, "hidden", true);
	region.replaceChildren();
}
export function resetShortcuts() {
	closeShortcuts();
	entries.length = 0;
}
export function offerShortcuts(replace) {
	closeShortcuts();
	if (!entries.length) return;
	const field = $("message"), text = field.value, end = field.selectionStart;
	if (field.disabled || field.selectionEnd !== end || (end < text.length && !/\s/.test(text[end]))) return;
	// Look back just far enough for a separator, two slashes and a full name.
	const match = /(?:^|\s)\/\/([a-z0-9_-]{0,24})$/i.exec(text.slice(Math.max(0, end - 28), end));
	if (!match) return;
	const prefix = match[1].toLowerCase(), start = end - prefix.length - 2;
	const matches = entries.filter(entry => entry.name.startsWith(prefix) && entry.enabled());
	if (!matches.length) return;
	const current = () => !field.disabled && field.value === text && field.selectionStart === end && field.selectionEnd === end;
	const batch = { matches, current, index: 0, pick };
	function pick(entry) {
		if (batch !== menu) return;
		closeShortcuts();
		if (!current() || !entry.enabled()) return;
		try { replace(start, end, entry.read()); }
		catch (cause) { error(cause); }
	}
	menu = batch;
	draw();
}

function draw() {
	const region = $("studio-shortcuts"), batch = menu;
	const { matches, index } = batch;
	const offset = Math.floor(index / 8) * 8;
	const label = entry => "//" + entry.name + " · " + entry.label + " · " + entry.title;
	const buttons = matches.slice(offset, offset + 8).map((entry, i) => {
		const item = button(label(entry), () => {
			if (item.isConnected) batch.pick(entry);
		});
		set(item, "aria-current", String(offset + i === index));
		return item;
	});
	const current = buttons[index - offset];
	region.replaceChildren(make("span", { class: "note" }, t("studio.shortcutKeys", { at: index + 1, total: matches.length })),
		make("div", { class: "visually-hidden", role: "status" }, label(matches[index])), ...buttons);
	set(region, "hidden", false);
	current.scrollIntoView({ block: "nearest" });
}

export function shortcutKey(event) {
	const { key } = event;
	// Holding Enter to choose a snippet must never submit the expanded text.
	// The same applies to Escape and interrupting an active session.
	if (key === consumed) {
		if (event.repeat) { event.preventDefault(); return true; }
		consumed = undefined;
	}
	if (!menu) return false;
	if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
		if (key === "Tab") closeShortcuts();
		return false;
	}
	if (key === "Escape") closeShortcuts();
	else if (!menu.current()) {
		closeShortcuts();
		if (key !== "Enter") return false;
	}
	else if (key === "ArrowUp" || key === "ArrowDown") {
		const count = menu.matches.length;
		menu.index = (menu.index + count + (key === "ArrowDown" ? 1 : -1)) % count;
		draw();
	} else if (key === "Enter" || key === "Tab") menu.pick(menu.matches[menu.index]);
	else return false;
	if (key === "Enter" || key === "Escape") consumed = key;
	event.preventDefault();
	return true;
}
