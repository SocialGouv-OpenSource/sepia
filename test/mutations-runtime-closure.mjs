// Resource admission, lifecycle cleanup and selected-file projection.
export const mutations = [
  {
    "name": "S1 runtime projection follows selected symlinks",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "0, 0x0f}",
    "replace": "0, 0x09}",
    "expect": "TestProjectionRefusesSelectedAliasesBeforeAnyWrite",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection crosses same-device mount",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "0, 0x0f}",
    "replace": "0, 0x0e}",
    "expect": "TestProjectionRejectsSameDeviceBindMount",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection accepts hardlinks",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "stat.Nlink != 1",
    "replace": "false && stat.Nlink != 1",
    "expect": "TestProjectionRefusesSelectedAliasesBeforeAnyWrite",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection accepts nonregular inode",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "!before.Mode().IsRegular()",
    "replace": "false",
    "expect": "TestProjectionRefusesSelectedAliasesBeforeAnyWrite",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection ignores canonical spelling",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "path.Clean(name) != name",
    "replace": "false",
    "expect": "TestProjectionRequiresCanonicalBoundedSelection",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection ignores byte budget",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "before.Size() > limits.Bytes-total",
    "replace": "false",
    "expect": "TestProjectionRequiresCanonicalBoundedSelection",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection ignores entry budget",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "if len(entries) > limits.Entries {",
    "replace": "if false && len(entries) > limits.Entries {",
    "expect": "TestProjectionRequiresCanonicalBoundedSelection",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection ignores destination mode",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "info.Mode().Perm() != 0700",
    "replace": "false",
    "expect": "TestProjectionRequiresPrivateEmptyDestination",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection ignores existing destination",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "if len(listed) != 0 {",
    "replace": "if false && len(listed) != 0 {",
    "expect": "TestProjectionRequiresPrivateEmptyDestination",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection accepts nested vault",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "if os.SameFile(here, source) {",
    "replace": "if false && os.SameFile(here, source) {",
    "expect": "TestProjectionRefusesDestinationUnderSource",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection ignores restrictive umask",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "if err := output.Chmod(name, 0700); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestProjectionSetsPrivateDirectoryModesDespiteUmask",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection ignores real EOF",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "if count != 0 || end != io.EOF {",
    "replace": "if false && (count != 0 || end != io.EOF) {",
    "expect": "TestProjectionRejectsContentsBeyondDeclaredSize",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection loses copied contents",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "io.LimitReader(input, item.before.Size())",
    "replace": "io.LimitReader(input, 0)",
    "expect": "TestProjectionCopiesOnlySelectedFilesAndHeldRoots",
    "runner": "go"
  },
  {
    "name": "S1 runtime projection loses directory identity",
    "file": "carrier/sandbox/projection_linux.go",
    "find": "return v.root.Open(\".\")",
    "replace": "return os.Open(\"/\")",
    "expect": "TestProjectionCopiesOnlySelectedFilesAndHeldRoots",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget ignores minimum memory",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "limits.MemoryBytes < 16<<20",
    "replace": "false",
    "expect": "TestResourceLiveRejectsInvalidBudgetsAndExistingNames",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget ignores maximum memory",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "limits.MemoryBytes > 1<<40",
    "replace": "false",
    "expect": "TestResourceLiveRejectsInvalidBudgetsAndExistingNames",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget ignores page alignment",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "limits.MemoryBytes%4096 != 0",
    "replace": "false",
    "expect": "TestResourceLiveRejectsInvalidBudgetsAndExistingNames",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget ignores minimum pids",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "limits.Pids < 16",
    "replace": "false",
    "expect": "TestResourceLiveRejectsInvalidBudgetsAndExistingNames",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget ignores maximum pids",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "limits.Pids > 65536",
    "replace": "false",
    "expect": "TestResourceLiveRejectsInvalidBudgetsAndExistingNames",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget ignores maximum CPU",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "limits.CPUQuotaMicros > 6_400_000",
    "replace": "false",
    "expect": "TestResourceLiveRejectsInvalidBudgetsAndExistingNames",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget ignores name length",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "len(name) > 80",
    "replace": "false",
    "expect": "TestResourceLiveRejectsInvalidBudgetsAndExistingNames",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget abandons created leaf on allocation failure",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "if cleanup := group.Close(); cleanup != nil {",
    "replace": "if cleanup := error(nil); cleanup != nil {",
    "expect": "TestResourceLiveFailedAllocationCleansNewLeaf",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget ignores restrictive umask",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "if err := provisioned.Chmod(name, 0700); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestResourceLiveIgnoresRestrictiveUmaskForOwnedLeaf",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget admits frozen leaf",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "if frozen != \"0\" {",
    "replace": "if false && frozen != \"0\" {",
    "expect": "TestResourceLiveRefusesChangedAndFrozenBudgets",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget skips startup revalidation",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "if err := g.verify(); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestResourceLiveRefusesChangedAndFrozenBudgets",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget omits atomic placement",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "attributes.UseCgroupFD = true",
    "replace": "attributes.UseCgroupFD = false",
    "expect": "TestResourceLiveBudgetsAndAtomicPlacement",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget leaves caller attributes changed",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "defer func() { cmd.SysProcAttr = before }()",
    "replace": "// attributes not restored",
    "expect": "TestResourceLiveRestoresBorrowedCommandAttributes",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget admits second start",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "|| g.started ||",
    "replace": "|| false ||",
    "expect": "TestResourceLiveBudgetsAndAtomicPlacement",
    "runner": "go"
  },
  {
    "name": "S1 runtime budget never removes empty leaf",
    "file": "carrier/resource/group_linux_amd64.go",
    "find": "if err := g.parent.Remove(g.name); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestResourceLiveFailedAllocationCleansNewLeaf",
    "runner": "go"
  },
  {
    "name": "S1 runtime owner omits budget admission",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "startErr = w.resources.Start(command, starter)",
    "replace": "startErr = starter(command)",
    "expect": "TestWorkerInvalidBudgetNeverStartsAndRollsBackReservation",
    "runner": "go"
  },
  {
    "name": "S1 runtime owner abandons budget after reap",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if err := w.resources.Close(); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestWorkerEntersBudgetBeforeInitAndRetainsItUntilReap",
    "runner": "go"
  },
  {
    "name": "S1 runtime owner releases reservation despite budget cleanup failure",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if err := w.resources.Close(); err != nil {",
    "replace": "if err := w.resources.Close(); false && err != nil {",
    "expect": "TestWorkerResourceCleanupFailureRetainsReservationUntilRetry",
    "runner": "go"
  }
];
