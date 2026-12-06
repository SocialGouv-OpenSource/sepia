export const mutations = [
  {
    "name": "S1 maintenance depth",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "depth > v.limits.Workspace.Depth+6",
    "replace": "false",
    "expect": "TestMaintenanceSnapshotBounds",
    "runner": "go"
  },
  {
    "name": "S1 maintenance entry bound",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "len(s.entries) >= v.limits.peakEntries()",
    "replace": "false",
    "expect": "TestMaintenanceSnapshotBounds",
    "runner": "go"
  },
  {
    "name": "S1 maintenance byte bound",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "info.Size() > v.limits.peakBytes()-s.bytes",
    "replace": "false",
    "expect": "TestMaintenanceSnapshotBounds",
    "runner": "go"
  },
  {
    "name": "S1 maintenance hardlinks",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "st.Nlink != 1",
    "replace": "false",
    "expect": "TestMaintenanceFencesBusyStaleAndUnsafeReservations",
    "runner": "go"
  },
  {
    "name": "S1 maintenance stale revision",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "if len(revision) != 64 || revision != item.Revision {\n\t\treturn out, ErrStale",
    "replace": "if len(revision) != 64 || revision != item.Revision {\n\t\treturn out, ErrUnsafe",
    "expect": "TestMaintenanceFencesBusyStaleAndUnsafeReservations",
    "runner": "go"
  },
  {
    "name": "S1 maintenance content revision",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "entry.digest)",
    "replace": "[32]byte{})",
    "expect": "TestMaintenanceContentRevisionAndCancellation",
    "runner": "go"
  },
  {
    "name": "S1 maintenance archive ceiling",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "len(archives) >= 1024",
    "replace": "false",
    "expect": "TestMaintenanceArchiveInventoryBound",
    "runner": "go"
  },
  {
    "name": "S1 maintenance legacy active",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "if string(body) != \"restore-v1\\n\" {",
    "replace": "if false {",
    "expect": "TestMaintenanceFencesBusyStaleAndUnsafeReservations",
    "runner": "go"
  },
  {
    "name": "S1 maintenance committed transcript",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "name != \"data/.pending-transcript\"",
    "replace": "true",
    "expect": "TestMaintenancePreservesEvidenceAndRestoresCommittedState",
    "runner": "go"
  },
  {
    "name": "S1 maintenance workspace retained",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "strings.HasPrefix(name, \"control/workspace/current/\")",
    "replace": "false",
    "expect": "TestMaintenancePreservesEvidenceAndRestoresCommittedState",
    "runner": "go"
  },
  {
    "name": "S1 maintenance archive preserved",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "if action == \"delete-archive\" {",
    "replace": "if action == \"delete-archive\" || action == \"restore\" {",
    "expect": "TestMaintenancePreservesEvidenceAndRestoresCommittedState",
    "runner": "go"
  },
  {
    "name": "S1 maintenance restored marker cleared",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "control.Remove(\"active\")",
    "replace": "control.Remove(\"owner.lock\")",
    "expect": "TestMaintenancePreservesEvidenceAndRestoresCommittedState",
    "runner": "go"
  },
  {
    "name": "S1 maintenance restore chmod",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "target.Chmod(name, entry.info.Mode().Perm())",
    "replace": "target.Chmod(name, 0)",
    "expect": "TestMaintenanceRestoreIgnoresRestrictiveUmask",
    "runner": "go"
  },
  {
    "name": "S1 maintenance partial catalog",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "item = Reservation{ID: name, State: \"unavailable\"}",
    "replace": "return out, e",
    "expect": "TestMaintenanceListKeepsHealthyReservations",
    "runner": "go"
  },
  {
    "name": "S1 maintenance workspace optional",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "if _, err = source.Lstat(\"control/workspace\"); err == nil {",
    "replace": "if _, err = source.Lstat(\"control/workspace\"); true {",
    "expect": "TestMaintenanceRestoresReservationWithoutWorkspace",
    "runner": "go"
  },
  {
    "name": "S1 maintenance archive canonical",
    "file": "carrier/sessiond/archives_linux.go",
    "find": "hex.EncodeToString(b) == parts[1]",
    "replace": "true",
    "expect": "TestMaintenanceArchiveIdentifiersAreCanonical",
    "runner": "go"
  },
  {
    "name": "S1 maintenance archive separator",
    "file": "carrier/sessiond/archives_linux.go",
    "find": "len(parts) != 2",
    "replace": "len(parts) < 2",
    "expect": "TestMaintenanceArchiveIdentifiersAreCanonical",
    "runner": "go"
  },
  {
    "name": "S1 maintenance archive base",
    "file": "carrier/sessiond/archives_linux.go",
    "find": "!validID(parts[0])",
    "replace": "false",
    "expect": "TestMaintenanceArchiveIdentifiersAreCanonical",
    "runner": "go"
  },
  {
    "name": "S1 maintenance charge new admission",
    "file": "carrier/sessiond/provision_linux.go",
    "find": "charged := count + len(archives)",
    "replace": "charged := count; _ = archives",
    "expect": "TestMaintenanceArchivesRemainQuotaCharged",
    "runner": "go"
  },
  {
    "name": "S1 maintenance receipt version",
    "file": "carrier/resource/receipt_linux_amd64.go",
    "find": "proof.Version != 1",
    "replace": "false",
    "expect": "TestResourceReceiptRequiresExactEmptyLeaf",
    "runner": "go"
  },
  {
    "name": "S1 maintenance receipt inode",
    "file": "carrier/resource/receipt_linux_amd64.go",
    "find": "s.Ino != proof.Inode",
    "replace": "false",
    "expect": "TestResourceReceiptRequiresExactEmptyLeaf",
    "runner": "go"
  },
  {
    "name": "S1 maintenance receipt device",
    "file": "carrier/resource/receipt_linux_amd64.go",
    "find": "uint64(s.Dev) != proof.Device",
    "replace": "false",
    "expect": "TestResourceReceiptRequiresExactEmptyLeaf",
    "runner": "go"
  },
  {
    "name": "S1 maintenance receipt path",
    "file": "carrier/resource/receipt_linux_amd64.go",
    "find": "filepath.Clean(proof.Path) != proof.Path",
    "replace": "false",
    "expect": "TestResourceReceiptRequiresExactEmptyLeaf",
    "runner": "go"
  },
  {
    "name": "S1 maintenance receipt empty",
    "file": "carrier/resource/receipt_linux_amd64.go",
    "find": "if err = g.empty(); err != nil {",
    "replace": "if err = g.empty(); false {",
    "expect": "TestResourceReceiptRequiresExactEmptyLeaf",
    "runner": "go"
  },
  {
    "name": "S1 maintenance provider kill",
    "file": "carrier/resource/receipt_linux_amd64.go",
    "find": "return write(g.root, \"cgroup.kill\", \"1\")",
    "replace": "return nil",
    "expect": "TestResourceReceiptRequiresExactEmptyLeaf",
    "runner": "go"
  },
  {
    "name": "S1 maintenance memory budget",
    "file": "carrier/providerowner/owner_linux_amd64.go",
    "find": "MemoryBytes: 512 << 20",
    "replace": "MemoryBytes: 768 << 20",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance pids budget",
    "file": "carrier/providerowner/owner_linux_amd64.go",
    "find": "Pids: 64",
    "replace": "Pids: 128",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance cpu budget",
    "file": "carrier/providerowner/owner_linux_amd64.go",
    "find": "CPUQuotaMicros: 100000",
    "replace": "CPUQuotaMicros: 200000",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance native deadline",
    "file": "carrier/providerowner/owner_linux_amd64.go",
    "find": "time.NewTimer(limit)",
    "replace": "time.NewTimer(10 * time.Second)",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance recursive readonly",
    "file": "carrier/providerowner/init_linux_amd64.go",
    "find": "const atRecursive = 0x8000",
    "replace": "const atRecursive = 0",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance parent death",
    "file": "carrier/providerowner/init_linux_amd64.go",
    "find": "prctl(1, uintptr(syscall.SIGKILL))",
    "replace": "prctl(1, 0)",
    "expect": "TestProviderNativeOwnerDeathLeavesNoRunnableDescendants",
    "runner": "go"
  },
  {
    "name": "S1 maintenance bounding caps",
    "file": "carrier/providerowner/init_linux_amd64.go",
    "find": "err := prctl(24, capability)",
    "replace": "err := prctl(23, capability)",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance new privileges",
    "file": "carrier/providerowner/init_linux_amd64.go",
    "find": "prctl(38, 1)",
    "replace": "prctl(38, 0)",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance changed status",
    "file": "supervisor/native-session.ts",
    "find": "CHANGED:{exit:82",
    "replace": "CHANGED:{exit:78",
    "expect": "admission presentation has fixed stable public codes",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 maintenance delete confirmation",
    "file": "supervisor/public-start.ts",
    "find": "&&args[5]===\"--confirm-delete\"",
    "replace": "",
    "expect": "strict maintenance requires exact actions and explicit archive deletion",
    "tests": [
      "test/public-start.test.ts"
    ]
  },
  {
    "name": "S1 maintenance native authority snapshot",
    "file": "supervisor/provider-process.ts",
    "find": "native?{...native}:undefined",
    "replace": "native",
    "expect": "native provider authority is copied and cancellation waits for owner cleanup",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 maintenance native cancellation",
    "file": "supervisor/provider-process.ts",
    "find": "owner?\"SIGTERM\":\"SIGKILL\"",
    "replace": "\"SIGKILL\"",
    "expect": "native provider authority is copied and cancellation waits for owner cleanup",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 maintenance native canonical authority",
    "file": "supervisor/provider-process.ts",
    "find": "if(owner&&(",
    "replace": "if(false&&owner&&(",
    "expect": "native provider authority is copied and cancellation waits for owner cleanup",
    "tests": [
      "test/provider-process.test.ts"
    ]
  },
  {
    "name": "S1 maintenance restore charge",
    "file": "carrier/sessiond/maintenance_linux_amd64.go",
    "find": "out.ChargedBytes+v.limits.peakBytes() > v.limits.Bytes",
    "replace": "false",
    "expect": "TestMaintenanceArchivesRemainQuotaCharged",
    "runner": "go"
  },
  {
    "name": "S1 maintenance namespace unshare",
    "file": "carrier/providerowner/namespaces_linux_amd64.go",
    "find": "K: syscall.SYS_UNSHARE",
    "replace": "K: 9999",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance namespace setns",
    "file": "carrier/providerowner/namespaces_linux_amd64.go",
    "find": "K: 308",
    "replace": "K: 9998",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance namespace clone",
    "file": "carrier/providerowner/namespaces_linux_amd64.go",
    "find": "K: namespaceFlags",
    "replace": "K: namespaceFlags & 0",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance namespace clone3",
    "file": "carrier/providerowner/namespaces_linux_amd64.go",
    "find": "K: 435",
    "replace": "K: 9997",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance namespace x32",
    "file": "carrier/providerowner/namespaces_linux_amd64.go",
    "find": "K: 0x40000000",
    "replace": "K: 0x80000000",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  },
  {
    "name": "S1 maintenance namespace ABI",
    "file": "carrier/providerowner/namespaces_linux_amd64.go",
    "find": "K: 0xc000003e",
    "replace": "K: 0x40000003",
    "expect": "TestProviderOwnerKernelBudgetAndNativeDeadline",
    "runner": "go"
  }
];
