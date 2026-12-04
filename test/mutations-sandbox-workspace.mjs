// Linux private-view regressions. Parent ascent is replaced by bounded preflight.
export const mutations = [
  {
    "name": "S1 accepts unbounded capture budgets",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "limits.Bytes > 1<<40",
    "replace": "false",
    "expect": "TestWorkspaceBudgetsAndDestinationPreconditions",
    "runner": "go"
  },
  {
    "name": "S1 allows exposed destinations",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "out.Mode().Perm() != 0o700",
    "replace": "false",
    "expect": "TestWorkspaceBudgetsAndDestinationPreconditions",
    "runner": "go"
  },
  {
    "name": "S1 permits a destination alias in the source",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "os.SameFile(before, forbidden)",
    "replace": "false",
    "expect": "TestWorkspaceRefusesDestinationMountedThroughLateralAliasBeforeWriting",
    "runner": "go"
  },
  {
    "name": "S1 captures into a nonempty destination",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "if len(names) != 0 {",
    "replace": "if false && len(names) != 0 {",
    "expect": "TestWorkspaceBudgetsAndDestinationPreconditions",
    "runner": "go"
  },
  {
    "name": "S1 ignores the capture depth budget",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "depth > limits.Depth",
    "replace": "false",
    "expect": "TestWorkspaceBudgetsAndDestinationPreconditions",
    "runner": "go"
  },
  {
    "name": "S1 ignores the entry budget",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "len(v.entries) >= limits.Entries",
    "replace": "false",
    "expect": "TestWorkspaceBudgetsAndDestinationPreconditions",
    "runner": "go"
  },
  {
    "name": "S1 follows bind mounts on the same filesystem",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "if actualMount != mount {",
    "replace": "if false && actualMount != mount {",
    "expect": "TestWorkspaceRejectsSameDeviceBindMount",
    "runner": "go"
  },
  {
    "name": "S1 accepts shared host inodes",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "stat.Nlink != 1",
    "replace": "false",
    "expect": "TestWorkspaceRejectsHostAliasesWithoutReadingThem",
    "runner": "go"
  },
  {
    "name": "S1 accepts setuid files",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "before.Mode()&(os.ModeSetuid|os.ModeSetgid|os.ModeSticky) != 0",
    "replace": "false",
    "expect": "TestWorkspaceRejectsHostAliasesWithoutReadingThem",
    "runner": "go"
  },
  {
    "name": "S1 exposes mutable baseline evidence",
    "file": "carrier/sandbox/workspace_linux.go",
    "find": "return copy\n",
    "replace": "return v.entries\n",
    "expect": "TestWorkspaceCopiesIndependentFilesAndEvidence",
    "runner": "go"
  }
];
