/** Connections from real grant producers through owned dialogs, model messages and replay. */
export const mutations = [
  {
    "name": "U5 presentation provider consent body loses owned identity",
    "file": "extensions/subagents/grants.ts",
    "find": "p(\"dialog.grantsAskProviderBody\", params)",
    "replace": "render(\"en\", p(\"dialog.grantsAskProviderBody\", params))",
    "expect": "real grant consent carries both scope descriptions and positional choices across English and French presentation",
    "tests": [
      "test/agent-grant-model-scope.test.ts"
    ]
  },
  {
    "name": "U5 presentation pinned consent body loses owned identity",
    "file": "extensions/subagents/grants.ts",
    "find": "p(\"dialog.grantsAskBody\", { ...params, model: target.model })",
    "replace": "render(\"en\", p(\"dialog.grantsAskBody\", { ...params, model: target.model }))",
    "expect": "real grant consent carries both scope descriptions and positional choices across English and French presentation",
    "tests": [
      "test/agent-grant-model-scope.test.ts"
    ]
  },
  {
    "name": "U5 presentation consent heading loses owned identity",
    "file": "extensions/subagents/grants.ts",
    "find": "p(\"dialog.grantsAskTitle\")",
    "replace": "render(\"en\", p(\"dialog.grantsAskTitle\"))",
    "expect": "real grant consent carries both scope descriptions and positional choices across English and French presentation",
    "tests": [
      "test/agent-grant-model-scope.test.ts"
    ]
  },
  {
    "name": "U5 presentation consent options lose owned identity",
    "file": "extensions/subagents/grants.ts",
    "find": "[p(\"dialog.grantsSession\"), p(\"dialog.grantsProject\"), p(\"dialog.grantsDeny\")]",
    "replace": "[\"Allow for this session\", \"Allow for this project\", \"Deny\"]",
    "expect": "real grant consent carries both scope descriptions and positional choices across English and French presentation",
    "tests": [
      "test/agent-grant-model-scope.test.ts"
    ]
  },
  {
    "name": "U5 presentation positional consent writes the opposite scope",
    "file": "extensions/subagents/grants.ts",
    "find": "target, choice === 0 ? \"session\" : \"project\")",
    "replace": "target, choice === 0 ? \"project\" : \"session\")",
    "expect": "real grant consent carries both scope descriptions and positional choices across English and French presentation",
    "tests": [
      "test/agent-grant-model-scope.test.ts"
    ]
  },
  {
    "name": "U5 presentation revocation sends localized text to model",
    "file": "extensions/subagents/grants.ts",
    "find": "const content = render(\"en\", presentation);",
    "replace": "const content = render(\"fr\", presentation);",
    "expect": "real grant revocation keeps English model text and owned French live and historical presentation",
    "tests": [
      "test/presentation-dialogs.test.ts"
    ]
  },
  {
    "name": "U5 presentation revocation loses presentation metadata",
    "file": "extensions/subagents/grants.ts",
    "find": "display: true, details: { presentation }",
    "replace": "display: true, details: {}",
    "expect": "real grant revocation keeps English model text and owned French live and historical presentation",
    "tests": [
      "test/presentation-dialogs.test.ts"
    ]
  },
  {
    "name": "U5 presentation revocation notification loses owned identity",
    "file": "extensions/subagents/grants.ts",
    "find": "notify(this.ctx, presentation, \"warning\");",
    "replace": "notify(this.ctx, content, \"warning\");",
    "expect": "real grant revocation keeps English model text and owned French live and historical presentation",
    "tests": [
      "test/presentation-dialogs.test.ts"
    ]
  },
  {
    "name": "U5 presentation revocation changes the persisted custom type",
    "file": "extensions/subagents/grants.ts",
    "find": "customType: \"sepia-agent-grant-revoked\", content",
    "replace": "customType: \"sepia-other-revocation\", content",
    "expect": "real grant revocation keeps English model text and owned French live and historical presentation",
    "tests": [
      "test/presentation-dialogs.test.ts"
    ]
  },
  {
    "name": "U5 presentation history drops revocation metadata",
    "file": "gui/sessions.ts",
    "find": "[\"sepia-agent-result\", \"sepia-team-message\", \"sepia-agent-grant-revoked\"].includes(entry.customType)",
    "replace": "[\"sepia-agent-result\", \"sepia-team-message\"].includes(entry.customType)",
    "expect": "real grant revocation keeps English model text and owned French live and historical presentation",
    "tests": [
      "test/presentation-dialogs.test.ts"
    ]
  },
  {
    "name": "U5 presentation page does not recognize owned revocation",
    "file": "gui/page/transcript.js",
    "find": "[\"sepia-agent-result\", \"sepia-team-message\", \"sepia-durable-team-message-v1\", \"sepia-agent-grant-revoked\"].includes(message.customType)",
    "replace": "[\"sepia-agent-result\", \"sepia-team-message\", \"sepia-durable-team-message-v1\"].includes(message.customType)",
    "expect": "real grant revocation keeps English model text and owned French live and historical presentation",
    "tests": [
      "test/presentation-dialogs.test.ts"
    ]
  },
  {
    "name": "U5 presentation page lends revocation identity to different content",
    "file": "gui/page/transcript.js",
    "find": "value !== undefined && render(\"en\", value) === message.content ? value : undefined",
    "replace": "value !== undefined ? value : undefined",
    "expect": "real grant revocation keeps English model text and owned French live and historical presentation",
    "tests": [
      "test/presentation-dialogs.test.ts"
    ]
  }
];
