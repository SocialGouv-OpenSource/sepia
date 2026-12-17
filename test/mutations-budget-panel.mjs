export const mutations = [
  {
    "name": "COST-C GUI strict selection only",
    "file": "gui/page/panel.js",
    "find": "Array.isArray(foldersNow()?.checkpoints)",
    "replace": "true",
    "expect": "budget follows only a strict selected session and discards late reads and detached decisions",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI live read after two seconds",
    "file": "gui/page/budget-panel.js",
    "find": "timer = setTimeout(round, 2000);",
    "replace": "timer = setTimeout(round, 20000);",
    "expect": "budget serializes reads and keeps the editor focused through live bilingual warnings",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI forecast reservation distinct from existing holds",
    "file": "gui/page/budget-panel.js",
    "find": "dollars(next.microUsd)",
    "replace": "dollars(view.held.microUsd)",
    "expect": "budget serializes reads and keeps the editor focused through live bilingual warnings",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI accessible budget alert",
    "file": "gui/page/budget-panel.js",
    "find": "class: \"budget-alert\", role: \"status\"",
    "replace": "class: \"budget-alert\", role: \"presentation\"",
    "expect": "budget serializes reads and keeps the editor focused through live bilingual warnings",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI no token increases",
    "file": "gui/page/budget-panel.js",
    "find": "Number(tokens) >= view.limits.maxTokens",
    "replace": "Number(tokens) === view.limits.maxTokens",
    "expect": "budget freezes both exact limits for one explicit confirmation and never raises or removes a limit",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI no price increases",
    "file": "gui/page/budget-panel.js",
    "find": "micros >= view.limits.maxMicroUsd",
    "replace": "micros === view.limits.maxMicroUsd",
    "expect": "budget freezes both exact limits for one explicit confirmation and never raises or removes a limit",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI only reviewed limits",
    "file": "gui/page/budget-panel.js",
    "find": "{ thread, action: \"set\", ...update, confirm: true }",
    "replace": "{ thread, action: \"set\", ...choiceFor(snapshot, tokens.input.value, cost.input.value), confirm: true }",
    "expect": "budget freezes both exact limits for one explicit confirmation and never raises or removes a limit",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI explicit consent",
    "file": "gui/page/budget-panel.js",
    "find": "{ thread, action: \"set\", ...update, confirm: true }",
    "replace": "{ thread, action: \"set\", ...update, confirm: false }",
    "expect": "budget freezes both exact limits for one explicit confirmation and never raises or removes a limit",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI exact USD conversion",
    "file": "gui/page/budget-panel.js",
    "find": ".padEnd(6, \"0\")",
    "replace": ".padEnd(5, \"0\")",
    "expect": "budget freezes both exact limits for one explicit confirmation and never raises or removes a limit",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI stale queued confirmation",
    "file": "gui/page/budget-panel.js",
    "find": "choice && choice.revision !== result.revision",
    "replace": "false",
    "expect": "budget invalidates a queued decision on a revision change and never repeats a refused write",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  },
  {
    "name": "COST-C GUI refusal disables further changes until refreshed",
    "file": "gui/page/budget-panel.js",
    "find": "choice = undefined; applying = false; snapshot = undefined;",
    "replace": "choice = undefined; applying = false;",
    "expect": "budget invalidates a queued decision on a revision change and never repeats a refused write",
    "tests": [
      "test/budget-panel.test.ts"
    ]
  }
];
