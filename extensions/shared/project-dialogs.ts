/** The same operator choices in Pi, the GUI and the strict management terminal. */
import type { Dialogs } from "./dialogs.ts";
import { joined, text as p, type Value } from "./presentation.ts";
import { projectView, publications, type ProjectChange, type ProjectLink, type ProjectPlan } from "./project-memory.ts";
import type { ProjectSources } from "./project-sources.ts";
import type { MemoryItem, MemoryOwner } from "./task-memory.ts";

type Describe = (item: MemoryItem) => Value;
const close = p("dialog.memoryClose"), cancel = p("dialog.cancel");
const status = (link: ProjectLink) => link.status === "conflict" ? p("dialog.projectConflict")
	: link.status === "current" ? p("dialog.projectLinked") : p("dialog.projectStale");

function detail(link: ProjectLink, describe: Describe): Value {
	return p("dialog.projectDetail", {
		topic: link.topic, from: link.from, status: status(link),
		citation: link.citation ? describe(link.citation) : p("dialog.memoryStale"),
	});
}

async function pick(ui: Dialogs, title: Value, keys: string[], direct = false) {
	const size = direct ? 5 : 6;
	for (let offset = 0; offset === 0 || offset < keys.length; offset += size) {
		const page = keys.slice(offset, offset + size), more = offset + page.length < keys.length;
		const options = [cancel, ...page, ...(more ? [p("dialog.memoryMore")] : [])];
		if (direct) options.push(p("dialog.projectKey"));
		const n = await ui.choose(title, options);
		if (direct && n === options.length - 1) return ui.input(p("dialog.projectKey"));
		if (!n) return;
		if (n <= page.length) return page[n - 1];
	}
}

export async function chooseProject(ui: Dialogs, session: MemoryOwner["session"], sources: ProjectSources,
	describe: Describe, warn: (reason: Value) => void): Promise<ProjectChange | undefined> {
	const { links } = projectView(session, sources);
	const index = await ui.choose(p("dialog.projectOverview", { used: links.length, self: sources.self }),
		[close, p("dialog.projectBrowse"), ...links.map(link => p("dialog.projectRow", { topic: link.topic, status: status(link) }))]);
	if (!index) return;
	if (index === 1) {
		const { keys, partial } = sources.list();
		const title = partial ? p("dialog.projectPartial") : keys.length ? p("dialog.projectSessions") : p("dialog.projectNone");
		const from = await pick(ui, title, keys, true);
		if (!from) return;
		const choices = publications(sources, from);
		if (!choices.length) { warn(p("dialog.projectEmpty")); return; }
		const topic = await pick(ui, p("dialog.projectTopics", { from }), choices.map(item => item.topic));
		if (topic) return { op: "link", topic, from };
		return;
	}
	const link = links[index - 2];
	if (!link) return;
	const action = await ui.choose(detail(link, describe),
		[close, p("dialog.projectUnlink"), p("dialog.projectCompare")]);
	if (action === 1) return { op: "unlink", topic: link.topic };
	if (action === 2) return { op: "link", from: link.from, topic: link.topic };
}

export function projectPreview({ record, local, before, after }: ProjectPlan, describe: Describe): Value {
	const own = local ? describe(local) : p("dialog.projectNoLocal");
	if (record.op === "publish") return p("dialog.projectPublish", { from: record.owner, item: own });
	if (record.op === "withdraw") return p("dialog.projectWithdraw", { item: own });
	const current = before ? detail(before, describe) : "";
	if (record.op === "unlink" && before) return p("dialog.projectDetach", { current: before.topic + " · " + before.from, local: own });
	if (record.op !== "link" || !after) throw new Error("Missing citation");
	// A difference merits review. Neither order nor timestamp settles it.
	const differs = (item?: MemoryItem) => !!item && (item.status !== "current" || item.kind !== after.kind || item.text !== after.text);
	const heading = differs(local) || differs(before?.citation) ? p("dialog.projectDivergence") : p("dialog.projectUse");
	return joined([heading, p("dialog.projectReview", { from: record.from, proposed: describe(after), local: own }), current,
		p("dialog.projectDecision")].filter(part => part !== ""), "\n\n");
}
