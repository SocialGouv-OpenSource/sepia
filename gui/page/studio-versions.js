// A local catalog contains portable manifests. History instead retrieves
// one version on demand, leaving all older control values on the host.
import { addToCatalog, checkedCatalog, checkedPlugin, compareVersions, pluginBundle, selectVersion } from "../../extensions/shared/studio-design.ts";
import { make, set } from "/dom.js";
import { t } from "/i18n.js";

const box = name => make("div", { class: name });
const hint = value => make("p", { class: "note" }, value);
const packagesOf = state => state.catalog?.packages ?? [];
const catalog = packages => checkedCatalog({ format: "sepia.catalog/1", packages });

export function rollbackHint(bundle, previous) {
	if (previous && compareVersions(bundle.version, previous.version) < 0)
		return make("strong", {}, t("studio.rollbackHint", { from: previous.version, to: bundle.version }));
}

async function remember(item, ui) {
	const { host, check, valid, update, note } = ui;
	check();
	const packages = packagesOf(host.state());
	const next = addToCatalog(packages, item);
	if (next.length !== packages.length) await host.catalog({ action: "catalog_add", catalog: item });
	if (!valid()) return;
	if (ui.source.tab === "catalog") ui.source.catalogText = "";
	ui.source.filter = "";
	update("catalog");
	note(t("studio.catalogSaved", { count: next.length }), true);
}

export function keepVersion(read, ui) {
	return ui.click(t("studio.keepVersion"), () => remember(catalog([read()]), ui));
}

export function versionActions(bundle, ui, primary) {
	const { host, row, click, update, source } = ui;
	const state = host.state();
	const matching = item => item.id === bundle.id;
	const entries = packagesOf(state).filter(matching);
	const newer = entries.some(p => compareVersions(p.version, bundle.version) > 0);
	const stored = entries.some(p => p.version === bundle.version);
	const line = row();
	if (!stored) line.append(keepVersion(() => bundle, ui));
	if (entries.length || state.versions?.some(matching))
		(newer ? primary : line).append(click(t(newer ? "studio.hasUpdate" : "studio.otherVersions"), () => {
			source.filter = bundle.id;
			update("catalog");
		}));
	return line;
}

export function catalogPanel(draft, ui) {
	const { row, click, input, host, source, check, update, valid, preview, inspect, importFile, share, permissions, identify, tryItem } = ui;
	const state = host.state(), saved = packagesOf(state);
	const versions = state.versions ?? [];
	const list = box("sp-catalog");
	const byVersion = (a, b) => a.id.localeCompare(b.id) || compareVersions(b.version, a.version);
	const search = new Map(), empty = make("section");
	empty.append(hint(t("studio.noMatch")));
	const filter = () => {
		const text = (source.filter ?? "").trim().toLowerCase();
		let found = false;
		for (const [section, words] of search) {
			const shown = words.includes(text);
			set(section, "hidden", !shown);
			found ||= shown;
		}
		set(empty, "hidden", found);
	};
	list.append(make("h3", {}, t("studio.catalog")), hint(t("studio.catalogHint")));
	if (saved.length) list.append(share(() => catalog(saved), ui, true));
	if (saved.length || versions.length)
		list.append(input(t("studio.findVersion"), source.filter ?? "", text => { source.filter = text; filter(); }), empty);
	else list.append(hint(t("studio.emptyCatalog")));

	function entry(item, history) {
		const { id, version } = item;
		const section = make("section");
		const card = box("se-card sp-card"), detail = box("sp-catalog");
		const previous = draft.plugins?.find(p => p.id === id);
		const order = previous ? compareVersions(version, previous.version) : undefined;
		const badge = order === undefined ? "studio.notInstalled" : order < 0 ? "studio.olderVersion" :
			order > 0 ? "studio.newerVersion" : "studio.installedVersion";
		card.append(identify(history ? { id, version, name: id } : item, previous),
			hint(t(history ? "studio.fromHistory" : "studio.fromCatalog") + " · " + t(badge)));
		const actions = row(click(t("studio.inspectVersion"), async () => {
			check();
			const bundle = history ? await host.release(id, version) : item;
			if (!valid() || !bundle) return;
			checkedPlugin(bundle);
			const warning = rollbackHint(bundle, previous);
			const report = hint("");
			const tools = row(tryItem(() => bundle, report), click(t("studio.editPackage"), () => inspect(bundle)));
			if (order !== 0) tools.append(click(t(warning ? "studio.previewRollback" : "studio.previewInstall"), () => {
				check();
				preview(selectVersion(draft, bundle));
			}, true));
			if (history && !saved.some(p => p.id === id && p.version === version))
				tools.append(keepVersion(() => bundle, ui));
			const old = previous && pluginBundle(draft, id);
			detail.replaceChildren(hint(bundle.description), permissions(bundle, true, old),
				...(warning ? [warning] : []), tools, report, share(() => bundle, ui));
		}));
		if (!history) {
			const forget = make("details", { class: "sp-review" });
			forget.append(make("summary", {}, t("studio.forgetVersion")), hint(t("studio.forgetHint")),
				click(t("studio.confirmForget"), async () => {
					check();
					await host.catalog({ action: "catalog_forget", id, version });
					if (valid()) update("catalog");
				}));
			actions.append(forget);
		}
		card.append(actions, detail);
		section.append(card);
		search.set(section, [id, version, item.name, item.description, ...(item.widgets ?? []).map(w => w.title)].join(" ").toLowerCase());
		list.append(section);
	}
	for (const item of [...saved].sort(byVersion)) entry(item, false);
	for (const item of [...versions].sort(byVersion)) entry(item, true);
	filter();

	const importer = box("sp-import"), review = box("sp-catalog");
	const examine = () => {
		check();
		review.replaceChildren();
		const text = source.catalogText ?? "";
		if (text.length > 256 * 1024 || new TextEncoder().encode(text).length > 256 * 1024)
			throw Object.assign(new Error(t("studio.fileSize")), { code: "size" });
		const item = checkedCatalog(JSON.parse(text));
		addToCatalog(saved, item);
		for (const bundle of item.packages) {
			const summary = make("details", { class: "sp-review" });
			summary.append(make("summary", {}, bundle.name + " · " + bundle.id + " · " + bundle.version),
				hint(bundle.description), permissions(bundle));
			review.append(summary);
		}
		review.append(click(t("studio.addVersions", { count: item.packages.length }), () => {
			if (text === source.catalogText && review.isConnected) return remember(item, ui);
		}, true));
	};
	importer.append(make("h3", {}, t("studio.importCatalog")), hint(t("studio.catalogImportHint")), importFile(),
		input(t("studio.catalogSource"), source.catalogText ?? "", text => { source.catalogText = text; review.replaceChildren(); }, true),
		click(t("studio.reviewCatalog"), examine), review);
	return [list, importer];
}
