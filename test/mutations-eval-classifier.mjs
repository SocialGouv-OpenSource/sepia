export const mutations = [
  {
    "name": "EVAL classifier public CLI uses checker outcomes",
    "file": "eval/run.ts",
    "find": "const classify = deps.classify ?? DEFAULT_CLASSIFY;",
    "replace": "const classify = deps.classify ?? ((outcome: StopOutcome) => DEFAULT_CLASSIFY({ ...outcome, checks: [] }));",
    "expect": "runs a plan, writes its results and evidence, and the report made of them counts every planned run",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "EVAL classifier both product arms need approval",
    "file": "eval/run.ts",
    "find": "REAL_ARMS.includes(configuration.arm)",
    "replace": "configuration.arm === \"sepia\"",
    "expect": "refuses a real arm before it makes anything",
    "tests": [
      "test/eval-run.test.ts"
    ]
  },
  {
    "name": "EVAL classifier length cannot complete",
    "file": "eval/arm-session.ts",
    "find": "if (seen.lastStop !== \"stop\") {",
    "replace": "if (seen.lastStop !== \"stop\" && seen.lastStop !== \"length\") {",
    "expect": "completes only on a final assistant stop even when every checker trial passes",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "EVAL classifier unknown stop cannot complete",
    "file": "eval/arm-session.ts",
    "find": "if (seen.lastStop !== \"stop\") {",
    "replace": "if (seen.lastStop && seen.lastStop !== \"stop\") {",
    "expect": "completes only on a final assistant stop even when every checker trial passes",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "EVAL classifier preserve unfinished answer in outcome",
    "file": "eval/classify.ts",
    "find": "{ lastAnswerStop: run.stop.lastAnswerStop }",
    "replace": "{}",
    "expect": "completes only on a final assistant stop even when every checker trial passes",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "EVAL classifier cut next answer invalidates stop",
    "file": "eval/arm-session.ts",
    "find": "record.type === \"message_start\" || record.type === \"message_update\"",
    "replace": "record.type === \"message_update\"",
    "expect": "invalidates an earlier stop when the final answer is cut or unreadable",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "EVAL classifier unreadable tail invalidates stop",
    "file": "eval/arm-session.ts",
    "find": "} catch {\n\t\tseen.passedOver++;\n\t\tseen.lastStop = undefined;",
    "replace": "} catch {\n\t\tseen.passedOver++;",
    "expect": "invalidates an earlier stop when the final answer is cut or unreadable",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "EVAL classifier use the producer of this error",
    "file": "eval/classify.ts",
    "find": "...(run.stop.api === undefined ? {} : { api: run.stop.api })",
    "replace": "api: undefined",
    "expect": "classifies only the final provider error in its own API and keeps it out of the receipt",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "EVAL classifier discard previous API on new answer",
    "file": "eval/arm-session.ts",
    "find": "typeof message.api === \"string\" ? message.api : undefined",
    "replace": "typeof message.api === \"string\" ? message.api : seen.lastApi",
    "expect": "classifies only the final provider error in its own API and keeps it out of the receipt",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  },
  {
    "name": "EVAL classifier preserve refusal on error exit",
    "file": "eval/arm-session.ts",
    "find": "(seen.answers === 0 || seen.lastStop === \"stop\")",
    "replace": "(seen.answers === 0 || seen.lastStop === \"stop\" || seen.lastStop === \"error\")",
    "expect": "classifies only the final provider error in its own API and keeps it out of the receipt",
    "tests": [
      "test/eval-arm-session.test.ts"
    ]
  }
];
