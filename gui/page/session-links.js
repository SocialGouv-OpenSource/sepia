import { api } from "/api.js";
import { $ } from "/dom.js";
import { t } from "/i18n.js";
import { keepPicker, openPicker, rowThread } from "/settings.js";

const label = item => [item.address, item.title, item.model].filter(Boolean).join(" · ");
const describe = item => [label(item), item.folder].join("\n");

/** A response belongs to exactly one open menu, even if a later tab switches
 * back to this conversation. Closing the menu retires its confirmation. */
export async function showSessionLinks() {
	const thread = rowThread();
	if (thread === undefined) return;
	const picker = $("picker");
	let heading;
	const current = () => rowThread() === thread && !picker.hidden && picker.children[0] === heading;
	const draw = (title, items, notes, again) => {
		openPicker(title, items, notes);
		heading = picker.children[0];
		keepPicker(again);
	};
	const refresh = () => { if (current()) return showSessionLinks(); };
	const request = async (change = {}) => {
		draw(t("links.title"), [], [t("links.wait")], refresh);
		try {
			const view = await (await api("session-links", { thread, ...change })).json();
			if (current()) list(view);
		} catch (error) {
			if (current()) draw(t("links.title"), [{ label: t("links.refresh"), choose: refresh }], [error.message], refresh);
		}
	};
	function confirmLink(view, item) {
		if (!current()) return;
		const apply = () => {
			if (!current() || marker !== heading) return;
			return request({ peer: item.id, revision: view.revision, linked: !item.linked, confirm: true });
		};
		const notes = [describe(view.current), describe(item),
			t(item.linked ? "links.revokeNote" : "links.consent", { limit: view.limit })];
		draw(t(item.linked ? "links.revokeTitle" : "links.connectTitle"), [
			{ label: t(item.linked ? "links.revoke" : "links.allow"), choose: apply },
			{ label: t("links.back"), choose: refresh },
		], notes, () => confirmLink(view, item));
		const marker = heading;
	}
	function list(view) {
		const choices = view.peers.map(item => ({
			label: item.linked ? t("links.linked", { peer: label(item), left: item.remaining }) : t("links.connect", { peer: label(item) }),
			current: item.linked,
			choose: () => confirmLink(view, item),
		}));
		choices.push({ label: t("links.refresh"), choose: refresh });
		const notes = [label(view.current), t(view.peers.length ? "links.hint" : "links.empty")];
		if (view.peers.some(item => item.linked)) notes.push(t("links.use"));
		draw(t("links.title"), choices, notes, () => list(view));
	}
	await request();
}
