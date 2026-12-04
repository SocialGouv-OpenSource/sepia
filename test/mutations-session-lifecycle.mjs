// Owned namespace lifecycle and host-issued model revocation.
export const mutations = [
  {
    "name": "S1 lifecycle opens dirty session",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "if _, e := control.Lstat(\"active\"); e == nil {",
    "replace": "if _, e := control.Lstat(\"active\"); false {",
    "expect": "TestWorkerRejectsDirtySessionWithoutRepair",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle closes live lease",
    "file": "carrier/sessiond/transcript_linux.go",
    "find": "if l.running {",
    "replace": "if false && l.running {",
    "expect": "TestWorkerLeaseCannotCloseWhileRunning",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle skips marker sync",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "err = syncFile(marker)",
    "replace": "err = nil",
    "expect": "TestWorkerReservationSyncFailureNeverStartsProgram",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle skips reservation directory sync",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "err = w.syncState(lease.control)",
    "replace": "err = nil",
    "expect": "TestWorkerReservationSyncFailureNeverStartsProgram",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle abandons failed reservation",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "cleanup := w.cleanup()",
    "replace": "cleanup := error(nil)",
    "expect": "TestWorkerReservationSyncFailureNeverStartsProgram",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle loses rollback handle",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "return w, errors.Join(cause, cleanup)",
    "replace": "return nil, errors.Join(cause, cleanup)",
    "expect": "TestWorkerFailedReservationRetainsRetryableOwnership",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle ignores live cleanup",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if !w.reaped {",
    "replace": "if false && !w.reaped {",
    "expect": "TestWorkerCleanupBeforeReapIsRefused",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle omits cleanup directory sync",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if err := w.syncState(l.control); err != nil {",
    "replace": "if err := error(nil); err != nil {",
    "expect": "TestWorkerPostReapSyncFailureRetainsOwnership",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle omits active unlink",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "err = l.control.Remove(\"active\")",
    "replace": "err = nil",
    "expect": "TestWorkerReapReleasesTheTranscript",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle retains consumed lease",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "err = l.closeLocked()",
    "replace": "err = nil",
    "expect": "TestWorkerReapReleasesTheTranscript",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle omits PID namespace",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "syscall.CLONE_NEWUSER | syscall.CLONE_NEWPID | syscall.CLONE_NEWNS",
    "replace": "syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS",
    "expect": "TestWorkerReapReleasesTheTranscript",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle omits inherited FD sweep",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "syscall.RawSyscall(436, 3, ^uintptr(0), 4)",
    "replace": "syscall.RawSyscall(syscall.SYS_GETPID, 0, 0, 0)",
    "expect": "TestWorkerDropsUndeclaredInheritedDescriptor",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle extends deadline",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "time.Duration(milliseconds)*time.Millisecond",
    "replace": "time.Duration(milliseconds)*time.Second",
    "expect": "TestWorkerDeadlineDoesNotDependOnItsProgram",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle ignores owner EOF",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "go func() { var b [1]byte; _, _ = owner.Read(b[:]); os.Exit(125) }()",
    "replace": "go func() { var b [1]byte; _, _ = owner.Read(b[:]) }()",
    "expect": "TestWorkerOwnerDeathStopsDescendantsAndLeavesRecoveryMarker",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle retains liveness on stop",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "w.owner.Close() // EOF also requests teardown if pidfd signalling fails.",
    "replace": "// liveness retained",
    "expect": "TestWorkerStopClosesLivenessWhenSignalUnavailable",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle accepts relative init",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "!filepath.IsAbs(s.Init)",
    "replace": "false",
    "expect": "TestWorkerRejectsInvalidSpecBeforeReservation",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle accepts relative program",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "!filepath.IsAbs(s.Program)",
    "replace": "false",
    "expect": "TestWorkerRejectsInvalidSpecBeforeReservation",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle accepts zero deadline",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "s.Limit < time.Millisecond",
    "replace": "false",
    "expect": "TestWorkerRejectsInvalidSpecBeforeReservation",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle accepts unbounded deadline",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "s.Limit > 24*time.Hour",
    "replace": "false",
    "expect": "TestWorkerRejectsInvalidSpecBeforeReservation",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle accepts excessive args",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "len(s.Args) > 4096",
    "replace": "false",
    "expect": "TestWorkerRejectsInvalidSpecBeforeReservation",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle accepts nil descriptor",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if f == nil {",
    "replace": "if false && f == nil {",
    "expect": "TestWorkerRejectsInvalidSpecBeforeReservation",
    "runner": "go"
  },
  {
    "name": "S1 lifecycle retains models on exit",
    "file": "supervisor/owned-model-channel.ts",
    "find": "child.once(\"exit\", revoke);",
    "replace": "/* not bound */",
    "expect": "owned model channel revokes on exit",
    "tests": [
      "test/owned-model-channel.test.ts"
    ]
  },
  {
    "name": "S1 lifecycle retains models on error",
    "file": "supervisor/owned-model-channel.ts",
    "find": "child.on(\"error\", revoke);",
    "replace": "/* not bound */",
    "expect": "owned model channel revokes on error",
    "tests": [
      "test/owned-model-channel.test.ts"
    ]
  },
  {
    "name": "S1 lifecycle retains models on close",
    "file": "supervisor/owned-model-channel.ts",
    "find": "child.once(\"close\", closed);",
    "replace": "/* not bound */",
    "expect": "owned model channel revokes on close",
    "tests": [
      "test/owned-model-channel.test.ts"
    ]
  },
  {
    "name": "S1 lifecycle misses already exited owner",
    "file": "supervisor/owned-model-channel.ts",
    "find": "if (child.exitCode !== null || child.signalCode !== null) {",
    "replace": "if (false) {",
    "expect": "owned model channel revokes an already exited owner",
    "tests": [
      "test/owned-model-channel.test.ts"
    ]
  },
  {
    "name": "S1 lifecycle repeats model revocation",
    "file": "supervisor/owned-model-channel.ts",
    "find": "if (!revoked)",
    "replace": "if (true)",
    "expect": "owned model channel revokes synchronously on explicit stop",
    "tests": [
      "test/owned-model-channel.test.ts"
    ]
  },
  {
    "name": "S1 lifecycle retains models on GUI stop",
    "file": "gui/child.ts",
    "find": "this.revokeModels();",
    "replace": "void this.revokeModels;",
    "expect": "GUI stop revokes its host-issued model lease before waiting for the child",
    "tests": [
      "test/owned-model-channel.test.ts"
    ]
  },
  {
    "name": "S1 lifecycle loses GUI model binding",
    "file": "gui/child.ts",
    "find": "this.revokeModels = modelsUntilExit(invocation.models, this.child);",
    "replace": "this.revokeModels = modelsUntilExit(undefined, this.child);",
    "expect": "GUI stop revokes its host-issued model lease before waiting for the child",
    "tests": [
      "test/owned-model-channel.test.ts"
    ]
  },
  {
    "name": "S1 lifecycle retains models on GUI refusal",
    "file": "gui/child.ts",
    "find": "invocation.models?.revoke(); throw error;",
    "replace": "throw error;",
    "expect": "GUI rejected launch revokes its host-issued model lease",
    "tests": [
      "test/owned-model-channel.test.ts"
    ]
  },
  {
    "name": "S1 lifecycle ignores cancellation during reservation",
    "file": "carrier/sessiond/lifecycle_linux_amd64.go",
    "find": "if err := ctx.Err(); err != nil {\n\t\treturn failedStart(err)",
    "replace": "if err := ctx.Err(); false {\n\t\treturn failedStart(err)",
    "expect": "TestWorkerCancellationDuringReservationNeverStartsProgram",
    "runner": "go"
  }
];
