/** Real revoked background results retain English model text and truthful local presentation. */
export const mutations = [
  {
    "name": "U5 final revoked result suffix follows process locale",
    "file": "extensions/subagents/index.ts",
    "find": "tr(\"grants.finishedRevoked\", {}, { SEPIA_LANGUAGE: \"en\" })",
    "replace": "tr(\"grants.finishedRevoked\")",
    "expect": "revokes new starts while allowing the active provider turn to finish in fr",
    "tests": [
      "test/e2e/profile-grants.e2e.ts"
    ]
  },
  {
    "name": "U5 final revoked result promises continued availability in presentation",
    "file": "extensions/subagents/index.ts",
    "find": "p(agent.grantRevoked ? \"dialog.agentResultRevoked\" : \"dialog.agentResult\",",
    "replace": "p(\"dialog.agentResult\",",
    "expect": "revokes new starts while allowing the active provider turn to finish in fr",
    "tests": [
      "test/e2e/profile-grants.e2e.ts"
    ]
  },
  {
    "name": "U5 final ended recipient loses its lifecycle diagnostic",
    "file": "extensions/subagents/index.ts",
    "find": "if (member.status !== \"running\" && member.status !== \"idle\") throw new Error(`Agent \"${member.name}\" has ended (${member.status}) and cannot receive messages`);",
    "replace": "",
    "expect": "reports an ended direct recipient before reading its expired lease",
    "tests": [
      "test/agent-grant-mailbox.test.ts"
    ]
  },
  {
    "name": "U5 final denied mailbox error follows process locale",
    "file": "extensions/subagents/index.ts",
    "find": "tr(\"grants.unavailable\", {}, { SEPIA_LANGUAGE: \"en\" })",
    "replace": "tr(\"grants.unavailable\")",
    "expect": "keeps denied mailbox authorization in English in a French process",
    "tests": [
      "test/agent-grant-mailbox.test.ts"
    ]
  },
  {
    "name": "U5 final changed mailbox error follows process locale",
    "file": "extensions/subagents/index.ts",
    "find": "tr(\"grants.recipientsChanged\", {}, { SEPIA_LANGUAGE: \"en\" })",
    "replace": "tr(\"grants.recipientsChanged\")",
    "expect": "keeps changed recipient failures in English in a French process",
    "tests": [
      "test/agent-grant-mailbox.test.ts"
    ]
  },
  {
    "name": "U5 final revoked report loses structured body in workshop",
    "file": "gui/page/transcript.js",
    "find": "(frame.key === \"dialog.agentResult\" || frame.key === \"dialog.agentResultRevoked\")",
    "replace": "frame.key === \"dialog.agentResult\"",
    "expect": "revokes new starts while allowing the active provider turn to finish in fr",
    "tests": [
      "test/e2e/profile-grants.e2e.ts"
    ]
  }
];
