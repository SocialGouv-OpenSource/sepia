import { text as p } from "./shared/presentation.ts";
/**
	* Ultracode: opt in to multi-agent orchestration for a request.
	*
	* The word "ultracode" in a prompt, or /ultracode, hands the model a playbook: explore in
	* parallel, plan, build in slices, review adversarially, verify. It also turns on codemode,
	* whose scripts can drive subagents as a deterministic pipeline.
	*
	*   /ultracode            toggle for the rest of the session
	*   /ultracode <request>  run one request this way
	*/

import { DEFAULT_BUDGET, UltracodeRun, parseBudget, validBudget, restoredRun, setUltracodeRun, type RunSnapshot } from "./shared/ultracode-run.ts";
import { tr } from "./shared/words.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { notify } from "./shared/dialogs.ts";
import { isSubagent } from "./shared/env.ts";
import { holdSessionsToTheVerifiedStore } from "./shared/verified-store.ts";

const MESSAGE_TYPE = "sepia-ultracode";
const STATUS_KEY = "sepia-ultracode";
const RUN_ENTRY = "sepia-ultracode-run-v1";
const BUDGET_ENTRY = "sepia-ultracode-budget-v1";
const RUN_WIDGET = "sepia-ultracode-run";
const KEYWORD = /\bultracode\b/i;

const PLAYBOOK = `Ultracode is on for this request: carry it out as an orchestrator of subagents rather than alone.

How to run it:
1. Scope. Restate the goal in one or two sentences and split the work into independent pieces. Record them with todo.
2. Explore in parallel. Start several explore agents at once, one question each: where something lives, how it works, what depends on it. Give each a complete brief, because they see nothing of this conversation.
3. Plan. Turn the findings into a concrete plan: files, order, and how each piece will be verified. For a large or risky change, have a plan agent draft it and check the draft yourself.
4. Build. Hand independent slices to general agents in parallel. Two agents must never edit the same file: keep shared files for yourself, or run those slices one after the other.
5. Review adversarially. Give the result to review agents, one per dimension: correctness, security, edge cases, tests. Where a model of another family is available, pass it as model to get a second opinion. Ask for concrete failure scenarios, not general advice.
6. Verify every finding before acting on it: reproduce it or read the code. Fix what is real and say why you dismiss the rest.
7. Prove it. Run the project's own checks (tests, type check, lint) and report their actual output.

Mechanics:
- Parallelism: several agent calls in one message, or one agent call with tasks.
- For a pipeline that needs no judgment between its steps, write a codemode script. tools.agent({ agent, task }) resolves to { results: [{ name, agent, status, output }] }, so a script can fan out with Promise.allSettled, filter the answers, and feed one stage into the next. Only what the script returns reaches you.
- Long-running helpers: agent with background: true, then send_message to steer them. Their results arrive as messages.
- Scale to the task. A handful of agents is right for most work. Go beyond ten only when the user asked for that scale.

Finish with what was done, what was verified and how, and what remains open.`;

export default function (pi: ExtensionAPI) {
	holdSessionsToTheVerifiedStore(pi);
	// Orchestration belongs to the session the user drives; a subagent executes its task.
	if (isSubagent()) return;

	let sticky = false;
	let nextRun = false;
	let budget = { ...DEFAULT_BUDGET };
	let latest: ExtensionContext;
	let restoring = false;
	let failed = false;
	let questions = 0;
	const run = new UltracodeRun(snapshot => {
		if (restoring) return;
		pi.appendEntry(RUN_ENTRY, snapshot);
		showRun(snapshot);
	}, () => latest?.abort());
	const stateText = {
		failed: () => tr("ultra.state.failed"), running: () => tr("ultra.state.running"), waiting: () => tr("ultra.state.waiting"), completed: () => tr("ultra.state.completed"), stopped: () => tr("ultra.state.stopped"), budget: () => tr("ultra.state.budget"), interrupted: () => tr("ultra.state.interrupted"),
	};
	const reasonText: Record<string, () => string> = { recording: () => tr("ultra.reason.recording"), time: () => tr("ultra.reason.time"), tools: () => tr("ultra.reason.tools"), agents: () => tr("ultra.reason.agents"), shutdown: () => tr("ultra.reason.shutdown") };
	function lines(snapshot: RunSnapshot): string[] {
		return [
			tr("ultra.heading", { id: snapshot.id.slice(0, 8), state: stateText[snapshot.status]() }),
			tr("ultra.budgets", { tools: snapshot.tools, maxTools: snapshot.budget.tools, agents: snapshot.agents, maxAgents: snapshot.budget.agents, minutes: Math.floor(snapshot.elapsedMs / 60_000), maxMinutes: snapshot.budget.minutes }),
			tr("ultra.pending", { tools: snapshot.pendingTools, agents: snapshot.activeAgents, failed: snapshot.failedTools }),
			...(snapshot.reason ? [reasonText[snapshot.reason]?.() ?? tr("ultra.reason.shutdown")] : []),
			...snapshot.steps.map(step => `${step.status === "completed" ? "✓" : step.status === "in_progress" ? "→" : "·"} ${step.content}`),
			tr("ultra.controls"),
		];
	}
	function showRun(snapshot = run.snapshot()): void {
		if (latest?.hasUI) latest.ui.setWidget(RUN_WIDGET, snapshot && questions === 0 ? lines(snapshot).slice(0, 12) : undefined);
	}
	async function restore(ctx: ExtensionContext): Promise<void> {
		restoring = true;
		latest = ctx; sticky = false; nextRun = false; budget = { ...DEFAULT_BUDGET };
		setUltracodeRun(ctx.sessionManager, run);
		let saved: RunSnapshot | undefined;
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "custom") continue;
			if (entry.customType === RUN_ENTRY) { saved = restoredRun(entry.data); if (saved) budget = { ...saved.budget }; }
			if (entry.customType === BUDGET_ENTRY && validBudget(entry.data)) budget = { tools: entry.data.tools, agents: entry.data.agents, minutes: entry.data.minutes };
		}
		try { await run.restore(saved); } finally { restoring = false; }
		showStatus(ctx); showRun();
	}

	function showStatus(ctx: ExtensionContext): void {
		if (ctx.hasUI) ctx.ui.setStatus(STATUS_KEY, sticky ? ctx.ui.theme.fg("accent", "ultracode") : undefined);
	}

	function playbookInContext(ctx: ExtensionContext): boolean {
		return ctx.sessionManager.buildContextEntries().some((entry) => entry.type === "custom_message" && entry.customType === MESSAGE_TYPE);
	}

	pi.on("session_start", (_event, ctx) => restore(ctx));
	pi.on("session_tree", (_event, ctx) => restore(ctx));
	pi.on("ui_prompt_start", () => { questions++; showRun(); });
	pi.on("ui_prompt_end", () => { questions = Math.max(0, questions - 1); showRun(); });
	pi.on("session_shutdown", async () => { await run.stop("interrupted"); });
	pi.on("agent_before_settle", event => { failed = event.outcome === "error"; });
	pi.on("agent_settled", event => { run.settled(event.aborted, failed); });
	pi.on("tool_call", event => {
		if (!run.admitTool(event.toolCallId)) return { block: true, reason: tr("ultra.blocked") };
	});
	pi.on("tool_result", event => {
		const details = event.details as { todos?: unknown } | undefined;
		run.result(event.toolCallId, event.isError, event.toolName === "todo" ? details?.todos : undefined);
	});

	pi.on("input", (event) => {
		if (event.source !== "extension" && KEYWORD.test(event.text)) nextRun = true;
		return { action: "continue" };
	});

	pi.on("before_agent_start", async (event, ctx) => {
		latest = ctx;
		const active = event.messageType === "user" && (sticky || nextRun);
		nextRun = false;
		if (!active) {
			if (event.messageType === "user") await run.release();
			return undefined;
		}
		failed = false;
		await run.begin(budget);
		const tools = pi.getActiveTools();
		if (!tools.includes("codemode") && pi.getAllTools().some((tool) => tool.name === "codemode")) {
			pi.setActiveTools([...tools, "codemode"]);
		}
		// One copy of the playbook per conversation branch is enough.
		if (playbookInContext(ctx)) return undefined;
		return { message: { customType: MESSAGE_TYPE, content: PLAYBOOK, display: false } };
	});

	pi.registerCommand("ultracode", {
		description: tr("ext.ultracodeDescription"),
		handler: async (args, ctx) => {
			const request = args.trim();
			latest = ctx;
			if (request === "status") { showRun(); notify(ctx, p("dialog.ultraStatus", { detail: run.snapshot() ? lines(run.snapshot()!).join("\n") : tr("ultra.empty") }), "info"); return; }
			if (request === "stop") { await run.stop(); showRun(); return; }
			if (request.startsWith("budget")) {
				const parsed = parseBudget(request.slice(7));
				if (!parsed || run.active) { notify(ctx, p("dialog.ultraBudgetUsage"), "warning"); return; }
				pi.appendEntry(BUDGET_ENTRY, parsed); budget = parsed; notify(ctx, p("dialog.ultraConfigured", { ...parsed }), "info"); return;
			}
			if (!request) {
				sticky = !sticky;
				showStatus(ctx);
				notify(ctx, sticky ? p("dialog.ultracodeOn") : p("dialog.ultracodeOff"), "info");
				return;
			}
			nextRun = true;
			pi.sendUserMessage(request, ctx.isIdle() ? undefined : { deliverAs: "followUp" });
		},
	});
}
