export const mutations = [
  {
    "name": "Recovery encoded text bound",
    "file": "extensions/shared/ultracode-recovery.ts",
    "find": "if (bytes + size > 4096) break;",
    "replace": "if (false) break;",
    "expect": "text counts encoded bytes",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery complete brief",
    "file": "extensions/shared/ultracode-recovery.ts",
    "find": "if (!record.recipe || record.recipe.truncated) return;",
    "replace": "if (!record.recipe) return;",
    "expect": "text counts encoded bytes",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery context shape",
    "file": "extensions/shared/ultracode-recovery.ts",
    "find": "&& !(a.agentId !== undefined && a.offset !== undefined)",
    "replace": "&& true",
    "expect": "context pages are bounded",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery page reply bound",
    "file": "extensions/shared/ultracode-recovery.ts",
    "find": "r.members.length <= 4",
    "replace": "r.members.length <= 5",
    "expect": "context pages are bounded",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery uncertain context",
    "file": "extensions/shared/ultracode-recovery.ts",
    "find": "No settled turn was recorded; all partial effects require inspection.",
    "replace": "Previous work is complete.",
    "expect": "prompt labels absent settled context",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery todo observations",
    "file": "extensions/shared/ultracode-recovery.ts",
    "find": "steps: record.steps?.slice(0, 8)",
    "replace": "steps: []?.slice(0, 8)",
    "expect": "prompt labels absent settled context",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery eligible provenance",
    "file": "extensions/shared/ultracode-recovery.ts",
    "find": "member.parent === \"lead\" && [\"failed\", \"stopped\", \"interrupted\"].includes(source.status)",
    "replace": "true",
    "expect": "provenance requires an eligible",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery same recipe",
    "file": "extensions/shared/ultracode-recovery.ts",
    "find": "JSON.stringify(member.recipe) === JSON.stringify(source.recipe)",
    "replace": "true",
    "expect": "provenance requires an eligible",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery raw provenance before conversion",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "v.team.find(m => m.id === member.resumedFrom && ids.has(m.id))",
    "replace": "team.find(m => m.id === member.resumedFrom)",
    "expect": "provenance requires an eligible",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery single context admission",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.contextCalls.delete(JSON.stringify([actor, callId]))",
    "replace": "this.contextCalls.has(JSON.stringify([actor, callId]))",
    "expect": "shared reads require their own tool admission",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery context actor identity",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.contextCalls.delete(JSON.stringify([actor, callId]))",
    "replace": "this.contextCalls.delete(JSON.stringify([\"lead\", callId]))",
    "expect": "context pages are bounded",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery index bounds",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "team.slice(offset, offset + 4)",
    "replace": "team.slice(offset)",
    "expect": "context pages are bounded",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery detail selector",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "action.agentId && selected.length !== 1 || offset > team.length",
    "replace": "false",
    "expect": "context pages are bounded",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery checkpoint sequence",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "checkpoint.turn !== (member.checkpoint?.turn ?? 0) + 1",
    "replace": "false",
    "expect": "checkpoints are sequential",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery checkpoint publication",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "return !this.observerFailed && this.active;",
    "replace": "return this.active || this.observerFailed;",
    "expect": "lost persistence refuses acknowledgement",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery checkpoint rollback state",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "current.status = \"interrupted\"; delete current.checkpoint;",
    "replace": "current.status = \"completed\"; delete current.checkpoint;",
    "expect": "lost persistence refuses acknowledgement",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery activity publication",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "return { ok };",
    "replace": "return { ok: true };",
    "expect": "activity-write failure retains uncertainty",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery parent authored turns",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "valid(value) && value.op !== \"turn\"",
    "replace": "valid(value)",
    "expect": "rejects a child's self-authored",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery incomplete records",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "truncated: text.truncated || incomplete",
    "replace": "truncated: text.truncated",
    "expect": "checkpoints are sequential",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery binding incarnation",
    "file": "extensions/shared/ultracode-team.ts",
    "find": "run.generation === binding.generation && run.snapshot()?.id === binding.runId",
    "replace": "true",
    "expect": "reservation never falls back",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery post-resume transition",
    "file": "extensions/ultracode.ts",
    "find": "restoring || closing || epoch !== resumeEpoch || run.generation !== generation + 1 || !run.active || resumed?.continuation?.sourceId !== source!.id",
    "replace": "false",
    "expect": "command refuses a transition immediately after resume publishes",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Recovery frozen notification",
    "file": "extensions/subagents/index.ts",
    "find": "notifyCaller({ ...agent, run: observed })",
    "replace": "notifyCaller(agent)",
    "expect": "orders a settled checkpoint before the next wire turn",
    "tests": [
      "test/e2e/ultracode.e2e.ts"
    ]
  },
  {
    "name": "Recovery wire publication order",
    "file": "extensions/subagents/index.ts",
    "find": "const publication = admission!.turn(output, outcome, !run.background, incomplete).catch(() => false);",
    "replace": "const publication = Promise.resolve().then(() => admission!.turn(output, outcome, !run.background, incomplete)).catch(() => false);",
    "expect": "orders a settled checkpoint before the next wire turn",
    "tests": [
      "test/e2e/ultracode.e2e.ts"
    ]
  },
  {
    "name": "Recovery canonical recipe directory",
    "file": "extensions/subagents/index.ts",
    "find": "recipeFor(options.agent, childDir, options.task)",
    "replace": "recipeFor(options.agent, path.resolve(ctx.cwd, options.cwd ?? \".\"), options.task)",
    "expect": "cold session shares bounded context",
    "tests": [
      "test/e2e/ultracode.e2e.ts"
    ]
  },
  {
    "name": "Recovery descendant completion ownership",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "!this.completionOwner && !this.pendingDelivery() && this.state?.status === \"waiting\"",
    "replace": "!this.pendingDelivery() && this.state?.status === \"waiting\"",
    "expect": "completion owner outlives descendant exit",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery lead completion ownership",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.completionOwner || this.state!.activeAgents > 0",
    "replace": "this.state!.activeAgents > 0",
    "expect": "completion owner outlives descendant exit",
    "tests": [
      "test/ultracode-recovery.test.ts"
    ]
  },
  {
    "name": "Recovery durable branch anchor",
    "file": "extensions/ultracode.ts",
    "find": "entry.id === anchor",
    "replace": "entry.id === leaf",
    "expect": "binding refuses return to its source branch",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Recovery missing anchor remains read only",
    "file": "extensions/ultracode.ts",
    "find": "if (!anchor) { notify",
    "replace": "if (!anchor) { void run.stop(\"failed\"); notify",
    "expect": "missing new-attempt anchor refuses without publishing",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Recovery current mailbox state",
    "file": "extensions/subagents/index.ts",
    "find": "agent.turnEnded && run.status !== \"running\"",
    "replace": "agent.turnEnded",
    "expect": "keeps next-turn mailbox running while its output is pending",
    "tests": [
      "test/e2e/ultracode.e2e.ts"
    ]
  }
];
