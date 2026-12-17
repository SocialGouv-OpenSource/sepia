export const mutations = [
  {
    "name": "COST-C catalog forecast never resolves an account",
    "file": "supervisor/session-catalog.ts",
    "find": "this.#selection(reference).model",
    "replace": "this.resolve(reference).model",
    "expect": "host catalog forecast matches the admitted model when no auth store is available",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "COST-C catalog forecast prices the selected model",
    "file": "supervisor/session-catalog.ts",
    "find": "reserveProvider(this.#selection(reference).model)",
    "replace": "reserveProvider(this.#fallback)",
    "expect": "host catalog forecast matches the admitted model when no auth store is available",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "COST-C catalog forecast enforces worker metadata",
    "file": "supervisor/session-catalog.ts",
    "find": "workerConfiguration([model],reference);",
    "replace": "if(combine)workerConfiguration([model],reference);",
    "expect": "host catalog forecast retains strict model and literal header validation",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "COST-C catalog forecast enforces literal provider headers",
    "file": "supervisor/session-catalog.ts",
    "find": "definition.headers===undefined?undefined:headers(definition.headers)",
    "replace": "!combine||definition.headers===undefined?undefined:headers(definition.headers)",
    "expect": "host catalog forecast retains strict model and literal header validation",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "COST-C catalog forecast enforces literal model headers",
    "file": "supervisor/session-catalog.ts",
    "find": "found.headers===undefined?undefined:headers(found.headers)",
    "replace": "!combine||found.headers===undefined?undefined:headers(found.headers)",
    "expect": "host catalog forecast retains strict model and literal header validation",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  }
];
