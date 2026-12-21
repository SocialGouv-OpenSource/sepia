export const mutations = [
  {
    "name": "S1 provision bounds l.Slots > 0",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "l.Slots > 0",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds l.Slots <= 1024",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "l.Slots <= 1024",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds l.Bytes <= 1<<40",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "l.Bytes <= 1<<40",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds l.Entries <= 4_000_000",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "l.Entries <= 4_000_000",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds t.Bytes <= 1<<30",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "t.Bytes <= 1<<30",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds t.FileBytes > 0",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "t.FileBytes > 0",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds t.FileBytes <= 256<<20",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "t.FileBytes <= 256<<20",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds t.FileBytes <= t.Bytes",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "t.FileBytes <= t.Bytes",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds t.Files > 0",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "t.Files > 0",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds t.Files <= 1024",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "t.Files <= 1024",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds w.Bytes > 0",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "w.Bytes > 0",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds w.Bytes <= 1<<30",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "w.Bytes <= 1<<30",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds w.Entries > 0",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "w.Entries > 0",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds w.Entries <= 65536",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "w.Entries <= 65536",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds w.Depth > 0",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "w.Depth > 0",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds w.Depth <= 64",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "w.Depth <= 64",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds l.peakBytes() <= l.Bytes",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "l.peakBytes() <= l.Bytes",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounds l.peakEntries() <= l.Entries",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "l.peakEntries() <= l.Entries",
    "replace": "true",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision rejects exhausted slots",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "count > v.limits.Slots",
    "replace": "false",
    "expect": "TestProvisionReservationsSurviveCloseAndReopen",
    "runner": "go"
  },
  {
    "name": "S1 provision rejects exhausted bytes",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "count > v.limits.Slots || int64(charged)*v.limits.peakBytes() > v.limits.Bytes",
    "replace": "count > v.limits.Slots || false",
    "expect": "TestProvisionReservationsSurviveCloseAndReopen",
    "runner": "go"
  },
  {
    "name": "S1 provision rejects exhausted entries",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "if count > v.limits.Slots || int64(charged)*v.limits.peakBytes() > v.limits.Bytes || charged*v.limits.peakEntries() > v.limits.Entries {",
    "replace": "if count > v.limits.Slots || int64(charged)*v.limits.peakBytes() > v.limits.Bytes {",
    "expect": "TestProvisionReservationsSurviveCloseAndReopen",
    "runner": "go"
  },
  {
    "name": "S1 provision reopened bytes",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "if int64(charged)*v.limits.peakBytes() > v.limits.Bytes ||",
    "replace": "if false ||",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision reopened entries",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "if int64(charged)*v.limits.peakBytes() > v.limits.Bytes || charged*v.limits.peakEntries() > v.limits.Entries {",
    "replace": "if int64(charged)*v.limits.peakBytes() > v.limits.Bytes {",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision refuses policy changes",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "!bytes.Equal(actual, expected)",
    "replace": "(!bytes.Equal(actual, expected)) && false",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision refuses orphan reservation",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "!initialize || len(names) != 1 || names[0] != \"owner.lock\"",
    "replace": "false",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision retains root identity",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "!os.SameFile(named, held)",
    "replace": "(!os.SameFile(named, held)) && false",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision refuses unknown roots",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "name != \"owner.lock\" && name != \"policy.json\" && name != \"slots\"",
    "replace": "name == \"\" && false",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision refuses unknown slots",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "!validID(name) || !private(info, true)",
    "replace": "!private(info, true)",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision refuses shared slots",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "!private(info, true)",
    "replace": "(!private(info, true)) && false",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision private policy",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "!private(info, false)",
    "replace": "false",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision refuses invalid id",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "if !validID(id) {",
    "replace": "if false && !validID(id) {",
    "expect": "TestProvisionBudgetBoundsAndOwnership",
    "runner": "go"
  },
  {
    "name": "S1 provision bounded directory inventory",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "f.Readdirnames(max + 1)",
    "replace": "f.Readdirnames(max)",
    "expect": "TestProvisionRefusesUnsafePolicyAndInventory",
    "runner": "go"
  },
  {
    "name": "S1 provision preserves projection binding",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "!bytes.Equal(binding, actual)",
    "replace": "(!bytes.Equal(binding, actual)) && false",
    "expect": "TestWorkspaceBindingAndPartialPublicationFence",
    "runner": "go"
  },
  {
    "name": "S1 provision rejects foreign lease",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "w.lease != lease",
    "replace": "false",
    "expect": "TestWorkspaceRefusesForeignTransferAndMalformedFrames",
    "runner": "go"
  },
  {
    "name": "S1 provision rejects foreign seed",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "!os.SameFile(a, b)",
    "replace": "(!os.SameFile(a, b)) && false",
    "expect": "TestWorkspaceRefusesForeignTransferAndMalformedFrames",
    "runner": "go"
  },
  {
    "name": "S1 provision one workspace transfer",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "w.poisoned || w.receive != nil || w.seed == nil",
    "replace": "w.poisoned || w.seed == nil",
    "expect": "TestWorkspaceRefusesForeignTransferAndMalformedFrames",
    "runner": "go"
  },
  {
    "name": "S1 provision rejects bad transfer version",
    "file": "carrier/sessiond/catalog_linux_amd64.go",
    "find": "payload[0] == 1 && len(files) == 1",
    "replace": "len(files) == 1",
    "expect": "TestWorkspaceRefusesForeignTransferAndMalformedFrames",
    "runner": "go"
  },
  {
    "name": "S1 provision requires tmpfs",
    "file": "carrier/sessiond/catalog_linux_amd64.go",
    "find": "state.Type != 0x01021994",
    "replace": "false",
    "expect": "TestWorkspaceRefusesForeignTransferAndMalformedFrames",
    "runner": "go"
  },
  {
    "name": "S1 provision publishes after cleanup",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if err := w.workspace.checkpoint(w.started); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestWorkspaceCleanupFailureKeepsNativeReservation",
    "runner": "go"
  },
  {
    "name": "S1 provision atomic directory exchange",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "_, _, errno := syscall.Syscall6(316, parent.Fd(), uintptr(rawunsafe.Pointer(old)), parent.Fd(), uintptr(rawunsafe.Pointer(next)), 2, 0)",
    "replace": "_, _, errno := syscall.Syscall6(syscall.SYS_GETPID, parent.Fd(), uintptr(rawunsafe.Pointer(old)), parent.Fd(), uintptr(rawunsafe.Pointer(next)), 2, 0)",
    "expect": "TestWorkspaceTransferAndPublication",
    "runner": "go"
  },
  {
    "name": "S1 provision removes old generation",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "w.root.RemoveAll(\"pending\")",
    "replace": "error(nil)",
    "expect": "TestWorkspaceTransferAndPublication",
    "runner": "go"
  },
  {
    "name": "S1 provision idempotent publication",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "if w.finished {",
    "replace": "if false && w.finished {",
    "expect": "TestWorkspaceTransferAndPublication",
    "runner": "go"
  },
  {
    "name": "S1 provision controller language",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "(s.Language != \"en\" && s.Language != \"fr\")",
    "replace": "false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 provision controller zero deadline",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "s.Limit < time.Millisecond",
    "replace": "false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 provision controller max deadline",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "s.Limit > 24*time.Hour",
    "replace": "false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 provision controller argument count",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "len(s.Args) > 128",
    "replace": "false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 provision controller argument bytes",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "total > 1<<20",
    "replace": "false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 provision controller source type",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "!source.IsDir()",
    "replace": "(!source.IsDir()) && false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 provision controller config size",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "info.Size() > 1<<20",
    "replace": "false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 provision controller config type",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "!info.Mode().IsRegular()",
    "replace": "false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 provision controller endpoint privacy",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "broker.Mode() != os.ModeDir|0700",
    "replace": "false",
    "expect": "TestProductControllerRejectsInvalidAuthorities",
    "runner": "go"
  },
  {
    "name": "S1 product tmpfs byte ceiling",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "mode=0700,size=%d,nr_inodes=%d",
    "replace": "mode=0700,size=%d0,nr_inodes=%d",
    "expect": "product controller probe-workspace-quotas retains bounded persistent state",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 product tmpfs inode ceiling",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "limits.Bytes, limits.Entries)",
    "replace": "limits.Bytes, limits.Entries*2)",
    "expect": "product controller probe-workspace-quotas retains bounded persistent state",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 product prepares private mount",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if len(words) > 0 && words[0] == workspaceWord {",
    "replace": "if false && len(words) > 0 && words[0] == workspaceWord {",
    "expect": "complete immutable runtime runs real CLI sessions and resumes their private transcript through the broker",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 product passes workspace authority",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "Workspace: working, WorkspaceIndex: 3,",
    "replace": "WorkspaceIndex: 3,",
    "expect": "product controller probe-workspace-quotas retains bounded persistent state",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 product uses private workspace",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if i == workspaceIndex {",
    "replace": "if false && i == workspaceIndex {",
    "expect": "complete immutable runtime runs real CLI sessions and resumes their private transcript through the broker",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 product refuses failed publication",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "if exit.Err != nil {",
    "replace": "if false && exit.Err != nil {",
    "expect": "product controller probe-unsafe-workspace retains bounded persistent state",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "S1 provision global opener lock",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "lock, err := lockInventory(root)",
    "replace": "lock, err := root.Open(\"owner.lock\")",
    "expect": "TestProvisionGlobalLockProtectsAdmission",
    "runner": "go"
  },
  {
    "name": "S1 provision global admission lock",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "lock, err := lockInventory(v.root)",
    "replace": "lock, err := v.root.Open(\"owner.lock\")",
    "expect": "TestProvisionGlobalLockProtectsAdmission",
    "runner": "go"
  }
];
