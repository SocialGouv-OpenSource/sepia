/** Session profile transition guards; tests name behavior, not an implementation detail. */
const core = "extensions/shared/session-profile.ts";
const cases = [
 ["profile rollback trusts a successful setter without checking state", 'if (restored.model !== before.model || restored.thinking !== before.thinking) throw new Error("rollback not applied");', '', "does not trust a rollback setter that reports success without restoring the model"],
 ["profile selection accepts extra fields", 'Object.keys(value).some((key) => key !== "profile" && key !== "overrides")', 'false', "rejects malformed saved state rather than treating it as an effective profile"],
 ["profile override accepts invalid model references", 'if (!isModelReference(val)) return undefined;', 'if (false) return undefined;', "validates stored selections and rejects malformed or extra overrides"],
 ["profile override accepts unknown keys", 'else return undefined;', 'else continue;', "validates stored selections and rejects malformed or extra overrides"],
 ["session profile accepts an invalid revision", '!Number.isSafeInteger(value.revision) || (value.revision as number) < 0', 'false', "rejects malformed saved state rather than treating it as an effective profile"],
 ["session profile ignores the effective model shape", '!(model === null || isModelReference(model))', 'false', "rejects malformed saved state rather than treating it as an effective profile"],
 ["session profile accepts an unknown problem", 'if (value.problem !== null && !["unavailable", "applyFailed", "rollbackFailed", "notSaved"].includes(String(value.problem))) return undefined;', '', "rejects malformed saved state rather than treating it as an effective profile"],
 ["profile classifier falls back to the conversation model", 'namedClassifier(selection) === undefined && global.useSessionModel', 'global.useSessionModel', "disables fallback to the conversation model for a named classifier"],
 ["profile classifier ignores the session override", 'selection.overrides.classifier ?? selection.profile?.classifier', 'selection.profile?.classifier', "selects classifier precedence without keeping fallback providers for a named judge"],
 ["profile classifier ignores the provider default", '(selection.profile ? defaultClassifierOf(selection.profile.provider) : undefined)', 'undefined', "selects classifier precedence without keeping fallback providers for a named judge"],
 ["profile transition forgets to wait for idle", 'if (!this.host.idle() || this.state.pending === null) return;', 'if (this.state.pending === null) return;', "keeps the latest busy choice durable and applies it only when idle"],
 ["profile transition uses an obsolete registry lookup", 'selected !== this.state.pending || !this.host.idle()', '!this.host.idle()', "drops an older registry lookup when a newer explicit choice arrived"],
 ["profile transition fails to recheck idle", 'selected !== this.state.pending || !this.host.idle()', 'selected !== this.state.pending', "rechecks idle and latest choice after awaiting the registry"],
 ["profile transition silently uses another provider", 'available.find((model) => model.startsWith(`${profile.provider}/`))', 'available[0]', "resolves an omitted model only within the selected provider"],
 ["profile transition accepts a model the registry lacks", '(wanted !== null && !available.includes(wanted))', 'false', "does not fall back to another provider when the requested model is unavailable"],
 ["profile transition ignores a refused model setter", '!await this.host.setModel(wanted, signal)', '(await this.host.setModel(wanted, signal), false)', "rejects a refused setter even if it changed the model before refusing"],
 ["profile transition drops a newer pending choice", 'if (this.state.pending === selected) this.state.pending = null;', 'this.state.pending = null;', "retains a newer choice received while the model setter awaited"],
 ["profile transition does not restore the previous model", 'if (transition.target !== this.host.current().model) await switchModel(AbortSignal.timeout(10_000), true);', '', "rolls model and thinking back when the second setter fails"],
 ["profile transition claims readiness after rollback failure", 'this.state.problem = "rollbackFailed"; this.state.ready = false;', 'this.state.problem = "rollbackFailed"; this.state.ready = true;', "reports the real partial state and blocks input when rollback itself fails"],
 ["profile transition claims a save despite persistence failure", 'this.state.problem = "notSaved"; this.state.ready = false;', 'this.state.problem = "notSaved"; this.state.ready = true;', "does not claim persistence when a session entry cannot be saved"],
 ["profile restore loses its effective model", 'const wanted = this.restoring?.model ?? selected.overrides.model', 'const wanted = selected.overrides.model', "restores the saved effective model even when the branch model is different and the profile model was omitted"],
];
export const mutations = cases.map(([name, find, replace, expect]) => ({ name: `u3-session: ${name}`, file: core, find, replace, expect, tests: ["test/session-profile.test.ts"] }));
mutations.push(
 { name: "u3-session: transient statuses evict the session profile", file: "gui/thread-state.ts", find: 'if (profile !== undefined) { this.statuses.delete(PROFILE_STATUS); this.statuses.set(PROFILE_STATUS, profile); }', replace: '', expect: "retains the profile when other extensions cycle through the bounded status slots", tests: ["test/gui-profiles.test.ts"] },
 { name: "u3-session: a long pending profile is cut into invalid JSON", file: "gui/thread-state.ts", find: 'record.statusKey === PROFILE_STATUS ? PROFILE_STATUS_CHARS : record.statusKey === GRANTS_STATUS ? GRANTS_STATUS_CHARS : MAX_STATUS', replace: 'MAX_STATUS', expect: "keeps maximum-size effective and pending profile statuses whole even with JSON escapes", tests: ["test/gui-profiles.test.ts"] },
 { name: "u3-session: an old profile editor overwrites a newer edit", file: "extensions/shared/profiles.ts", find: 'if (expected !== undefined && !sameProfile(current.profiles.find((profile) => profile.id === id), expected)) return "conflict";', replace: '', expect: "refuses an older edit without overwriting a concurrent change", tests: ["test/profiles.test.ts"] },
 { name: "u3-session: an old profile remover discards a newer edit", file: "gui/profiles.ts", find: 'if (!sameProfile(current.profiles.find((profile) => profile.id === expected.id), expected)) return "conflict";', replace: '', expect: "requires the editor's exact snapshot for updates, deletion and default changes", tests: ["test/gui-profiles.test.ts"] },
 { name: "u3-session: an old default choice overwrites a newer one", file: "gui/profiles.ts", find: 'if (current.defaultId !== data.expectedDefault) return "conflict";', replace: '', expect: "requires the editor's exact snapshot for updates, deletion and default changes", tests: ["test/gui-profiles.test.ts"] },
 { name: "u3-session: a delayed profile response replaces a newer stream", file: "gui/page/profiles-panel.js", find: 'if (state && value.revision < state.revision) return;', replace: '', expect: "keeps the newer streamed profile when an older HTTP response arrives last", tests: ["test/gui-profile-page.test.ts"] },
 { name: "u3-session: the first send drops its chosen profile", file: "gui/page/threads.js", find: '{ ...choice, ...profile, language: language() }', replace: '{ ...choice, language: language() }', expect: "passes the profile chosen on a draft to the real new-thread request", tests: ["test/gui-profile-page.test.ts"] },
 { name: "u3-session-review: returning to a draft resets its profile", file: "gui/page/draft-profile.js", find: 'activeDraft = draft;', replace: 'activeDraft = draft; if (draft) delete draft.profileId;', expect: "keeps the profile on the same retained draft across navigation, settings refresh and profile removal", tests: ["test/gui-profile-page.test.ts"] },
 { name: "u3-session-review: a resumed draft inherits the last active profile", file: "gui/page/draft-profile.js", find: 'activeDraft = draft;', replace: 'if (draft && activeDraft) draft.profileId = activeDraft.profileId; activeDraft = draft;', expect: "keeps independent profiles on several pending and resumed first-send drafts", tests: ["test/gui-profile-page.test.ts"] },
 { name: "u3-session-review: selection never reaches its draft", file: "gui/page/draft-profile.js", find: '\tactiveDraft.profileId = id;\n', replace: '', expect: "passes the profile chosen on a draft to the real new-thread request", tests: ["test/gui-profile-page.test.ts"] },
 { name: "u3-session-review: choosing a profile lets an older notification preempt it", file: "gui/page/app.js", find: 'onProfileChosen(() => writing());', replace: '', expect: "lets an explicit draft profile supersede an older notification while a later notification still works", tests: ["test/gui-profile-page.test.ts"] },
 { name: "u3-session-review: an unavailable profile is presented as the default", file: "gui/page/profiles-panel.js", find: 't(missing ? "profiles.missing" : "profiles.defaultSettings")', replace: 't("profiles.defaultSettings")', expect: "keeps the profile on the same retained draft across navigation, settings refresh and profile removal", tests: ["test/gui-profile-page.test.ts"] },
 { name: "u3-session-review: an old picker changes a later draft", file: "gui/page/profiles-panel.js", find: '\t\t\tif (epoch !== generation) return;\n', replace: '', expect: "ignores a profile picker callback after its draft stopped being the screen", tests: ["test/gui-profile-page.test.ts"] },
 { name: "u3-session: unready profiles consume the next prompt", file: "gui/server.ts", find: 'if (object(command) && command.type === "prompt" && thread.state.profile()?.ready === false) throw new GuiError(409, "profiles.unavailable");', replace: '', expect: "refuses a prompt before writing when a partial profile change left the session unready", tests: ["test/gui-profiles.test.ts"] },
);

mutations.push(
 { name: "profile integration: the paging hint and a new session marker suffice without a project", file: "extensions/shared/session-profile-extension.ts", find: ' && guiProject()', replace: '', expect: "keeps the default profile in RPC children that inherit paging without a complete new GUI session", tests: ["test/e2e/session-profiles.e2e.ts"] },
 { name: "profile integration: all inherited GUI projects delay selection", file: "extensions/shared/session-profile-extension.ts", find: 'newGuiSession && ', replace: '', expect: "keeps the default profile in RPC children that inherit paging without a complete new GUI session", tests: ["test/e2e/session-profiles.e2e.ts"] },
 { name: "profile availability trusts a stale compatibility snapshot", file: "extensions/shared/session-profile-extension.ts", find: 'ctx.modelRegistry.getAvailableOfType("chat", provider, { signal })', replace: 'ctx.modelRegistry.getAvailable()', expect: "applies an authenticated profile while the compatibility availability snapshot is stale", tests: ["test/e2e/session-profiles.e2e.ts"] },
 { name: "profile availability has no cancellation deadline", file: "extensions/shared/session-profile.ts", find: 'const signal = AbortSignal.timeout(10_000);', replace: 'const signal = new AbortController().signal;', expect: "bounds a stalled profile authentication and keeps the previous model without consuming a prompt", tests: ["test/e2e/session-profiles.e2e.ts"] },
);

mutations.push(...[
  {
    "name": "profile hardening: stale rollback baseline",
    "file": "extensions/shared/session-profile.ts",
    "find": "\t\tconst selected = this.state.pending;\n\t\tconst signal = AbortSignal.timeout(10_000);\n\t\tconst profile = selected.profile;\n\t\tconst providerOf = (effective: Effective): string | undefined => {\n\t\t\tconst reference = this.restoring?.model ?? selected.overrides.model;\n\t\t\treturn reference?.slice(0, reference.indexOf(\"/\")) ?? profile?.provider ?? effective.model?.slice(0, effective.model.indexOf(\"/\"));\n\t\t};\n\t\tlet before: Effective;\n\t\tlet available: string[];\n\t\tfor (;;) {\n\t\t\tconst provider = providerOf(this.host.current());\n\t\t\ttry {\n\t\t\t\tsignal.throwIfAborted();\n\t\t\t\tavailable = provider ? await this.host.available(provider, signal) : [];\n\t\t\t} catch { available = []; }\n\t\t\t// Native controls can change the implicit target during authentication.\n\t\t\tif (selected !== this.state.pending || !this.host.idle()) return;\n\t\t\tbefore = this.host.current();",
    "replace": "\t\tconst selected = this.state.pending;\n\t\tconst staleBefore = this.host.current();\n\t\tconst signal = AbortSignal.timeout(10_000);\n\t\tconst profile = selected.profile;\n\t\tconst providerOf = (effective: Effective): string | undefined => {\n\t\t\tconst reference = this.restoring?.model ?? selected.overrides.model;\n\t\t\treturn reference?.slice(0, reference.indexOf(\"/\")) ?? profile?.provider ?? effective.model?.slice(0, effective.model.indexOf(\"/\"));\n\t\t};\n\t\tlet before: Effective;\n\t\tlet available: string[];\n\t\tfor (;;) {\n\t\t\tconst provider = providerOf(this.host.current());\n\t\t\ttry {\n\t\t\t\tsignal.throwIfAborted();\n\t\t\t\tavailable = provider ? await this.host.available(provider, signal) : [];\n\t\t\t} catch { available = []; }\n\t\t\t// Native controls can change the implicit target during authentication.\n\t\t\tif (selected !== this.state.pending || !this.host.idle()) return;\n\t\t\tbefore = staleBefore;",
    "expect": "rolls a failed profile back to the native settings present after availability",
    "tests": [
      "test/session-profile.test.ts"
    ]
  },
  {
    "name": "profile hardening: native overrides disappear from the pending choice",
    "file": "extensions/shared/session-profile.ts",
    "find": "if (this.state.pending) this.state.pending.overrides = { ...this.state.pending.overrides, ...overrides };",
    "replace": "",
    "expect": "preserves native model and thinking changes made while profile availability waits",
    "tests": [
      "test/session-profile.test.ts"
    ]
  },
  {
    "name": "profile hardening: native thinking discards model restoration",
    "file": "extensions/shared/session-profile.ts",
    "find": "if (this.restoring) {\n\t\t\tif (overrides.model !== undefined) this.restoring.model = overrides.model;\n\t\t\tif (overrides.thinking !== undefined) this.restoring.thinking = overrides.thinking;\n\t\t}",
    "replace": "this.restoring = undefined;",
    "expect": "keeps the saved model when a native thinking change arrives during restoration",
    "tests": [
      "test/session-profile.test.ts"
    ]
  },
  {
    "name": "profile hardening: authenticates unrelated providers",
    "file": "extensions/shared/session-profile-extension.ts",
    "find": "getAvailableOfType(\"chat\", provider, { signal })",
    "replace": "getAvailableOfType(\"chat\", undefined, { signal })",
    "expect": "profile runtime ignores rejected authentication of an unrelated provider",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "profile hardening: drops the deadline before the setter",
    "file": "extensions/shared/session-profile-extension.ts",
    "find": "withModelDeadline(signal, () => pi.setModel(model))",
    "replace": "pi.setModel(model)",
    "expect": "profile runtime carries the application deadline through the real setter",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "profile hardening: drops the deadline inside the native setter",
    "file": "extensions/shared/model-deadline.ts",
    "find": "const signal = outer ? AbortSignal.any([outer, limit]) : limit;",
    "replace": "const signal = limit;",
    "expect": "profile runtime carries the application deadline through the real setter",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "profile hardening: trusts cached auth instead of the scoped live check",
    "file": "bin/session-patches.json",
    "find": "\"            setModel: async (model) => {\\n                if (!__sepiaModelDeadline.hasModelDeadline() && !this._modelRuntime.hasConfiguredAuth(model.provider))\\n                    return false;\"",
    "replace": "\"            setModel: async (model) => {\\n                if (!this._modelRuntime.hasConfiguredAuth(model.provider))\\n                    return false;\"",
    "expect": "profile runtime publishes targeted authentication before pi's real extension setter",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "profile hardening: omits the second authentication deadline",
    "file": "bin/session-patches.json",
    "find": "\"    async setModel(model, options = {}) {\\n        const __sepiaModelSignal = __sepiaModelDeadline.modelSignal();\\n        if (!(await this._modelRuntime.checkAuth(model.provider, { signal: __sepiaModelSignal }))) {\\n            throw new Error(`No API key for ${model.provider}/${model.id}`);\\n        }\\n        __sepiaModelSignal.throwIfAborted();\\n        const previousModel = this.model;\"",
    "replace": "\"    async setModel(model, options = {}) {\\n        const __sepiaModelSignal = __sepiaModelDeadline.modelSignal();\\n        if (!(await this._modelRuntime.checkAuth(model.provider))) {\\n            throw new Error(`No API key for ${model.provider}/${model.id}`);\\n        }\\n        __sepiaModelSignal.throwIfAborted();\\n        const previousModel = this.model;\"",
    "expect": "profile runtime bounds the setter's second auth check without a late model change",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "profile hardening: accepts auth after cancellation",
    "file": "bin/session-patches.json",
    "find": "\"    async setModel(model, options = {}) {\\n        const __sepiaModelSignal = __sepiaModelDeadline.modelSignal();\\n        if (!(await this._modelRuntime.checkAuth(model.provider, { signal: __sepiaModelSignal }))) {\\n            throw new Error(`No API key for ${model.provider}/${model.id}`);\\n        }\\n        __sepiaModelSignal.throwIfAborted();\\n        const previousModel = this.model;\"",
    "replace": "\"    async setModel(model, options = {}) {\\n        const __sepiaModelSignal = __sepiaModelDeadline.modelSignal();\\n        if (!(await this._modelRuntime.checkAuth(model.provider, { signal: __sepiaModelSignal }))) {\\n            throw new Error(`No API key for ${model.provider}/${model.id}`);\\n        }\\n        const previousModel = this.model;\"",
    "expect": "profile runtime rechecks cancellation after auth succeeds and before mutating the model",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  }
]);

mutations.push(...[
  {
    "name": "profile hardening: shares no context across loaders",
    "file": "extensions/shared/model-deadline.ts",
    "find": "globals[key] ??= new AsyncLocalStorage<AbortSignal>()",
    "replace": "new AsyncLocalStorage<AbortSignal>()",
    "expect": "profile runtime rechecks cancellation after auth succeeds and before mutating the model",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "profile hardening: bypasses the cache outside profile scopes",
    "file": "extensions/shared/model-deadline.ts",
    "find": "return deadlines.getStore() !== undefined;",
    "replace": "return true;",
    "expect": "profile runtime publishes targeted authentication before pi's real extension setter",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "profile hardening: starts a cancelled scoped operation",
    "file": "extensions/shared/model-deadline.ts",
    "find": "signal.throwIfAborted();\n\treturn deadlines.run(signal, operation);",
    "replace": "return deadlines.run(signal, operation);",
    "expect": "model deadline refuses an already cancelled operation before starting it",
    "tests": [
      "test/model-deadline.test.ts"
    ]
  },
  {
    "name": "profile hardening: drops scoped context",
    "file": "extensions/shared/model-deadline.ts",
    "find": "return deadlines.run(signal, operation);",
    "replace": "return operation();",
    "expect": "model deadline isolates concurrent operations and restores the caller's context",
    "tests": [
      "test/model-deadline.test.ts"
    ]
  },
  {
    "name": "profile hardening: treats a profile scope as auth",
    "file": "bin/session-patches.json",
    "find": "\"    async setModel(model, options = {}) {\\n        const __sepiaModelSignal = __sepiaModelDeadline.modelSignal();\\n        if (!(await this._modelRuntime.checkAuth(model.provider, { signal: __sepiaModelSignal }))) {\\n            throw new Error(`No API key for ${model.provider}/${model.id}`);\\n        }\\n        __sepiaModelSignal.throwIfAborted();\\n        const previousModel = this.model;\"",
    "replace": "\"    async setModel(model, options = {}) {\\n        const __sepiaModelSignal = __sepiaModelDeadline.modelSignal();\\n        __sepiaModelSignal.throwIfAborted();\\n        const previousModel = this.model;\"",
    "expect": "profile runtime never treats its scoped cache bypass as authentication",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  }
]);

mutations.push(...[
  {
    "name": "profile hardening: bundle trusts stale cache",
    "file": "bin/session-patches.json",
    "find": "\"setModel:async model=>(__sepiaModelDeadline.hasModelDeadline()||this._modelRuntime.hasConfiguredAuth(model.provider))?(await this.setModel(model),!0):!1\"",
    "replace": "\"setModel:async model=>(this._modelRuntime.hasConfiguredAuth(model.provider))?(await this.setModel(model),!0):!1\"",
    "expect": "applies a profile through the bundled setter while its real auth snapshot is held stale",
    "tests": [
      "test/e2e/session-profiles.e2e.ts"
    ]
  },
  {
    "name": "profile hardening: bundle ignores scoped auth deadline",
    "file": "bin/session-patches.json",
    "find": "\"async setModel(model,options={}){let __sepiaModelSignal=__sepiaModelDeadline.modelSignal();if(!await this._modelRuntime.checkAuth(model.provider,{signal:__sepiaModelSignal}))throw new Error(`No API key for ${model.provider}/${model.id}`);__sepiaModelSignal.throwIfAborted();let previousModel=this.model\"",
    "replace": "\"async setModel(model,options={}){let __sepiaModelSignal=__sepiaModelDeadline.modelSignal();if(!await this._modelRuntime.checkAuth(model.provider))throw new Error(`No API key for ${model.provider}/${model.id}`);__sepiaModelSignal.throwIfAborted();let previousModel=this.model\"",
    "expect": "carries the profile deadline across the extension loader into pi's bundled setter",
    "tests": [
      "test/e2e/session-profiles.e2e.ts"
    ]
  },
  {
    "name": "profile hardening: bundle accepts auth after cancellation",
    "file": "bin/session-patches.json",
    "find": "\"async setModel(model,options={}){let __sepiaModelSignal=__sepiaModelDeadline.modelSignal();if(!await this._modelRuntime.checkAuth(model.provider,{signal:__sepiaModelSignal}))throw new Error(`No API key for ${model.provider}/${model.id}`);__sepiaModelSignal.throwIfAborted();let previousModel=this.model\"",
    "replace": "\"async setModel(model,options={}){let __sepiaModelSignal=__sepiaModelDeadline.modelSignal();if(!await this._modelRuntime.checkAuth(model.provider,{signal:__sepiaModelSignal}))throw new Error(`No API key for ${model.provider}/${model.id}`);let previousModel=this.model\"",
    "expect": "the bundled setter refuses cancellation after successful authentication",
    "tests": [
      "test/e2e/session-profiles.e2e.ts"
    ]
  },
  {
    "name": "profile hardening: bundle treats scoped cache bypass as auth",
    "file": "bin/session-patches.json",
    "find": "\"async setModel(model,options={}){let __sepiaModelSignal=__sepiaModelDeadline.modelSignal();if(!await this._modelRuntime.checkAuth(model.provider,{signal:__sepiaModelSignal}))throw new Error(`No API key for ${model.provider}/${model.id}`);__sepiaModelSignal.throwIfAborted();let previousModel=this.model\"",
    "replace": "\"async setModel(model,options={}){let __sepiaModelSignal=__sepiaModelDeadline.modelSignal();__sepiaModelSignal.throwIfAborted();let previousModel=this.model\"",
    "expect": "the bundled setter still requires live authentication after discovery succeeds",
    "tests": [
      "test/e2e/session-profiles.e2e.ts"
    ]
  }
]);

mutations.push({name: "profile hardening: native model auth has no independent cap", file: "extensions/shared/model-deadline.ts", find: "const limit = AbortSignal.timeout(10_000);", replace: "const limit = new AbortController().signal;", expect: "profile runtime bounds a native model choice without a profile context", tests: ["test/profile-runtime.test.ts"]});
