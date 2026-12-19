import { text as p } from "./shared/presentation.ts";
/**
 * Task list: the agent keeps its plan in a `todo` tool, the user sees it above the editor.
 *
 * Each call replaces the whole list. The list lives in the tool results of the session, so it
 * follows the conversation through /tree, /fork and resume.
 */

import { tr } from "./shared/words.ts";
import { StringEnum } from "@earendil-works/pi-ai";
import { runtimeHarness } from "./shared/harness.ts";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { notify } from "./shared/dialogs.ts";
import { showing } from "./shared/state.ts";
import { printable } from "./shared/visible.ts";
import { holdSessionsToTheVerifiedStore } from "./shared/verified-store.ts";

const WIDGET_KEY = "sepia-todo";

const STATUSES = ["pending", "in_progress", "completed"] as const;
type TodoStatus = (typeof STATUSES)[number];

interface Todo {
	content: string;
	status: TodoStatus;
}

const TodoItem = Type.Object({
	content: Type.String({ description: "The step, as a short imperative phrase" }),
	status: StringEnum(STATUSES),
});

interface TodoDetails {
	todos: Todo[];
}

const MARKS: Record<TodoStatus, string> = { pending: "☐", in_progress: "▶", completed: "☑" };

/**
 * A task as one line of the list. Its text is the model's: what would act on the terminal is
 * spelled out. A call still being written may lack a field.
 */
const lineOf = (todo: Partial<Todo>): string => `${(todo.status && MARKS[todo.status]) ?? MARKS.pending} ${printable(todo.content ?? "")}`;

export default function (pi: ExtensionAPI) {
	holdSessionsToTheVerifiedStore(pi);
	if (!runtimeHarness(getAgentDir()).todoTool) return;
	let todos: Todo[] = [];

	function render(ctx: ExtensionContext): void {
		if (!ctx.hasUI) return;
		const open = todos.some((todo) => todo.status !== "completed");
		// The list takes rows a dialog needs: it is put away while a question is open, and a
		// change to it meanwhile is drawn when the question is answered.
		const free = showing(ctx.sessionManager, open ? { hide: () => ctx.ui.setWidget(WIDGET_KEY, undefined), show: () => render(ctx) } : undefined);
		if (!open || !free) {
			ctx.ui.setWidget(WIDGET_KEY, undefined);
			return;
		}
		const theme = ctx.ui.theme;
		ctx.ui.setWidget(
			WIDGET_KEY,
			todos.map((todo) => {
				const line = lineOf(todo);
				if (todo.status === "completed") return theme.fg("dim", line);
				return todo.status === "in_progress" ? theme.fg("accent", line) : line;
			}),
		);
	}

	/** The list is whatever the latest `todo` result on the current branch says. */
	function restore(ctx: ExtensionContext): void {
		todos = [];
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "message") continue;
			const message = entry.message;
			if (message.role !== "toolResult" || message.toolName !== "todo" || message.isError) continue;
			const details = message.details as TodoDetails | undefined;
			if (details?.todos) todos = details.todos;
		}
		render(ctx);
	}

	pi.on("session_start", (_event, ctx) => restore(ctx));
	pi.on("session_tree", (_event, ctx) => restore(ctx));

	pi.registerTool({
		name: "todo",
		label: "Todo",
		description:
			"Record the task list for the current work. Each call replaces the whole list, so always send every item with its current status. Keep exactly one item in_progress while working.",
		promptSnippet: "Keep a visible task list for multi-step work",
		promptGuidelines: [
			"Use todo for work with three or more steps: write the list before starting, mark an item in_progress when you begin it and completed as soon as it is done. Do not use todo for a single trivial step.",
		],
		parameters: Type.Object({
			todos: Type.Array(TodoItem, { description: "The complete list, in order" }),
		}),
		executionMode: "sequential",
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			// The schema restricts status to the three values above.
			todos = params.todos as Todo[];
			render(ctx);
			const done = todos.filter((todo) => todo.status === "completed").length;
			const current = todos.find((todo) => todo.status === "in_progress");
			const summary = `${done}/${todos.length} done${current ? `; in progress: ${current.content}` : ""}`;
			return { content: [{ type: "text", text: `Task list updated (${summary}).` }], details: { todos } };
		},
		renderCall(args, theme) {
			const lines = ((args.todos ?? []) as Todo[]).map((todo) => {
				const line = `  ${lineOf(todo)}`;
				return todo.status === "completed" ? theme.fg("dim", line) : todo.status === "in_progress" ? theme.fg("accent", line) : line;
			});
			return new Text(`${theme.fg("toolTitle", theme.bold("todo"))}\n${lines.join("\n")}`, 0, 0);
		},
		renderResult(result, _options, theme) {
			const first = result.content[0];
			return new Text(theme.fg("dim", first?.type === "text" ? printable(first.text) : ""), 0, 0);
		},
	});

	pi.registerCommand("todos", {
		description: "Afficher la liste de tâches de l'agent",
		handler: async (_args, ctx) => {
			const lines = todos.map(lineOf);
			notify(ctx, lines.length > 0 ? lines.join("\n") : p("dialog.noTasks"), "info");
		},
	});
}
