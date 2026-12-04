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

import { tr } from "./shared/words.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { notify } from "./shared/dialogs.ts";
import { isSubagent } from "./shared/env.ts";
import { holdSessionsToTheVerifiedStore } from "./shared/verified-store.ts";

const MESSAGE_TYPE = "sepia-ultracode";
const STATUS_KEY = "sepia-ultracode";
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

	function showStatus(ctx: ExtensionContext): void {
		if (ctx.hasUI) ctx.ui.setStatus(STATUS_KEY, sticky ? ctx.ui.theme.fg("accent", "ultracode") : undefined);
	}

	function playbookInContext(ctx: ExtensionContext): boolean {
		return ctx.sessionManager.buildContextEntries().some((entry) => entry.type === "custom_message" && entry.customType === MESSAGE_TYPE);
	}

	pi.on("session_start", (_event, ctx) => {
		sticky = false;
		nextRun = false;
		showStatus(ctx);
	});

	pi.on("input", (event) => {
		if (event.source !== "extension" && KEYWORD.test(event.text)) nextRun = true;
		return { action: "continue" };
	});

	pi.on("before_agent_start", (event, ctx) => {
		const active = event.messageType === "user" && (sticky || nextRun);
		nextRun = false;
		if (!active) return undefined;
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
