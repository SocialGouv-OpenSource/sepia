export const mutations = [
  {
    "name": "model startup: source default snapshot",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(found.provider, { signal: __sepiaModelDeadline.modelSignal() })\"",
    "replace": "\"modelRuntime.hasConfiguredAuth(found.provider)\"",
    "expect": "source: default model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: source default no-auth",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(found.provider, { signal: __sepiaModelDeadline.modelSignal() })\"",
    "replace": "\"true\"",
    "expect": "source: default model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: source restored snapshot",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(restoredModel.provider, { signal: __sepiaModelDeadline.modelSignal() })\"",
    "replace": "\"modelRuntime.hasConfiguredAuth(restoredModel.provider)\"",
    "expect": "source: restored model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: source restored no-auth",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(restoredModel.provider, { signal: __sepiaModelDeadline.modelSignal() })\"",
    "replace": "\"true\"",
    "expect": "source: restored model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: bundle default snapshot",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(found.provider,{signal:__sepiaModelDeadline.modelSignal()})\"",
    "replace": "\"modelRuntime.hasConfiguredAuth(found.provider)\"",
    "expect": "bundle: default model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: bundle default no-auth",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(found.provider,{signal:__sepiaModelDeadline.modelSignal()})\"",
    "replace": "\"true\"",
    "expect": "bundle: default model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: bundle restored snapshot",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(restoredModel.provider,{signal:__sepiaModelDeadline.modelSignal()})\"",
    "replace": "\"modelRuntime.hasConfiguredAuth(restoredModel.provider)\"",
    "expect": "bundle: restored model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: bundle restored no-auth",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(restoredModel.provider,{signal:__sepiaModelDeadline.modelSignal()})\"",
    "replace": "\"true\"",
    "expect": "bundle: restored model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: source default deadline",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(found.provider, { signal: __sepiaModelDeadline.modelSignal() })\"",
    "replace": "\"await modelRuntime.checkAuth(found.provider, { signal: undefined })\"",
    "expect": "source: default model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: source restored deadline",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(restoredModel.provider, { signal: __sepiaModelDeadline.modelSignal() })\"",
    "replace": "\"await modelRuntime.checkAuth(restoredModel.provider, { signal: undefined })\"",
    "expect": "source: restored model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: bundle default deadline",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(found.provider,{signal:__sepiaModelDeadline.modelSignal()})\"",
    "replace": "\"await modelRuntime.checkAuth(found.provider,{signal:undefined})\"",
    "expect": "bundle: default model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  },
  {
    "name": "model startup: bundle restored deadline",
    "file": "bin/session-patches.json",
    "find": "\"await modelRuntime.checkAuth(restoredModel.provider,{signal:__sepiaModelDeadline.modelSignal()})\"",
    "replace": "\"await modelRuntime.checkAuth(restoredModel.provider,{signal:undefined})\"",
    "expect": "bundle: restored model uses live auth after a superseded startup refresh",
    "tests": [
      "test/model-refresh-runtime.test.ts"
    ]
  }
];
