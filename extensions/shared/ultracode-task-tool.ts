import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { requestTeamTasks } from "./ultracode-team.ts";
import { tr } from "./words.ts";
import { validTaskAction } from "./ultracode-tasks.ts";

export function installTaskTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: "team_tasks", label: "Team tasks", defaultActive: false,
		description: "Ultracode shared task board. Create tasks with immutable dependencies on earlier task IDs. List in pages of four (next is the next offset; pass the returned revision and runId on subsequent pages; restart listing if refused). Claim a ready task exclusively as yourself before work; complete with the claim reference and a short result. Claims fence bookkeeping, not file writes. An optional workspace path is a historical operator selection, not current permission, isolation or an instruction to change cwd. An interrupted claim requires operator reconciliation with /ultracode tasks retry|accept; never retry uncertain effects automatically. Only available in an active managed Ultracode workflow.",
		promptSnippet: "Share tasks and dependencies; claim before work, complete after verification",
		parameters: Type.Object({
			action: StringEnum(["list", "create", "claim", "complete"]),
			runId: Type.Optional(Type.String()),
			revision: Type.Optional(Type.Integer({ minimum: 0, maximum: 100_000 })),
			offset: Type.Optional(Type.Integer({ minimum: 0, maximum: 128 })),
			title: Type.Optional(Type.String({ maxLength: 160 })), detail: Type.Optional(Type.String({ maxLength: 512 })),
			dependsOn: Type.Optional(Type.Array(Type.String(), { maxItems: 8 })),
			id: Type.Optional(Type.String()), claim: Type.Optional(Type.String()), result: Type.Optional(Type.String({ maxLength: 512 })),
		}),
		outputSchema: Type.Object({ runId: Type.String(), revision: Type.Integer(), total: Type.Integer(), next: Type.Optional(Type.Integer()), tasks: Type.Array(Type.Object({
			id: Type.String(), title: Type.String(), detail: Type.String(), dependsOn: Type.Array(Type.String()), status: Type.String(),
			owner: Type.Optional(Type.String()), claim: Type.Optional(Type.String()), result: Type.Optional(Type.String()),
			workspace: Type.Optional(Type.Object({ path: Type.String({ maxLength: 1024 }) }, { additionalProperties: false })),
		})) }),
		executionMode: "sequential",
		async execute(id, params, _signal, _update, ctx) {
			if (!validTaskAction(params)) throw new Error(tr("ultra.taskInvalid"));
			const board = await requestTeamTasks(ctx.sessionManager, id, params);
			if (!board) throw new Error(tr("ultra.taskRefused"));
			return { content: [{ type: "text", text: JSON.stringify(board) }], details: board, structuredContent: { ...board, tasks: board.tasks.map(task => ({ ...task })) } };
		},
	});
}
