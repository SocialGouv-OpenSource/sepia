import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ask, notify } from "./dialogs.ts";
import { isSubagent } from "./env.ts";
import { defaults, fields, groups, harnessView, limits, runtimeHarness, saveHarness } from "./harness.ts";
import { strictWorker } from "./strict-control.ts";
import { tr } from "./words.ts";

/** Use the same limits and optimistic write as the settings panel. */
export function harnessCommand(pi: ExtensionAPI) {
	if (isSubagent()) return;
	pi.registerCommand("harness", {
		description: tr("harness.title"),
		handler: async (_args, ctx) => {
			if (!ctx.hasUI || ctx.mode !== "tui") return;
			const agent = getAgentDir();
			if (strictWorker()) {
				const values = runtimeHarness(agent);
				notify(ctx, [tr("harness.strict"), ...fields.map(key => tr("harness." + key) + " · " + values[key])].join("\n"));
				return;
			}
			const { values, profiles } = harnessView(agent);
			if (!values) return notify(ctx, tr("said.harness.unavailable"), "error");
			const draft = { ...values };
			await ask(ctx, async ui => {
				for (;;) {
					const groupIndex = await ui.choose(tr("harness.scope"), [
						...groups.map(group => tr("harness." + group)), tr("harness.resetAll"), tr("harness.save"),
					]);
					if (groupIndex === undefined) return;
					if (groupIndex === groups.length) { Object.assign(draft, defaults); continue; }
					if (groupIndex === groups.length + 1) {
						const result = await saveHarness(agent, values, draft);
						if (result === "saved") notify(ctx, tr("harness.saved"));
						else notify(ctx, tr("said.harness." + result), "error");
						return;
					}
					const group = groups[groupIndex];
					const keys = fields.filter(key => limits[key].group === group);
					const options = keys.map(key => tr("harness." + key) + " · " + (limits[key].max === 1 ? tr(draft[key] ? "harness.yes" : "harness.no") : draft[key]));
					if (group === "agents") {
						const profile = draft.profile ? profiles.find(p => p.id === draft.profile)?.name ?? tr("harness.missing") : tr("harness.inherit");
						options.push(tr("harness.profile") + " · " + profile);
					}
					const at = await ui.choose(tr("harness." + group + "Hint"), options);
					if (at === undefined) continue;
					if (at === keys.length) {
						const index = await ui.choose(tr("harness.profile"), [tr("harness.inherit"), ...profiles.map(p => p.name)]);
						if (index !== undefined) draft.profile = index === 0 ? null : profiles[index - 1].id;
						continue;
					}
					const key = keys[at];
					if (limits[key].max === 1) {
						const index = await ui.choose(tr("harness." + key), [tr("harness.no"), tr("harness.yes")]);
						if (index !== undefined) draft[key] = index;
						continue;
					}
					const spec = limits[key];
					const input = (await ui.input(tr("harness." + key) + " · " + tr("harness.range", spec), String(spec.initial)))?.trim();
					if (input === undefined) continue;
					const n = input === "" ? spec.initial : /^\d+$/.test(input) ? Number(input) : NaN;
					if (Number.isSafeInteger(n) && n >= spec.min && n <= spec.max) draft[key] = n;
					else notify(ctx, tr("said.harness.invalid"), "error");
				}
			});
		},
	});
}
