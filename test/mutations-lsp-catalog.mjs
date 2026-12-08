export const mutations = [
  {
    "name": "LSP7 native identity includes content",
    "file": "carrier/sandbox/baseline_linux.go",
    "find": "hash.Write(encoded)",
    "replace": "hash.Write(nil)",
    "expect": "TestBaselineIdentityIncludesNamespaceContentAndModes",
    "runner": "go"
  },
  {
    "name": "LSP7 native event invalidates forever",
    "file": "carrier/sandbox/baseline_linux.go",
    "find": "if b.watch.dirty || b.watch.fd < 0 {",
    "replace": "if b.watch.fd < 0 {",
    "expect": "TestBaselineEventSurvivesMatchingMetadataAndRepeatedChecks",
    "runner": "go"
  },
  {
    "name": "LSP7 native content attestation",
    "file": "carrier/sandbox/baseline_linux.go",
    "find": "hex.EncodeToString(hash.Sum(nil)) != hex.EncodeToString(entry.Digest[:])",
    "replace": "false",
    "expect": "TestBaselineContentRefusesSharedMappingWithMatchingMetadata",
    "runner": "go"
  },
  {
    "name": "LSP7 native known path metadata",
    "file": "carrier/sandbox/baseline_linux.go",
    "find": "if before != after {",
    "replace": "if true || before != after {",
    "expect": "TestBaselineRejectsRestoredMtimeAndClosedView",
    "runner": "go"
  },
  {
    "name": "LSP7 native watch budget",
    "file": "carrier/sandbox/baseline_linux.go",
    "find": "if directories > 8192 {",
    "replace": "if directories > 819200 {",
    "expect": "TestBaselineDirectoryWatchBudgetOnlyDisablesAcceleration",
    "runner": "go"
  },
  {
    "name": "LSP7 native serialized budget",
    "file": "carrier/sandbox/baseline_linux.go",
    "find": "if size > baselineBytes {",
    "replace": "if size > baselineBytes*100 {",
    "expect": "TestBaselineSerializedBudgetOnlyDisablesAcceleration",
    "runner": "go"
  },
  {
    "name": "LSP7 native unsupported names",
    "file": "carrier/sandbox/baseline_linux.go",
    "find": "if !utf8.ValidString(name) || len(name) > 4096 || strings.ContainsAny(name, \"\\x00\\\\\") {",
    "replace": "if false && (!utf8.ValidString(name) || len(name) > 4096 || strings.ContainsAny(name, \"\\x00\\\\\")) {",
    "expect": "TestBaselineUnsupportedNamesPreserveCapturedFiles",
    "runner": "go"
  },
  {
    "name": "LSP7 native export disables original",
    "file": "carrier/sandbox/baseline_transfer_linux.go",
    "find": "b.watch.fd = -1\n\tb.watch.dirty = true",
    "replace": "b.watch.fd = fd\n\tb.watch.dirty = false",
    "expect": "TestBaselineTransferKeepsOneOwnerAndOriginalRevisions",
    "runner": "go"
  },
  {
    "name": "LSP7 native proof version",
    "file": "carrier/sandbox/baseline_transfer_linux.go",
    "find": "proof.Version != 2",
    "replace": "false",
    "expect": "TestBaselineTransferRejectsMalformedPrivateProof",
    "runner": "go"
  },
  {
    "name": "LSP7 native proof identity",
    "file": "carrier/sandbox/baseline_transfer_linux.go",
    "find": "if proof.Identity != hex.EncodeToString(hash.Sum(nil)) {",
    "replace": "if false && proof.Identity != hex.EncodeToString(hash.Sum(nil)) {",
    "expect": "TestBaselineTransferRejectsMalformedPrivateProof",
    "runner": "go"
  },
  {
    "name": "LSP7 native proof queued changes",
    "file": "carrier/sandbox/baseline_transfer_linux.go",
    "find": "if err := b.Verify(); err != nil {\n\t\treturn nil, err\n\t}",
    "replace": "if err := error(nil); err != nil {\n\t\treturn nil, err\n\t}",
    "expect": "TestBaselineTransferRefusesQueuedChangesWithoutReminting",
    "runner": "go"
  },
  {
    "name": "LSP7 native endpoint kernel owner",
    "file": "carrier/sessiond/catalog_linux_amd64.go",
    "find": "if !catalogPeer(connection, owner) {",
    "replace": "if false && !catalogPeer(connection, owner) {",
    "expect": "TestCatalogEndpointRequiresKernelOwner",
    "runner": "go"
  },
  {
    "name": "LSP7 native endpoint exit revocation",
    "file": "carrier/sessiond/catalog_linux_amd64.go",
    "find": "w.catalogStopped.Store(true)",
    "replace": "w.catalogStopped.Store(false)",
    "expect": "TestWorkerExitRevokesCatalogExactlyOnce",
    "runner": "go"
  },
  {
    "name": "LSP7 classic refresh rebuilds imported entries",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "const old=this.#attest?undefined:this.#records.get(file);",
    "replace": "const old=this.#records.get(file);",
    "expect": "classic refresh rebuilds imported entries",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 restored generation retains attestation",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "this.#policy=policy;this.#attest=attest;",
    "replace": "this.#policy=policy;this.#attest=undefined;",
    "expect": "restored catalogue checks the current request signal",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 checkpoint canonical root",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "return {version:1,root:'/project',policy:this.#policy",
    "replace": "return {version:1,root:this.#source.root,policy:this.#policy",
    "expect": "catalogue canonical checkpoints omit private host paths",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 checkpoint version",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "saved.version!==1",
    "replace": "false",
    "expect": "host catalog refuses incomplete checkpoints",
    "tests": [
      "test/semantic-catalog.test.ts"
    ]
  },
  {
    "name": "LSP7 checkpoint final generation",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "if(generation!==this.#generation||policy!==this.#policyVersion())throw fail();",
    "replace": "if(policy!==this.#policyVersion())throw fail();",
    "expect": "host catalog cancellation invalidation",
    "tests": [
      "test/semantic-catalog.test.ts"
    ]
  },
  {
    "name": "LSP7 host namespace binding",
    "file": "supervisor/semantic-catalog.ts",
    "find": "['sepia-catalog-v1',binding.namespace,binding.workspace,binding.view]",
    "replace": "['sepia-catalog-v1',binding.namespace,binding.workspace]",
    "expect": "host catalog binding partitions",
    "tests": [
      "test/semantic-catalog.test.ts"
    ]
  },
  {
    "name": "LSP7 host repairs same binding",
    "file": "supervisor/semantic-catalog.ts",
    "find": "()=>true,true",
    "replace": "()=>true,false",
    "expect": "host catalog resave repairs",
    "tests": [
      "test/semantic-catalog.test.ts"
    ]
  },
  {
    "name": "LSP7 worker failed attempt preserves catalog",
    "file": "extensions/lsp/catalog-resume.ts",
    "find": "this.#state=undefined;throw error;",
    "replace": "this.#state=undefined;this.catalog.invalidate();throw error;",
    "expect": "failed catalogue refresh preserves",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 worker hides private inventory count",
    "file": "extensions/lsp/catalog-resume.ts",
    "find": "files:state.files,phase:",
    "replace": "files:state.files,discovered:state.entries.length,phase:",
    "expect": "private manifest progress does not disclose",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 host closed protocol",
    "file": "supervisor/catalog-service.ts",
    "find": "if(!object(v)||Object.keys(v).some(k=>!['kind','action','cursor','offset','mask','policy'].includes(k))||",
    "replace": "if(!object(v)||",
    "expect": "catalogue protocol rejects caller checkpoints",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 host cursor owner",
    "file": "supervisor/catalog-service.ts",
    "find": "if(!state||state.owner!==owner)throw fail();",
    "replace": "if(!state)throw fail();",
    "expect": "catalogue protocol rejects caller checkpoints",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 host current native view",
    "file": "supervisor/catalog-service.ts",
    "find": "if(reply?.available!==true||reply.identity!==state.manifest.identity)throw fail();",
    "replace": "if(false)throw fail();",
    "expect": "restored catalogue checks the current request signal",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 host mask canonical length",
    "file": "supervisor/catalog-service.ts",
    "find": "mask.length!==Math.ceil(state.manifest.entries.length/8)",
    "replace": "false",
    "expect": "catalogue protocol rejects caller checkpoints",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 host native token admission",
    "file": "supervisor/catalog-service.ts",
    "find": "if(!hex(token))throw fail();",
    "replace": "if(false)throw fail();",
    "expect": "native catalogue client supports",
    "tests": [
      "test/catalog-service.test.ts"
    ]
  },
  {
    "name": "LSP7 payload carries catalog module",
    "file": "scripts/payload.mjs",
    "find": "\"supervisor/catalog-service.ts\", \"supervisor/semantic-catalog.ts\", ",
    "replace": "",
    "expect": "strict public runtime carries",
    "tests": [
      "test/payload.test.ts"
    ]
  }
];
