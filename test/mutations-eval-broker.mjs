export const mutations = [
  {
    "name": "EVAL broker counts the lead twice using its transcript",
    "file": "eval/arm-broker.ts",
    "find": "...measured(agent, owner.id)",
    "replace": "...measured(agent, owner.id), usage: result.usage",
    "expect": "the strict trial replaces transcript figures with the whole broker team after close",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker forwards a transcript floor and arbitrary metadata",
    "file": "eval/arm-broker.ts",
    "find": "return { stop, model, commands,",
    "replace": "return { ...result, stop, model, commands,",
    "expect": "the strict trial replaces transcript figures with the whole broker team after close",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker drops delegate cache writes",
    "file": "eval/arm-broker.ts",
    "find": "cacheWriteTokens, totalTokens, costSource, costUsd },",
    "replace": "cacheWriteTokens: 0, totalTokens, costSource, costUsd },",
    "expect": "the strict trial replaces transcript figures with the whole broker team after close",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker forgets mixed pricing",
    "file": "eval/arm-broker.ts",
    "find": "totalTokens, costSource, costUsd },",
    "replace": "totalTokens, costSource: \"catalog\", costUsd },",
    "expect": "the strict trial replaces transcript figures with the whole broker team after close",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker trusts a transcript's completeness",
    "file": "eval/arm-broker.ts",
    "find": "...measured(agent, owner.id)",
    "replace": "...measured(agent, owner.id), usageComplete: result.usageComplete",
    "expect": "the strict trial replaces transcript figures with the whole broker team after close",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker certifies every priced subtotal",
    "file": "eval/arm-broker.ts",
    "find": "\n\t\tusageComplete,\n",
    "replace": "\n\t\tusageComplete: true,\n",
    "expect": "a strict pending call keeps settled costs partial even with an explicit provider zero",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker ignores an explicit free receipt",
    "file": "eval/arm-broker.ts",
    "find": "costSource === null || costUsd === null",
    "replace": "!costSource || !costUsd",
    "expect": "a strict pending call keeps settled costs partial even with an explicit provider zero",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker erases unpriced tokens",
    "file": "eval/arm-broker.ts",
    "find": "tokenLowerBound: totalTokens",
    "replace": "tokenLowerBound: 0",
    "expect": "strict unpriced totals keep only a positive token floor and empty accounting remains unknown",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker turns missing tokens into a known zero",
    "file": "eval/arm-broker.ts",
    "find": "totalTokens > 0 ?",
    "replace": "totalTokens >= 0 ?",
    "expect": "strict unpriced totals keep only a positive token floor and empty accounting remains unknown",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker marks unpriced totals complete",
    "file": "eval/arm-broker.ts",
    "find": "usage: undefined, usageComplete: false",
    "replace": "usage: undefined, usageComplete: true",
    "expect": "strict unpriced totals keep only a positive token floor and empty accounting remains unknown",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker charges a repeated trial",
    "file": "eval/arm-broker.ts",
    "find": "started.add(runId);",
    "replace": "",
    "expect": "a strict trial cannot launch twice or reuse another trial's binding or ledger",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker accepts a reused binding",
    "file": "eval/arm-broker.ts",
    "find": "lstatSync(registry, { throwIfNoEntry: false }) ||",
    "replace": "",
    "expect": "a strict trial cannot launch twice or reuse another trial's binding or ledger",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker accepts a reused ledger",
    "file": "eval/arm-broker.ts",
    "find": "lstatSync(join(host, \"provider-usage-v1\"), { throwIfNoEntry: false })",
    "replace": "false",
    "expect": "a strict trial cannot launch twice or reuse another trial's binding or ledger",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker launches a second trial in an occupied directory",
    "file": "eval/arm-broker.ts",
    "find": " || active.has(agent)",
    "replace": "",
    "expect": "concurrent strict trials cannot share a fresh host directory",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker ignores a replaced host directory",
    "file": "eval/arm-broker.ts",
    "find": " || before.ino !== after.ino",
    "replace": "",
    "expect": "strict attribution requires the sole host binding to match the workspace and trailer",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker accepts another session file",
    "file": "eval/arm-broker.ts",
    "find": ".get(workspace, session)",
    "replace": ".get(workspace, \"other.jsonl\")",
    "expect": "strict attribution requires the sole host binding to match the workspace and trailer",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker accepts multiple bindings",
    "file": "eval/arm-broker.ts",
    "find": "records.length !== 1 || ",
    "replace": "",
    "expect": "strict attribution requires the sole host binding to match the workspace and trailer",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker accepts a shared directory",
    "file": "eval/arm-broker.ts",
    "find": " || (stat.mode & 0o077) !== 0",
    "replace": "",
    "expect": "strict metering refuses unsafe agent directories before spending",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker places its registry inside the workspace",
    "file": "eval/arm-broker.ts",
    "find": "agent.startsWith(workspace + sep) || ",
    "replace": "",
    "expect": "strict metering refuses unsafe agent directories before spending",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker permits the host registry as a trial workspace",
    "file": "eval/arm-broker.ts",
    "find": "workspace.startsWith(agent + sep) ||",
    "replace": "",
    "expect": "strict metering refuses unsafe agent directories before spending",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker allows a workspace as the agent",
    "file": "eval/arm-broker.ts",
    "find": "agent === workspace || ",
    "replace": "",
    "expect": "strict metering refuses unsafe agent directories before spending",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker allows an aliased workspace",
    "file": "eval/arm-broker.ts",
    "find": "realpathSync(workspace) !== workspace || ",
    "replace": "",
    "expect": "strict metering refuses unsafe agent directories before spending",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker allows an aliased host",
    "file": "eval/arm-broker.ts",
    "find": " || realpathSync(agent) !== agent",
    "replace": "",
    "expect": "strict metering refuses unsafe agent directories before spending",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker starts before verifying the registry directory",
    "file": "eval/arm-broker.ts",
    "find": "if (lstatSync(host, { throwIfNoEntry: false })) privateDirectory(host);",
    "replace": "",
    "expect": "strict metering refuses unsafe agent directories before spending",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  },
  {
    "name": "EVAL broker leaks untrusted diagnostics",
    "file": "eval/arm-broker.ts",
    "find": "\t\t\t} catch {",
    "replace": "\t\t\t} catch (error) { throw error;",
    "expect": "strict metering hides preflight, launcher, binding and ledger errors behind one refusal",
    "tests": [
      "test/eval-broker.test.ts"
    ]
  }
];
