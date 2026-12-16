// Exercise only on the sole disposable test copy.
export const mutations = [
  {
    "name": "UNDO-A ordinary admission refuses retained history",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "withHistory := retain && slices.Equal",
    "replace": "withHistory := slices.Equal",
    "expect": "TestCheckpointRotationAndPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A private history opt-in",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "if retain {",
    "replace": "if false && retain {",
    "expect": "TestCheckpointRotationAndPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A late staging refused",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "if !made {",
    "replace": "if !made && false {",
    "expect": "TestWorkspaceRefusesLateStaging",
    "runner": "go"
  },
  {
    "name": "UNDO-A publish prior seed",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "w.publishCheckpoint(parent)",
    "replace": "error(nil)",
    "expect": "TestCheckpointRotationAndPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A busy lease",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "if l.running {",
    "replace": "if false && l.running {",
    "expect": "TestCheckpointPreviewLease",
    "runner": "go"
  },
  {
    "name": "UNDO-A active marker",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "!os.IsNotExist(err) {",
    "replace": "!os.IsNotExist(err) && false {",
    "expect": "TestCheckpointDirtyPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A uncertain transcript",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "if err != syscall.ENOENT {",
    "replace": "if err != syscall.ENOENT && false {",
    "expect": "TestCheckpointDirtyPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A no preview after handoff",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": " || w.receive != nil",
    "replace": "",
    "expect": "TestCheckpointRefusesUnsafeRotation",
    "runner": "go"
  },
  {
    "name": "UNDO-A first seed freshness",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "if got != want {",
    "replace": "if got != want && false {",
    "expect": "TestCheckpointFirstSeedConflict",
    "runner": "go"
  },
  {
    "name": "UNDO-A bound selection checked before rotation",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "!bytes.Equal(bound, w.history.binding)",
    "replace": "!bytes.Equal(bound, w.history.binding) && false",
    "expect": "TestCheckpointRefusesUnsafeRotation",
    "runner": "go"
  },
  {
    "name": "UNDO-A receipt rechecked",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "string(data) != w.history.revision",
    "replace": "string(data) != w.history.revision && false",
    "expect": "TestCheckpointRefusesUnsafeRotation",
    "runner": "go"
  },
  {
    "name": "UNDO-A admission integrity",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "w.history.pair(w.history.previous, w.history.seed) != w.history.revision",
    "replace": "false",
    "expect": "TestCheckpointRejectsInconsistentHistory",
    "runner": "go"
  },
  {
    "name": "UNDO-A freshness at preview",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "summary.Revision != w.history.revision",
    "replace": "false",
    "expect": "TestCheckpointPreviewLease",
    "runner": "go"
  },
  {
    "name": "UNDO-A recheck displaced generation",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "verifyGeneration(context.Background(), parent, \"pending\", w.limits, w.history.previous)",
    "replace": "error(nil)",
    "expect": "TestCheckpointVerifiesMovedGeneration",
    "runner": "go"
  },
  {
    "name": "UNDO-A check seed after exchange",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "previous != w.history.seed || ",
    "replace": "",
    "expect": "TestCheckpointRefusesWrongSeedAfterExchange",
    "runner": "go"
  },
  {
    "name": "UNDO-A added files",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "out.Added = len(after)",
    "replace": "out.Added = 0",
    "expect": "TestCheckpointRotationAndPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A deleted files",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "out.Removed++",
    "replace": "out.Removed += 0",
    "expect": "TestCheckpointRotationAndPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A content changes",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "out.Modified++",
    "replace": "out.Modified += 0",
    "expect": "TestCheckpointRotationAndPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A permission changes",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "out.ModeChanged++",
    "replace": "out.ModeChanged += 0",
    "expect": "TestCheckpointRotationAndPreview",
    "runner": "go"
  },
  {
    "name": "UNDO-A byte ceiling",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "st.Size > budget",
    "replace": "false && st.Size > budget",
    "expect": "TestCheckpointScanBoundary",
    "runner": "go"
  },
  {
    "name": "UNDO-A entry budget",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "remaining--",
    "replace": "remaining -= 0",
    "expect": "TestCheckpointScanBoundary",
    "runner": "go"
  },
  {
    "name": "UNDO-A depth ceiling",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "depth > limits.Depth",
    "replace": "false && depth > limits.Depth",
    "expect": "TestCheckpointScanBoundary",
    "runner": "go"
  },
  {
    "name": "UNDO-A hard link",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": " || st.Nlink != 1",
    "replace": "",
    "expect": "TestCheckpointScanBoundary",
    "runner": "go"
  },
  {
    "name": "UNDO-A special bits",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": " || st.Mode&07000 != 0",
    "replace": "",
    "expect": "TestCheckpointScanBoundary",
    "runner": "go"
  },
  {
    "name": "UNDO-A generation mode",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "depth == 0 && st.Mode != syscall.S_IFDIR|0700",
    "replace": "false",
    "expect": "TestCheckpointScanBoundary",
    "runner": "go"
  },
  {
    "name": "UNDO-A content digest",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": "copy(row.content[:], h.Sum(nil))",
    "replace": "_ = h.Sum(nil)",
    "expect": "TestCheckpointBindsContent",
    "runner": "go"
  },
  {
    "name": "UNDO-A capture identity before exchange",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": " || !os.SameFile(held, named)",
    "replace": " || !os.SameFile(held, named) && false",
    "expect": "TestCheckpointExchangeBoundary",
    "runner": "go"
  },
  {
    "name": "UNDO-A seed check before exchange",
    "file": "carrier/sessiond/workspace_linux_amd64.go",
    "find": "verifyGeneration(context.Background(), parent, \"current\", w.limits, w.history.seed)",
    "replace": "error(nil)",
    "expect": "TestCheckpointExchangeBoundary",
    "runner": "go"
  },
  {
    "name": "UNDO-A capture check after exchange",
    "file": "carrier/sessiond/checkpoint_linux_amd64.go",
    "find": " || current != w.history.staged",
    "replace": "",
    "expect": "TestCheckpointExchangeBoundary",
    "runner": "go"
  }
];
