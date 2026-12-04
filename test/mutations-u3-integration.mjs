// The explicit handoff from provider settings to a user-confirmed profile.
export const mutations = [
{
  "name": "U3 integration credential rules exhaust ordinary search budget",
  "file": "extensions/permissions/grep-filter.ts",
  "find": "workOfTheRules: 500_000_000",
  "replace": "workOfTheRules: 300_000_000",
  "expect": "loses no name of a result under the rules people write",
  "tests": [
    "test/grep-tool.test.ts"
  ]
},
  {
    "name": "U3 integration provider save drops profile proposal",
    "file": "gui/page/settings-modal.js",
    "find": "onProviderSaved(offerProviderProfile);",
    "replace": "",
    "expect": "offers the saved provider's selected model as an explicit profile and shows its classifier before saving",
    "tests": [
      "test/gui-provider-panel.test.ts"
    ]
  },
  {
    "name": "U3 integration proposal drops selected model",
    "file": "gui/page/profiles-panel.js",
    "find": "...(typeof selected.model === \"string\" ? { model: selected.model } : {})",
    "replace": "",
    "expect": "offers the saved provider's selected model as an explicit profile and shows its classifier before saving",
    "tests": [
      "test/gui-provider-panel.test.ts"
    ]
  },
  {
    "name": "U3 integration provider save replaces an unsaved profile editor",
    "file": "gui/page/profiles-panel.js",
    "find": "\tif (!editing) drawList();\n}\nexport function profileControls",
    "replace": "\tdrawList();\n}\nexport function profileControls",
    "expect": "keeps an edited profile when a provider finishes saving and retains its separate proposal",
    "tests": [
      "test/gui-provider-panel.test.ts"
    ]
  },
  {
    "name": "U3 integration classifier preview ignores edits",
    "file": "gui/page/profiles-panel.js",
    "find": "inputs.classifier.oninput = drawJudge;",
    "replace": "inputs.classifier.oninput = () => {};",
    "expect": "offers the saved provider's selected model as an explicit profile and shows its classifier before saving",
    "tests": [
      "test/gui-provider-panel.test.ts"
    ]
  },
  {
    "name": "U3 integration save refresh hides a committed profile proposal",
    "file": "gui/page/providers-panel.js",
    "find": "resultMessage(result); await saved?.(selected); await refreshProviders();",
    "replace": "resultMessage(result); await refreshProviders(); await saved?.(selected);",
    "expect": "offers the committed provider even when its optional listing refresh fails",
    "tests": [
      "test/gui-provider-panel.test.ts"
    ]
  },
  {
    "name": "U3 integration login refresh hides a committed profile proposal",
    "file": "gui/page/providers-panel.js",
    "find": "resultMessage(flow); await saved?.(selected); await refreshProviders();",
    "replace": "resultMessage(flow); await refreshProviders(); await saved?.(selected);",
    "expect": "offers the committed provider after login even when the listing refresh fails",
    "tests": [
      "test/gui-provider-panel.test.ts"
    ]
  },
  {
    "name": "U3 integration provider field border loses control contrast",
    "file": "gui/page/style.css",
    "find": ".provider-field input, .provider-field select { width: 100%; padding: 8px; border: 1px solid var(--edge); border-radius: 6px; color: var(--fg); background: var(--bg-card); font: inherit; }",
    "replace": ".provider-field input, .provider-field select { width: 100%; padding: 8px; border: 1px solid var(--line); border-radius: 6px; color: var(--fg); background: var(--bg-card); font: inherit; }",
    "expect": "draws every part of the page — the ledger, the turns, the atelier, the bar, the chips, the question, the queue, the dock — at AA in Clair and in Sombre, at 1440, 900 and 420 pixels, with no element outside the page's table and nothing wider than its column, in fr",
    "tests": [
      "test/e2e/gui-browser.e2e.ts"
    ]
  },
  {
    "name": "U3 integration profile select keeps low-contrast native colors",
    "file": "gui/page/style.css",
    "find": ".profile-editor select { background: var(--bg); color: var(--fg); border: 1px solid var(--edge); }",
    "replace": "",
    "expect": "draws every part of the page — the ledger, the turns, the atelier, the bar, the chips, the question, the queue, the dock — at AA in Clair and in Sombre, at 1440, 900 and 420 pixels, with no element outside the page's table and nothing wider than its column, in fr",
    "tests": [
      "test/e2e/gui-browser.e2e.ts"
    ]
  }
];
