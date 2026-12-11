export const mutations = [
{
  "name": "Navigation concurrent input is handled before persistence",
  "file": "extensions/ultracode.ts",
  "find": "if (!selectedBranch(ctx)) { nextRun = false; refuseDuringTransition(ctx); return { action: \"handled\" }; }",
  "replace": "",
  "expect": "concurrent input is refused before persistence",
  "tests": [
    "test/ultracode-extension.test.ts"
  ]
},
{
  "name": "Navigation custom turns await full restoration",
  "file": "extensions/ultracode.ts",
  "find": "await treeRestoration.catch(() => {});",
  "replace": "",
  "expect": "concurrent custom turns wait for the full selected-branch restoration",
  "tests": [
    "test/ultracode-extension.test.ts"
  ]
},
{
  "name": "Navigation failed busy warning cannot admit input",
  "file": "extensions/ultracode.ts",
  "find": "try { notify(ctx, p(\"dialog.ultraInputRefused\"), \"warning\"); } catch { /* A display failure must not admit a refused prompt. */ }",
  "replace": "notify(ctx, p(\"dialog.ultraInputRefused\"), \"warning\");",
  "expect": "concurrent input is refused before persistence",
  "tests": [
    "test/ultracode-extension.test.ts"
  ]
},
  {
    "name": "Navigation detached turn removes stale team tools",
    "file": "extensions/ultracode.ts",
    "find": "releaseTaskTool(true); hideRun(); ctx.abort();",
    "replace": "hideRun(); ctx.abort();",
    "expect": "Durable explicit resend binds current branch after confirmation and preserves tool isolation",
    "tests": ["test/ultracode-extension.test.ts"]
  },
  {
    "name": "Navigation generic admission follows selected branch",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "try { if (!this.admissionAuthority()) return false; } catch { return false; }",
    "replace": "",
    "expect": "new generic tools and reservations wait",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation detachment is not journal failure",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.detached = true; this.guarded = true;\n\t\t\t\t// Drain",
    "replace": "this.detached = true; this.guarded = true; this.observerFailed = true;\n\t\t\t\t// Drain",
    "expect": "detachment drains children without poisoning",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation successful resume owns branch",
    "file": "extensions/ultracode.ts",
    "find": "|| restoring || closing || !selectedBranch(ctx) || !run.active",
    "replace": "|| restoring || closing || !run.active",
    "expect": "successful lead resume still owns",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation begin revalidates after drain",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "if (ticket !== this.transition || this.detached) return false;\n\t\ttry { if (!authorize()) return false; } catch { return false; }",
    "replace": "if (ticket !== this.transition || this.detached) return false;",
    "expect": "fresh start cannot accept a historical same-run",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation fresh start requires its own observed suffix",
    "file": "extensions/ultracode.ts",
    "find": "(ctx.sessionManager.getLeafId() === leaf || ctx.sessionManager.getLeafId() === selectedAnchor)",
    "replace": "true",
    "expect": "fresh start cannot accept a historical same-run",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation evicted begin does not inject tools",
    "file": "extensions/ultracode.ts",
    "find": "if (!started || epoch !== resumeEpoch || !selectedBranch(ctx) || !run.active) return;",
    "replace": "",
    "expect": "evicted fresh start cannot reintroduce",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation restore revalidates selected leaf",
    "file": "extensions/ultracode.ts",
    "find": "epoch === resumeEpoch && leaf === ctx.sessionManager.getLeafId()",
    "replace": "epoch === resumeEpoch",
    "expect": "revalidates the selected leaf after a deferred drain",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation restoration advances incarnation",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.incarnation++;\n\t\tthis.state = value ? restoredRun(value) : undefined;",
    "replace": "this.state = value ? restoredRun(value) : undefined;",
    "expect": "rejects late old-scope results after restoring",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation real journal failure stays latched",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.detached = false;\n\t\tthis.guarded = this.observerFailed || this.shutdownFailed;",
    "replace": "this.detached = false; this.observerFailed = false;\n\t\tthis.guarded = this.observerFailed || this.shutdownFailed;",
    "expect": "cannot clear a genuine journal write failure",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation unconfirmed shutdown stays latched",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.detached = false;\n\t\tthis.guarded = this.observerFailed || this.shutdownFailed;",
    "replace": "this.detached = false; this.shutdownFailed = false;\n\t\tthis.guarded = this.observerFailed || this.shutdownFailed;",
    "expect": "retains a rejected child shutdown",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation restoration clears prior widget",
    "file": "extensions/ultracode.ts",
    "find": "latest = ctx; hideRun(); sticky = false;",
    "replace": "latest = ctx; sticky = false;",
    "expect": "clears the prior widget before drain",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation detached begin cannot steal restoration",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "async begin(budget: RunBudget, authorize = () => true): Promise<boolean> {\n\t\tif (this.detached) return false;",
    "replace": "async begin(budget: RunBudget, authorize = () => true): Promise<boolean> {",
    "expect": "detachment drains children without poisoning",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation detached release cannot steal restoration",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "async release(authorize = () => true): Promise<boolean> {\n\t\tif (this.detached) return false;",
    "replace": "async release(authorize = () => true): Promise<boolean> {",
    "expect": "detachment drains children without poisoning",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation stale resume does not stop winning restoration",
    "file": "extensions/ultracode.ts",
    "find": "if (epoch === resumeEpoch && selectedBranch(ctx) && (run.generation === generation || run.generation === generation + 1 && run.snapshot()?.continuation?.sourceId === pending?.source.id))",
    "replace": "if (true)",
    "expect": "stale lead continuation cannot steal",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation terminal cancellation acknowledges publication",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "this.settleAfterExit(); return published;",
    "replace": "this.settleAfterExit(); return true;",
    "expect": "refuses terminal reconciliation and cancellation",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation terminal task reconciliation acknowledges publication",
    "file": "extensions/shared/ultracode-run.ts",
    "find": "if (!published) this.state.taskBoard = before;\n\t\treturn published;",
    "replace": "if (!published) this.state.taskBoard = before;\n\t\treturn true;",
    "expect": "refuses terminal reconciliation and cancellation",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation detachment clears prior widget",
    "file": "extensions/ultracode.ts",
    "find": "{ hideRun(); return \"detached\"; }",
    "replace": "{ return \"detached\"; }",
    "expect": "clears the prior widget before drain",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  },
  {
    "name": "Navigation display errors cannot poison detachment",
    "file": "extensions/ultracode.ts",
    "find": "try { if (latest?.hasUI) latest.ui.setWidget(RUN_WIDGET, undefined); } catch { /* Display errors cannot change branch ownership. */ }",
    "replace": "if (latest?.hasUI) latest.ui.setWidget(RUN_WIDGET, undefined);",
    "expect": "display failures cannot turn detachment",
    "tests": [
      "test/ultracode-extension.test.ts"
    ]
  }
];
