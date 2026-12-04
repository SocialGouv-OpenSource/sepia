// Integration boundaries between grants, settings and public agent rows.
export const mutations = [
  {
    "name": "U5 integration profile omitted from snapshots",
    "file": "gui/page/bounds.js",
    "find": "\t\t\t...(typeof run?.profile === \"string\" ? { profile: agentText(run.profile, AGENT_NAME) } : {}),\n",
    "replace": "",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration profile unbounded in snapshots",
    "file": "gui/page/bounds.js",
    "find": "agentText(run.profile, AGENT_NAME)",
    "replace": "run.profile",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration model omitted from snapshots",
    "file": "gui/page/bounds.js",
    "find": "\t\t\t...(typeof run?.model === \"string\" ? { model: agentText(run.model, AGENT_NAME) } : {}),\n",
    "replace": "",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration model unbounded in snapshots",
    "file": "gui/page/bounds.js",
    "find": "agentText(run.model, AGENT_NAME)",
    "replace": "run.model",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration cards.js omits profile",
    "file": "gui/page/cards.js",
    "find": "\t\tif (row.profile) line.append(make(\"p\", { class: \"note literal\" }, t(\"cards.agentProfile\", { name: row.profile })));\n",
    "replace": "",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration cards.js omits model",
    "file": "gui/page/cards.js",
    "find": "\t\tif (row.model) line.append(make(\"p\", { class: \"note literal\" }, t(\"cards.agentModel\", { model: row.model })));\n",
    "replace": "",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration atelier.js omits profile",
    "file": "gui/page/atelier.js",
    "find": "\tif (agent.profile) row.append(make(\"p\", { class: \"sub literal\" }, t(\"cards.agentProfile\", { name: agent.profile })));\n",
    "replace": "",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration atelier.js omits model",
    "file": "gui/page/atelier.js",
    "find": "\tif (agent.model) row.append(make(\"p\", { class: \"sub literal\" }, t(\"cards.agentModel\", { model: agent.model })));\n",
    "replace": "",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration model-only changes keep old background labels",
    "file": "gui/page/atelier.js",
    "find": "[agent.name, agent.agent, agent.profile, agent.model, agent.status",
    "replace": "[agent.name, agent.agent, agent.status",
    "expect": "keeps bounded public profile and model names through agent snapshots and draws both surfaces",
    "tests": [
      "test/gui-agent-profiles.test.ts"
    ]
  },
  {
    "name": "U5 integration grants panel not mounted",
    "file": "gui/page/settings-modal.js",
    "find": "$(\"provider-grants\").append(grantElement);",
    "replace": "",
    "expect": "mounts the selected session's grants in settings and routes its status away from the raw transcript",
    "tests": [
      "test/gui-grants.test.ts"
    ]
  },
  {
    "name": "U5 integration opening settings omits grants refresh",
    "file": "gui/page/settings-modal.js",
    "find": "\tif (name === \"providers\") void refreshGrants();\n",
    "replace": "",
    "expect": "mounts the selected session's grants in settings and routes its status away from the raw transcript",
    "tests": [
      "test/gui-grants.test.ts"
    ]
  },
  {
    "name": "U5 integration grant controls skipped by keyboard",
    "file": "gui/page/settings-modal.js",
    "find": ", ...grantControls()",
    "replace": "",
    "expect": "mounts the selected session's grants in settings and routes its status away from the raw transcript",
    "tests": [
      "test/gui-grants.test.ts"
    ]
  },
  {
    "name": "U5 integration grants session not selected",
    "file": "gui/page/settings.js",
    "find": "\tgrantsThread(id);\n",
    "replace": "",
    "expect": "mounts the selected session's grants in settings and routes its status away from the raw transcript",
    "tests": [
      "test/gui-grants.test.ts"
    ]
  },
  {
    "name": "U5 integration grant status not drawn",
    "file": "gui/page/transcript.js",
    "find": "\tgrantsStatus(statuses.get(\"setStatus:sepia-grants\"));\n",
    "replace": "",
    "expect": "mounts the selected session's grants in settings and routes its status away from the raw transcript",
    "tests": [
      "test/gui-grants.test.ts"
    ]
  },
  {
    "name": "U5 integration grant status leaks into raw transcript",
    "file": "gui/page/transcript.js",
    "find": " && id !== \"setStatus:sepia-grants\"",
    "replace": "",
    "expect": "mounts the selected session's grants in settings and routes its status away from the raw transcript",
    "tests": [
      "test/gui-grants.test.ts"
    ]
  }
];

mutations.push({"name": "U5 integration detached checkbox changes another session", "file": "gui/page/grants-panel.js", "find": "\t\t\tif (!controls.includes(checkbox) || busy) return;\n", "replace": "", "expect": "does not let a detached grant checkbox change a newer snapshot or another session", "tests": ["test/gui-grants.test.ts"]});

mutations.push({"name": "U5 integration provider-only consent names the captured model", "file": "gui/page/grants-panel.js", "find": "row.model === \"*\" ? t(\"grants.ui.providerModels\") : row.model", "replace": "row.model", "expect": "says when a provider-only profile permits its provider's models instead of naming a captured model", "tests": ["test/gui-grants.test.ts"]});
