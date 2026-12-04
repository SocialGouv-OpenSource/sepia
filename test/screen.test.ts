/**
 * What reaches the user's screen from a model, an agent or a file other than by a dialog: a
 * notification, the task list, the way a tool draws its call and its result. Every extension
 * of the package is loaded with a pi that records what it registers, and each is given text
 * that acts on a terminal: none of it may arrive as written.
 */
import "./fixtures/in-french.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { ask, notify } from "../extensions/shared/dialogs.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Moves the cursor up a row, erases the line, and sets the title of the window. */
const HOSTILE = "\u001b[1A\u001b[2KRefuser\u001b]0;owned\u0007\r\u202e";
/** Any control character but the line feed, and the characters that reorder or hide text. */
const ACTS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;

interface Component {
	render(width: number): string[];
}
interface Tool {
	name: string;
	execute(id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: undefined, ctx: unknown): Promise<{ content: { type: string; text: string }[]; details?: unknown }>;
	renderCall?(args: unknown, theme: unknown, context: unknown): Component;
	renderResult?(result: unknown, options: { expanded: boolean; isPartial: boolean }, theme: unknown, context: unknown): Component;
}
interface Command {
	handler(args: string, ctx: unknown): Promise<void>;
}

/** A theme that adds nothing: whatever acts on the terminal in what is drawn came with the text. */
const theme = new Proxy({}, { get: () => (...parts: string[]) => parts[parts.length - 1] });

/** Every extension the package declares, loaded with a pi that keeps the tools and the commands. */
async function load(): Promise<{ tools: Map<string, Tool>; commands: Map<string, Command> }> {
	const tools = new Map<string, Tool>();
	const commands = new Map<string, Command>();
	const pi = new Proxy(
		{},
		{
			get: (_target, name) => {
				if (name === "registerTool") return (tool: Tool) => tools.set(tool.name, tool);
				if (name === "registerCommand") return (command: string, definition: Command) => commands.set(command, definition);
				if (name === "getAllTools") return () => [...tools.values()];
				if (name === "getActiveTools") return () => [...tools.keys()];
				return () => undefined;
			},
		},
	);
	const declared = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).pi.extensions as string[];
	for (const entry of declared) ((await import(path.join(ROOT, entry))) as { default(pi: unknown): void }).default(pi);
	return { tools, commands };
}

/** A screen that keeps what it is sent. */
function screen(): { ctx: unknown; shown: string[] } {
	const shown: string[] = [];
	const ui = {
		theme,
		notify: (text: string) => shown.push(text),
		setWidget: (_key: string, lines: string[] | undefined) => shown.push(...(lines ?? [])),
		setStatus: (_key: string, text: string | undefined) => shown.push(text ?? ""),
	};
	return { ctx: { hasUI: true, ui, cwd: ROOT, isProjectTrusted: () => false, sessionManager: { getBranch: () => [], getSessionFile: () => undefined } }, shown };
}

// A tool that draws Markdown takes pi's own colours for it.
initTheme();
/** The rows a component draws, without the colours pi's theme gives them. */
const drawn = (component: Component): string =>
	component
		.render(80)
		.join("\n")
		.replace(/\u001b\[[0-9;]*m/g, "");

/** What a model may put in the call of each tool that draws its own call, and get back from it. */
const CALLS: Record<string, { args: unknown; results: unknown[] }> = {
	todo: {
		args: { todos: [{ content: `first ${HOSTILE}`, status: "in_progress" }, { content: HOSTILE, status: "completed" }, { content: HOSTILE }] },
		results: [{ content: [{ type: "text", text: `Task list updated (0/2 done; in progress: ${HOSTILE}).` }] }],
	},
	agent: {
		args: { agent: `explore${HOSTILE}`, task: `look ${HOSTILE}`, name: HOSTILE, tasks: [{ agent: HOSTILE, task: HOSTILE }] },
		results: [
			{ content: [{ type: "text", text: `failed ${HOSTILE}` }] },
			{
				content: [{ type: "text", text: HOSTILE }],
				details: {
					runs: [
						{ name: HOSTILE, agent: HOSTILE, task: HOSTILE, status: "failed", error: HOSTILE, output: `done ${HOSTILE}`, activity: [HOSTILE], model: HOSTILE, usage: { input: 1, output: 1, turns: 1 } },
						{ name: "second", agent: "explore", task: "t", status: "completed", output: HOSTILE, activity: [], usage: { input: 1, output: 1, turns: 1 } },
					],
				},
			},
		],
	},
	exit_plan_mode: { args: { plan: `# Plan ${HOSTILE}\n\n- step ${HOSTILE}\n\n\`\`\`\n${HOSTILE}\n\`\`\`\n` }, results: [] },
};

describe("what a tool draws of its call and of its result", async () => {
	const { tools } = await load();
	const drawing = [...tools.values()].filter((tool) => tool.renderCall || tool.renderResult);

	it("is tried for every tool that draws its own", () => {
		assert.ok(tools.size >= 9, `${tools.size} tools registered: ${[...tools.keys()].join(", ")}`);
		assert.deepEqual(drawing.map((tool) => tool.name).sort(), Object.keys(CALLS).sort());
	});

	for (const tool of drawing) {
		it(`holds nothing that acts on the terminal: ${tool.name}`, () => {
			const { args, results } = CALLS[tool.name];
			if (tool.renderCall) {
				const text = drawn(tool.renderCall(args, theme, {}));
				assert.ok(text.includes("\\x1b"), `the call is not drawn with its text: ${JSON.stringify(text)}`);
				assert.doesNotMatch(text, ACTS);
			}
			for (const result of tool.renderResult ? results : []) {
				for (const expanded of [false, true]) {
					const text = drawn((tool.renderResult as NonNullable<Tool["renderResult"]>)(result, { expanded, isPartial: false }, theme, {}));
					assert.ok(text.includes("\\x1b"), `the result is not drawn with its text: ${JSON.stringify(text)}`);
					assert.doesNotMatch(text, ACTS);
				}
			}
		});
	}
});

describe("the task list", async () => {
	const { tools, commands } = await load();

	it("is shown under the conversation and by /todos with what would act on the terminal spelled out", async () => {
		const { ctx, shown } = screen();
		const result = await (tools.get("todo") as Tool).execute("1", { todos: [{ content: `build ${HOSTILE}`, status: "in_progress" }, { content: "test", status: "pending" }] }, undefined, undefined, ctx);
		assert.ok(shown.some((line) => line.includes("build \\x1b[1A")), JSON.stringify(shown));
		await (commands.get("todos") as Command).handler("", ctx);
		assert.equal(shown.length, 3, JSON.stringify(shown));
		for (const line of shown) assert.doesNotMatch(line, ACTS);
		assert.match(result.content[0].text, /in progress: build/);
	});
});

describe("what a conversation keeps above the editor, while a question is open", async () => {
	const { tools } = await load();
	/** A screen whose questions wait for `answer`. */
	const asking = () => {
		const { ctx, shown } = screen();
		const answers: ((value: string | undefined) => void)[] = [];
		const base = ctx as { ui: object };
		const withDialogs = { ...base, mode: "rpc", ui: { ...base.ui, select: () => new Promise<string | undefined>((resolve) => answers.push(resolve)), input: async () => "typed by the user" } };
		return { ctx: withDialogs as unknown, shown, answers };
	};
	const settled = () => new Promise((resolve) => setImmediate(resolve));

	it("is not drawn when it changes meanwhile, and comes back as it then is", async () => {
		const { ctx, shown, answers } = asking();
		const todo = tools.get("todo") as Tool;
		await todo.execute("1", { todos: [{ content: "first task", status: "in_progress" }] }, undefined, undefined, ctx);
		assert.ok(shown.some((line) => line.includes("first task")));
		const question = ask(ctx as never, (ui) => ui.select("A question", ["one", "two"]));
		await settled();
		shown.length = 0;
		// Another agent's turn, or the model's own, changes the list while the question waits.
		await todo.execute("2", { todos: [{ content: "second task", status: "in_progress" }] }, undefined, undefined, ctx);
		assert.deepEqual(shown.filter((line) => line.includes("task")), []);
		answers[0]("one");
		assert.equal(await question, "one");
		assert.ok(shown.some((line) => line.includes("second task")), JSON.stringify(shown));
		assert.deepEqual(shown.filter((line) => line.includes("first task")), []);
	});

	it("stays away during each question of several that wait their turn", async () => {
		const { ctx, shown, answers } = asking();
		const todo = tools.get("todo") as Tool;
		await todo.execute("1", { todos: [{ content: "a task", status: "in_progress" }] }, undefined, undefined, ctx);
		const first = ask(ctx as never, (ui) => ui.select("First", ["one"]));
		const second = ask(ctx as never, (ui) => ui.select("Second", ["two"]));
		await settled();
		answers[0]("one");
		await first;
		await settled();
		// The second question is open now.
		shown.length = 0;
		await todo.execute("2", { todos: [{ content: "a later task", status: "in_progress" }] }, undefined, undefined, ctx);
		assert.deepEqual(shown.filter((line) => line.includes("task")), []);
		answers[1]("two");
		await second;
		assert.ok(shown.some((line) => line.includes("a later task")), JSON.stringify(shown));
	});
});

describe("a question of the model", async () => {
	const { tools } = await load();

	it("keeps a free answer apart from the model's own choices, whatever they are called", async () => {
		const { ctx } = screen();
		const seen: string[][] = [];
		const base = ctx as { ui: object };
		// The user picks the last choice: the free answer.
		const picksLast = { ...base, mode: "rpc", ui: { ...base.ui, select: async (_title: string, options: string[]) => (seen.push(options), options[options.length - 1]), input: async () => "typed by the user" } };
		const question = { question: "Which one?", options: [{ label: "Autre réponse\u2026" }, { label: "B" }] };
		const free = await (tools.get("ask_user") as Tool).execute("1", question, undefined, undefined, picksLast);
		assert.equal(new Set(seen[0]).size, 3, JSON.stringify(seen[0]));
		// It is told apart by what it says, not by a number the dialogs add to a label read twice.
		assert.deepEqual(seen[0], ["Autre réponse\u2026", "B", "Autre réponse\u2026 (saisie libre)"]);
		assert.equal(free.content[0].text, "The user answered in their own words: typed by the user");
		// The model's choice of that name is still the model's.
		const picksFirst = { ...picksLast, ui: { ...picksLast.ui, select: async (_title: string, options: string[]) => options[0] } };
		const named = await (tools.get("ask_user") as Tool).execute("2", question, undefined, undefined, picksFirst);
		assert.equal(named.content[0].text, "The user chose option 1 of 2: Autre réponse\u2026");
	});
});

describe("a notification", () => {
	it("keeps its line breaks and spells out what would act on the terminal", () => {
		const { ctx, shown } = screen();
		notify(ctx as Parameters<typeof notify>[0], `one\ntwo ${HOSTILE}`, "warning");
		assert.deepEqual(shown, ["one\ntwo \\x1b[1A\\x1b[2KRefuser\\x1b]0;owned\\x07\\x0d\\u202e"]);
	});

	it("is sent by no module but the one that spells it out", () => {
		const root = path.join(ROOT, "extensions");
		const sources = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"));
		assert.ok(sources.length > 20, `${sources.length} source files read`);
		const direct = sources.filter((name) => name !== path.join("shared", "dialogs.ts") && /\.ui\.notify\b/.test(readFileSync(path.join(root, name), "utf8")));
		assert.deepEqual(direct, [], "these notify without spelling out what they show: use notify() of shared/dialogs.ts");
	});
});
